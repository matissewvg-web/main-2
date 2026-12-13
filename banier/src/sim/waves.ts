/**
 * Spelstijl Territoriaal.
 * - Elk huis heeft één troepenpool die vanzelf groeit (meer land = hoger plafond).
 * - Klik op neutraal of vijandelijk land: een deel van je troepen trekt als golf
 *   over de grens en neemt tegel na tegel in. Elke tegel kost troepen; vijandelijk
 *   land kost meer naarmate de verdediger meer troepen per tegel heeft, en de
 *   verdediger verliest er zelf ook troepen bij.
 * - Rivieren (behalve voorden/bruggen) en bergen (behalve passen) houden golven
 *   tegen. Forten verdubbelen de prijs, nederzettingen moet je apart bestormen.
 * - Met een haven gaan troepen over zee: een landingsleger vaart en wordt bij
 *   aankomst een golf.
 */
import { tr } from '../i18n';
import { COMPANY_SIZE, DIPLOMACY, T, TERR, TERRAIN, TICK_RATE, U, UNIT_COUNT, UNIT_IDS, UnitId } from '../config/balance';
import { neighbors4 } from '../world/map';
import { NameGen } from './names';
import { Army, Building, Faction, GameState, Settlement, Wave, allied, atWar, avoided, log, markDirty, newId, setOwner } from './state';
import { addWarScore, canDeclareWar, declareWar, warsOf } from './diplomacy';
import { armySize, captureSettlement, createArmy, findPath, garrisonOfSettlement, orderMove, removeArmy } from './armies';
import { hasNavy, isSeaCoast } from './naval';
import { isActive } from './economy';

const N4 = new Int32Array(4);

export function troops(f: Faction): number {
  return f.troops ?? 0;
}

// ---------------------------------------------------------------------------
// Troepen: plafond en groei (elke seconde)
// ---------------------------------------------------------------------------

export function troopCap(s: GameState, f: Faction): number {
  let cap = TERR.capBase + f.landTiles * TERR.capPerTile;
  for (const st of s.settlements) if (st.owner === f.id) cap += TERR.capPerTier[st.tier] ?? 0;
  return Math.round(cap);
}

export function tickTroops(s: GameState): void {
  for (const f of s.factions) {
    if (!f.id || !f.alive) continue;
    const cap = (f.troopCap = troopCap(s, f));
    let t = f.troops ?? TERR.startTroops;
    // Soldaten in legers tellen mee voor het plafond: een groot leger remt de groei.
    const used = Math.min(cap * 0.9, armyTroops(s, f.id));
    f.armyTroops = used;
    let g = 0;
    if (t + used < cap) {
      const room = 1 - (t + used) / cap;
      g = TERR.growthBase + (t * TERR.growthRate + f.landTiles * TERR.growthPerTile) * room;
      g = Math.min(g, cap - t);
    } else g = -Math.max(0, t + used - cap) * TERR.overCapDecay;
    // Vazal: deel van de groei naar de leenheer.
    if (g > 0 && f.overlord) {
      const lord = s.factions[f.overlord];
      if (lord?.alive) {
        const share = g * TERR.vassalShare;
        g -= share;
        lord.troops = (lord.troops ?? 0) + share;
      }
    }
    t += g;
    f.troops = Math.max(0, t);
    f.troopGrowth = g;
  }
}

// ---------------------------------------------------------------------------
// Golven
// ---------------------------------------------------------------------------

/** Mag een golf van fid deze tegel innemen, en wat kost het? (Infinity = nee) */
export function tileCost(s: GameState, fid: number, i: number): number {
  const m = s.map;
  const o = m.owner[i];
  if (o === fid) return Infinity;
  const base = m.expandCost(i);
  if (!isFinite(base)) return Infinity;
  if (o === 0) {
    let c = base * TERR.neutralCost;
    const sid = m.settlement[i];
    if (sid) {
      const st = s.settlements[sid - 1];
      const g = garrisonOfSettlement(s, st);
      c += 10 + (g ? armySize(g) : 0) * TERR.hamletPerDefender;
    }
    return c;
  }
  if (!atWar(s, fid, o) || allied(s, fid, o)) return Infinity;
  const e = s.factions[o];
  const dens = troops(e) / Math.max(1, e.landTiles);
  let c = base * TERR.enemyMult * (TERRAIN[m.terrain[i]]?.defense ?? 1) + dens * TERR.densityMult;
  if (s.fortZone[i] === o) c *= TERR.fortMult;
  if (armyZone(s)[i] === o) c *= TERR.armyMult;
  const sid = m.settlement[i];
  if (sid) {
    const st = s.settlements[sid - 1];
    c += (st.tier + 1) * TERR.settlementCost * (e.capitalId === st.id ? 1.5 : 1) * (1 + st.walls * 0.5);
  }
  return c;
}

