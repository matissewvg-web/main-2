/**
 * Legers: rekruteren, bewegen, bevoorrading, gevechten, frontdruk, belegering
 * en het innemen van nederzettingen en burchten.
 */
import { ordinal, tr } from '../i18n';
import {
  FAST,
  NAVAL,
  ARMY,
  BATTLE,
  DIPLOMACY,
  REINFORCE,
  GRANARY,
  BUILDINGS,
  CAPTURE_SETTLEMENT_LAND,
  CAPTURE_SETTLEMENT_RANGE,
  CASTLE,
  COMBAT,
  COMPANY_SIZE,
  FRONT,
  MIN_POP_AFTER_RECRUIT,
  PRODUCTION,
  RES_KEYS,
  SETTLEMENT_TIERS,
  SIEGE,
  SUPPLY,
  T,
  TERRAIN,
  TERRITORY,
  TERR,
  TICK_RATE,
  TOWER,
  U,
  UNITS,
  UNIT_COUNT,
  UNIT_IDS,
  UnitId,
  WALLS,
  MERCENARY,
  COMBAT_X,
} from '../config/balance';
import { isSupplied } from './encircle';
import { MinHeap } from '../core/heap';
import { armyAtSea, hasNavy } from './naval';
import { F, GameMap } from '../world/map';
import { canAfford, pay, removeBuilding, settlementHas } from './buildings';
import { Side, moraleAfterLoss, applyLosses, casualties, strength } from './combat';
import { isActive } from './economy';
import { isFast, isSimple, Army, Building, Comp, GameState, Settlement, allied, armyPos, atWar, compTotal, emptyComp, log, markDirty, newId, setOwner, wallDef } from './state';
import { addWarScore } from './diplomacy';
import { claimAround } from './territory';

// ---------------------------------------------------------------------------
// Aanmaken en beheren
// ---------------------------------------------------------------------------

export function createArmy(s: GameState, owner: number, x: number, y: number, comp: Comp): Army {
  const a: Army = {
    id: newId(s),
    owner,
    x,
    y,
    nx: x,
    ny: y,
    progress: 0,
    comp: comp.slice(),
    morale: 1,
    supply: 1,
    stance: 'hold',
    target: null,
    path: [],
    pathIdx: 0,
    targetSettlement: -1,
    garrisonOf: -1,
    garrisonKind: null,
    routTicks: 0,
    combatTicks: 0,
    inCombat: false,
    visible: owner === s.playerId || isSimple(s),
    repathAt: 0,
    name: '',
    joinId: -1,
    followId: -1,
    waypoints: [],
    frontId: -1,
    spottedTick: -1e9,
    autoConvoy: !!s.factions[owner]?.ai,
  };
  s.armies.set(a.id, a);
  return a;
}

/** Naam van een veldleger (wordt bij het eerste gebruik toegekend). */
export function armyName(s: GameState, a: Army): string {
  if (a.garrisonOf >= 0) return tr('Garnizoen', 'Garrison');
  if (!a.name) {
    const f = s.factions[a.owner];
    if (!f || !a.owner) return tr('Leger', 'Army');
    f.armyCount++;
    a.name = tr(`${ordinal(f.armyCount)} Leger`, `${ordinal(f.armyCount)} Army`);
  }
  return a.name;
}

export function armySize(a: Army): number {
  return compTotal(a.comp);
}

/** Het type met de meeste soldaten (voor het fiche). */
export function dominantUnit(a: Army): number {
  let best = 0;
  for (let u = 1; u < UNIT_COUNT; u++) if (a.comp[u] > a.comp[best]) best = u;
  return best;
}

/**
 * Snelheid in tegels per seconde (op vlakte-kost 1). Met een kaart en tegel
 * telt ook het terrein per eenheidsklasse mee: ridders zijn snel op heide maar
 * traag in bos, belegeringswapens kruipen door moeras.
 */
export function armySpeed(a: Army, m?: GameMap, tile = -1): number {
  let slow = Infinity;
  for (let u = 0; u < UNIT_COUNT; u++) {
    if (a.comp[u] <= 0.5) continue;
    const ud = UNITS[UNIT_IDS[u]];
    const v = ud.speed * (m && tile >= 0 ? m.classSpeed(tile, ud.cls) : 1);
    if (v < slow) slow = v;
  }
  if (!isFinite(slow)) slow = 1;
  return ARMY.baseSpeed * slow * (a.supply < SUPPLY.lowThreshold ? ARMY.lowSupplySpeedMult : 1);
}

/** Na zoveel ticks wachten voor vijandelijk land dat niet valt, geeft een leger het op. */
const ARMY_BLOCK_TICKS = 30 * TICK_RATE;

function stopArmy(a: Army): void {
  a.path = [];
  a.pathIdx = 0;
  a.nx = a.x;
  a.ny = a.y;
  a.progress = 0;
}

export function removeArmy(s: GameState, a: Army): void {
  s.armies.delete(a.id);
  if (a.garrisonOf >= 0) {
    if (a.garrisonKind === 'settlement') {
      const st = s.settlements[a.garrisonOf];
      if (st && st.garrisonId === a.id) st.garrisonId = -1;
    } else {
      const b = s.buildings.get(a.garrisonOf);
      if (b && b.garrisonId === a.id) b.garrisonId = -1;
    }
  }
}

export function garrisonOfSettlement(s: GameState, st: Settlement): Army | null {
  const g = st.garrisonId >= 0 ? s.armies.get(st.garrisonId) : undefined;
  return g ?? null;
}

/** Garnizoen ophalen of aanmaken. */
export function ensureGarrison(s: GameState, kind: 'settlement' | 'castle', id: number): Army {
  if (kind === 'settlement') {
    const st = s.settlements[id];
    const g = garrisonOfSettlement(s, st);
    if (g) return g;
    const a = createArmy(s, st.owner, st.x, st.y, emptyComp());
    a.garrisonOf = id;
    a.garrisonKind = 'settlement';
    st.garrisonId = a.id;
    return a;
  }
  const b = s.buildings.get(id)!;
  const g = b.garrisonId >= 0 ? s.armies.get(b.garrisonId) : undefined;
  if (g) return g;
  const a = createArmy(s, b.owner, b.x, b.y, emptyComp());
  a.garrisonOf = id;
  a.garrisonKind = 'castle';
  b.garrisonId = a.id;
  return a;
}

/** Zet een veldleger in garnizoen in een nabije eigen nederzetting of burcht. */
export function stationArmy(s: GameState, a: Army): boolean {
  if (a.garrisonOf >= 0) return false;
  const p = armyPos(a);
  for (const st of s.settlements)
    if (st.owner === a.owner && Math.hypot(st.x + 0.5 - p.x, st.y + 0.5 - p.y) <= 2.5) {
      mergeInto(s, a, ensureGarrison(s, 'settlement', st.id));
      return true;
    }
  for (const b of s.buildings.values())
    if (b.type === 'castle' && b.owner === a.owner && isActive(b) && Math.hypot(b.x + 0.5 - p.x, b.y + 0.5 - p.y) <= 2.5) {
      mergeInto(s, a, ensureGarrison(s, 'castle', b.id));
      return true;
    }
  return false;
}

