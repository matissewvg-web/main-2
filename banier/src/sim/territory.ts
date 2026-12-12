/**
 * Territorium: invloed, controle, verval, opstand, uitbreiding in neutraal
 * land, bevoorradingskaart en fortzones.
 */
import { tr } from '../i18n';
import {
  FAST,
  CAPTURE_SETTLEMENT_LAND,
  CASTLE,
  Cost,
  EXPANSION,
  FORT_ZONE_RADIUS,
  GRANARY,
  ROAD_SUPPLY_MULT,
  SETTLEMENT_TIERS,
  SUPPLY,
  TERRITORY,
  TICK_RATE,
  TOWER,
} from '../config/balance';
import { MinHeap } from '../core/heap';
import { F, neighbors4 } from '../world/map';
import { canAfford, pay, refund } from './buildings';
import { isActive } from './economy';
import { isFast, isSimple, Expansion, GameState, armyPos, log, markDirty, newId, setOwner } from './state';

const N4 = new Int32Array(4);

export interface InfluenceSource {
  owner: number;
  x: number;
  y: number;
  radius: number;
  /** Bevoorradingsbron (nederzetting of burcht)? */
  supply: boolean;
}

export function influenceSources(s: GameState): InfluenceSource[] {
  const out: InfluenceSource[] = [];
  for (const st of s.settlements) {
    if (!st.owner) continue;
    out.push({ owner: st.owner, x: st.x, y: st.y, radius: SETTLEMENT_TIERS[st.tier].radius, supply: true });
  }
  for (const b of s.buildings.values()) {
    if (!isActive(b)) continue;
    if (b.type === 'tower') out.push({ owner: b.owner, x: b.x, y: b.y, radius: TOWER.radius[b.level], supply: false });
    if (b.type === 'castle') out.push({ owner: b.owner, x: b.x, y: b.y, radius: CASTLE.radius[b.level], supply: true });
    if (b.type === 'granary') out.push({ owner: b.owner, x: b.x, y: b.y, radius: GRANARY.influence, supply: true });
  }
  return out;
}

/**
 * Afstand tot invloed, voor alle facties tegelijk: multi-source BFS die alleen
 * uitbreidt naar tegels van dezelfde eigenaar.
 */
export function recomputeSupport(s: GameState): void {
  const m = s.map;
  const dist = s.supportDist;
  dist.fill(65535);
  const queue = new Int32Array(m.size);
  let qh = 0;
  let qt = 0;
  for (const src of influenceSources(s)) {
    const r = src.radius;
    for (let dy = -r; dy <= r; dy++) {
      const y = src.y + dy;
      if (y < 0 || y >= m.h) continue;
      for (let dx = -r; dx <= r; dx++) {
        const x = src.x + dx;
        if (x < 0 || x >= m.w || dx * dx + dy * dy > r * r) continue;
        const i = y * m.w + x;
        if (m.owner[i] === src.owner && dist[i] !== 0) {
          dist[i] = 0;
          queue[qt++] = i;
        }
      }
    }
  }
  while (qh < qt) {
    const c = queue[qh++];
    const o = m.owner[c];
    const n = neighbors4(m, c, N4);
    for (let k = 0; k < n; k++) {
      const j = N4[k];
      if (m.owner[j] === o && dist[j] === 65535) {
        dist[j] = dist[c] + 1;
        queue[qt++] = j;
      }
    }
  }
}

const supplyHeap = new MinHeap(1 << 16);

/**
 * Bevoorradingskost vanaf eigen nederzettingen/burchten, door eigen land.
 * Met `part`/`parts` alleen de facties waarvoor id % parts === part (zo kan
 * het werk over meerdere ticks verdeeld worden; de kaarten zijn per factie
 * onafhankelijk omdat ze alleen door eigen land lopen).
 */
