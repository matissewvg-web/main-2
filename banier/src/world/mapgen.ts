import { MAPGEN, RESOURCE, T } from '../config/balance';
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

export function generateMap(seed: number, w: number, h: number, factionCount: number): MapGenResult {
  const rng = new Rng(seed);
  const m = new GameMap(w, h);
  const elevN = new Noise(seed);
  const ridgeN = new Noise(seed ^ 0x5bd1e995);
  const moistN = new Noise((seed + 7919) >>> 0);
  const resN = new Noise((seed + 104729) >>> 0);

  // 1. Hoogte en vochtigheid -------------------------------------------------
  const elev = new Float32Array(m.size);
  const moist = new Float32Array(m.size);
  const edgeX = w * 0.09;
  const edgeY = h * 0.11;
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const i = y * w + x;
      const base = elevN.fbm(x / 62, y / 62, 5);
      const r = 1 - Math.abs(ridgeN.fbm(x / 48, y / 48, 4) * 2 - 1);
      const edge = Math.min(1, Math.min(x, w - 1 - x) / edgeX, Math.min(y, h - 1 - y) / edgeY);
      elev[i] = base * 0.75 + Math.pow(r, 5) * 0.45 - (1 - edge) * 0.5;
      moist[i] = moistN.fbm(x / 40, y / 40, 4);
    }
  }
  equalize(elev);
  equalize(moist);
  m.height.set(elev);

  // 2. Basisterrein -----------------------------------------------------------
  for (let i = 0; i < m.size; i++) {
    const e = elev[i];
    const mo = moist[i];
    let t: number = T.Plains;
    if (e < MAPGEN.seaLevel) t = T.Water;
    else if (e > MAPGEN.mountainLevel) t = T.Mountain;
    else if (e > MAPGEN.hillLevel) t = T.Hills;
    else if (mo > MAPGEN.swampMoisture && e < MAPGEN.swampMaxHeight) t = T.Swamp;
    else if (mo > MAPGEN.forestMoisture) t = T.Forest;
    m.terrain[i] = t;
  }

  // 3. Rivieren -------------------------------------------------------------
  const visited = new Uint8Array(m.size);
  let rivers = 0;
  for (let attempt = 0; attempt < MAPGEN.riverCount * 30 && rivers < MAPGEN.riverCount; attempt++) {
    const sx = rng.int(4, w - 5);
    const sy = rng.int(4, h - 5);
    const si = sy * w + sx;
    if (m.terrain[si] !== T.Hills || !m.nearTerrain(sx, sy, T.Mountain, 3)) continue;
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
        const hh = elev[j] + rng.next() * 0.004;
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
    if (!ok || path.length < MAPGEN.riverMinLength) continue;
    rivers++;
    let nextFord = rng.int(6, MAPGEN.fordSpacing);
    for (let k = 1; k < path.length; k++) {
      const i = path[k];
      m.terrain[i] = T.River;
      if (--nextFord <= 0) {
        m.flags[i] |= F.Ford;
        nextFord = rng.int(Math.floor(MAPGEN.fordSpacing * 0.6), Math.floor(MAPGEN.fordSpacing * 1.4));
      }
    }
  }

  // 4. Grootste landmassa ---------------------------------------------------
  const comp = new Int32Array(m.size).fill(-1);
  let bestComp = -1;
  let bestSize = 0;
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
      if (size > bestSize) {
        bestSize = size;
        bestComp = cid;
      }
      cid++;
    }
  }
  const inMain = (i: number) => comp[i] === bestComp;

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
      if (land < 0.7) continue;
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
        else if (t !== T.Plains && t !== T.Forest) m.terrain[i] = T.Plains;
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
    for (let s = 0; s < 20000 && placed < MAPGEN.goldVeins; s++) {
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
  const target = Math.round(factionCount * MAPGEN.hamletsPerFaction + MAPGEN.hamletsExtra);
  for (let s = 0; s < 20000 && hamlets.length < target; s++) {
    const x = rng.int(6, w - 7);
    const y = rng.int(6, h - 7);
    const i = y * w + x;
    const t = m.terrain[i];
    if (!inMain(i) || (t !== T.Plains && t !== T.Forest && t !== T.Hills)) continue;
    if (starts.some((p) => Math.hypot(p.x - x, p.y - y) < 15)) continue;
    if (hamlets.some((p) => Math.hypot(p.x - x, p.y - y) < MAPGEN.hamletMinDistance)) continue;
    hamlets.push({ x, y, garrison: rng.int(MAPGEN.hamletGarrison[0], MAPGEN.hamletGarrison[1]) });
    for (let dy = -1; dy <= 1; dy++)
      for (let dx = -1; dx <= 1; dx++) {
        const j = (y + dy) * w + x + dx;
        if (m.terrain[j] === T.River) m.flags[j] |= F.Ford;
        else m.terrain[j] = dx === 0 && dy === 0 ? T.Plains : m.terrain[j] === T.Mountain ? T.Hills : m.terrain[j];
      }
  }

  // 10. Verbindingen: passen en doorwaadbare plaatsen waar nodig ------------
  connect(m, starts, hamlets);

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

  return { map: m, starts, hamlets };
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