function mergeInto(s: GameState, from: Army, into: Army): void {
  const n1 = armySize(from);
  const n2 = armySize(into);
  for (let u = 0; u < UNIT_COUNT; u++) into.comp[u] += from.comp[u];
  if (n1 + n2 > 0) {
    into.morale = (into.morale * n2 + from.morale * n1) / (n1 + n2);
    into.supply = (into.supply * n2 + from.supply * n1) / (n1 + n2);
  }
  removeArmy(s, from);
}

/** Uitval: haal een deel van het garnizoen naar buiten als veldleger. */
export function sortie(s: GameState, g: Army, frac = 1): Army | null {
  if (g.garrisonOf < 0 || armySize(g) < 1) return null;
  const comp = g.comp.map((c) => Math.floor(c * frac));
  if (compTotal(comp) < 1) return null;
  for (let u = 0; u < UNIT_COUNT; u++) g.comp[u] -= comp[u];
  const a = createArmy(s, g.owner, g.x, g.y, comp);
  a.morale = g.morale;
  if (armySize(g) < 0.5) removeArmy(s, g);
  return a;
}

export function splitArmy(s: GameState, a: Army, frac = 0.5): Army | null {
  if (a.garrisonOf >= 0) return sortie(s, a, frac);
  const comp = a.comp.map((c) => Math.floor(c * frac));
  if (compTotal(comp) < 1 || compTotal(comp) >= armySize(a)) return null;
  for (let u = 0; u < UNIT_COUNT; u++) a.comp[u] -= comp[u];
  const b = createArmy(s, a.owner, a.x, a.y, comp);
  b.morale = a.morale;
  b.supply = a.supply;
  return b;
}

/** Voeg eigen veldlegers binnen bereik samen in het eerste. */
export function mergeArmies(s: GameState, list: Army[]): Army | null {
  const field = list.filter((a) => a.garrisonOf < 0 && s.armies.has(a.id));
  if (field.length < 2) return field[0] ?? null;
  const base = field[0];
  const bp = armyPos(base);
  for (const a of field.slice(1)) {
    const p = armyPos(a);
    if (a.owner === base.owner && Math.hypot(p.x - bp.x, p.y - bp.y) <= ARMY.mergeRange + 2) mergeInto(s, a, base);
  }
  return base;
}

// ---------------------------------------------------------------------------
// Rekruteren
// ---------------------------------------------------------------------------

export function canRecruit(s: GameState, st: Settlement, unit: UnitId): { ok: boolean; reason: string } {
  const def = UNITS[unit];
  const n = COMPANY_SIZE[unit];
  if (!def.requires) return { ok: false, reason: tr('Roep de heerban op bij de nederzetting', 'Raise the levy at the settlement') };
  if (!settlementHas(s, st, def.requires)) return { ok: false, reason: tr(`${BUILDINGS[def.requires].name} nodig binnen de invloed`, `Needs a ${BUILDINGS[def.requires].name.toLowerCase()} within influence`) };
  if (def.requires === 'siegeworks' && st.tier < 2) return { ok: false, reason: tr('Alleen in een stad', 'Towns only') };
  if (st.pop - n < MIN_POP_AFTER_RECRUIT) return { ok: false, reason: tr('Te weinig bevolking', 'Not enough population') };
  if (!canAfford(s.factions[st.owner].res, def.cost, n)) return { ok: false, reason: tr('Niet genoeg grondstoffen', 'Not enough resources') };
  if (st.queue.length >= 8) return { ok: false, reason: tr('Wachtrij vol', 'Queue full') };
  return { ok: true, reason: '' };
}

/** Huurlingen: alleen goud, geen bevolking. Elke huur maakt de volgende duurder. */
export function mercCost(s: GameState, fid: number, unit: UnitId): number {
  const def = UNITS[unit];
  let per = 0;
  for (const [k, v] of Object.entries(def.cost)) per += (v ?? 0) * (MERCENARY.goldValue[k] ?? 1);
  const p = s.factions[fid].exPressure?.merc ?? 0;
  return Math.round(per * COMPANY_SIZE[unit] * MERCENARY.priceMult * (1 + Math.max(0, p)));
}

export function canHire(s: GameState, st: Settlement, unit: UnitId): { ok: boolean; reason: string } {
  const def = UNITS[unit];
  if (!def.requires || def.cls === 'siege') return { ok: false, reason: tr('Geen huurlingen van dit soort', 'No mercenaries of this kind') };
  if (st.tier < 1) return { ok: false, reason: tr('Alleen in een dorp of stad', 'Villages and towns only') };
  if (!settlementHas(s, st, def.requires)) return { ok: false, reason: tr(`${BUILDINGS[def.requires].name} nodig binnen de invloed`, `Needs a ${BUILDINGS[def.requires].name.toLowerCase()} within influence`) };
  if (s.factions[st.owner].res.gold < mercCost(s, st.owner, unit)) return { ok: false, reason: tr('Niet genoeg goud', 'Not enough gold') };
  if (st.queue.length >= 8) return { ok: false, reason: tr('Wachtrij vol', 'Queue full') };
  return { ok: true, reason: '' };
}

export function hire(s: GameState, st: Settlement, unit: UnitId): boolean {
  if (!canHire(s, st, unit).ok) return false;
  const f = s.factions[st.owner];
  f.res.gold -= mercCost(s, st.owner, unit);
  const pr = (f.exPressure ??= {});
  pr.merc = Math.min(3, (pr.merc ?? 0) + MERCENARY.pressurePerHire);
  const n = COMPANY_SIZE[unit];
  const t = Math.round(UNITS[unit].trainTime * TICK_RATE * MERCENARY.timeMult * (isFast(s) ? FAST.trainTimeMult : 1));
  const rally = f.rallyArmy >= 0 ? s.armies.get(f.rallyArmy) : undefined;
  st.queue.push({ unit, count: n, ticksLeft: t, ticksTotal: t, armyId: rally && rally.owner === st.owner && rally.garrisonOf < 0 ? rally.id : -1 });
  return true;
}

export function recruit(s: GameState, st: Settlement, unit: UnitId): boolean {
  if (!canRecruit(s, st, unit).ok) return false;
  const def = UNITS[unit];
  const n = COMPANY_SIZE[unit];
  pay(s.factions[st.owner].res, def.cost, n);
  st.pop -= n;
  const t = Math.round(def.trainTime * TICK_RATE * (isFast(s) ? FAST.trainTimeMult : 1));
  const f = s.factions[st.owner];
  const rally = f.rallyArmy >= 0 ? s.armies.get(f.rallyArmy) : undefined;
  st.queue.push({ unit, count: n, ticksLeft: t, ticksTotal: t, armyId: rally && rally.owner === st.owner && rally.garrisonOf < 0 ? rally.id : -1 });
  return true;
}