export function recomputeSupply(s: GameState, part = 0, parts = 1): void {
  const m = s.map;
  const cost = s.supplyCost;
  if (parts === 1) cost.fill(Infinity);
  else for (let i = 0; i < m.size; i++) if (m.owner[i] % parts === part || !m.owner[i]) cost[i] = Infinity;
  supplyHeap.clear();
  for (const src of influenceSources(s)) {
    if (!src.supply || src.owner % parts !== part) continue;
    const i = m.idx(src.x, src.y);
    if (m.owner[i] !== src.owner) continue;
    cost[i] = 0;
    supplyHeap.push(0, i);
  }
  const limit = SUPPLY.range * 2;
  while (supplyHeap.size) {
    const d = supplyHeap.peekKey();
    const c = supplyHeap.pop();
    if (d > cost[c] || d > limit) continue;
    const o = m.owner[c];
    const n = neighbors4(m, c, N4);
    for (let k = 0; k < n; k++) {
      const j = N4[k];
      if (m.owner[j] !== o) continue;
      let step = m.moveCost(j);
      if (!isFinite(step)) step = 3; // rivier/berg binnen eigen land: duur maar mogelijk
      if (m.flags[j] & F.Road) step = Math.min(step, 1) * ROAD_SUPPLY_MULT;
      // fround: de kaart is Float32; zonder afronding blijven gelijke paden elkaar verdringen.
      const nd = Math.fround(d + step);
      if (nd < cost[j]) {
        cost[j] = nd;
        supplyHeap.push(nd, j);
      }
    }
  }
}

/** Fortzones (muren/burcht) en door legers vastgehouden land. */
export function recomputeZones(s: GameState): void {
  const m = s.map;
  s.fortZone.fill(0);
  s.held.fill(0);
  const stamp = (arr: Uint8Array, x: number, y: number, r: number, v: number) => {
    for (let dy = -r; dy <= r; dy++) {
      const yy = y + dy;
      if (yy < 0 || yy >= m.h) continue;
      for (let dx = -r; dx <= r; dx++) {
        const xx = x + dx;
        if (xx < 0 || xx >= m.w || dx * dx + dy * dy > r * r) continue;
        arr[yy * m.w + xx] = v;
      }
    }
  };
  for (const st of s.settlements) {
    if (!st.owner) continue;
    stamp(s.fortZone, st.x, st.y, st.walls > 0 && st.wallHp > 0 ? FORT_ZONE_RADIUS : 1, st.owner);
  }
  for (const b of s.buildings.values())
    if (b.type === 'castle' && isActive(b) && b.wallHp > 0) stamp(s.fortZone, b.x, b.y, FORT_ZONE_RADIUS + 1, b.owner);
  for (const a of s.armies.values()) {
    if (!a.owner) continue;
    const p = armyPos(a);
    stamp(s.held, Math.floor(p.x), Math.floor(p.y), TERRITORY.armyHoldRadius, a.owner);
  }
}

/**
 * Controle-pas over een strook van de kaart (elke tick een ander deel, zodat
 * elke tegel één keer per seconde aan de beurt is).
 */
export function controlPass(s: GameState, strip: number, strips: number): void {
  const m = s.map;
  const rows = Math.ceil(m.h / strips);
  const y0 = strip * rows;
  const y1 = Math.min(m.h, y0 + rows);
  const dt = strips / TICK_RATE;
  const simple = isSimple(s);
  for (let i = y0 * m.w; i < y1 * m.w; i++) {
    const o = m.owner[i];
    if (!o) continue;
    const d = s.supportDist[i];
    let c = m.control[i];
    if (simple || d === 0 || s.held[i] === o) {
      c = Math.min(TERRITORY.controlMax, c + TERRITORY.regenPerSec * dt);
    } else {
      const f = s.factions[o];
      const dist = d === 65535 ? 60 : d;
      if (dist > TERRITORY.graceDistance) {
        const over = dist - TERRITORY.graceDistance;
        c -= TERRITORY.decayPerSec * (1 + over / TERRITORY.decayDistanceScale) * (1 + f.unrest * 2) * dt;
        if (c < TERRITORY.rebelThreshold) {
          // Opstand begint aan de rand: land brokkelt van buiten af af, niet als losse gaatjes.
          if (!onBorder(s, i, o)) c = Math.max(c, TERRITORY.rebelThreshold - 1);
          else if (s.rng.next() < TERRITORY.rebelChancePerSec * dt * (1 + f.unrest * 3)) c = 0;
        }
      } else if (f.unrest > 0.5) {
        // Zware onrust: ook dichtbij verliest land controle.
        c -= TERRITORY.decayPerSec * f.unrest * dt;
      } else c = Math.min(TERRITORY.controlMax, c + TERRITORY.regenPerSec * 0.25 * dt);
    }
    if (c <= 0) {
      setOwner(s, i, 0, 0);
      const b = m.building[i];
      if (b) {
        const bb = s.buildings.get(b - 1);
        // Gebouwen in opstandig land gaan verloren.
        if (bb) {
          s.buildings.delete(bb.id);
          m.building[i] = 0;
        }
      }
    } else {
      // Zichtbare stappen in controle (voor de kleur): alleen dan hertekenen.
      if (((m.control[i] / 25) | 0) !== ((c / 25) | 0)) markDirty(s, i);
      m.control[i] = c;
    }
  }
}