function frontierOk(s: GameState, fid: number, i: number): boolean {
  if (!isFinite(tileCost(s, fid, i))) return false;
  const n = neighbors4(s.map, i, N4);
  for (let k = 0; k < n; k++) if (s.map.owner[N4[k]] === fid) return true;
  return false;
}

export function canLaunch(s: GameState, fid: number, amount: number): { ok: boolean; reason: string } {
  const f = s.factions[fid];
  if ((f.waves?.length ?? 0) >= TERR.maxWaves) return { ok: false, reason: tr(`Al ${TERR.maxWaves} aanvallen bezig`, `Already ${TERR.maxWaves} attacks running`) };
  if (amount < 5 || troops(f) < amount) return { ok: false, reason: tr('Te weinig troepen', 'Not enough troops') };
  return { ok: true, reason: '' };
}

/**
 * Stuur `amount` troepen als golf richting (tx, ty). Geeft de golf terug, of null
 * als er geen grens in die richting is (dan kost het niets).
 */
export function launchWave(s: GameState, fid: number, amount: number, tx: number, ty: number, from?: number): Wave | null {
  if (!canLaunch(s, fid, amount).ok) return null;
  const m = s.map;
  const f = s.factions[fid];
  // Oorsprong: eigen grenstegel die het dichtst bij het doel ligt (alleen tegels die de golf mag nemen).
  let ox = -1;
  let oy = -1;
  let best = Infinity;
  const cand: number[] = [];
  const scan = (i: number) => {
    const n = neighbors4(m, i, N4);
    let border = false;
    for (let k = 0; k < n; k++) {
      const j = N4[k];
      if (m.owner[j] !== fid && isFinite(tileCost(s, fid, j))) {
        border = true;
        cand.push(j);
      }
    }
    if (!border) return;
    const x = i % m.w;
    const y = (i - x) / m.w;
    const d = (x - tx) ** 2 + (y - ty) ** 2;
    if (d < best) {
      best = d;
      ox = x;
      oy = y;
    }
  };
  if (from !== undefined) scan(from);
  else for (let i = 0; i < m.size; i++) if (m.owner[i] === fid) scan(i);
  if (ox < 0) return null;
  // Alleen grenstegels in de buurt van de oorsprong: zo blijft de golf gericht en goedkoop.
  const frontier: number[] = [];
  const inFrontier = new Set<number>();
  for (const j of cand) {
    if (inFrontier.has(j)) continue;
    const x = j % m.w;
    const y = (j - x) / m.w;
    if ((x - ox) ** 2 + (y - oy) ** 2 > 30 * 30) continue;
    inFrontier.add(j);
    frontier.push(j);
  }
  const dx = tx - ox;
  const dy = ty - oy;
  const len = Math.hypot(dx, dy) || 1;
  f.troops = troops(f) - amount;
  const w: Wave = { id: newId(s), troops: amount, sent: amount, tx, ty, ox: ox - (dx / len) * 4, oy: oy - (dy / len) * 4, carry: 0, frontier, inFrontier, wide: len < 3 };
  (f.waves ??= []).push(w);
  return w;
}

export function cancelWave(s: GameState, fid: number, id: number): void {
  const f = s.factions[fid];
  const k = f.waves?.findIndex((w) => w.id === id) ?? -1;
  if (k < 0) return;
  f.troops = troops(f) + f.waves![k].troops;
  f.waves!.splice(k, 1);
}