export function tickRecruitment(s: GameState): void {
  for (const st of s.settlements) {
    if (!st.owner || !st.queue.length) continue;
    const o = st.queue[0];
    o.ticksLeft -= 1;
    if (o.ticksLeft > 0) continue;
    st.queue.shift();
    // Verzamelleger: de compagnie marcheert ernaartoe.
    const dest = o.armyId >= 0 ? s.armies.get(o.armyId) : undefined;
    if (dest && dest.owner === st.owner && dest.garrisonOf < 0) {
      const comp = emptyComp();
      comp[U[o.unit]] = o.count;
      sendReinforcement(s, createArmy(s, st.owner, st.x, st.y, comp), dest);
      continue;
    }
    // Bij een bestaand stilstaand veldleger op de nederzetting voegen, anders nieuw.
    let target: Army | null = null;
    for (const a of s.armies.values())
      if (a.owner === st.owner && a.garrisonOf < 0 && a.x === st.x && a.y === st.y && !a.path.length && a.routTicks <= 0) {
        target = a;
        break;
      }
    if (!target) target = createArmy(s, st.owner, st.x, st.y, emptyComp());
    target.comp[U[o.unit]] += o.count;
  }
}

// ---------------------------------------------------------------------------
// Versterkingen, achtervolgen en tussenpunten
// ---------------------------------------------------------------------------

/** Laat een (klein) leger naar een ander marcheren en zich erbij voegen. */
export function sendReinforcement(s: GameState, det: Army, dest: Army): void {
  det.name = tr(`Versterking → ${armyName(s, dest)}`, `Reinforcements → ${armyName(s, dest)}`);
  det.joinId = dest.id;
  det.stance = 'hold';
  const p = armyPos(dest);
  orderMove(s, det, Math.floor(p.x), Math.floor(p.y));
}

/** Elke seconde: versterkingen bijsturen, achtervolgingen bijwerken, tussenpunten afwerken. */
export function tickOrders(s: GameState): void {
  for (const a of [...s.armies.values()]) {
    if (a.garrisonOf >= 0 || a.routTicks > 0 || !s.armies.has(a.id)) continue;
    const ap = armyPos(a);
    if (a.joinId >= 0) {
      const d = s.armies.get(a.joinId);
      if (!d || d.owner !== a.owner || d.garrisonOf >= 0) {
        a.joinId = -1;
        a.name = '';
      } else {
        const dp = armyPos(d);
        if (Math.hypot(dp.x - ap.x, dp.y - ap.y) <= REINFORCE.joinRange) {
          mergeInto(s, a, d);
          continue;
        }
        if (!a.target || Math.hypot(a.target.x + 0.5 - dp.x, a.target.y + 0.5 - dp.y) > 2 || a.pathIdx >= a.path.length) {
          orderMove(s, a, Math.floor(dp.x), Math.floor(dp.y));
        }
      }
    }
    if (a.followId >= 0) {
      const t = s.armies.get(a.followId);
      if (!t || armySize(t) < ARMY.minSize || (t.owner && !atWar(s, a.owner, t.owner) && t.owner !== 0)) a.followId = -1;
      else if (t.garrisonOf >= 0) {
        // Doelwit trok zich terug in een nederzetting: die aanvallen.
        const st = t.garrisonKind === 'settlement' ? s.settlements[t.garrisonOf] : null;
        a.followId = -1;
        if (st) orderMove(s, a, st.x, st.y);
      } else {
        const tp = armyPos(t);
        if (!a.target || Math.hypot(a.target.x + 0.5 - tp.x, a.target.y + 0.5 - tp.y) > 1.5 || a.pathIdx >= a.path.length) {
          const keep = a.followId;
          orderMove(s, a, Math.floor(tp.x), Math.floor(tp.y));
          a.followId = keep;
        }
      }
    }
    if (a.waypoints.length && a.pathIdx >= a.path.length && !a.inCombat) {
      const w = a.waypoints.shift()!;
      const keep = a.waypoints;
      orderMove(s, a, w.x, w.y);
      a.waypoints = keep;
    }
  }
}

// ---------------------------------------------------------------------------
// Padvinden (A*, 8 richtingen, geen hoeken afsnijden)
// ---------------------------------------------------------------------------

/** Hoe lang een mislukte zoektocht onthouden wordt (ticks). */
const PATH_FAIL_MEMO_TICKS = 150;
/** Zoeklimiet voor bevelen van AI-legers. */
const AI_PATH_NODES = 30000;

let gScore = new Float32Array(0);
let came = new Int32Array(0);
let stamp = new Uint32Array(0);
let closedStamp = new Uint32Array(0);
let gen = 0;
const heap = new MinHeap(4096);
const DIRS = [
  [1, 0, 1],
  [-1, 0, 1],
  [0, 1, 1],
  [0, -1, 1],
  [1, 1, Math.SQRT2],
  [1, -1, Math.SQRT2],
  [-1, 1, Math.SQRT2],
  [-1, -1, Math.SQRT2],
];

/** Mag factie `fid` deze tegel in een pad opnemen? (vijandig land = duurder) */
/** Eigenaar van de starttegel van de huidige padzoektocht (gestrande legers mogen eruit). */
let pathLeaveOwner = 0;
/** Handelsmodus: vredes- en bondgenotenland is vrij, oorlogsland verboden. */
let pathTrade = false;

function stepCost(s: GameState, fid: number, i: number): number {
  const m = s.map;
  const c = m.moveCost(i);
  if (!isFinite(c)) return Infinity;
  const o = m.owner[i];
  if (o !== 0 && o !== fid) {
    if (pathTrade) return atWar(s, fid, o) ? Infinity : c;
    // Land van een bondgenoot: vrije doortocht. Vrede: verboden (behalve om eruit te komen). Oorlog: duurder.
    if (allied(s, fid, o)) return c;
    if (!atWar(s, fid, o)) return o === pathLeaveOwner ? c + 2 : Infinity;
    return c + 3;
  }
  return c;
}

/**
 * A* over de kaart. Een zoektocht die het doel niet haalt, wordt 15 s onthouden
 * (zelfde start en doel): zo'n mislukte zoektocht doorzoekt de hele limiet en
 * werd anders elke seconde herhaald (konvooien, AI-bevelen).
 */
