import { Climate, MAPGEN, MAP_TYPES, MapShape, RESOURCE, T } from '../config/balance';
import { MinHeap } from '../core/heap';
import { Noise, Rng } from '../core/rng';
import { F, GameMap, neighbors4 } from './map';

export interface Point {
  x: number;
  y: number;
}
export interface HamletSpot extends Point {
  garrison: number;
}
export interface MapGenResult {
  map: GameMap;
  starts: Point[];
  hamlets: HamletSpot[];
  shape: MapShape;
  climate: Climate;
}

/** Zet ruwe waarden om naar percentielen 0..1 (histogram-egalisatie). */
function equalize(vals: Float32Array): void {
  let lo = Infinity;
  let hi = -Infinity;
  for (let i = 0; i < vals.length; i++) {
    if (vals[i] < lo) lo = vals[i];
    if (vals[i] > hi) hi = vals[i];
  }
  const BINS = 2048;
  const hist = new Float64Array(BINS);
  const span = hi - lo || 1;
  for (let i = 0; i < vals.length; i++) hist[Math.min(BINS - 1, Math.floor(((vals[i] - lo) / span) * BINS))]++;
  for (let b = 1; b < BINS; b++) hist[b] += hist[b - 1];
  for (let i = 0; i < vals.length; i++) {
    const b = Math.min(BINS - 1, Math.floor(((vals[i] - lo) / span) * BINS));
    vals[i] = hist[b] / vals.length;
  }
}

const N4 = new Int32Array(4);
const N4b = new Int32Array(4);

/**
 * Willekeurige kaart: alle knoppen van de generator binnen speelbare grenzen,
 * afgeleid van de seed (zelfde seed = zelfde wereld).
 */
export function randomMapParams(seed: number): Partial<typeof MAPGEN> & { warp: number; ridge: number; shape: MapShape; climate: Climate } {
  const r = new Rng((seed ^ 0x9e3779b9) >>> 0);
  const between = (a: number, b: number) => a + r.next() * (b - a);
  const mountainLevel = between(0.86, 0.95);
  const shapes: MapShape[] = ['continent', 'continent', 'archipel', 'binnenzee', 'zeestraat', 'kust'];
  const climates: Climate[] = ['gematigd', 'gematigd', 'noord', 'zuid', 'herfst'];
  const shape = shapes[Math.floor(r.next() * shapes.length)];
  const climate = climates[Math.floor(r.next() * climates.length)];
  return {
    shape,
    climate,
    seaLevel: shape === 'archipel' ? between(0.44, 0.54) : between(0.15, 0.36),
    hillLevel: between(0.68, mountainLevel - 0.06),
    mountainLevel,
    forestMoisture: between(0.5, 0.72),
    swampMoisture: between(0.72, 0.95),
    swampMaxHeight: between(0.35, 0.55),
    heathMoisture: between(0.08, 0.4),
    riverCount: Math.round(between(6, 26)),
    lakes: Math.round(between(2, 14)),
    fordSpacing: Math.round(between(16, 28)),
    goldVeins: Math.round(between(6, 14)),
    warp: between(10, 45),
    ridge: between(0.15, 0.85),
  };
}