function onBorder(s: GameState, i: number, o: number): boolean {
  const m = s.map;
  const n = neighbors4(m, i, N4);
  if (n < 4) return true;
  for (let k = 0; k < n; k++) if (m.owner[N4[k]] !== o && m.isLand(N4[k])) return true;
  return false;
}

/** Neutrale tegel die bijna helemaal door eigen (of onbruikbaar) land omringd is? */
function enclosed(s: GameState, j: number, fid: number): boolean {
  const m = s.map;
  const N = new Int32Array(4);
  const n = neighbors4(m, j, N);
  let own = 0;
  for (let k = 0; k < n; k++) {
    const q = N[k];
    if (m.owner[q] === fid || !isFinite(m.expandCost(q))) own++;
  }
  return own >= 3;
}

// ---------------------------------------------------------------------------
// Uitbreiding in neutraal land
// ---------------------------------------------------------------------------

/** Mag een uitbreiding deze tegel innemen? */
export function claimable(s: GameState, i: number): boolean {
  const m = s.map;
  if (m.owner[i] !== 0) return false;
  if (!isFinite(m.expandCost(i))) return false;
  // Niet in de kernzone van een neutraal gehucht: dat moet een leger innemen.
  if (s.fortZone[i]) return false;
  return !neutralHamletZone(s, i);
}

let hamletZone: Uint8Array | null = null;
let hamletZoneTick = -1;
function neutralHamletZone(s: GameState, i: number): boolean {
  if (!hamletZone || hamletZone.length !== s.map.size || hamletZoneTick !== s.tick) {
    if (!hamletZone || hamletZone.length !== s.map.size) hamletZone = new Uint8Array(s.map.size);
    hamletZone.fill(0);
    const m = s.map;
    const r = CAPTURE_SETTLEMENT_LAND;
    for (const st of s.settlements) {
      if (st.owner) continue;
      for (let dy = -r; dy <= r; dy++)
        for (let dx = -r; dx <= r; dx++) {
          const x = st.x + dx;
          const y = st.y + dy;
          if (m.inBounds(x, y) && dx * dx + dy * dy <= r * r) hamletZone[y * m.w + x] = 1;
        }
    }
    hamletZoneTick = s.tick;
  }
  return hamletZone[i] === 1;
}

export function expansionPackageCost(pkg: number): Cost {
  return EXPANSION.packages[pkg].cost;
}

/** Hoeveel kolonisten (bevolking) een pakket vraagt. */
export function totalPop(s: GameState, fid: number): number {
  let p = 0;
  for (const st of s.settlements) if (st.owner === fid) p += st.pop;
  return p;
}

export function canStartExpansion(s: GameState, fid: number, pkg: number): { ok: boolean; reason: string } {
  const p = EXPANSION.packages[pkg];
  const f = s.factions[fid];
  if (!canAfford(f.res, p.cost)) return { ok: false, reason: tr('Niet genoeg voedsel/goud', 'Not enough food/gold') };
  if (totalPop(s, fid) < p.colonists + EXPANSION.minPopAfter) return { ok: false, reason: tr('Te weinig bevolking voor kolonisten', 'Not enough population for colonists') };
  if (f.expansions.length >= 3) return { ok: false, reason: tr('Al 3 uitbreidingen bezig', 'Already 3 expansions running') };
  return { ok: true, reason: '' };
}