export function findPath(s: GameState, fid: number, sx: number, sy: number, tx: number, ty: number, maxNodes = 60000, trade = false, sea = false): number[] | null {
  const m = s.map;
  pathTrade = trade;
  // Met een haven mogen legers inschepen en over water varen.
  const navy = sea && !trade && hasNavy(s, fid);
  const walk = (i: number) => m.passable(i) || (navy && m.terrain[i] === T.Water);
  if (gScore.length !== m.size) {
    gScore = new Float32Array(m.size);
    came = new Int32Array(m.size);
    stamp = new Uint32Array(m.size);
    closedStamp = new Uint32Array(m.size);
  }
  gen++;
  // Doel onbegaanbaar? Zoek de dichtstbijzijnde begaanbare tegel.
  let goal = m.idx(tx, ty);
  if (!m.passable(goal)) {
    let found = -1;
    for (let r = 1; r <= 6 && found < 0; r++)
      for (let dy = -r; dy <= r && found < 0; dy++)
        for (let dx = -r; dx <= r && found < 0; dx++) {
          const x = tx + dx;
          const y = ty + dy;
          if (m.inBounds(x, y) && m.passable(y * m.w + x)) found = y * m.w + x;
        }
    if (found < 0) return null;
    goal = found;
  }
  const gx = goal % m.w;
  const gy = (goal - gx) / m.w;
  const start = m.idx(sx, sy);
  if (start === goal) return [];
  const key = `${fid}:${start}:${goal}:${trade ? 1 : 0}:${maxNodes}:${navy ? 1 : 0}`;
  const failed = (s.pathFail ??= new Map()).get(key);
  if (failed && s.tick < failed.until) return failed.path.slice();
  pathLeaveOwner = m.owner[start] !== fid ? m.owner[start] : 0;
  heap.clear();
  gScore[start] = 0;
  stamp[start] = gen;
  came[start] = -1;
  const h = (x: number, y: number) => {
    const dx = Math.abs(x - gx);
    const dy = Math.abs(y - gy);
    return (Math.max(dx, dy) + (Math.SQRT2 - 1) * Math.min(dx, dy)) * 0.8;
  };
  heap.push(h(sx, sy), start);
  let expanded = 0;
  let bestNode = start;
  let bestH = Infinity;
  while (heap.size) {
    const c = heap.pop();
    if (closedStamp[c] === gen) continue;
    closedStamp[c] = gen;
    if (c === goal) break;
    if (++expanded > maxNodes) break;
    const cx = c % m.w;
    const cy = (c - cx) / m.w;
    const hc = h(cx, cy);
    if (hc < bestH) {
      bestH = hc;
      bestNode = c;
    }
    for (const [dx, dy, mult] of DIRS) {
      const nx = cx + dx;
      const ny = cy + dy;
      if (nx < 0 || ny < 0 || nx >= m.w || ny >= m.h) continue;
      const j = ny * m.w + nx;
      if (closedStamp[j] === gen) continue;
      if (dx && dy && (!walk(cy * m.w + nx) || !walk(ny * m.w + cx))) continue;
      let sc: number;
      if (navy && m.terrain[j] === T.Water) sc = NAVAL.seaCost + (m.terrain[c] !== T.Water ? NAVAL.embarkCost : 0);
      else {
        sc = stepCost(s, fid, j);
        if (navy && m.terrain[c] === T.Water) sc += NAVAL.embarkCost;
      }
      if (!isFinite(sc)) continue;
      const ng = gScore[c] + sc * mult;
      if (stamp[j] !== gen || ng < gScore[j]) {
        stamp[j] = gen;
        gScore[j] = ng;
        came[j] = c;
        heap.push(ng + h(nx, ny), j);
      }
    }
  }
  let end = closedStamp[goal] === gen ? goal : bestNode;
  const path: number[] = [];
  while (end !== start && end >= 0) {
    path.push(end);
    end = came[end];
  }
  path.reverse();
  if (closedStamp[goal] !== gen) {
    if (s.pathFail.size > 400) for (const [k, v] of s.pathFail) if (s.tick >= v.until) s.pathFail.delete(k);
    s.pathFail.set(key, { until: s.tick + PATH_FAIL_MEMO_TICKS, path: path.slice() });
  }
  return path;
}

// ---------------------------------------------------------------------------
// Bevelen
// ---------------------------------------------------------------------------

export function settlementAt(s: GameState, x: number, y: number, r = 1.5): Settlement | null {
  for (const st of s.settlements) if (Math.hypot(st.x - x, st.y - y) <= r) return st;
  return null;
}

export function orderMove(s: GameState, a: Army, tx: number, ty: number): void {
  if (a.garrisonOf >= 0 || a.routTicks > 0) return;
  const m = s.map;
  tx = Math.max(0, Math.min(m.w - 1, tx));
  ty = Math.max(0, Math.min(m.h - 1, ty));
  a.target = { x: tx, y: ty };
  a.targetSettlement = -1;
  const st = settlementAt(s, tx, ty);
  if (st && st.owner !== a.owner && (st.owner === 0 || atWar(s, a.owner, st.owner))) {
    a.targetSettlement = st.id;
    if (a.stance === 'hold' && a.joinId < 0) a.stance = 'attack';
  } else {
    const o = m.owner[m.idx(tx, ty)];
    if (o !== 0 && atWar(s, a.owner, o) && a.stance === 'hold' && a.joinId < 0) a.stance = 'attack';
  }
  // Zelfde doel en het huidige pad komt er nog: niet opnieuw zoeken.
  const goal = m.idx(tx, ty);
  if (a.pathIdx < a.path.length && a.path[a.path.length - 1] === goal) return;
  // AI-legers zoeken minder ver (piekbeperking); halen ze het doel niet, dan lopen ze
  // het beste deelpad en zoeken onderweg opnieuw.
  const path = findPath(s, a.owner, a.x, a.y, tx, ty, s.factions[a.owner]?.ai ? AI_PATH_NODES : 60000, false, true);
  a.path = path ?? [];
  a.pathIdx = 0;
  a.repathAt = s.tick + 30;
  if (a.progress === 0) {
    a.nx = a.x;
    a.ny = a.y;
  }
}

// ---------------------------------------------------------------------------
// Beweging en bevoorrading
// ---------------------------------------------------------------------------

function isHostileTile(s: GameState, fid: number, i: number): boolean {
  const o = s.map.owner[i];
  return o !== 0 && o !== fid && !allied(s, fid, o);
}

export function tickMovement(s: GameState): void {
  const m = s.map;
  for (const a of s.armies.values()) {
    if (a.garrisonOf >= 0) continue;
    if (a.routTicks > 0) a.routTicks--;
    if (a.inCombat && a.routTicks <= 0) continue;
    if (a.pathIdx >= a.path.length) {
      if (a.path.length) {
        a.path = [];
        a.pathIdx = 0;
      }
      a.progress = 0;
      a.nx = a.x;
      a.ny = a.y;
      continue;
    }
    const next = a.path[a.pathIdx];
    if (isHostileTile(s, a.owner, next) && a.routTicks <= 0) {
      // Vijandelijk land: wachten tot de frontdruk de tegel inneemt.
      a.progress = 0;
      a.nx = a.x;
      a.ny = a.y;
      if (a.stance === 'hold') stopArmy(a);
      else if ((a.blocked = (a.blocked ?? 0) + 1) > ARMY_BLOCK_TICKS && a.frontId < 0) {
        // De vijand houdt stand (te sterke verdediging of een fort): niet eeuwig blijven wachten.
        a.blocked = 0;
        stopArmy(a);
        if (a.target) a.avoid = { x: a.target.x, y: a.target.y, until: s.tick + 90 * TICK_RATE };
        a.target = null;
        a.targetSettlement = -1;
        if (a.owner && s.factions[a.owner].isPlayer)
          log(s, a.owner, tr(`${armyName(s, a)} komt niet door: de vijand houdt stand. Stuur meer troepen of kies een ander doel.`, `${armyName(s, a)} cannot break through: the enemy holds. Send more troops or pick another target.`), a.x, a.y);
      } else if (s.tick >= a.repathAt && a.target) {
        // Af en toe een betere weg zoeken (de front verschuift).
        a.repathAt = s.tick + 40;
        const p = findPath(s, a.owner, a.x, a.y, a.target.x, a.target.y, 20000, false, true);
        if (p) {
          a.path = p;
          a.pathIdx = 0;
        }
      }
      continue;
    }
    const nx = next % m.w;
    const ny = (next - nx) / m.w;
    a.nx = nx;
    a.ny = ny;
    let cost = m.terrain[next] === T.Water ? NAVAL.seaCost : m.moveCost(next);
    // In- of ontschepen kost tijd.
    if ((m.terrain[next] === T.Water) !== (m.terrain[m.idx(a.x, a.y)] === T.Water)) cost += NAVAL.embarkCost * 0.5;
    if (!isFinite(cost)) {
      stopArmy(a);
      continue;
    }
    if (nx !== a.x && ny !== a.y) cost *= Math.SQRT2;
    a.progress += (armySpeed(a, m, next) * (isSimple(s) ? TERR.armySpeedMult : 1)) / TICK_RATE / cost;
    if (a.progress >= 1) {
      a.x = nx;
      a.y = ny;
      a.progress = 0;
      a.blocked = 0;
      a.pathIdx++;
      if (a.pathIdx >= a.path.length) {
        a.nx = a.x;
        a.ny = a.y;
        a.path = [];
        a.pathIdx = 0;
      }
    }
  }
}