export function generateMap(seed: number, w: number, h: number, factionCount: number, mapType = 'continent'): MapGenResult {
  const type = MAP_TYPES[mapType] ?? MAP_TYPES.continent;
  const rnd = mapType === 'willekeurig' ? randomMapParams(seed) : null;
  const over = rnd ?? type.over;
  const shape: MapShape = rnd?.shape ?? type.shape ?? 'continent';
  const climate: Climate = rnd?.climate ?? type.climate ?? 'gematigd';
  const G = { ...MAPGEN, ...over };
  const warp = over.warp ?? 26;
  const ridgeW = over.ridge ?? 0.45;
  const rng = new Rng(seed);
  const m = new GameMap(w, h);
  const elevN = new Noise(seed);
  const ridgeN = new Noise(seed ^ 0x5bd1e995);
  const moistN = new Noise((seed + 7919) >>> 0);
  const resN = new Noise((seed + 104729) >>> 0);
  const warpN = new Noise((seed + 15485863) >>> 0);
  const warpN2 = new Noise((seed + 32452843) >>> 0);

  // 1. Hoogte en vochtigheid -------------------------------------------------
  const elev = new Float32Array(m.size);
  const moist = new Float32Array(m.size);
  const edgeX = w * 0.09;
  const edgeY = h * 0.11;
  const mask = shapeMask(shape, w, h, factionCount, new Rng((seed ^ 0x2545f491) >>> 0), warpN);
  // Bij een binnenzee mag het land tot aan de rand doorlopen.
  const edgeW = shape === 'binnenzee' ? 0.2 : shape === 'kust' ? 0.3 : 0.5;
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const i = y * w + x;
      // Domeinvervorming: grillige kusten en kronkelende bergketens.
      const wx = x + (warpN.fbm(x / 55, y / 55, 3) - 0.5) * warp * 2;
      const wy = y + (warpN2.fbm(x / 55, y / 55, 3) - 0.5) * warp * 2;
      const base = elevN.fbm(wx / 62, wy / 62, 5);
      const r = 1 - Math.abs(ridgeN.fbm(wx / 48, wy / 48, 4) * 2 - 1);
      const ex = Math.min(x, w - 1 - x) / edgeX;
      const ey = Math.min(y, h - 1 - y) / edgeY;
      const edge = Math.min(1, Math.min(ex, ey) * (0.85 + warpN.fbm(x / 20, y / 20, 2) * 0.3));
      elev[i] = (shape === 'archipel' ? base * 0.45 : base * 0.75) + Math.pow(r, 5) * ridgeW - (1 - edge) * edgeW + mask[i];
      moist[i] = moistN.fbm(wx / 40, wy / 40, 4) * 0.85 + moistN.fbm(x / 9, y / 9, 2) * 0.15;
    }
  }
  equalize(elev);
  equalize(moist);
  m.height.set(elev);

  // 2. Basisterrein -----------------------------------------------------------
  // Heuvel- en berggrenzen gelden voor het land (zoals bij zeeniveau 0.27), zodat
  // een waterrijke kaart niet half uit bergen bestaat.
  const rel = (lvl: number) => G.seaLevel + ((lvl - 0.27) / 0.73) * (1 - G.seaLevel);
  G.hillLevel = rel(G.hillLevel);
  G.mountainLevel = rel(G.mountainLevel);
  G.swampMaxHeight = rel(G.swampMaxHeight);
  G.heathMaxHeight = rel(G.heathMaxHeight);
  for (let i = 0; i < m.size; i++) {
    const e = elev[i];
    const mo = moist[i];
    let t: number = T.Plains;
    if (e < G.seaLevel) t = T.Water;
    else if (e > G.mountainLevel) t = T.Mountain;
    else if (e > G.hillLevel) t = mo > G.forestMoisture + 0.12 ? T.Forest : T.Hills;
    else if (mo > G.swampMoisture && e < G.swampMaxHeight) t = T.Swamp;
    else if (mo > G.forestMoisture) t = T.Forest;
    else if (mo < G.heathMoisture && e < G.heathMaxHeight) t = T.Heath;
    m.terrain[i] = t;
  }
  // Losse pixels wegwerken (eilandjes van 1 tegel terrein ogen rommelig).
  smoothTerrain(m);

  // 2b. Meren -----------------------------------------------------------------
  {
    let made = 0;
    for (let attempt = 0; attempt < G.lakes * 40 && made < G.lakes; attempt++) {
      const x = rng.int(12, w - 13);
      const y = rng.int(12, h - 13);
      const i = y * w + x;
      const t = m.terrain[i];
      if (t === T.Water || t === T.Mountain || t === T.River) continue;
      if (elev[i] > G.hillLevel || m.nearTerrain(x, y, T.Water, 6)) continue;
      const size = rng.int(18, 70);
      const seen = new Set<number>([i]);
      const front = [i];
      let n = 0;
      while (front.length && n < size) {
        // Laagste tegel eerst: meren vullen dalen.
        let bk = 0;
        for (let k = 1; k < front.length; k++) if (elev[front[k]] + rng.next() * 0.03 < elev[front[bk]]) bk = k;
        const c = front[bk];
        front[bk] = front[front.length - 1];
        front.pop();
        const cx = c % w;
        const cy = (c - cx) / w;
        if (cx < 4 || cy < 4 || cx >= w - 4 || cy >= h - 4 || m.terrain[c] === T.Mountain) continue;
        m.terrain[c] = T.Water;
        m.flags[c] |= F.Lake;
        n++;
        const nn = neighbors4(m, c, N4);
        for (let k = 0; k < nn; k++)
          if (!seen.has(N4[k])) {
            seen.add(N4[k]);
            front.push(N4[k]);
          }
      }
      made++;
    }
  }

  // 3. Rivieren -------------------------------------------------------------
  // Afstand tot water: rivieren zoeken de kortste weg naar zee of meer, met
  // de hoogte als bijsturing (zo kronkelen ze niet eindeloos in vlak land).
  const waterDist = new Float32Array(m.size).fill(1e9);
  {
    const q = new Int32Array(m.size);
    let qh = 0;
    let qt = 0;
    for (let i = 0; i < m.size; i++)
      if (m.terrain[i] === T.Water) {
        waterDist[i] = 0;
        q[qt++] = i;
      }
    while (qh < qt) {
      const c = q[qh++];
      const n = neighbors4(m, c, N4);
      for (let k = 0; k < n; k++)
        if (waterDist[N4[k]] > waterDist[c] + 1) {
          waterDist[N4[k]] = waterDist[c] + 1;
          q[qt++] = N4[k];
        }
    }
  }
  const visited = new Uint8Array(m.size);
  let rivers = 0;
  for (let attempt = 0; attempt < G.riverCount * 30 && rivers < G.riverCount; attempt++) {
    const sx = rng.int(4, w - 5);
    const sy = rng.int(4, h - 5);
    const si = sy * w + sx;
    if (m.terrain[si] === T.Water || m.terrain[si] === T.River || m.terrain[si] === T.Mountain || elev[si] < G.hillLevel - 0.12) continue;
    const path: number[] = [];
    visited.fill(0);
    let cur = si;
    let ok = false;
    for (let step = 0; step < 500; step++) {
      path.push(cur);
      visited[cur] = 1;
      const n = neighbors4(m, cur, N4);
      let best = -1;
      let bestH = Infinity;
      for (let k = 0; k < n; k++) {
        const j = N4[k];
        if (visited[j] || m.terrain[j] === T.Mountain) continue;
        // Geen lussen of brede vlekken: niet naast een eerder stuk van dezelfde rivier.
        let touches = false;
        const nj = neighbors4(m, j, N4b);
        for (let q = 0; q < nj; q++) if (N4b[q] !== cur && visited[N4b[q]]) touches = true;
        if (touches && m.terrain[j] !== T.Water && m.terrain[j] !== T.River) continue;
        const jx = j % w;
        const jy = (j - jx) / w;
        const hh = waterDist[j] + elev[j] * 10 + resN.fbm(jx / 6, jy / 6, 2) * 7 + rng.next() * 1.2;
        if (hh < bestH) {
          bestH = hh;
          best = j;
        }
      }
      if (best < 0) break;
      if (m.terrain[best] === T.Water || m.terrain[best] === T.River) {
        ok = true;
        break;
      }
      cur = best;
    }
    if (!ok || path.length < G.riverMinLength) continue;
    rivers++;
    let nextFord = rng.int(6, G.fordSpacing);
    for (let k = 1; k < path.length; k++) {
      const i = path[k];
      m.terrain[i] = T.River;
      if (--nextFord <= 0) {
        m.flags[i] |= F.Ford;
        nextFord = rng.int(Math.floor(G.fordSpacing * 0.6), Math.floor(G.fordSpacing * 1.4));
      }
    }
  }

  // 4. Grootste landmassa ---------------------------------------------------
  const comp = new Int32Array(m.size).fill(-1);
  let bestSize = 0;
  const compSize: number[] = [];
  {
    let cid = 0;
    const stack: number[] = [];
    for (let i = 0; i < m.size; i++) {
      if (comp[i] >= 0 || m.terrain[i] === T.Water) continue;
      let size = 0;
      stack.push(i);
      comp[i] = cid;
      while (stack.length) {
        const c = stack.pop()!;
        size++;
        const n = neighbors4(m, c, N4);
        for (let k = 0; k < n; k++) {
          const j = N4[k];
          if (comp[j] < 0 && m.terrain[j] !== T.Water) {
            comp[j] = cid;
            stack.push(j);
          }
        }
      }
      compSize.push(size);
      if (size > bestSize) bestSize = size;
      cid++;
    }
  }
  // Eilandkaarten: elk eiland dat groot genoeg is, telt mee voor starts en gehuchten.
  const multi = shape === 'archipel' || shape === 'kust';
  const minComp = multi ? Math.max(500, bestSize * 0.12) : bestSize;
  const inMain = (i: number) => comp[i] >= 0 && compSize[comp[i]] >= minComp;

  // 5. Startposities ---------------------------------------------------------
  const starts: Point[] = [];
  const margin = 14;
  const landAround = (x: number, y: number, r: number) => {
    let land = 0;
    let tot = 0;
    for (let dy = -r; dy <= r; dy += 2)
      for (let dx = -r; dx <= r; dx += 2) {
        const nx = x + dx;
        const ny = y + dy;
        if (!m.inBounds(nx, ny)) continue;
        tot++;
        const t = m.terrain[ny * w + nx];
        if (t !== T.Water && t !== T.Mountain) land++;
      }
    return land / Math.max(1, tot);
  };
  for (let f = 0; f < factionCount; f++) {
    let best: Point | null = null;
    let bestScore = -Infinity;
    for (let s = 0; s < 400; s++) {
      const x = rng.int(margin, w - 1 - margin);
      const y = rng.int(margin, h - 1 - margin);
      const i = y * w + x;
      if (m.terrain[i] !== T.Plains || !inMain(i)) continue;
      const land = landAround(x, y, 10);
      if (land < (multi ? 0.5 : 0.7)) continue;
      let minD = Infinity;
      for (const p of starts) minD = Math.min(minD, Math.hypot(p.x - x, p.y - y));
      const score = (starts.length ? minD : rng.next() * 10) + land * 20;
      if (score > bestScore) {
        bestScore = score;
        best = { x, y };
      }
    }
    if (!best) {
      // Noodgreep: willekeurige landtegel in de hoofdmassa.
      for (let s = 0; s < 100000 && !best; s++) {
        const i = rng.int(0, m.size - 1);
        if (inMain(i) && m.terrain[i] !== T.Mountain) best = { x: i % w, y: Math.floor(i / w) };
      }
    }
    starts.push(best!);
  }

  // 6. Grondstoffen over de hele kaart ----------------------------------------
  for (let y = 0; y < h; y++)
    for (let x = 0; x < w; x++) {
      const i = y * w + x;
      const t = m.terrain[i];
      const r = resN.fbm(x / 9, y / 9, 3);
      if (t === T.Plains && r > 0.62 && moist[i] > 0.3) m.resource[i] = RESOURCE.Fertile;
      else if (t === T.Hills) {
        const nearMtn = m.nearTerrain(x, y, T.Mountain, 1);
        if (nearMtn && r < 0.36) m.resource[i] = RESOURCE.Iron;
        else if (r > 0.64) m.resource[i] = RESOURCE.Stone;
        else if (r < 0.3) m.resource[i] = RESOURCE.Iron;
      }
    }

  // 7. Eerlijke startgebieden -----------------------------------------------
  const nearOtherStart = (x: number, y: number, self: number, r: number) =>
    starts.some((p, k) => k !== self && Math.hypot(p.x - x, p.y - y) < r);
  const blob = (cx: number, cy: number, count: number, self: number, apply: (i: number) => void) => {
    const seen = new Set<number>();
    const front = [cy * w + cx];
    let placed = 0;
    while (front.length && placed < count) {
      const k = Math.floor(rng.next() * front.length);
      const i = front[k];
      front[k] = front[front.length - 1];
      front.pop();
      if (seen.has(i)) continue;
      seen.add(i);
      const x = i % w;
      const y = (i - x) / w;
      if (x < 2 || y < 2 || x >= w - 2 || y >= h - 2) continue;
      if (nearOtherStart(x, y, self, 12)) continue;
      apply(i);
      placed++;
      const n = neighbors4(m, i, N4);
      for (let q = 0; q < n; q++) front.push(N4[q]);
    }
  };
  starts.forEach((s, self) => {
    // Kern: open, begaanbaar land.
    for (let dy = -5; dy <= 5; dy++)
      for (let dx = -5; dx <= 5; dx++) {
        const x = s.x + dx;
        const y = s.y + dy;
        if (!m.inBounds(x, y) || dx * dx + dy * dy > 25) continue;
        const i = y * w + x;
        const t = m.terrain[i];
        if (t === T.River) m.flags[i] |= F.Ford;
        else if (t !== T.Plains && t !== T.Forest && t !== T.Heath) m.terrain[i] = T.Plains;
        if (dx * dx + dy * dy <= 4) {
          m.terrain[i] = T.Plains;
          m.flags[i] &= ~F.Ford;
        }
        m.resource[i] = RESOURCE.None;
      }
    const a = rng.next() * Math.PI * 2;
    const at = (ang: number, d: number) => ({
      x: Math.round(s.x + Math.cos(ang) * d),
      y: Math.round(s.y + Math.sin(ang) * d),
    });
    const fert = at(a, 3);
    blob(fert.x, fert.y, 7, self, (i) => {
      m.terrain[i] = T.Plains;
      m.flags[i] &= ~F.Ford;
      m.resource[i] = RESOURCE.Fertile;
    });
    const forest = at(a + Math.PI, 7);
    blob(forest.x, forest.y, 14, self, (i) => {
      if (m.terrain[i] === T.River) return;
      m.terrain[i] = T.Forest;
      m.resource[i] = RESOURCE.None;
    });
    const hill = at(a + (Math.PI * 2) / 3, 7);
    let k = 0;
    blob(hill.x, hill.y, 6, self, (i) => {
      if (m.terrain[i] === T.River) return;
      m.terrain[i] = T.Hills;
      m.resource[i] = k === 0 ? RESOURCE.Stone : k === 1 ? RESOURCE.Iron : k === 2 ? RESOURCE.Stone : RESOURCE.None;
      k++;
    });
  });

  // 8. Goudaders (zeldzaam, ver van startposities) ----------------------------
  {
    let placed = 0;
    for (let s = 0; s < 20000 && placed < G.goldVeins; s++) {
      const x = rng.int(3, w - 4);
      const y = rng.int(3, h - 4);
      const i = y * w + x;
      if (m.terrain[i] !== T.Hills || !inMain(i)) continue;
      if (starts.some((p) => Math.hypot(p.x - x, p.y - y) < 16)) continue;
      if (m.resource[i] === RESOURCE.Gold) continue;
      let close = false;
      for (let dy = -10; dy <= 10 && !close; dy++)
        for (let dx = -10; dx <= 10 && !close; dx++)
          if (m.inBounds(x + dx, y + dy) && m.resource[(y + dy) * w + x + dx] === RESOURCE.Gold) close = true;
      if (close) continue;
      m.resource[i] = RESOURCE.Gold;
      placed++;
    }
  }

  // 9. Neutrale gehuchten ---------------------------------------------------
  const hamlets: HamletSpot[] = [];
  const target = Math.round(factionCount * G.hamletsPerFaction + G.hamletsExtra);
  for (let s = 0; s < 20000 && hamlets.length < target; s++) {
    const x = rng.int(6, w - 7);
    const y = rng.int(6, h - 7);
    const i = y * w + x;
    const t = m.terrain[i];
    if (!inMain(i) || (t !== T.Plains && t !== T.Forest && t !== T.Hills && t !== T.Heath)) continue;
    if (starts.some((p) => Math.hypot(p.x - x, p.y - y) < 15)) continue;
    if (hamlets.some((p) => Math.hypot(p.x - x, p.y - y) < G.hamletMinDistance)) continue;
    hamlets.push({ x, y, garrison: rng.int(G.hamletGarrison[0], G.hamletGarrison[1]) });
    for (let dy = -1; dy <= 1; dy++)
      for (let dx = -1; dx <= 1; dx++) {
        const j = (y + dy) * w + x + dx;
        if (m.terrain[j] === T.River) m.flags[j] |= F.Ford;
        else m.terrain[j] = dx === 0 && dy === 0 ? T.Plains : m.terrain[j] === T.Mountain ? T.Hills : m.terrain[j];
      }
  }

  // 10. Verbindingen: passen en doorwaadbare plaatsen waar nodig ------------
  connect(m, starts, hamlets);

  // 10b. Oude handelswegen tussen gehuchten -------------------------------
  oldRoads(m, hamlets, rng, G.oldRoads);

  // 11. Kustvlag ------------------------------------------------------------
  for (let i = 0; i < m.size; i++) {
    if (m.terrain[i] === T.Water) continue;
    const n = neighbors4(m, i, N4);
    for (let k = 0; k < n; k++)
      if (m.terrain[N4[k]] === T.Water) {
        m.flags[i] |= F.Coast;
        break;
      }
  }

  return { map: m, starts, hamlets, shape, climate };
}