/** Elke tick: golven rukken op. */
export function tickWaves(s: GameState): void {
  const m = s.map;
  for (const f of s.factions) {
    if (!f.waves?.length) continue;
    if (!f.alive) {
      f.waves = [];
      continue;
    }
    for (let wi = f.waves.length - 1; wi >= 0; wi--) {
      const w: Wave = f.waves[wi];
      const speed = Math.min(TERR.speedMax, TERR.speedBase + Math.sqrt(w.troops) * TERR.speedPerSqrtTroop);
      w.carry += speed / TICK_RATE;
      let guard = 0;
      let done = false;
      while (w.carry > 0 && guard++ < 30) {
        const dirx = w.tx - w.ox;
        const diry = w.ty - w.oy;
        const dl = Math.hypot(dirx, diry) || 1;
        const ux = dirx / dl;
        const uy = diry / dl;
        let bestI = -1;
        let bestScore = Infinity;
        let bestCost = 0;
        for (let k = w.frontier.length - 1; k >= 0; k--) {
          const i = w.frontier[k];
          if (!frontierOk(s, f.id, i)) {
            w.inFrontier.delete(i);
            w.frontier[k] = w.frontier[w.frontier.length - 1];
            w.frontier.pop();
            continue;
          }
          const x = (i % m.w) + 0.5;
          const y = Math.floor(i / m.w) + 0.5;
          const vx = x - w.ox;
          const vy = y - w.oy;
          const vl = Math.hypot(vx, vy) || 1;
          const along = vx * ux + vy * uy;
          if (!w.wide && along / vl < 0.6) continue;
          const perp = Math.abs(vx * uy - vy * ux);
          const cost = tileCost(s, f.id, i);
          // Breed: rond het doel uitbreiden, niet terug bij de oorsprong.
          const score = (w.wide ? Math.hypot(x - w.tx - 0.5, y - w.ty - 0.5) : along + perp * 1.3) + cost * 0.15;
          if (score < bestScore) {
            bestScore = score;
            bestI = i;
            bestCost = cost;
          }
        }
        if (bestI < 0) {
          // Niets meer in de richting van de klik: de golf stopt (troepen terug) in plaats van alle kanten op te waaieren.
          done = true;
          break;
        }
        if (bestCost > w.troops) {
          done = true;
          break;
        }
        w.carry -= Math.max(1, bestCost / 4);
        w.troops -= bestCost;
        takeTile(s, f, bestI);
        w.inFrontier.delete(bestI);
        // Index opnieuw zoeken: het wegfilteren hierboven kan elementen verschoven hebben.
        const at = w.frontier.lastIndexOf(bestI);
        if (at >= 0) {
          w.frontier[at] = w.frontier[w.frontier.length - 1];
          w.frontier.pop();
        }
        const n = neighbors4(m, bestI, N4);
        for (let q = 0; q < n; q++) {
          const j = N4[q];
          if (!w.inFrontier.has(j) && m.owner[j] !== f.id && isFinite(tileCost(s, f.id, j))) {
            w.inFrontier.add(j);
            w.frontier.push(j);
          }
        }
        if ((bestI % m.w - w.tx) ** 2 + (Math.floor(bestI / m.w) - w.ty) ** 2 < 4) w.wide = true;
      }
      if (done || w.troops < 1) {
        // Wat overblijft komt terug.
        f.troops = troops(f) + Math.max(0, w.troops);
        f.waves.splice(wi, 1);
      }
    }
  }
}

/** Tegel innemen door een golf (met nederzetting, verdedigersverlies en oorlogsscore). */
function takeTile(s: GameState, f: Faction, i: number): void {
  const m = s.map;
  const prev = m.owner[i];
  if (prev) {
    const e = s.factions[prev];
    const dens = troops(e) / Math.max(1, e.landTiles);
    e.troops = Math.max(0, troops(e) - dens * TERR.densityMult * TERR.defenderLoss);
    addWarScore(s, f.id, prev, DIPLOMACY.scorePerTile);
  }
  const sid = m.settlement[i];
  if (sid) {
    const st = s.settlements[sid - 1];
    captureSettlement(s, st, f.id);
    return;
  }
  setOwner(s, i, f.id, 60);
  const bid = m.building[i];
  if (bid) {
    const b = s.buildings.get(bid - 1);
    if (b && b.owner !== f.id) {
      b.owner = f.id;
      if (b.type === 'castle' || b.type === 'tower') s.influenceDirty = true;
    }
  }
}

// ---------------------------------------------------------------------------
// Landingen over zee
// ---------------------------------------------------------------------------

let reachStamp = new Uint32Array(0);
let reachGen = 0;
let reachQ = new Int32Array(0);

/** Ligt (tx, ty) over land bereikbaar vanaf eigen land? (begrensde zoektocht; te groot = ja) */
export function reachableByLand(s: GameState, fid: number, tx: number, ty: number, limit = 25000): boolean {
  const m = s.map;
  if (reachStamp.length !== m.size) {
    reachStamp = new Uint32Array(m.size);
    reachQ = new Int32Array(m.size);
  }
  const g = ++reachGen;
  const start = m.idx(tx, ty);
  if (m.owner[start] === fid) return true;
  reachStamp[start] = g;
  let h = 0;
  let t = 0;
  reachQ[t++] = start;
  while (h < t && t < limit) {
    const c = reachQ[h++];
    const n = neighbors4(m, c, N4);
    for (let k = 0; k < n; k++) {
      const j = N4[k];
      if (reachStamp[j] === g) continue;
      reachStamp[j] = g;
      if (m.owner[j] === fid) return true;
      if (!isFinite(m.expandCost(j))) continue;
      reachQ[t++] = j;
    }
  }
  return t >= limit;
}

export function canLand(s: GameState, fid: number): boolean {
  return hasNavy(s, fid);
}