function nearGranary(s: GameState, a: Army): boolean {
  for (const b of s.buildings.values()) {
    if (b.type !== 'granary' || b.owner !== a.owner || !isActive(b)) continue;
    const r = GRANARY.radius + b.level;
    if ((b.x - a.x) ** 2 + (b.y - a.y) ** 2 <= r * r) return true;
  }
  return false;
}

/** Elke seconde: bevoorrading en uitputting. */
export function tickSupply(s: GameState, dt: number): void {
  const m = s.map;
  for (const a of s.armies.values()) {
    if (!a.owner) continue;
    if (a.garrisonOf >= 0) {
      a.supply = 1;
      continue;
    }
    const i = m.idx(a.x, a.y);
    // Territoriaal: eigen land = bevoorraad.
    const inRange = m.owner[i] === a.owner && (s.style === 'strijd' ? isSupplied(s, i) : s.style === 'territoriaal' || s.supplyCost[i] <= SUPPLY.range);
    const depot = nearGranary(s, a);
    if (inRange) a.supply = Math.min(1, a.supply + SUPPLY.refillPerSec * (depot ? GRANARY.refillMult : 1) * dt);
    else a.supply = Math.max(0, a.supply - SUPPLY.drainPerSec * (isFast(s) ? FAST.supplyDrainMult : 1) * dt);
    if (depot && a.routTicks <= 0) a.morale = Math.min(1, a.morale + GRANARY.moraleRegenBonus * dt);
    // Terrein: ziekte in moeras, kou in de bergen.
    const att = TERRAIN[m.terrain[i]]?.attrition ?? 0;
    if (att > 0 && !(m.flags[i] & F.Road)) for (let u = 0; u < UNIT_COUNT; u++) a.comp[u] *= 1 - att * dt;
    if (a.supply < SUPPLY.lowThreshold) {
      const loss = SUPPLY.attritionPerSec * dt * (1 - a.supply / SUPPLY.lowThreshold);
      for (let u = 0; u < UNIT_COUNT; u++) a.comp[u] *= 1 - loss;
      a.morale = Math.max(0, a.morale - SUPPLY.lowSupplyMoraleDrainPerSec * dt);
    }
  }
}

// ---------------------------------------------------------------------------
// Gevechten
// ---------------------------------------------------------------------------

function fortFor(s: GameState, a: Army): { def: number; walls: boolean } {
  let def = 1;
  let walls = false;
  if (a.garrisonOf >= 0) {
    if (a.garrisonKind === 'settlement') {
      const st = s.settlements[a.garrisonOf];
      if (st) {
        def *= wallDef(st);
        walls = st.walls > 0 && st.wallHp > 0;
      }
    } else {
      const b = s.buildings.get(a.garrisonOf);
      if (b && b.wallHp > 0) {
        def *= CASTLE.defense[b.level] * (s.map.terrain[s.map.idx(b.x, b.y)] === T.Hills ? CASTLE.hillsBonus : 1);
        walls = true;
      }
    }
  }
  if (a.stance === 'hold' && a.garrisonOf < 0) def *= COMBAT.holdDefenseBonus;
  // Wachttoren in de buurt.
  for (const b of s.buildings.values()) {
    if (b.type !== 'tower' || b.owner !== a.owner || !isActive(b)) continue;
    if ((b.x - a.x) ** 2 + (b.y - a.y) ** 2 <= TOWER.defenseRadius ** 2) {
      def *= TOWER.defense[b.level];
      break;
    }
  }
  return { def, walls };
}

export function sideOf(s: GameState, a: Army): Side {
  const f = s.factions[a.owner];
  const i = s.map.idx(a.x, a.y);
  const fort = fortFor(s, a);
  return {
    comp: a.comp,
    morale: a.morale,
    supply: a.supply,
    weaponLvl: f.weaponLvl,
    armorLvl: f.armorLvl,
    terrain: s.map.terrain[i],
    // Ingegraven legers verdedigen beter.
    fortDef: fort.def * (1 + (a.dig ?? 0) * COMBAT_X.digBonus),
    behindWalls: fort.walls,
    onFord: s.map.terrain[i] === T.River && (s.map.flags[i] & F.Ford) !== 0 && !(s.map.flags[i] & F.Bridge),
    culture: f.culture,
    variants: f.variants,
  };
}

export function hostile(s: GameState, a: Army, b: Army): boolean {
  if (a.owner === b.owner) return false;
  if (a.owner === 0) return a.garrisonKind === 'settlement' && b.targetSettlement === a.garrisonOf;
  if (b.owner === 0) return b.garrisonKind === 'settlement' && a.targetSettlement === b.garrisonOf;
  return atWar(s, a.owner, b.owner);
}

const GRID = 8;

/** Ruimtelijk raster voor snelle nabijheidszoekopdrachten. */
export function buildGrid(s: GameState): Map<number, Army[]> {
  const grid = new Map<number, Army[]>();
  for (const a of s.armies.values()) {
    const p = armyPos(a);
    const key = Math.floor(p.x / GRID) * 1000 + Math.floor(p.y / GRID);
    let list = grid.get(key);
    if (!list) grid.set(key, (list = []));
    list.push(a);
  }
  return grid;
}

export function armiesNear(grid: Map<number, Army[]>, x: number, y: number, r: number, out: Army[] = []): Army[] {
  out.length = 0;
  const x0 = Math.floor((x - r) / GRID);
  const x1 = Math.floor((x + r) / GRID);
  const y0 = Math.floor((y - r) / GRID);
  const y1 = Math.floor((y + r) / GRID);
  for (let gx = x0; gx <= x1; gx++)
    for (let gy = y0; gy <= y1; gy++) {
      const list = grid.get(gx * 1000 + gy);
      if (!list) continue;
      for (const a of list) {
        const p = armyPos(a);
        if ((p.x - x) ** 2 + (p.y - y) ** 2 <= r * r) out.push(a);
      }
    }
  return out;
}