/** Vormmasker bovenop de hoogteruis: eilanden, binnenzee, zeestraat of fjordkust. */
function shapeMask(shape: MapShape, w: number, h: number, factions: number, r: Rng, warpN: Noise): Float32Array {
  const out = new Float32Array(w * h);
  if (shape === 'continent') return out;
  const sm = (t: number) => (t <= 0 ? 0 : t >= 1 ? 1 : t * t * (3 - 2 * t));
  const S = Math.min(w, h);
  if (shape === 'archipel') {
    // Eilanden: een paar grote (startgebieden) en veel kleine.
    const isl: { x: number; y: number; r: number }[] = [];
    const big = Math.max(5, Math.ceil(factions * 0.7));
    for (let k = 0; k < big * 30 && isl.length < big; k++) {
      const x = w * (0.12 + r.next() * 0.76);
      const y = h * (0.14 + r.next() * 0.72);
      const rad = S * (0.13 + r.next() * 0.07);
      if (isl.some((o) => Math.hypot(o.x - x, o.y - y) < (o.r + rad) * 0.85)) continue;
      isl.push({ x, y, r: rad });
    }
    const small = 10 + factions;
    for (let k = 0; k < small; k++) isl.push({ x: w * (0.06 + r.next() * 0.88), y: h * (0.06 + r.next() * 0.88), r: S * (0.03 + r.next() * 0.05) });
    for (let y = 0; y < h; y++)
      for (let x = 0; x < w; x++) {
        const wx = x + (warpN.fbm(x / 30, y / 30, 3) - 0.5) * 40;
        const wy = y + (warpN.fbm(x / 30 + 50, y / 30, 3) - 0.5) * 40;
        let best = 0;
        for (const o of isl) best = Math.max(best, sm((1 - Math.hypot(wx - o.x, wy - o.y) / o.r) * 2.2));
        out[y * w + x] = best * 0.9;
      }
    return out;
  }
  if (shape === 'binnenzee') {
    const cx = w * (0.45 + r.next() * 0.1);
    const cy = h * (0.45 + r.next() * 0.1);
    const rx = w * 0.3;
    const ry = h * 0.27;
    for (let y = 0; y < h; y++)
      for (let x = 0; x < w; x++) {
        const wx = x + (warpN.fbm(x / 40, y / 40, 3) - 0.5) * 60;
        const wy = y + (warpN.fbm(x / 40, y / 40 + 70, 3) - 0.5) * 60;
        const d = Math.hypot((wx - cx) / rx, (wy - cy) / ry);
        out[y * w + x] = -sm(1.15 - d) * 0.9;
      }
    return out;
  }
  if (shape === 'zeestraat') {
    // Zeestraat dwars over de kaart, met één landengte.
    const vertical = w >= h;
    const len = vertical ? h : w;
    const across = vertical ? w : h;
    const isth = len * (0.3 + r.next() * 0.4);
    const bw = across * 0.075;
    for (let y = 0; y < h; y++)
      for (let x = 0; x < w; x++) {
        const a = vertical ? x : y;
        const l = vertical ? y : x;
        const c = across * 0.5 + (warpN.fbm(l / 70, 3.3, 3) - 0.5) * across * 0.3;
        const strait = sm(1 - Math.abs(a - c) / bw);
        const neck = 1 - sm(1 - Math.abs(l - isth) / (len * 0.045));
        out[y * w + x] = -strait * neck * 1.1;
      }
    return out;
  }
  // Fjordkust: land aan één kant, zee met eilanden aan de andere.
  const ang = r.next() * Math.PI * 2;
  const dx = Math.cos(ang);
  const dy = Math.sin(ang);
  for (let y = 0; y < h; y++)
    for (let x = 0; x < w; x++) {
      const u = ((x - w / 2) * dx + (y - h / 2) * dy) / (Math.abs(dx) * w + Math.abs(dy) * h);
      const fj = (warpN.fbm(x / 9, y / 9, 3) - 0.5) * 0.5;
      const isl = Math.max(0, warpN.fbm(x / 16 + 90, y / 16, 3) - 0.55) * 1.6;
      out[y * w + x] = -sm((u + 0.05) * 3) * 0.75 + fj * sm(1 - Math.abs(u + 0.05) * 4) + isl * sm(u * 3);
    }
  return out;
}