/** Landingsleger uit de dichtstbijzijnde haven naar (tx, ty). */
export function launchLanding(s: GameState, fid: number, amount: number, tx: number, ty: number): Army | null {
  const f = s.factions[fid];
  if (!canLand(s, fid) || troops(f) < amount || amount < 10) return null;
  let hb: Building | null = null;
  let bd = Infinity;
  for (const b of s.buildings.values())
    if (b.owner === fid && b.type === 'harbour' && isActive(b)) {
      const d = (b.x - tx) ** 2 + (b.y - ty) ** 2;
      if (d < bd) {
        bd = d;
        hb = b;
      }
    }
  if (!hb) return null;
  const path = findPath(s, fid, hb.x, hb.y, tx, ty, 40000, false, true);
  if (!path || !path.length || !path.some((i) => s.map.terrain[i] === T.Water)) return null;
  const comp = new Array(UNIT_COUNT).fill(0);
  comp[U.militia] = amount;
  f.troops = troops(f) - amount;
  const a = createArmy(s, fid, hb.x, hb.y, comp);
  a.landing = true;
  a.stance = 'attack';
  a.name = tr('Landingsleger', 'Landing force');
  orderMove(s, a, tx, ty);
  return a;
}

/** Elke seconde: aangekomen landingslegers worden golven. */
export function tickLandings(s: GameState): void {
  const m = s.map;
  for (const a of [...s.armies.values()]) {
    if (!a.landing) continue;
    const f = s.factions[a.owner];
    const n = armySize(a);
    a.supply = 1;
    if (!f?.alive || n < 2) {
      removeArmy(s, a);
      continue;
    }
    const i = m.idx(a.x, a.y);
    const onLand = m.terrain[i] !== T.Water;
    const moving = a.pathIdx < a.path.length;
    // Op land en (bijna) aan het doel, of de weg loopt vast aan vijandelijk land: aan wal.
    if (onLand && (!moving || (m.owner[a.path[a.pathIdx]] !== a.owner && m.owner[a.path[a.pathIdx]] !== 0))) {
      const target = a.target ?? { x: a.x, y: a.y };
      if (m.owner[i] !== a.owner) {
        const c = tileCost(s, a.owner, i);
        if (isFinite(c) && c < n) takeTile(s, f, i);
      }
      removeArmy(s, a);
      if (m.owner[i] === a.owner) {
        f.troops = troops(f) + n;
        const w = launchWave(s, a.owner, Math.min(n, troops(f)), target.x, target.y, i);
        if (!w) f.troops = troops(f);
      } else f.troops = troops(f) + n * 0.5;
      continue;
    }
    if (!moving && !onLand) {
      // Vast op zee: terug naar huis.
      removeArmy(s, a);
      f.troops = troops(f) + n * 0.6;
    }
  }
}

// ---------------------------------------------------------------------------
// Bouwen met troepen: stad, fort, haven
// ---------------------------------------------------------------------------

export type SimpleBuild = 'city' | 'fort' | 'harbour';

export function cityCost(s: GameState, fid: number): number {
  const n = s.settlements.filter((st) => st.owner === fid).length;
  return Math.round(TERR.cityCost * Math.pow(TERR.cityCostGrowth, Math.max(0, n - 1)));
}

export function simpleCost(s: GameState, fid: number, kind: SimpleBuild): number {
  return kind === 'city' ? cityCost(s, fid) : kind === 'fort' ? TERR.fortCost : TERR.harbourCost;
}

export function canSimpleBuild(s: GameState, fid: number, kind: SimpleBuild, x: number, y: number): { ok: boolean; reason: string } {
  const m = s.map;
  if (!m.inBounds(x, y)) return { ok: false, reason: tr('Buiten de kaart', 'Off the map') };
  const i = m.idx(x, y);
  if (m.owner[i] !== fid) return { ok: false, reason: tr('Niet in je eigen land', 'Not in your land') };
  const t = m.terrain[i];
  if (t === T.Water || t === T.River || t === T.Mountain) return { ok: false, reason: tr('Hier kun je niet bouwen', 'You cannot build here') };
  if (m.settlement[i] || m.building[i]) return { ok: false, reason: tr('Hier staat al iets', 'Something is already here') };
  if (troops(s.factions[fid]) < simpleCost(s, fid, kind)) return { ok: false, reason: tr('Te weinig troepen', 'Not enough troops') };
  if (kind === 'city') {
    for (const st of s.settlements) if (Math.hypot(st.x - x, st.y - y) < TERR.cityMinDist) return { ok: false, reason: tr(`Te dicht bij ${st.name}`, `Too close to ${st.name}`) };
  }
  if (kind === 'fort') {
    for (const b of s.buildings.values()) if (b.type === 'castle' && b.owner === fid && Math.hypot(b.x - x, b.y - y) < 8) return { ok: false, reason: tr('Te dicht bij een ander fort', 'Too close to another fort') };
  }
  if (kind === 'harbour' && !isSeaCoast(s, x, y)) return { ok: false, reason: tr('Moet aan het water liggen', 'Must be on the water') };
  return { ok: true, reason: '' };
}