function markContested(s: GameState, x: number, y: number, r: number): void {
  const m = s.map;
  const ticks = FRONT.contestedSeconds * TICK_RATE;
  for (let dy = -r; dy <= r; dy++)
    for (let dx = -r; dx <= r; dx++) {
      const xx = Math.floor(x) + dx;
      const yy = Math.floor(y) + dy;
      if (!m.inBounds(xx, yy) || dx * dx + dy * dy > r * r) continue;
      const i = yy * m.w + xx;
      if (!m.owner[i]) continue;
      if (s.contested[i] === 0) {
        contestedList.push(i);
        markDirty(s, i);
      }
      s.contested[i] = ticks;
    }
}

let contestedList: number[] = [];
export function resetContested(): void {
  contestedList = [];
}

export function tickContested(s: GameState): void {
  let w = 0;
  for (let k = 0; k < contestedList.length; k++) {
    const i = contestedList[k];
    if (s.contested[i] > 0) s.contested[i]--;
    if (s.contested[i] === 0) markDirty(s, i);
    else contestedList[w++] = i;
  }
  contestedList.length = w;
}

const near: Army[] = [];

export function tickCombat(s: GameState, grid: Map<number, Army[]>): void {
  const pairs: [Army, Army][] = [];
  const enemies = new Map<number, number>();
  for (const a of s.armies.values()) a.inCombat = false;
  for (const a of s.armies.values()) {
    if (a.routTicks > 0 || armySize(a) < ARMY.minSize) continue;
    const p = armyPos(a);
    armiesNear(grid, p.x, p.y, COMBAT.engageRange, near);
    for (const b of near) {
      if (b.id <= a.id || b.routTicks > 0 || !hostile(s, a, b) || armySize(b) < ARMY.minSize) continue;
      pairs.push([a, b]);
      enemies.set(a.id, (enemies.get(a.id) ?? 0) + 1);
      enemies.set(b.id, (enemies.get(b.id) ?? 0) + 1);
    }
  }
  // Flankering: een leger dat uit twee richtingen (≥100°) wordt aangevallen.
  const dirs = new Map<number, [number, number][]>();
  for (const [a, b] of pairs) {
    const pa = armyPos(a);
    const pb = armyPos(b);
    const dx = pb.x - pa.x;
    const dy = pb.y - pa.y;
    const l = Math.hypot(dx, dy) || 1;
    if (!dirs.has(a.id)) dirs.set(a.id, []);
    if (!dirs.has(b.id)) dirs.set(b.id, []);
    dirs.get(a.id)!.push([dx / l, dy / l]);
    dirs.get(b.id)!.push([-dx / l, -dy / l]);
  }
  const flanked = new Set<number>();
  for (const [id, list] of dirs) {
    if (list.length < 2) continue;
    outer: for (let i = 0; i < list.length; i++)
      for (let j = i + 1; j < list.length; j++)
        if (list[i][0] * list[j][0] + list[i][1] * list[j][1] <= COMBAT_X.flankCos) {
          flanked.add(id);
          break outer;
        }
  }
  for (const a of s.armies.values()) a.flanked = flanked.has(a.id);
  if (s.tacticalBattles && !s.pendingBattle) {
    for (const [a, b] of pairs) {
      if (detectBattle(s, grid, a, b)) return;
    }
  }
  for (const [a, b] of pairs) {
    if (s.pendingBattle) break;
    const sa = sideOf(s, a);
    const sb = sideOf(s, b);
    const opening = Math.min(a.combatTicks, b.combatTicks) < COMBAT.rangedOpeningTicks;
    const seaA = armyAtSea(s, a);
    const seaB = armyAtSea(s, b);
    // Vanaf zee aanvallen (landing) of op zee vechten tegen land: zwakker.
    const fa = flanked.has(a.id) ? COMBAT_X.flankMult : 1;
    const fb = flanked.has(b.id) ? COMBAT_X.flankMult : 1;
    const casB = casualties(sa, sb, opening, (1 / (enemies.get(a.id) ?? 1)) * (seaA && !seaB ? NAVAL.landingMult : 1) * fb);
    const casA = casualties(sb, sa, opening, (1 / (enemies.get(b.id) ?? 1)) * (seaB && !seaA ? NAVAL.landingMult : 1) * fa);
    const nA = armySize(a);
    const nB = armySize(b);
    const lossA = applyLosses(a.comp, casA) * moraleLossMult(a) * fa;
    const lossB = applyLosses(b.comp, casB) * moraleLossMult(b) * fb;
    a.morale = moraleAfterLoss(a.morale, lossA);
    b.morale = moraleAfterLoss(b.morale, lossB);
    if (a.owner && b.owner) {
      addWarScore(s, b.owner, a.owner, (nA - armySize(a)) * DIPLOMACY.scorePerSoldier);
      addWarScore(s, a.owner, b.owner, (nB - armySize(b)) * DIPLOMACY.scorePerSoldier);
    }
    a.inCombat = b.inCombat = true;
    const pa = armyPos(a);
    const pb = armyPos(b);
    markContested(s, (pa.x + pb.x) / 2, (pa.y + pb.y) / 2, 2);
  }
  for (const a of [...s.armies.values()]) {
    if (a.inCombat) a.combatTicks++;
    else a.combatTicks = 0;
    if (armySize(a) < ARMY.minSize) {
      if (a.owner && s.factions[a.owner].isPlayer && a.garrisonOf < 0) log(s, a.owner, tr('Een leger is vernietigd', 'An army was destroyed'), a.x, a.y);
      removeArmy(s, a);
      continue;
    }
    if (a.inCombat && a.morale < COMBAT.routMorale && a.garrisonOf < 0) rout(s, a);
    if (a.garrisonOf >= 0) a.morale = Math.max(a.morale, COMBAT.routMorale);
  }
}

/**
 * Grote veldslag? Een leger van de speler tegen een vijandelijk veldleger,
 * beide groot genoeg en niet net uit een slag. Dan wacht de kaart op de keuze
 * van de speler (leiden of automatisch).
 */
function detectBattle(s: GameState, grid: Map<number, Army[]>, a: Army, b: Army): boolean {
  const p = s.playerId;
  if (a.owner !== p && b.owner !== p) return false;
  const own = a.owner === p ? a : b;
  const foe = own === a ? b : a;
  if (own.garrisonOf >= 0 || foe.garrisonOf >= 0 || foe.owner === 0) return false;
  if ((s.battleCd.get(own.id) ?? 0) > s.tick || (s.battleCd.get(foe.id) ?? 0) > s.tick) return false;
  const pa = armyPos(own);
  const pb = armyPos(foe);
  const mx = (pa.x + pb.x) / 2;
  const my = (pa.y + pb.y) / 2;
  const list = armiesNear(grid, mx, my, BATTLE.joinRange, []);
  const ok = (x: Army) => x.garrisonOf < 0 && x.routTicks <= 0 && armySize(x) >= ARMY.minSize && (s.battleCd.get(x.id) ?? 0) <= s.tick;
  const mine = list.filter((x) => x.owner === p && ok(x));
  const theirs = list.filter((x) => x.owner === foe.owner && ok(x));
  const n = (l: Army[]) => l.reduce((t, x) => t + armySize(x), 0);
  if (n(mine) < BATTLE.minSize || n(theirs) < BATTLE.minSize) return false;
  s.pendingBattle = { own: mine.map((x) => x.id), enemy: theirs.map((x) => x.id), enemyOwner: foe.owner, x: Math.floor(mx), y: Math.floor(my) };
  return true;
}