/**
 * Garandeert dat alle startposities en gehuchten over land bereikbaar zijn:
 * zoek een goedkoopste route waarbij bergen en rivieren duur maar mogelijk
 * zijn, en maak daar een bergpas of doorwaadbare plaats.
 */
function connect(m: GameMap, starts: Point[], hamlets: Point[]): void {
  const dist = new Float64Array(m.size);
  const prev = new Int32Array(m.size);
  const heap = new MinHeap(4096);
  const cost = (i: number) => {
    const t = m.terrain[i];
    if (t === T.Water) return Infinity;
    if (t === T.Mountain) return m.flags[i] & F.Pass ? 2 : 30;
    if (t === T.River) return m.flags[i] & F.Ford ? 2 : 14;
    return t === T.Plains ? 1 : 1.6;
  };
  const run = (sources: number[]) => {
    dist.fill(Infinity);
    prev.fill(-1);
    heap.clear();
    for (const s of sources) {
      dist[s] = 0;
      heap.push(0, s);
    }
    while (heap.size) {
      const d = heap.peekKey();
      const c = heap.pop();
      if (d > dist[c]) continue;
      const n = neighbors4(m, c, N4);
      for (let k = 0; k < n; k++) {
        const j = N4[k];
        const nd = d + cost(j);
        if (nd < dist[j]) {
          dist[j] = nd;
          prev[j] = c;
          heap.push(nd, j);
        }
      }
    }
  };
  const carve = (from: number) => {
    let c = from;
    while (c >= 0) {
      const t = m.terrain[c];
      if (t === T.Mountain) m.flags[c] |= F.Pass;
      if (t === T.River && !(m.flags[c] & (F.Ford | F.Bridge))) m.flags[c] |= F.Ford;
      c = prev[c];
    }
  };
  const toIdx = (p: Point) => p.y * m.w + p.x;
  for (let k = 1; k < starts.length; k++) {
    run(starts.slice(0, k).map(toIdx));
    carve(toIdx(starts[k]));
  }
  run(starts.map(toIdx));
  for (const h of hamlets) carve(toIdx(h));
}