let names: NameGen | null = null;

export function simpleBuild(s: GameState, fid: number, kind: SimpleBuild, x: number, y: number): boolean {
  if (!canSimpleBuild(s, fid, kind, x, y).ok) return false;
  const f = s.factions[fid];
  f.troops = troops(f) - simpleCost(s, fid, kind);
  const m = s.map;
  const i = m.idx(x, y);
  if (kind === 'city') {
    names ??= new NameGen(s.rng);
    let name = names.next();
    for (let k = 0; k < 20 && s.settlements.some((st) => st.name === name); k++) name = names.next();
    const st: Settlement = {
      id: s.settlements.length,
      name,
      x,
      y,
      owner: fid,
      tier: 1,
      pop: 60,
      walls: 0,
      wallHp: 0,
      queue: [],
      garrisonId: -1,
      capturedTicks: 0,
      levied: 0,
      levyCooldown: 0,
      landYield: { food: 0, wood: 0, stone: 0, iron: 0, gold: 0 },
      landWorked: 0,
      landTiles: 0,
    };
    s.settlements.push(st);
    m.settlement[i] = st.id + 1;
    s.influenceDirty = true;
    markDirty(s, i);
    if (f.isPlayer) log(s, fid, tr(`Nieuwe stad: ${name}`, `New town: ${name}`), x, y);
    return true;
  }
  const b: Building = {
    id: newId(s),
    type: kind === 'fort' ? 'castle' : 'harbour',
    x,
    y,
    owner: fid,
    level: 1,
    buildLeft: 0,
    buildTotal: 1,
    upgrading: false,
    hp: 1000,
    penalty: 0,
    wallHp: kind === 'fort' ? 1000 : 0,
    garrisonId: -1,
  };
  s.buildings.set(b.id, b);
  m.building[i] = b.id + 1;
  s.influenceDirty = true;
  markDirty(s, i);
  return true;
}

// ---------------------------------------------------------------------------
// AI
// ---------------------------------------------------------------------------

/** Grenscontact en een grenstegel per buur, eens per seconde berekend. */
interface BorderInfo {
  tick: number;
  neutral: number[][];
  enemy: Map<number, number>[];
}
let border: BorderInfo | null = null;
let borderState: GameState | null = null;

function borderInfo(s: GameState): BorderInfo {
  const sec = Math.floor(s.tick / TICK_RATE);
  if (border && borderState === s && border.tick === sec) return border;
  const m = s.map;
  const n = s.factions.length;
  const neutral: number[][] = Array.from({ length: n }, () => []);
  const enemy: Map<number, number>[] = Array.from({ length: n }, () => new Map());
  const W = m.w;
  const look = (o: number, i: number, j: number) => {
    const p = m.owner[j];
    if (p === o) return;
    if (p === 0) {
      if (neutral[o].length < 400 && (i * 7) % 5 === 0 && isFinite(m.expandCost(j))) neutral[o].push(j);
    } else if (!enemy[o].has(p)) enemy[o].set(p, j);
  };
  for (let y = 0; y < m.h; y++) {
    const row = y * W;
    for (let x = 0; x < W; x++) {
      const i = row + x;
      const o = m.owner[i];
      if (!o) continue;
      if (x + 1 < W && m.owner[i + 1] !== o) look(o, i, i + 1);
      if (x > 0 && m.owner[i - 1] !== o) look(o, i, i - 1);
      if (y + 1 < m.h && m.owner[i + W] !== o) look(o, i, i + W);
      if (y > 0 && m.owner[i - W] !== o) look(o, i, i - W);
    }
  }
  border = { tick: sec, neutral, enemy };
  borderState = s;
  return border;
}