/** Legers met veel heerban verliezen sneller moraal. */
function moraleLossMult(a: Army): number {
  const n = armySize(a);
  if (n <= 0) return 1;
  let m = 0;
  for (let u = 0; u < UNIT_COUNT; u++) if (a.comp[u] > 0) m += (a.comp[u] / n) * (UNITS[UNIT_IDS[u]].moraleLoss ?? 1);
  return m;
}

export function rout(s: GameState, a: Army): void {
  a.routTicks = COMBAT.routSeconds * TICK_RATE;
  a.morale = COMBAT.moraleAfterRout;
  a.stance = 'hold';
  a.targetSettlement = -1;
  a.followId = -1;
  a.waypoints = [];
  // Extra verliezen bij het vluchten.
  for (let u = 0; u < UNIT_COUNT; u++) a.comp[u] *= 1 - 0.08 * COMBAT.routDamageMult;
  let best: Settlement | null = null;
  let bd = Infinity;
  for (const st of s.settlements) {
    if (st.owner !== a.owner) continue;
    const d = (st.x - a.x) ** 2 + (st.y - a.y) ** 2;
    if (d < bd) {
      bd = d;
      best = st;
    }
  }
  if (best) {
    a.target = { x: best.x, y: best.y };
    a.path = findPath(s, a.owner, a.x, a.y, best.x, best.y, 20000, false, true) ?? [];
    a.pathIdx = 0;
  } else stopArmy(a);
  if (a.owner && s.factions[a.owner].isPlayer) log(s, a.owner, tr('Je leger slaat op de vlucht!', 'Your army is routing!'), a.x, a.y);
}

// ---------------------------------------------------------------------------
// Frontdruk: vijandelijk land innemen
// ---------------------------------------------------------------------------


export function tickFront(s: GameState, grid: Map<number, Army[]>): void {
  const frontCarry = (s.frontCarry ??= new Map<number, number>());
  const m = s.map;
  const R = FRONT.radius;
  const cand: { i: number; d: number }[] = [];
  for (const a of s.armies.values()) {
    if (!a.owner || a.garrisonOf >= 0 || a.routTicks > 0 || a.stance === 'hold') continue;
    if (a.inCombat) continue; // eerst het gevecht winnen
    const ax = a.x;
    const ay = a.y;
    cand.length = 0;
    const enemyOwners = new Set<number>();
    let terrainSum = 0;
    for (let dy = -R; dy <= R; dy++)
      for (let dx = -R; dx <= R; dx++) {
        const x = ax + dx;
        const y = ay + dy;
        if (!m.inBounds(x, y)) continue;
        const d2 = dx * dx + dy * dy;
        if (d2 > R * R) continue;
        const i = y * m.w + x;
        const o = m.owner[i];
        if (o === 0 || o === a.owner || !atWar(s, a.owner, o)) continue;
        if (s.fortZone[i] === o) continue;
        enemyOwners.add(o);
        cand.push({ i, d: d2 });
        terrainSum += TERRAIN[m.terrain[i]]?.capture ?? 1;
      }
    if (!cand.length) {
      frontCarry.delete(a.id);
      continue;
    }
    // Verdedigers in dit frontsegment.
    const defenders = armiesNear(grid, ax + 0.5, ay + 0.5, FRONT.defenseRadius, []).filter(
      (d) => enemyOwners.has(d.owner) && d.routTicks <= 0,
    );
    const defComp = emptyComp();
    for (const d of defenders) for (let u = 0; u < UNIT_COUNT; u++) defComp[u] += d.comp[u];
    const avgTerrain = m.terrain[cand[0].i];
    const att = strength(sideOf(s, a), defComp, avgTerrain) * (armyAtSea(s, a) ? NAVAL.landingMult : 1);
    let def = FRONT.landResistance * (terrainSum / cand.length);
    for (const d of defenders) def += strength(sideOf(s, d), a.comp, m.terrain[m.idx(a.x, a.y)]);
    markContested(s, ax, ay, 2);
    const net = att - def;
    if (net <= 0) continue;
    let carry = (frontCarry.get(a.id) ?? 0) + Math.min(FRONT.maxTilesPerSec, net * FRONT.tilesPerPowerPerSec) / TICK_RATE;
    // Volgorde: eerst de volgende tegel op het pad, dan het dichtstbij en richting doel.
    const next = a.pathIdx < a.path.length ? a.path[a.pathIdx] : -1;
    const tx = a.target ? a.target.x : ax;
    const ty = a.target ? a.target.y : ay;
    cand.sort((p, q) => {
      if (p.i === next) return -1;
      if (q.i === next) return 1;
      const px = p.i % m.w;
      const qx = q.i % m.w;
      const pt = (px - tx) ** 2 + (Math.floor(p.i / m.w) - ty) ** 2;
      const qt = (qx - tx) ** 2 + (Math.floor(q.i / m.w) - ty) ** 2;
      return p.d - q.d + (pt - qt) * 0.05;
    });
    for (const c of cand) {
      const cost = (TERRAIN[m.terrain[c.i]]?.capture ?? 1) * (0.5 + m.control[c.i] / 200);
      if (carry < cost) break;
      carry -= cost;
      captureTile(s, c.i, a.owner, a.stance === 'plunder');
    }
    frontCarry.set(a.id, Math.min(carry, 3));
  }
}

/** Tegel gaat over naar een nieuwe eigenaar (verovering). */
export function captureTile(s: GameState, i: number, owner: number, plunder: boolean): void {
  const m = s.map;
  if (m.owner[i]) addWarScore(s, owner, m.owner[i], DIPLOMACY.scorePerTile);
  setOwner(s, i, owner, TERRITORY.conqueredControl);
  const bid = m.building[i];
  if (!bid) return;
  const b = s.buildings.get(bid - 1);
  if (!b || b.owner === owner) return;
  if (plunder) {
    const def = BUILDINGS[b.type];
    const res = s.factions[owner].res;
    for (const k of RES_KEYS) res[k] += (def.cost[k] ?? 0) * PRODUCTION.plunderLoot * b.level;
    if (s.factions[owner].isPlayer) log(s, owner, tr(`${def.name} geplunderd`, `${def.name} plundered`), b.x, b.y);
    if (s.factions[b.owner]?.isPlayer) log(s, b.owner, tr(`Vijand plundert je ${def.name.toLowerCase()}!`, `The enemy is plundering your ${def.name.toLowerCase()}!`), b.x, b.y);
    removeBuilding(s, b);
    return;
  }
  captureBuilding(s, b, owner);
}

export function captureBuilding(s: GameState, b: Building, owner: number): void {
  const prev = b.owner;
  b.owner = owner;
  b.penalty = Math.round(PRODUCTION.capturedPenaltySec * TICK_RATE);
  if (b.garrisonId >= 0) {
    const g = s.armies.get(b.garrisonId);
    if (g) removeArmy(s, g);
    b.garrisonId = -1;
  }
  if (b.type === 'tower' || b.type === 'castle') s.influenceDirty = true;
  if (b.type === 'harbour') b.shipQueue = 0;
  markDirty(s, s.map.idx(b.x, b.y));
  if (s.factions[prev]?.isPlayer) log(s, prev, tr(`${BUILDINGS[b.type].name} ingenomen door ${s.factions[owner].name}`, `${BUILDINGS[b.type].name} captured by ${s.factions[owner].name}`), b.x, b.y);
}