/** Start een uitbreiding richting (tx, ty). */
export function startExpansion(s: GameState, fid: number, pkg: number, tx: number, ty: number): boolean {
  if (!canStartExpansion(s, fid, pkg).ok) return false;
  const p = EXPANSION.packages[pkg];
  const f = s.factions[fid];
  pay(f.res, p.cost);
  // Kolonisten uit de grootste nederzettingen.
  let need = p.colonists;
  const sts = s.settlements.filter((st) => st.owner === fid).sort((a, b) => b.pop - a.pop);
  for (const st of sts) {
    const take = Math.min(need, Math.max(0, st.pop - 15));
    st.pop -= take;
    need -= take;
    if (need <= 0) break;
  }
  // Oorsprong: eigen grenstegel die het dichtst bij het doel ligt.
  const m = s.map;
  let ox = -1;
  let oy = -1;
  let best = Infinity;
  const frontier: number[] = [];
  const inFrontier = new Set<number>();
  for (let i = 0; i < m.size; i++) {
    if (m.owner[i] !== fid) continue;
    const n = neighbors4(m, i, N4);
    let border = false;
    for (let k = 0; k < n; k++) {
      const j = N4[k];
      if (claimable(s, j)) {
        border = true;
        if (!inFrontier.has(j)) {
          inFrontier.add(j);
          frontier.push(j);
        }
      }
    }
    if (border) {
      const x = i % m.w;
      const y = (i - x) / m.w;
      const d = (x - tx) ** 2 + (y - ty) ** 2;
      if (d < best) {
        best = d;
        ox = x;
        oy = y;
      }
    }
  }
  if (ox < 0) {
    refund(f.res, p.cost);
    return false;
  }
  // Oorsprong iets terug in eigen land zodat de kegel breed begint.
  const dx = tx - ox;
  const dy = ty - oy;
  const len = Math.hypot(dx, dy) || 1;
  const e: Expansion = {
    id: newId(s),
    points: p.points * (isFast(s) ? FAST.expansionPointsMult : 1),
    tx,
    ty,
    ox: ox - (dx / len) * 6,
    oy: oy - (dy / len) * 6,
    carry: 0,
    frontier,
    inFrontier,
    wide: false,
  };
  f.expansions.push(e);
  return true;
}