/** AI-beurt in de spelstijl Territoriaal. */
export function aiSimple(s: GameState, f: Faction): void {
  const t = troops(f);
  const cap = f.troopCap ?? troopCap(s, f);
  const waves = f.waves?.length ?? 0;
  const ai = f.ai!;
  const bi = borderInfo(s);
  const wars = warsOf(s, f.id);
  const aggr = ai.aggression;

  // Bouwen: stad als er veel land per nederzetting is.
  const myCities = s.settlements.filter((st) => st.owner === f.id);
  if (t > cityCost(s, f.id) * 1.6 && f.landTiles / Math.max(1, myCities.length) > 700 && s.rng.chance(0.5)) {
    for (let k = 0; k < 60; k++) {
      const i = s.rng.int(0, s.map.size - 1);
      if (s.map.owner[i] !== f.id) continue;
      if (simpleBuild(s, f.id, 'city', i % s.map.w, Math.floor(i / s.map.w))) break;
    }
  }
  // Fort aan de grens met een vijand.
  if (wars.length && t > TERR.fortCost * 2 && s.rng.chance(0.25)) {
    const forts = [...s.buildings.values()].filter((b) => b.owner === f.id && b.type === 'castle').length;
    if (forts < myCities.length) {
      const j = bi.enemy[f.id].get(wars[0]);
      if (j !== undefined) {
        const x = j % s.map.w;
        const y = Math.floor(j / s.map.w);
        for (let k = 0; k < 20; k++) {
          const xx = x + s.rng.int(-4, 4);
          const yy = y + s.rng.int(-4, 4);
          if (simpleBuild(s, f.id, 'fort', xx, yy)) break;
        }
      }
    }
  }
  // Haven: op eilandkaarten zodra er geen neutraal land meer aan de grens ligt.
  const noNeutral = bi.neutral[f.id].length < 3;
  if (!hasNavy(s, f.id) && t > TERR.harbourCost * 1.5 && (noNeutral || s.shape === 'archipel') && s.rng.chance(0.3)) {
    for (let k = 0; k < 200; k++) {
      const i = s.rng.int(0, s.map.size - 1);
      if (s.map.owner[i] !== f.id) continue;
      if (simpleBuild(s, f.id, 'harbour', i % s.map.w, Math.floor(i / s.map.w))) break;
    }
  }
  const spent = aiSimpleArmies(s, f, t, cap, wars, bi);
  if (spent) return;
  if (waves >= 2) return;

  // 1. Oorlog: golf naar de zwakste vijand met grenscontact.
  let bestFoe = 0;
  let bestRatio = 0;
  for (const e of wars) {
    if (!bi.enemy[f.id].has(e)) continue;
    const ef = s.factions[e];
    const dens = troops(ef) / Math.max(1, ef.landTiles);
    const ratio = t / Math.max(1, troops(ef)) / (1 + dens * 0.3);
    if (ratio > bestRatio) {
      bestRatio = ratio;
      bestFoe = e;
    }
  }
  if (bestFoe && t > cap * (0.55 - aggr * 0.1)) {
    // Richting: de dichtstbijzijnde vijandelijke nederzetting bij de grens.
    const j = bi.enemy[f.id].get(bestFoe)!;
    const jx = j % s.map.w;
    const jy = Math.floor(j / s.map.w);
    let tx = jx;
    let ty = jy;
    let bd = Infinity;
    for (const st of s.settlements)
      if (st.owner === bestFoe) {
        const d = (st.x - jx) ** 2 + (st.y - jy) ** 2;
        if (d < bd) {
          bd = d;
          tx = st.x;
          ty = st.y;
        }
      }
    if (launchWave(s, f.id, t * (0.5 + 0.2 * aggr), tx, ty)) return;
  }
  // 2. Neutraal land.
  const nb = bi.neutral[f.id];
  if (nb.length && t > cap * 0.25) {
    const j = nb[s.rng.int(0, nb.length - 1)];
    const jx = j % s.map.w;
    const jy = Math.floor(j / s.map.w);
    const cap0 = s.settlements[f.capitalId];
    const ox = cap0 ? cap0.x : jx;
    const oy = cap0 ? cap0.y : jy;
    const d = Math.hypot(jx - ox, jy - oy) || 1;
    const tx = Math.round(jx + ((jx - ox) / d) * 15);
    const ty = Math.round(jy + ((jy - oy) / d) * 15);
    if (launchWave(s, f.id, t * 0.4, Math.max(0, Math.min(s.map.w - 1, tx)), Math.max(0, Math.min(s.map.h - 1, ty)))) return;
  }
  // 3. Oorlog verklaren aan een zwakkere buur als er geen neutraal land meer is.
  // Wie vol zit, verspilt groei: dan ook een even sterke buur aanvallen.
  const full = t > cap * 0.85;
  if ((noNeutral || full) && (!wars.length || (full && wars.length < 2)) && t > cap * 0.7 && s.rng.chance(0.15 * aggr + (full ? 0.15 : 0.05))) {
    let pick = 0;
    let weakest = Infinity;
    for (const [e] of bi.enemy[f.id]) {
      const ef = s.factions[e];
      if (!ef.alive || ef.overlord === f.id || f.overlord) continue;
      if (troops(ef) < weakest && canDeclareWar(s, f.id, e).ok) {
        weakest = troops(ef);
        pick = e;
      }
    }
    if (pick && weakest < t * (full ? 1.2 : 0.8)) declareWar(s, f.id, pick);
  }
  // 4. Over zee: geen grens meer met neutraal land of vijand, wel een haven.
  if (noNeutral && hasNavy(s, f.id) && t > cap * 0.6 && s.rng.chance(0.3) && ![...s.armies.values()].some((a) => a.owner === f.id && a.landing)) {
    // Doel: dichtstbijzijnde neutrale grond of vijandelijke nederzetting die niet over land bereikbaar is.
    const cap0 = s.settlements[f.capitalId];
    if (!cap0) return;
    const cands: { x: number; y: number; d: number }[] = [];
    for (const st of s.settlements) {
      if (st.owner === f.id || (st.owner && !atWar(s, f.id, st.owner))) continue;
      cands.push({ x: st.x, y: st.y, d: (st.x - cap0.x) ** 2 + (st.y - cap0.y) ** 2 });
    }
    for (let k = 0; k < 300; k++) {
      const i = s.rng.int(0, s.map.size - 1);
      if (s.map.owner[i] || !isFinite(s.map.expandCost(i))) continue;
      const x = i % s.map.w;
      const y = (i - x) / s.map.w;
      cands.push({ x, y, d: (x - cap0.x) ** 2 + (y - cap0.y) ** 2 });
    }
    cands.sort((a, b) => a.d - b.d);
    let tries = 0;
    for (const c of cands) {
      if (tries++ > 2) break;
      if (reachableByLand(s, f.id, c.x, c.y)) continue;
      if (launchLanding(s, f.id, t * 0.5, c.x, c.y)) break;
    }
  }
}