// ---------------------------------------------------------------------------
// Belegering en innemen van nederzettingen/burchten
// ---------------------------------------------------------------------------

function siegeDamage(a: Army, dist: number, stone: boolean): number {
  let dmg = 0;
  for (let u = 0; u < UNIT_COUNT; u++) {
    if (a.comp[u] <= 0) continue;
    const def = UNITS[UNIT_IDS[u]];
    if (dist > def.siegeRange) continue;
    if (stone && SIEGE.onlySiegeDamagesStone && def.cls !== 'siege') continue;
    dmg += a.comp[u] * def.siege;
  }
  return dmg / TICK_RATE;
}

function besieging(s: GameState, a: Army, fortOwner: number, settlementId: number): boolean {
  if (a.owner === fortOwner || !a.owner || a.routTicks > 0 || a.garrisonOf >= 0) return false;
  if (fortOwner && !atWar(s, a.owner, fortOwner)) return false;
  return a.stance !== 'hold' || a.targetSettlement === settlementId;
}

export function tickSieges(s: GameState, grid: Map<number, Army[]>): void {
  const list: Army[] = [];
  for (const st of s.settlements) {
    const cx = st.x + 0.5;
    const cy = st.y + 0.5;
    armiesNear(grid, cx, cy, 8, list);
    const attackers = list.filter((a) => besieging(s, a, st.owner, st.id));
    if (st.walls > 0) {
      if (st.wallHp > 0 && attackers.length) {
        let dmg = 0;
        for (const a of attackers) dmg += siegeDamage(a, Math.hypot(armyPos(a).x - cx, armyPos(a).y - cy), st.walls >= 2);
        if (dmg > 0) {
          st.wallHp = Math.max(0, st.wallHp - dmg);
          markContested(s, st.x, st.y, 2);
          if (st.wallHp === 0) {
            log(s, st.owner, tr(`De ${WALLS[st.walls].name.toLowerCase()} van ${st.name} is doorbroken!`, `The ${WALLS[st.walls].name.toLowerCase()} of ${st.name} has been breached!`), st.x, st.y);
            for (const a of attackers) if (s.factions[a.owner].isPlayer) log(s, a.owner, tr(`Bres in de muur van ${st.name}`, `Breach in the wall of ${st.name}`), st.x, st.y);
          }
        }
      } else if (!attackers.length && st.owner) {
        st.wallHp = Math.min(WALLS[st.walls].hp, st.wallHp + SIEGE.wallRepairPerSec / TICK_RATE);
      }
    }
    // Innemen: geen garnizoen meer, muren kapot, aanvaller dichtbij.
    const g = garrisonOfSettlement(s, st);
    if (g && armySize(g) >= ARMY.minSize) continue;
    if (st.walls > 0 && st.wallHp > 0) continue;
    const taker = attackers.find((a) => Math.hypot(armyPos(a).x - cx, armyPos(a).y - cy) <= CAPTURE_SETTLEMENT_RANGE + 0.8);
    if (taker) captureSettlement(s, st, taker.owner);
  }
  for (const b of [...s.buildings.values()]) {
    if (b.type !== 'castle' || !isActive(b)) continue;
    const cx = b.x + 0.5;
    const cy = b.y + 0.5;
    armiesNear(grid, cx, cy, 9, list);
    const attackers = list.filter((a) => besieging(s, a, b.owner, -2));
    if (b.wallHp > 0 && attackers.length) {
      let dmg = 0;
      for (const a of attackers) dmg += siegeDamage(a, Math.hypot(armyPos(a).x - cx, armyPos(a).y - cy) - 1, true);
      if (dmg > 0) {
        b.wallHp = Math.max(0, b.wallHp - dmg);
        markContested(s, b.x, b.y, 2);
        if (b.wallHp === 0) log(s, b.owner, tr(`De muren van ${CASTLE.names[b.level]} zijn doorbroken!`, `The walls of the ${CASTLE.names[b.level].toLowerCase()} have been breached!`), b.x, b.y);
      }
    } else if (!attackers.length && b.wallHp > 0) {
      b.wallHp = Math.min(CASTLE.wallHp[b.level], b.wallHp + SIEGE.wallRepairPerSec / TICK_RATE);
    }
    const g = b.garrisonId >= 0 ? s.armies.get(b.garrisonId) : undefined;
    if (g && armySize(g) >= ARMY.minSize) continue;
    if (b.wallHp > 0) continue;
    const taker = attackers.find((a) => Math.hypot(armyPos(a).x - cx, armyPos(a).y - cy) <= CAPTURE_SETTLEMENT_RANGE + 1.8);
    if (taker) {
      captureBuilding(s, b, taker.owner);
      claimAround(s, b.x, b.y, CAPTURE_SETTLEMENT_LAND, taker.owner, TERRITORY.conqueredControl, undefined);
    }
  }
}

export function captureSettlement(s: GameState, st: Settlement, owner: number): void {
  const prev = st.owner;
  const g = garrisonOfSettlement(s, st);
  if (g) removeArmy(s, g);
  st.owner = owner;
  st.queue = [];
  st.capturedTicks = 600;
  st.pop = Math.max(5, st.pop * 0.7);
  st.wallHp = 0;
  const m = s.map;
  claimAround(s, st.x, st.y, CAPTURE_SETTLEMENT_LAND, owner, TERRITORY.conqueredControl, prev);
  // Gebouwen in het overgenomen kerngebied.
  const r = CAPTURE_SETTLEMENT_LAND;
  for (const b of s.buildings.values())
    if (b.owner === prev && (b.x - st.x) ** 2 + (b.y - st.y) ** 2 <= r * r && m.owner[m.idx(b.x, b.y)] === owner) captureBuilding(s, b, owner);
  s.influenceDirty = true;
  markDirty(s, m.idx(st.x, st.y));
  const tierName = SETTLEMENT_TIERS[st.tier].name.toLowerCase();
  log(s, owner, tr(`${s.factions[owner].name} neemt ${tierName} ${st.name} in`, `${s.factions[owner].name} takes ${tierName} ${st.name}`), st.x, st.y);
  if (prev) {
    addWarScore(s, owner, prev, DIPLOMACY.scorePerSettlement[st.tier] + (s.factions[prev].capitalId === st.id ? DIPLOMACY.scoreCapital : 0));
    // Opgeroepen boeren van hier zijn hun thuis kwijt.
    st.levied = 0;
    const pf = s.factions[prev];
    if (pf.capitalId === st.id) {
      const other = s.settlements.filter((x) => x.owner === prev).sort((a, b) => b.pop - a.pop)[0];
      pf.capitalId = other ? other.id : -1;
      log(s, prev, tr(`De hoofdstad van ${pf.name} is gevallen!`, `The capital of ${pf.name} has fallen!`), st.x, st.y);
    }
  }
}

/** Sterkte-inschatting voor de AI: kracht van een leger tegen een samenstelling. */
export function armyStrength(s: GameState, a: Army, vs: Comp): number {
  return strength(sideOf(s, a), vs);
}