/** Elke tick: alle uitbreidingen kruipen vooruit. */
export function tickExpansions(s: GameState): void {
  const m = s.map;
  const cosCone = Math.cos((EXPANSION.coneDegrees * Math.PI) / 180);
  for (const f of s.factions) {
    if (!f.expansions.length) continue;
    for (let ei = f.expansions.length - 1; ei >= 0; ei--) {
      const e = f.expansions[ei];
      e.carry += (EXPANSION.tilesPerSec * (isFast(s) ? FAST.expansionSpeedMult : 1)) / TICK_RATE;
      let guard = 0;
      while (e.carry > 0 && e.points > 0 && guard++ < 40) {
        const dirx = e.tx - e.ox;
        const diry = e.ty - e.oy;
        const dl = Math.hypot(dirx, diry) || 1;
        const ux = dirx / dl;
        const uy = diry / dl;
        let bestI = -1;
        let bestScore = Infinity;
        for (let k = e.frontier.length - 1; k >= 0; k--) {
          const i = e.frontier[k];
          if (!claimable(s, i) || !touchesOwner(s, i, f.id)) {
            e.inFrontier.delete(i);
            e.frontier[k] = e.frontier[e.frontier.length - 1];
            e.frontier.pop();
            continue;
          }
          const x = (i % m.w) + 0.5;
          const y = Math.floor(i / m.w) + 0.5;
          const vx = x - e.ox;
          const vy = y - e.oy;
          const vl = Math.hypot(vx, vy) || 1;
          const along = vx * ux + vy * uy;
          if (!e.wide && along / vl < cosCone) continue;
          // Golffront: eerst dichtbij de oorsprong, licht voorkeur voor het midden van de kegel.
          // In 'brede' modus (doel bereikt of kegel vol) groeit het land in een ring rond de oorsprong.
          const perp = Math.abs(vx * uy - vy * ux);
          const score = (e.wide ? vl : along + perp * 0.6) + m.expandCost(i) * 0.8;
          if (score < bestScore) {
            bestScore = score;
            bestI = i;
          }
        }
        if (bestI < 0) {
          if (!e.wide) {
            e.wide = true;
            continue;
          }
          // Vastgelopen (bergen, rivieren, vijanden): deel van de rest terug.
          const pkg = EXPANSION.packages[0];
          refund(f.res, pkg.cost, (e.points / pkg.points) * EXPANSION.refundFraction);
          e.points = 0;
          if (f.isPlayer) log(s, f.id, tr('Uitbreiding loopt vast: deel van het budget terug', 'Expansion stalled: part of the budget refunded'));
          break;
        }
        const i = bestI;
        const bestK = e.frontier.lastIndexOf(i);
        const cost = m.expandCost(i);
        e.carry -= cost;
        e.points -= cost;
        setOwner(s, i, f.id, TERRITORY.expandedControl);
        e.inFrontier.delete(i);
        e.frontier[bestK] = e.frontier[e.frontier.length - 1];
        e.frontier.pop();
        const n = neighbors4(m, i, N4);
        const nb = [N4[0], N4[1], N4[2], N4[3]].slice(0, n);
        for (const j of nb) {
          if (!claimable(s, j)) continue;
          // Gaatjes dichten: ingesloten neutrale tegels gaan mee voor halve prijs.
          if (enclosed(s, j, f.id)) {
            const c2 = m.expandCost(j) * 0.5;
            e.points -= c2;
            setOwner(s, j, f.id, TERRITORY.expandedControl);
            const N2 = new Int32Array(4);
            const n2 = neighbors4(m, j, N2);
            for (let q = 0; q < n2; q++) {
              const jj = N2[q];
              if (!e.inFrontier.has(jj) && claimable(s, jj)) {
                e.inFrontier.add(jj);
                e.frontier.push(jj);
              }
            }
            continue;
          }
          if (!e.inFrontier.has(j)) {
            e.inFrontier.add(j);
            e.frontier.push(j);
          }
        }
        // Doel bereikt: verder rondom.
        if ((i % m.w - e.tx) ** 2 + (Math.floor(i / m.w) - e.ty) ** 2 < 4) e.wide = true;
      }
      if (e.points <= 0) f.expansions.splice(ei, 1);
    }
  }
}

function touchesOwner(s: GameState, i: number, fid: number): boolean {
  const n = neighbors4(s.map, i, N4);
  for (let k = 0; k < n; k++) if (s.map.owner[N4[k]] === fid) return true;
  return false;
}

/** Breekt een uitbreiding af en geeft een deel terug. */
export function cancelExpansion(s: GameState, fid: number, id: number): void {
  const f = s.factions[fid];
  const k = f.expansions.findIndex((e) => e.id === id);
  if (k < 0) return;
  const e = f.expansions[k];
  const pkg = EXPANSION.packages[0];
  const frac = (e.points / pkg.points) * EXPANSION.refundFraction;
  refund(f.res, pkg.cost, frac);
  f.expansions.splice(k, 1);
}

/** Land rond een (net ingenomen) nederzetting overzetten. */
export function claimAround(s: GameState, x: number, y: number, r: number, owner: number, control: number, onlyFrom?: number): void {
  const m = s.map;
  for (let dy = -r; dy <= r; dy++)
    for (let dx = -r; dx <= r; dx++) {
      const xx = x + dx;
      const yy = y + dy;
      if (!m.inBounds(xx, yy) || dx * dx + dy * dy > r * r) continue;
      const i = yy * m.w + xx;
      if (!m.isLand(i)) continue;
      if (onlyFrom !== undefined && m.owner[i] !== onlyFrom && m.owner[i] !== owner) continue;
      if (m.owner[i] !== owner) setOwner(s, i, owner, control);
      else m.control[i] = Math.max(m.control[i], control);
      markDirty(s, i);
    }
}