/** Kracht voor de diplomatie: troepen tellen. */
export function simplePower(s: GameState, fid: number): number {
  return troops(s.factions[fid]) * 0.5;
}


// ---------------------------------------------------------------------------
// Legers in Territoriaal: rekruteren met troepen
// ---------------------------------------------------------------------------

/** Eenheden die je in Territoriaal kunt rekruteren. */
export const SIMPLE_UNITS: UnitId[] = ['militia', 'spear', 'sword', 'archer', 'crossbow', 'knight', 'ram'];

export function unitTroops(unit: UnitId): number {
  return TERR.unitTroops[unit] ?? 1;
}

export function recruitCount(unit: UnitId): number {
  return COMPANY_SIZE[unit] * TERR.recruitBatch;
}

export function recruitCost(unit: UnitId): number {
  return Math.round(recruitCount(unit) * unitTroops(unit));
}

/** Waarde van een leger in troepen. */
export function armyValue(a: Army): number {
  let v = 0;
  for (let u = 0; u < UNIT_COUNT; u++) v += a.comp[u] * (TERR.unitTroops[UNIT_IDS[u]] ?? 1);
  return v;
}

function armyTroops(s: GameState, fid: number): number {
  let v = 0;
  for (const a of s.armies.values()) if (a.owner === fid && a.garrisonOf < 0 && !a.landing) v += armyValue(a);
  return v;
}

export function canSimpleRecruit(s: GameState, st: Settlement, unit: UnitId): { ok: boolean; reason: string } {
  if (!SIMPLE_UNITS.includes(unit)) return { ok: false, reason: tr('Niet beschikbaar', 'Not available') };
  if ((unit === 'ram' || unit === 'trebuchet') && st.tier < 1) return { ok: false, reason: tr('Alleen in een dorp of stad', 'Villages and towns only') };
  if (troops(s.factions[st.owner]) < recruitCost(unit)) return { ok: false, reason: tr('Te weinig troepen', 'Not enough troops') };
  return { ok: true, reason: '' };
}

/** Meteen een compagnie bij de nederzetting (bij een stilstaand leger daar, anders een nieuw). */
export function simpleRecruit(s: GameState, st: Settlement, unit: UnitId): Army | null {
  if (!st.owner || !canSimpleRecruit(s, st, unit).ok) return null;
  const f = s.factions[st.owner];
  f.troops = troops(f) - recruitCost(unit);
  let target: Army | null = null;
  for (const a of s.armies.values())
    if (a.owner === st.owner && a.garrisonOf < 0 && !a.landing && Math.abs(a.x - st.x) <= 1 && Math.abs(a.y - st.y) <= 1 && a.pathIdx >= a.path.length && a.routTicks <= 0 && !a.inCombat) {
      target = a;
      break;
    }
  if (!target) {
    const comp = new Array(UNIT_COUNT).fill(0);
    target = createArmy(s, st.owner, st.x, st.y, comp);
    target.stance = 'attack';
  }
  target.comp[U[unit]] += recruitCount(unit);
  return target;
}

export function canDisbandToPool(s: GameState, a: Army): boolean {
  return a.garrisonOf < 0 && !a.inCombat && s.map.owner[s.map.idx(a.x, a.y)] === a.owner;
}

/** Leger ontbinden: een deel van de soldaten gaat terug naar de pool. */
export function disbandToPool(s: GameState, a: Army): boolean {
  if (!canDisbandToPool(s, a)) return false;
  const f = s.factions[a.owner];
  f.troops = troops(f) + armyValue(a) * TERR.disbandRefund;
  removeArmy(s, a);
  return true;
}