/** Tegels die door minstens 3 van hun 4 buren van één ander landtype omringd zijn, krijgen dat type. */
function smoothTerrain(m: GameMap): void {
  const copy = m.terrain.slice();
  const counts = new Uint8Array(8);
  for (let y = 1; y < m.h - 1; y++)
    for (let x = 1; x < m.w - 1; x++) {
      const i = y * m.w + x;
      const t = copy[i];
      if (t === T.Water) continue;
      counts.fill(0);
      counts[copy[i - 1]]++;
      counts[copy[i + 1]]++;
      counts[copy[i - m.w]]++;
      counts[copy[i + m.w]]++;
      if (counts[t] > 0) continue;
      let best = t;
      let bc = 0;
      for (let k = 0; k < 8; k++)
        if (k !== T.Water && counts[k] > bc) {
          bc = counts[k];
          best = k;
        }
      if (bc >= 3) m.terrain[i] = best;
    }
}

/**
 * Verbindt een deel van de gehuchten met hun dichtste buur via een oude weg
 * (goedkoopste route door makkelijk terrein). Over rivieren komt een brug.
 */
function oldRoads(m: GameMap, hamlets: Point[], rng: Rng, frac: number): void {
  if (hamlets.length < 2 || frac <= 0) return;
  const dist = new Float64Array(m.size);
  const prev = new Int32Array(m.size);
  const heap = new MinHeap(4096);
  const cost = (i: number) => {
    const t = m.terrain[i];
    const fl = m.flags[i];
    if (fl & F.Road) return 0.4;
    switch (t) {
      case T.Water:
        return Infinity;
      case T.Mountain:
        return fl & F.Pass ? 6 : Infinity;
      case T.River:
        return fl & F.Ford ? 3 : 9;
      case T.Plains:
      case T.Heath:
        return 1;
      case T.Forest:
        return 2.5;
      case T.Hills:
        return 2.8;
      default:
        return 4;
    }
  };
  const done = new Set<string>();
  const order = hamlets.map((_, k) => k).sort(() => rng.next() - 0.5);
  const count = Math.round(hamlets.length * frac);
  for (let n = 0; n < count; n++) {
    const a = hamlets[order[n]];
    let bi = -1;
    let bd = Infinity;
    hamlets.forEach((b, k) => {
      if (k === order[n]) return;
      const key = order[n] < k ? `${order[n]}-${k}` : `${k}-${order[n]}`;
      if (done.has(key)) return;
      const d = Math.hypot(a.x - b.x, a.y - b.y);
      if (d < bd) {
        bd = d;
        bi = k;
      }
    });
    if (bi < 0 || bd > 70) continue;
    done.add(order[n] < bi ? `${order[n]}-${bi}` : `${bi}-${order[n]}`);
    const b = hamlets[bi];
    const src = a.y * m.w + a.x;
    const dst = b.y * m.w + b.x;
    dist.fill(Infinity);
    heap.clear();
    dist[src] = 0;
    heap.push(0, src);
    const limit = bd * 4 + 20;
    while (heap.size) {
      const d = heap.peekKey();
      const c = heap.pop();
      if (c === dst || d > limit) break;
      if (d > dist[c]) continue;
      const nn = neighbors4(m, c, N4);
      for (let k = 0; k < nn; k++) {
        const j = N4[k];
        const nd = d + cost(j);
        if (nd < dist[j]) {
          dist[j] = nd;
          prev[j] = c;
          heap.push(nd, j);
        }
      }
    }
    if (!isFinite(dist[dst])) continue;
    for (let c = dst; c !== src; c = prev[c]) {
      const t = m.terrain[c];
      if (t === T.River) {
        if (!(m.flags[c] & F.Ford)) m.flags[c] |= F.Bridge;
      } else m.flags[c] |= F.Road;
    }
  }
}