// Tegels rond veldlegers (eigenaar per tegel), elke seconde opnieuw.
let zone = new Uint8Array(0);
let zoneState: GameState | null = null;
let zoneTick = -1;

export function armyZone(s: GameState): Uint8Array {
  const m = s.map;
  const sec = Math.floor(s.tick / TICK_RATE);
  if (zoneState === s && zoneTick === sec && zone.length === m.size) return zone;
  zoneState = s;
  zoneTick = sec;
  if (zone.length !== m.size) zone = new Uint8Array(m.size);
  else zone.fill(0);
  const R = TERR.armyRadius;
  for (const a of s.armies.values()) {
    if (!a.owner || a.garrisonOf >= 0 || a.landing || a.routTicks > 0 || armySize(a) < TERR.armyMin) continue;
    for (let dy = -R; dy <= R; dy++)
      for (let dx = -R; dx <= R; dx++) {
        if (dx * dx + dy * dy > R * R) continue;
        const x = a.x + dx;
        const y = a.y + dy;
        if (!m.inBounds(x, y)) continue;
        const i = y * m.w + x;
        if (m.owner[i] === a.owner) zone[i] = a.owner;
      }
  }
  return zone;
}

/** AI: veldlegers rekruteren en inzetten. */
function aiSimpleArmies(s: GameState, f: Faction, t: number, cap: number, wars: number[], bi: ReturnType<typeof borderInfo>): number {
  const m = s.map;
  const mine = [...s.armies.values()].filter((a) => a.owner === f.id && a.garrisonOf < 0 && !a.landing);
  const cities = s.settlements.filter((st) => st.owner === f.id);
  let spent = 0;
  if (wars.length && t > cap * 0.35 && mine.length < Math.min(4, 1 + Math.floor(cities.length / 3)) && s.rng.chance(0.35)) {
    const j = bi.enemy[f.id].get(wars[0]);
    if (j !== undefined) {
      const jx = j % m.w;
      const jy = Math.floor(j / m.w);
      let best: Settlement | null = null;
      let bd = Infinity;
      for (const st of cities) {
        const d = (st.x - jx) ** 2 + (st.y - jy) ** 2;
        if (d < bd) {
          bd = d;
          best = st;
        }
      }
      if (best) {
        const budget = t * (0.25 + 0.1 * (f.ai?.aggression ?? 0.5));
        const mix: [UnitId, number][] = [['spear', 0.3], ['sword', 0.2], ['archer', 0.25], ['knight', 0.15], ['militia', 0.1]];
        const comp = new Array(UNIT_COUNT).fill(0);
        for (const [u, share] of mix) comp[U[u]] = Math.floor((budget * share) / unitTroops(u));
        if (best.tier >= 1 && budget > 600) comp[U.ram] = 1;
        let cost = 0;
        for (let u = 0; u < UNIT_COUNT; u++) cost += comp[u] * (TERR.unitTroops[UNIT_IDS[u]] ?? 1);
        if (cost > 0 && cost <= troops(f)) {
          f.troops = troops(f) - cost;
          spent = cost;
          const a = createArmy(s, f.id, best.x, best.y, comp);
          a.stance = 'attack';
          mine.push(a);
        }
      }
    }
  }
  for (const a of mine) {
    if (a.inCombat || a.routTicks > 0) continue;
    if (!wars.length) {
      // Vrede: terug in de pool als het leger in eigen land staat en stilstaat.
      if (a.pathIdx >= a.path.length && s.rng.chance(0.05)) disbandToPool(s, a);
      continue;
    }
    if (a.pathIdx < a.path.length && s.rng.chance(0.8)) continue;
    // Doel: vijandelijk leger in de buurt, anders de dichtstbijzijnde vijandelijke nederzetting.
    let tx = -1;
    let ty = -1;
    let bd = 30 * 30;
    let follow = -1;
    for (const e of s.armies.values()) {
      if (e.garrisonOf >= 0 || !wars.includes(e.owner) || e.landing) continue;
      const d = (e.x - a.x) ** 2 + (e.y - a.y) ** 2;
      if (d < bd && armySize(e) < armySize(a) * 1.3 && !avoided(s, a, e.x, e.y)) {
        bd = d;
        tx = e.x;
        ty = e.y;
        follow = e.id;
      }
    }
    if (tx < 0) {
      bd = Infinity;
      for (const st of s.settlements) {
        if (!wars.includes(st.owner) || avoided(s, a, st.x, st.y)) continue;
        const d = (st.x - a.x) ** 2 + (st.y - a.y) ** 2;
        if (d < bd) {
          bd = d;
          tx = st.x;
          ty = st.y;
        }
      }
    }
    if (tx < 0) continue;
    a.stance = 'attack';
    orderMove(s, a, tx, ty);
    a.followId = follow;
  }
  return spent;
}
