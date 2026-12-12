/**
 * Het slagveld: pure simulatie zonder tekenen of DOM.
 *
 * Een veldslag bestaat uit blokken (compagnieën van 20 tot 40 man) op een
 * raster van cellen. Elke tick bewegen blokken, raken ze in contact en doen ze
 * schade met dezelfde ingrediënten als het automatische gevecht (aanval,
 * verdediging, pantser, counters, cultuur, uitrusting), plus wat alleen op een
 * slagveld kan: frontbreedte, flank en rug, charge, afstand en munitie,
 * vermoeidheid, terrein per cel en een moraal-kettingreactie.
 */
import { BATTLE, COMBAT, COUNTER, UNITS, UNIT_IDS, UnitClass } from '../config/balance';
import { MinHeap } from '../core/heap';
import { Rng } from '../core/rng';
import { Eff, effUnit } from '../sim/doctrine';

// ---------------------------------------------------------------------------
// Terrein
// ---------------------------------------------------------------------------

export const C = { Open: 0, Forest: 1, Hill: 2, Swamp: 3, Ford: 4, Road: 5, Water: 6, Rock: 7 } as const;
const CELL_KEY = ['open', 'forest', 'hill', 'swamp', 'ford', 'road'] as const;

export interface Field {
  w: number;
  h: number;
  cells: Uint8Array;
}

export function makeField(w: number, h: number): Field {
  return { w, h, cells: new Uint8Array(w * h) };
}

export function cellAt(f: Field, x: number, y: number): number {
  const ix = Math.floor(x);
  const iy = Math.floor(y);
  if (ix < 0 || iy < 0 || ix >= f.w || iy >= f.h) return C.Open;
  return f.cells[iy * f.w + ix];
}

export function passableCell(c: number): boolean {
  return c !== C.Water && c !== C.Rock;
}

function terr(c: number) {
  return BATTLE.terrain[CELL_KEY[c] ?? 'open'] ?? BATTLE.terrain.open;
}

// ---------------------------------------------------------------------------
// Blokken
// ---------------------------------------------------------------------------

export type Formation = 'line' | 'column' | 'square' | 'loose' | 'wall' | 'wedge';
/** Positie in de slagorde. */
export type LineRole = 'front' | 'second' | 'reserve' | 'flank' | 'skirm';
export const LINE_ROLES: LineRole[] = ['front', 'second', 'reserve', 'flank', 'skirm'];
export type Order = { kind: 'none' } | { kind: 'move'; x: number; y: number; face?: number } | { kind: 'attack'; target: number } | { kind: 'retreat' };

export interface Block {
  id: number;
  side: 0 | 1;
  owner: number;
  armyId: number;
  unit: number;
  cls: UnitClass;
  eff: Eff;
  men: number;
  startMen: number;
  x: number;
  y: number;
  face: number;
  formation: Formation;
  morale: number;
  fatigue: number;
  ammo: number;
  order: Order;
  /** 'free': de slag-AI kiest zelf doelen. 'hold': blijven staan tot er een bevel komt. */
  stance: 'hold' | 'free';
  state: 'ok' | 'rout' | 'fled' | 'dead';
  /** Charge actief (ticks). */
  charge: number;
  /** Afgelegde afstand sinds het laatste contact (voor een nieuwe charge). */
  runup: number;
  /** Ticks sinds het laatste schot. */
  reload: number;
  /** Ticks dat het blok net geraakt werd (voor het tekenen). */
  hit: number;
  /** Pad (celindexen) voor het huidige bevel. */
  path: number[];
  pathIdx: number;
  repath: number;
  /** In contact met deze vijandelijke blokken (deze tick). */
  contacts: number[];
  /** Hoofdtegenstander (waar het blok naar draait). */
  primary: number;
  weaponLvl: number;
  armorLvl: number;
  /** Laatste tick met verliezen, en verliezen in totaal. */
  lost: number;
  /** Werd vorige tick in flank of rug aangevallen. */
  flanked: number;
  moving: boolean;
  /** Het huidige bevel komt van de slag-AI (niet van de speler). */
  auto: boolean;
  /** Positie in de slagorde en de hoogte waarop het blok werd opgesteld. */
  line: LineRole;
  homeY: number;
  /** Formatie wisselen: ticks tot het blok klaar is. */
  reform: number;
  /** Terugvallen met het gezicht naar de vijand. */
  withdraw: boolean;
  /** Schade die dit blok deze tick deed en kreeg (voor terugduwen). */
  dealt: number;
}

export interface SideInfo {
  owner: number;
  name: string;
  color: [number, number, number];
  culture: number;
  scouts: boolean;
  ai: boolean;
  startMen: number;
  template: string;
}

export interface Shot {
  x0: number;
  y0: number;
  x1: number;
  y1: number;
  t: number;
  side: number;
}

export type Cause = 'melee' | 'flank' | 'charge' | 'ranged' | 'rout';
export const CAUSES: Cause[] = ['melee', 'flank', 'charge', 'ranged', 'rout'];

/** Wat er gebeurde in de slag (voor de nabespreking). */
export interface BattleEvent {
  tick: number;
  /** Kant die het overkwam. */
  side: 0 | 1;
  kind: 'rout' | 'flank' | 'brace';
  unit: number;
  /** 0 = linkerflank, 1 = midden, 2 = rechterflank (vanuit die kant gezien). */
  zone: 0 | 1 | 2;
}

export interface BattleStats {
  lost: Record<Cause, [number, number]>;
  events: BattleEvent[];
  timeline: { t: number; men: [number, number]; morale: [number, number] }[];
  /** Blokken waarvan een flankaanval al gemeld is. */
  flankSeen: number[];
}

function newStats(): BattleStats {
  const lost = {} as Record<Cause, [number, number]>;
  for (const c of CAUSES) lost[c] = [0, 0];
  return { lost, events: [], timeline: [], flankSeen: [] };
}

function zoneOf(bt: Battle, b: Block): 0 | 1 | 2 {
  const h = bt.field.h;
  const third = b.y < h / 3 ? 0 : b.y > (2 * h) / 3 ? 2 : 1;
  // Kant 0 kijkt naar +x: links is noord (kleine y). Kant 1 kijkt naar -x: links is zuid.
  if (third === 1) return 1;
  return (b.side === 0 ? third : 2 - third) as 0 | 2;
}

export interface Battle {
  stats?: BattleStats;
  field: Field;
  blocks: Block[];
  tick: number;
  phase: 'deploy' | 'fight' | 'done';
  /** 0 of 1 = winnaar, 2 = gelijkspel. */
  winner: number;
  /** Een kant trok zich vrijwillig terug. */
  retreated: number;
  sides: [SideInfo, SideInfo];
  rng: Rng;
  shots: Shot[];
  /** Plaats op de kaart. */
  mapX: number;
  mapY: number;
  place: string;
  /** Richting (radialen) van de as kant 0 → kant 1 op de kaart. */
  axis: number;
}

export function formationOf(b: Block) {
  return BATTLE.formations[b.formation];
}

export function ranksOf(b: Block): number {
  if (b.cls === 'siege') return 1;
  const r = formationOf(b).ranks;
  return b.cls === 'cavalry' ? Math.max(2, Math.round(r / 2)) : r;
}

/** Breedte (langs de front) en diepte in cellen. */
export function sizeOf(b: Block): { w: number; d: number } {
  if (b.cls === 'siege') return { w: 1.6, d: 1.6 };
  const men = Math.max(1, b.men);
  const ranks = Math.min(ranksOf(b), Math.max(1, Math.ceil(men / 2)));
  const spacing = BATTLE.cellsPerMan * (b.cls === 'cavalry' ? 1.7 : 1) * (b.formation === 'loose' ? 1.6 : b.formation === 'wall' ? 0.8 : 1);
  if (b.formation === 'square') {
    const side = Math.sqrt(men) * spacing * 0.9;
    return { w: Math.max(1.2, side), d: Math.max(1.2, side) };
  }
  const perRank = Math.ceil(men / ranks);
  return { w: Math.max(1, perRank * spacing), d: Math.max(0.8, ranks * BATTLE.rankDepth * (b.cls === 'cavalry' ? 1.5 : 1)) };
}

/** Hoe ver de rand van het blok reikt in richting (ux, uy). */
function support(b: Block, ux: number, uy: number): number {
  const { w, d } = sizeOf(b);
  const fx = Math.cos(b.face);
  const fy = Math.sin(b.face);
  return (w / 2) * Math.abs(-fy * ux + fx * uy) + (d / 2) * Math.abs(fx * ux + fy * uy);
}

/** Afstand tussen de randen van twee blokken (negatief = overlap). */
export function gapBetween(a: Block, b: Block, ax = a.x, ay = a.y): number {
  const dx = b.x - ax;
  const dy = b.y - ay;
  const dist = Math.hypot(dx, dy) || 1e-6;
  const ux = dx / dist;
  const uy = dy / dist;
  return dist - support(a, ux, uy) - support(b, -ux, -uy);
}

export type Facing = 'front' | 'flank' | 'rear';

/** Vanuit welke kant wordt `def` aangevallen door een blok op (ax, ay)? */
export function facingOf(def: Block, ax: number, ay: number): Facing {
  if (def.formation === 'square') return 'front';
  const ang = Math.atan2(ay - def.y, ax - def.x);
  let d = Math.abs(normAngle(ang - def.face));
  if (d < (55 * Math.PI) / 180) return 'front';
  if (d > (125 * Math.PI) / 180) return 'rear';
  return 'flank';
}

export function normAngle(a: number): number {
  while (a > Math.PI) a -= Math.PI * 2;
  while (a < -Math.PI) a += Math.PI * 2;
  return a;
}

export function isRanged(b: Block): boolean {
  return b.eff.shoots;
}

export function rangeOf(bt: Battle, b: Block): number {
  const base = BATTLE.range[UNIT_IDS[b.unit]] ?? 12;
  const hill = cellAt(bt.field, b.x, b.y) === C.Hill ? BATTLE.hillRange : 1;
  return base * b.eff.range * hill;
}

export function makeBlock(id: number, side: 0 | 1, owner: number, armyId: number, unit: number, men: number, culture: number, variant: number, weaponLvl = 0, armorLvl = 0, morale = 1): Block {
  const u = UNITS[UNIT_IDS[unit]];
  return {
    id,
    side,
    owner,
    armyId,
    unit,
    cls: u.cls,
    eff: effUnit(unit, culture, variant),
    men,
    startMen: men,
    x: 0,
    y: 0,
    face: side === 0 ? 0 : Math.PI,
    formation: u.cls === 'ranged' ? 'loose' : 'line',
    morale,
    fatigue: 0,
    ammo: BATTLE.ammo,
    order: { kind: 'none' },
    stance: 'free',
    state: 'ok',
    charge: 0,
    runup: BATTLE.chargeRunup,
    reload: id % 10,
    hit: 0,
    path: [],
    pathIdx: 0,
    repath: 0,
    contacts: [],
    primary: -1,
    weaponLvl,
    armorLvl,
    lost: 0,
    flanked: 0,
    moving: false,
    auto: true,
    line: u.cls === 'ranged' ? 'skirm' : u.cls === 'cavalry' ? 'flank' : u.cls === 'siege' ? 'reserve' : 'front',
    homeY: 0,
    reform: 0,
    withdraw: false,
    dealt: 0,
  };
}

export function blockById(bt: Battle, id: number): Block | undefined {
  return bt.blocks.find((b) => b.id === id);
}

export function alive(b: Block): boolean {
  return b.state === 'ok' || b.state === 'rout';
}

// ---------------------------------------------------------------------------
// Zicht
// ---------------------------------------------------------------------------

/** Ziet kant `side` het blok `b`? */
export function visibleTo(bt: Battle, side: number, b: Block): boolean {
  if (b.side === side) return true;
  if (b.state === 'fled' || b.state === 'dead') return false;
  if (bt.phase === 'deploy') return bt.sides[side].scouts;
  const inForest = cellAt(bt.field, b.x, b.y) === C.Forest;
  for (const o of bt.blocks) {
    if (o.side !== side || !alive(o)) continue;
    const d = Math.hypot(o.x - b.x, o.y - b.y);
    if (inForest) {
      if (d <= BATTLE.forestHide + support(b, 1, 0)) return true;
      continue;
    }
    if (d <= (o.unit === 5 ? BATTLE.scoutVision : BATTLE.vision)) return true;
  }
  return false;
}

// ---------------------------------------------------------------------------
// Pad zoeken op het raster
// ---------------------------------------------------------------------------

const heap = new MinHeap(4096);
let gScore = new Float32Array(0);
let came = new Int32Array(0);

function cellSpeed(c: number, cls: UnitClass): number {
  const t = terr(c);
  return cls === 'cavalry' ? Math.min(t.speed, t.cav) : t.speed;
}

export function findCellPath(f: Field, sx: number, sy: number, tx: number, ty: number, cls: UnitClass): number[] {
  const n = f.w * f.h;
  if (gScore.length !== n) {
    gScore = new Float32Array(n);
    came = new Int32Array(n);
  }
  const s0 = Math.min(f.w - 1, Math.max(0, Math.floor(sx))) + Math.min(f.h - 1, Math.max(0, Math.floor(sy))) * f.w;
  let t0 = Math.min(f.w - 1, Math.max(0, Math.floor(tx))) + Math.min(f.h - 1, Math.max(0, Math.floor(ty))) * f.w;
  if (!passableCell(f.cells[t0])) t0 = nearestPassable(f, t0);
  gScore.fill(Infinity);
  came.fill(-1);
  heap.clear();
  gScore[s0] = 0;
  heap.push(0, s0);
  const txc = t0 % f.w;
  const tyc = Math.floor(t0 / f.w);
  let found = false;
  let it = 0;
  while (heap.size && it++ < 8000) {
    const cur = heap.pop();
    if (cur === t0) {
      found = true;
      break;
    }
    const cx = cur % f.w;
    const cy = (cur - cx) / f.w;
    for (let dy = -1; dy <= 1; dy++)
      for (let dx = -1; dx <= 1; dx++) {
        if (!dx && !dy) continue;
        const nx = cx + dx;
        const ny = cy + dy;
        if (nx < 0 || ny < 0 || nx >= f.w || ny >= f.h) continue;
        const ni = ny * f.w + nx;
        const c = f.cells[ni];
        if (!passableCell(c)) continue;
        if (dx && dy && (!passableCell(f.cells[cy * f.w + nx]) || !passableCell(f.cells[ny * f.w + cx]))) continue;
        const g = gScore[cur] + (dx && dy ? 1.414 : 1) / cellSpeed(c, cls);
        if (g < gScore[ni]) {
          gScore[ni] = g;
          came[ni] = cur;
          heap.push(g + Math.hypot(txc - nx, tyc - ny) * 0.9, ni);
        }
      }
  }
  if (!found) return [];
  const path: number[] = [];
  for (let c = t0; c !== s0 && c >= 0; c = came[c]) path.push(c);
  path.reverse();
  // Vereenvoudigen: alleen elke 3e cel en de laatste.
  return path.filter((_, k) => k % 3 === 2 || k === path.length - 1);
}

export function nearestPassable(f: Field, i: number): number {
  const x0 = i % f.w;
  const y0 = Math.floor(i / f.w);
  for (let r = 1; r < 30; r++)
    for (let dy = -r; dy <= r; dy++)
      for (let dx = -r; dx <= r; dx++) {
        if (Math.max(Math.abs(dx), Math.abs(dy)) !== r) continue;
        const x = x0 + dx;
        const y = y0 + dy;
        if (x < 0 || y < 0 || x >= f.w || y >= f.h) continue;
        if (passableCell(f.cells[y * f.w + x])) return y * f.w + x;
      }
  return i;
}

// ---------------------------------------------------------------------------
// Bevelen
// ---------------------------------------------------------------------------

export function orderMove(bt: Battle, b: Block, x: number, y: number, face?: number): void {
  if (!alive(b) || b.state === 'rout') return;
  b.withdraw = false;
  b.order = { kind: 'move', x, y, face };
  b.path = findCellPath(bt.field, b.x, b.y, x, y, b.cls);
  b.pathIdx = 0;
}

export function orderAttack(bt: Battle, b: Block, target: Block): void {
  if (!alive(b) || b.state === 'rout') return;
  b.withdraw = false;
  b.order = { kind: 'attack', target: target.id };
  b.path = findCellPath(bt.field, b.x, b.y, target.x, target.y, b.cls);
  b.pathIdx = 0;
  b.repath = 15;
}

export function orderRetreat(bt: Battle, side: number): void {
  for (const b of bt.blocks) {
    if (b.side !== side || b.state !== 'ok') continue;
    b.order = { kind: 'retreat' };
    const ex = side === 0 ? -3 : bt.field.w + 3;
    b.path = findCellPath(bt.field, b.x, b.y, side === 0 ? 0 : bt.field.w - 1, b.y, b.cls);
    b.path.push(Math.floor(b.y) * bt.field.w + (ex < 0 ? 0 : bt.field.w - 1));
    b.pathIdx = 0;
  }
  bt.retreated = side;
}

/** Kan dit blok deze formatie aannemen? */
export function canFormation(b: Block, f: Formation): boolean {
  if (b.cls === 'siege') return false;
  if (f === 'square') return b.cls === 'infantry';
  if (f === 'wall') return b.cls !== 'cavalry' && (b.eff.shield || b.eff.pike);
  if (f === 'wedge') return b.cls === 'infantry' || (b.cls === 'cavalry' && !isRanged(b));
  return true;
}

/** Wisselt van formatie. Tijdens een gevecht duurt dat even (kwetsbaar). */
export function setFormation(b: Block, f: Formation, instant = false): void {
  if (!canFormation(b, f) || b.formation === f) return;
  b.formation = f;
  if (!instant) b.reform = f === 'square' || f === 'wall' ? BATTLE.reformSlowTicks : BATTLE.reformTicks;
}

/** Terugvallen naar (x, y) met het gezicht naar de vijand. */
export function orderWithdraw(bt: Battle, b: Block, x: number, y: number): void {
  if (b.state !== 'ok') return;
  b.order = { kind: 'move', x, y, face: b.face };
  b.path = [];
  b.pathIdx = 0;
  b.withdraw = true;
}

/** Heeft dit blok een eigen blok vlak achter zich (steun)? */
export function supported(bt: Battle, b: Block): boolean {
  const fx = Math.cos(b.face);
  const fy = Math.sin(b.face);
  for (const o of bt.blocks) {
    if (o === b || o.side !== b.side || o.state !== 'ok') continue;
    const dx = o.x - b.x;
    const dy = o.y - b.y;
    const along = dx * fx + dy * fy;
    const across = Math.abs(-dx * fy + dy * fx);
    if (along < -0.5 && along > -BATTLE.supportRange && across < 3.5) return true;
  }
  return false;
}

// ---------------------------------------------------------------------------
// Schade
// ---------------------------------------------------------------------------

function moraleMult(m: number): number {
  return COMBAT.moraleFloor + (1 - COMBAT.moraleFloor) * Math.max(0, Math.min(1, m));
}

function attackPower(bt: Battle, a: Block, d: Block): number {
  const e = a.eff;
  const ca = cellAt(bt.field, a.x, a.y);
  const cd = cellAt(bt.field, d.x, d.y);
  let p = e.attack * moraleMult(a.morale) * (1 - a.fatigue * BATTLE.fatigueAttack) * (1 + a.weaponLvl * COMBAT.weaponLevelBonus);
  p *= COUNTER[a.unit][d.unit] * e.vs[d.cls];
  if (a.cls === 'cavalry') p *= terr(cd).cav;
  if (ca === C.Forest) p *= e.forest;
  if (ca === C.Hill) p *= e.hills;
  if (cd === C.Hill && ca !== C.Hill) p *= BATTLE.uphillMult;
  return p;
}

function mitigationOf(bt: Battle, d: Block, a: Block, ranged: boolean, facing: Facing = 'front'): number {
  const e = d.eff;
  const armor = Math.max(0, e.armor + d.armorLvl * COMBAT.armorLevelBonus - a.eff.pierce);
  const cd = cellAt(bt.field, d.x, d.y);
  const f = formationOf(d);
  let m = (1 + e.defense * COMBAT.defenseWeight) * (1 + armor * COMBAT.armorWeight) * terr(cd).def * UNITS[UNIT_IDS[d.unit]].hp;
  // Schildmuur en wig zijn alleen van voren sterk; een pikenhaag heeft geen schilden.
  const weak = facing !== 'front' && (d.formation === 'wall' || d.formation === 'wedge');
  let fr = weak ? BATTLE.weakFlankRanged : f.rangedTaken;
  if (d.formation === 'wall' && !e.shield) fr = 1;
  const fd = weak ? BATTLE.weakFlankDefense : f.defense;
  if (ranged) {
    m /= e.rangedTaken * fr;
    if (cd === C.Forest) m *= 1.6;
  } else m *= fd;
  if (d.reform > 0) m *= BATTLE.reformDefense;
  return m;
}

/** Hoeveel man van `a` vechten mee tegen `d` (frontbreedte). */
function fightingMen(a: Block, facing: Facing): number {
  if (a.cls === 'siege') return a.men;
  const perRank = a.men / Math.min(ranksOf(a), Math.max(1, a.men / 2));
  let n = Math.min(a.men, perRank * BATTLE.fightingRanks);
  if (a.formation === 'square') n = Math.min(a.men, perRank * 4) / 2;
  if (a.withdraw) n *= BATTLE.withdrawFight;
  // Wie in flank of rug zit, vecht maar half terug.
  if (facing === 'flank') n *= 0.5;
  if (facing === 'rear') n *= 0.25;
  return n;
}

function braced(d: Block, facing: Facing): boolean {
  if (d.state !== 'ok' || facing !== 'front' || d.reform > 0 || d.withdraw) return false;
  return d.formation === 'square' || d.formation === 'wall' || d.unit === 1 || d.eff.vs.cavalry >= 1.4;
}

interface Hit {
  target: Block;
  men: number;
  morale: number;
  ranged?: boolean;
  cause: Cause;
}

function meleeHits(bt: Battle, out: Hit[]): void {
  const bs = bt.blocks;
  for (const a of bs) {
    a.contacts.length = 0;
  }
  for (let i = 0; i < bs.length; i++) {
    const a = bs[i];
    if (!alive(a)) continue;
    for (let j = i + 1; j < bs.length; j++) {
      const b = bs[j];
      if (b.side === a.side || !alive(b)) continue;
      if (Math.abs(a.x - b.x) > 12 || Math.abs(a.y - b.y) > 12) continue;
      if (gapBetween(a, b) < 0.45) {
        a.contacts.push(b.id);
        b.contacts.push(a.id);
      }
    }
  }
  for (const a of bs) {
    if (a.state !== 'ok' || !a.contacts.length) continue;
    const split = 1 / a.contacts.length;
    for (const id of a.contacts) {
      const d = blockById(bt, id)!;
      // Vanuit welke kant raakt a het doelwit, en hoe staat a zelf tegenover d?
      const facingD = facingOf(d, a.x, a.y);
      const facingA = facingOf(a, d.x, d.y);
      let p = attackPower(bt, a, d) * fightingMen(a, facingA) * split;
      if (isRanged(a)) p *= 0.55;
      let mor = 0;
      if (facingD === 'flank') {
        p *= BATTLE.flankMult;
        mor += BATTLE.flankMorale;
      } else if (facingD === 'rear') {
        p *= BATTLE.rearMult;
        mor += BATTLE.rearMorale;
      }
      if (d.state === 'rout') p *= BATTLE.routTakenMult;
      // Charge: ruiters die op snelheid inslaan.
      const wedge = a.formation === 'wedge' && facingA === 'front';
      if (a.cls === 'cavalry' && braced(d, facingD)) p *= a.charge > 0 ? (d.eff.pike ? 0.45 : 0.6) : 0.75;
      else if (a.charge > 0) p *= BATTLE.chargeMult * a.eff.charge * (wedge ? BATTLE.wedgeCharge : 1);
      else if (wedge && a.cls === 'infantry') p *= BATTLE.wedgeAttack;
      // Een charge in gezette speren: de ruiters krijgen het terug.
      if (d.charge > 0 && d.cls === 'cavalry' && braced(a, facingA)) p *= BATTLE.braceMult * (a.eff.pike ? BATTLE.pikeBrace : 1);
      const men = (p * BATTLE.rate) / mitigationOf(bt, d, a, false, facingD);
      a.dealt += men;
      const cause: Cause = d.state === 'rout' ? 'rout' : a.charge > 0 && a.cls === 'cavalry' ? 'charge' : facingD !== 'front' ? 'flank' : 'melee';
      // Een charge die op gezette speren breekt: één keer melden per charge.
      if (a.charge === BATTLE.chargeTicks && a.cls === 'cavalry' && braced(d, facingD) && bt.stats) bt.stats.events.push({ tick: bt.tick, side: a.side, kind: 'brace', unit: a.unit, zone: zoneOf(bt, a) });
      out.push({ target: d, men, morale: mor * a.eff.moraleDmg, cause });
    }
  }
}

function between(bt: Battle, a: Block, d: Block): boolean {
  for (const o of bt.blocks) {
    if (o === a || o.side !== a.side || !alive(o)) continue;
    // Afstand van o tot het lijnstuk a→d.
    const vx = d.x - a.x;
    const vy = d.y - a.y;
    const len2 = vx * vx + vy * vy || 1;
    const t = ((o.x - a.x) * vx + (o.y - a.y) * vy) / len2;
    if (t <= 0.1 || t >= 0.9) continue;
    const px = a.x + vx * t - o.x;
    const py = a.y + vy * t - o.y;
    if (px * px + py * py < 2.5) return true;
  }
  return false;
}

export function rangedTarget(bt: Battle, a: Block): Block | null {
  const r = rangeOf(bt, a);
  if (a.order.kind === 'attack') {
    const t = blockById(bt, a.order.target);
    if (t && alive(t) && Math.hypot(t.x - a.x, t.y - a.y) <= r && visibleTo(bt, a.side, t)) return t;
  }
  let best: Block | null = null;
  let bd = r;
  for (const b of bt.blocks) {
    if (b.side === a.side || !alive(b)) continue;
    const d = Math.hypot(b.x - a.x, b.y - a.y) + (b.state === 'rout' ? 6 : 0);
    if (d < bd && visibleTo(bt, a.side, b)) {
      bd = d;
      best = b;
    }
  }
  return best;
}

function rangedHits(bt: Battle, out: Hit[]): void {
  const period = Math.round(10 / BATTLE.fireRate);
  for (const a of bt.blocks) {
    if (a.state !== 'ok' || !isRanged(a) || a.ammo <= 0 || a.contacts.length) continue;
    if (++a.reload < period) continue;
    if (a.moving && a.cls !== 'cavalry') continue;
    const t = rangedTarget(bt, a);
    if (!t) continue;
    a.reload = 0;
    a.ammo--;
    if (a.cls !== 'cavalry') a.face = turnToward(a.face, Math.atan2(t.y - a.y, t.x - a.x), 0.6);
    let p = attackPower(bt, a, t) * a.men * BATTLE.rangedRate;
    if (between(bt, a, t)) p *= BATTLE.overheadMult;
    const dist = Math.hypot(t.x - a.x, t.y - a.y);
    p *= 1.15 - 0.35 * (dist / rangeOf(bt, a));
    out.push({ target: t, men: p / mitigationOf(bt, t, a, true, facingOf(t, a.x, a.y)), morale: 0.002 * a.eff.moraleDmg, ranged: true, cause: 'ranged' });
    bt.shots.push({ x0: a.x, y0: a.y, x1: t.x + (bt.rng.next() - 0.5) * 1.5, y1: t.y + (bt.rng.next() - 0.5) * 1.5, t: 0, side: a.side });
  }
}

// ---------------------------------------------------------------------------
// Beweging
// ---------------------------------------------------------------------------

function turnToward(cur: number, want: number, maxStep: number): number {
  const d = normAngle(want - cur);
  if (Math.abs(d) <= maxStep) return want;
  return cur + Math.sign(d) * maxStep;
}

function turnRate(b: Block): number {
  if (b.formation === 'square') return 0;
  // Een gesloten schildmuur draait traag: daarom is haar flank kwetsbaar.
  if (b.formation === 'wall') return 0.35 / 10;
  return (b.cls === 'cavalry' ? 2.4 : 1.4) / 10;
}

export function speedOf(bt: Battle, b: Block): number {
  const c = cellAt(bt.field, b.x, b.y);
  let v = b.eff.speed * BATTLE.cellsPerSec * formationOf(b).speed * cellSpeed(c, b.cls) * (1 - b.fatigue * BATTLE.fatigueSpeed);
  if (bt.sides[b.side].culture === 4 && (c === C.Swamp || c === C.Ford)) v *= 1.1;
  if (b.state === 'rout') v = Math.max(v, b.eff.speed * BATTLE.cellsPerSec * 0.8) * 1.1;
  if (b.order.kind === 'retreat') v *= 1.05;
  return v / 10;
}

function goal(bt: Battle, b: Block): { x: number; y: number } | null {
  if (b.state === 'rout') return { x: b.side === 0 ? -4 : bt.field.w + 4, y: b.y };
  if (b.order.kind === 'move') return { x: b.order.x, y: b.order.y };
  if (b.order.kind === 'retreat') return { x: b.side === 0 ? -4 : bt.field.w + 4, y: b.y };
  if (b.order.kind === 'attack') {
    const t = blockById(bt, b.order.target);
    if (!t || !alive(t)) {
      b.order = { kind: 'none' };
      return null;
    }
    if (isRanged(b) && Math.hypot(t.x - b.x, t.y - b.y) < rangeOf(bt, b) * 0.9) return null;
    return { x: t.x, y: t.y };
  }
  return null;
}

function moveBlock(bt: Battle, b: Block): void {
  b.moving = false;
  if (!alive(b)) return;
  const engaged = b.contacts.length > 0 && b.state === 'ok';
  // Draaien naar de hoofdtegenstander.
  if (engaged) {
    if (!b.contacts.includes(b.primary)) {
      // Kies wie het meest recht voor ons staat.
      let best = b.contacts[0];
      let bd = Infinity;
      for (const id of b.contacts) {
        const o = blockById(bt, id)!;
        const d = Math.abs(normAngle(Math.atan2(o.y - b.y, o.x - b.x) - b.face));
        if (d < bd) {
          bd = d;
          best = id;
        }
      }
      b.primary = best;
    }
    const p = blockById(bt, b.primary)!;
    if (!b.withdraw) b.face = turnToward(b.face, Math.atan2(p.y - b.y, p.x - b.x), turnRate(b) * 0.25);
    b.runup = 0;
    if (b.order.kind !== 'retreat' && !b.withdraw) return;
  } else b.primary = -1;
  if (b.reform > 0 && b.state === 'ok') return;
  // Terugvallen: achteruit lopen, gezicht naar de vijand.
  if (b.withdraw && b.order.kind === 'move') {
    const dx = b.order.x - b.x;
    const dy = b.order.y - b.y;
    const d = Math.hypot(dx, dy);
    if (d < 0.2) {
      b.withdraw = false;
      b.order = { kind: 'none' };
      return;
    }
    const st = Math.min(d, speedOf(bt, b) * BATTLE.withdrawSpeed);
    const nx = b.x + (dx / d) * st;
    const ny = b.y + (dy / d) * st;
    if (passableCell(cellAt(bt.field, nx, ny))) {
      b.x = nx;
      b.y = ny;
      b.moving = true;
    } else {
      b.withdraw = false;
      b.order = { kind: 'none' };
    }
    return;
  }
  const g = goal(bt, b);
  if (!g) {
    if (b.order.kind === 'move' && b.order.face !== undefined) b.face = turnToward(b.face, b.order.face, turnRate(b));
    return;
  }
  // Volgend punt op het pad, of rechtstreeks.
  let tx = g.x;
  let ty = g.y;
  if (b.order.kind === 'attack' && --b.repath <= 0) {
    b.path = findCellPath(bt.field, b.x, b.y, g.x, g.y, b.cls);
    b.pathIdx = 0;
    b.repath = 15;
  }
  while (b.pathIdx < b.path.length) {
    const c = b.path[b.pathIdx];
    const cx = (c % bt.field.w) + 0.5;
    const cy = Math.floor(c / bt.field.w) + 0.5;
    if (Math.hypot(cx - b.x, cy - b.y) < 0.8 && b.pathIdx < b.path.length - 1) {
      b.pathIdx++;
      continue;
    }
    if (b.pathIdx < b.path.length - 1 || b.order.kind !== 'move') {
      tx = cx;
      ty = cy;
    }
    break;
  }
  if (b.order.kind === 'attack' && b.pathIdx >= b.path.length - 1) {
    tx = g.x;
    ty = g.y;
  }
  const dx = tx - b.x;
  const dy = ty - b.y;
  const dist = Math.hypot(dx, dy);
  if (dist < 0.15) {
    if (b.order.kind === 'move' && b.pathIdx >= b.path.length - 1) {
      b.x = g.x;
      b.y = g.y;
      if (b.order.face === undefined) b.order = { kind: 'none' };
    }
    return;
  }
  const want = Math.atan2(dy, dx);
  const tr = b.state === 'rout' ? Math.PI : turnRate(b);
  if (tr === 0) return;
  b.face = turnToward(b.face, want, tr);
  // Eerst draaien, dan lopen (behalve vluchters).
  if (b.state === 'ok' && Math.abs(normAngle(want - b.face)) > 1.2) return;
  let step = Math.min(dist, speedOf(bt, b));
  // Niet in een vijand lopen: tot op contactafstand en dan stoppen.
  if (b.state === 'ok' && b.order.kind !== 'retreat') {
    for (const o of bt.blocks) {
      if (o.side === b.side || !alive(o)) continue;
      if (Math.abs(o.x - b.x) > 14 || Math.abs(o.y - b.y) > 14) continue;
      const before = gapBetween(b, o);
      const after = gapBetween(b, o, b.x + (dx / dist) * step, b.y + (dy / dist) * step);
      if (after < 0.3 && after < before) {
        const allowed = Math.max(0, before - 0.3) * 0.9;
        if (allowed < 0.02) return;
        step = Math.min(step, allowed);
      }
    }
  }
  const nx = b.x + (dx / dist) * step;
  const ny = b.y + (dy / dist) * step;
  if (!passableCell(cellAt(bt.field, nx, ny)) && nx > 0 && ny > 0 && nx < bt.field.w && ny < bt.field.h) {
    b.repath = 0;
    if (b.order.kind === 'move') {
      b.path = findCellPath(bt.field, b.x, b.y, b.order.x, b.order.y, b.cls);
      b.pathIdx = 0;
    }
    return;
  }
  b.x = nx;
  b.y = ny;
  b.moving = true;
  b.runup += step;
}

/** Eigen blokken duwen elkaar zachtjes uit elkaar. */
function separate(bt: Battle): void {
  const bs = bt.blocks;
  for (let i = 0; i < bs.length; i++) {
    const a = bs[i];
    if (a.state !== 'ok') continue;
    for (let j = i + 1; j < bs.length; j++) {
      const b = bs[j];
      if (b.side !== a.side || b.state !== 'ok') continue;
      if (Math.abs(a.x - b.x) > 10 || Math.abs(a.y - b.y) > 10) continue;
      const g = gapBetween(a, b);
      if (g >= -0.2) continue;
      const dx = b.x - a.x || 0.01;
      const dy = b.y - a.y || 0.01;
      const d = Math.hypot(dx, dy);
      const push = Math.min(0.12, -g * 0.1);
      const am = a.moving || a.contacts.length ? 0.3 : 1;
      const bm = b.moving || b.contacts.length ? 0.3 : 1;
      if (passableCell(cellAt(bt.field, a.x - (dx / d) * push, a.y - (dy / d) * push))) {
        a.x -= (dx / d) * push * am;
        a.y -= (dy / d) * push * am;
      }
      if (passableCell(cellAt(bt.field, b.x + (dx / d) * push, b.y + (dy / d) * push))) {
        b.x += (dx / d) * push * bm;
        b.y += (dy / d) * push * bm;
      }
    }
  }
}

// ---------------------------------------------------------------------------
// Moraal
// ---------------------------------------------------------------------------

/**
 * Terugduwen: wie in een duel duidelijk meer schade doet, drukt de vijand
 * achteruit en volgt. Een schildmuur of kring laat zich nauwelijks duwen.
 */
function pushBack(bt: Battle): void {
  for (const a of bt.blocks) {
    if (a.state !== 'ok' || a.contacts.length !== 1) continue;
    const d = blockById(bt, a.contacts[0])!;
    if (d.state !== 'ok' || d.contacts.length === 0) continue;
    const ratio = a.dealt / Math.max(0.02, d.dealt / Math.max(1, d.contacts.length));
    if (ratio < 1.3 || a.reform > 0) continue;
    let push = Math.min(BATTLE.pushMax, BATTLE.pushRate * (ratio - 1));
    if (d.formation === 'wall' || d.formation === 'square') push *= BATTLE.wallPush;
    const dx = d.x - a.x;
    const dy = d.y - a.y;
    const dist = Math.hypot(dx, dy) || 1;
    const nx = d.x + (dx / dist) * push;
    const ny = d.y + (dy / dist) * push;
    if (!passableCell(cellAt(bt.field, nx, ny))) continue;
    d.x = nx;
    d.y = ny;
    a.x += (dx / dist) * push;
    a.y += (dy / dist) * push;
  }
}

function startRout(bt: Battle, b: Block): void {
  if (b.state !== 'ok') return;
  b.state = 'rout';
  bt.stats?.events.push({ tick: bt.tick, side: b.side, kind: 'rout', unit: b.unit, zone: zoneOf(bt, b) });
  b.charge = 0;
  b.withdraw = false;
  b.reform = 0;
  b.order = { kind: 'none' };
  b.path = [];
  // Kettingreactie: buren schrikken.
  for (const o of bt.blocks) {
    if (o.side !== b.side || o.state !== 'ok') continue;
    const d = Math.hypot(o.x - b.x, o.y - b.y);
    if (d < BATTLE.panicRange) o.morale -= BATTLE.panicHit * (1 - d / BATTLE.panicRange) * o.eff.moraleLoss;
  }
}

// ---------------------------------------------------------------------------
// Tick
// ---------------------------------------------------------------------------

const hits: Hit[] = [];

export function battleTick(bt: Battle): void {
  if (bt.phase !== 'fight') return;
  bt.tick++;
  const st = (bt.stats ??= newStats());
  if (bt.tick % 20 === 1) st.timeline.push({ t: bt.tick, men: [sideMen(bt, 0, true), sideMen(bt, 1, true)], morale: [sideMorale(bt, 0), sideMorale(bt, 1)] });
  hits.length = 0;
  for (const b of bt.blocks) b.dealt = 0;
  meleeHits(bt, hits);
  rangedHits(bt, hits);
  // Verliezen toepassen.
  const lostNow = new Map<number, number>();
  for (const h of hits) {
    const t = h.target;
    const men = Math.min(t.men, h.men);
    t.men -= men;
    t.hit = 4;
    st.lost[h.cause][t.side] += men;
    if (h.cause === 'flank' && t.state === 'ok' && !st.flankSeen.includes(t.id)) {
      st.flankSeen.push(t.id);
      st.events.push({ tick: bt.tick, side: t.side, kind: 'flank', unit: t.unit, zone: zoneOf(bt, t) });
    }
    lostNow.set(t.id, (lostNow.get(t.id) ?? 0) + men);
    if (h.morale) {
      t.morale -= h.morale * t.eff.moraleLoss;
      if (!h.ranged) t.flanked = 3;
    }
  }
  for (const b of bt.blocks) {
    if (!alive(b)) continue;
    const lost = lostNow.get(b.id) ?? 0;
    if (lost > 0 && b.state === 'ok') {
      const frac = lost / Math.max(1, b.men + lost);
      // Steun van een blok erachter: minder moraalverlies.
      const sup = supported(bt, b) ? BATTLE.supportMorale : 1;
      b.morale -= (frac * BATTLE.moraleLoss * b.eff.moraleLoss + 0.0006) * sup;
    }
    if (b.reform > 0) b.reform--;
    if (b.men < 1) {
      b.men = 0;
      b.state = 'dead';
      continue;
    }
    // Charge.
    if (b.charge > 0) b.charge--;
    if (b.cls === 'cavalry' && b.state === 'ok' && b.contacts.length && b.runup >= BATTLE.chargeRunup && !isRanged(b)) {
      b.charge = BATTLE.chargeTicks;
      b.runup = 0;
    }
    if (b.hit > 0) b.hit--;
    if (b.flanked > 0) b.flanked--;
    // Vermoeidheid.
    const fat = b.eff.fatigue / 10;
    if (b.contacts.length) b.fatigue += BATTLE.fatigueFight * fat;
    else if (b.moving) b.fatigue += BATTLE.fatigueMove * fat * (b.formation === 'column' ? 0.6 : 1);
    else b.fatigue -= BATTLE.fatigueRest / 10;
    b.fatigue = Math.max(0, Math.min(1, b.fatigue));
    if (b.state === 'ok' && b.morale < BATTLE.routMorale) startRout(bt, b);
    else if (b.state === 'rout') {
      // Herstellen als niemand achtervolgt.
      let chased = false;
      for (const o of bt.blocks) if (o.side !== b.side && o.state === 'ok' && Math.hypot(o.x - b.x, o.y - b.y) < 10) chased = true;
      if (!chased) {
        b.morale += BATTLE.rallyPerSec / 10;
        if (b.morale >= BATTLE.rallyMorale) {
          b.state = 'ok';
          b.order = { kind: 'none' };
          b.stance = bt.sides[b.side].ai ? 'free' : 'hold';
        }
      }
    } else if (b.state === 'ok' && !b.contacts.length) {
      // Rusten zonder vijand in de buurt (tweede linie, reserve).
      let calm = true;
      for (const o of bt.blocks) if (o.side !== b.side && o.state === 'ok' && Math.abs(o.x - b.x) < BATTLE.restRange && Math.hypot(o.x - b.x, o.y - b.y) < BATTLE.restRange) calm = false;
      if (calm && b.morale < 0.9) b.morale = Math.min(0.9, b.morale + BATTLE.restMorale / 10);
      else b.morale = Math.min(1, b.morale + 0.002 / 10);
    }
  }
  pushBack(bt);
  for (const b of bt.blocks) moveBlock(bt, b);
  separate(bt);
  // Wie de rand bereikt, verlaat het veld.
  for (const b of bt.blocks) {
    if (!alive(b)) continue;
    if (b.x < -1.5 || b.x > bt.field.w + 1.5 || ((b.state === 'rout' || b.order.kind === 'retreat') && (b.x < 0.6 || b.x > bt.field.w - 0.6))) b.state = 'fled';
  }
  for (const s of bt.shots) s.t += 0.1;
  bt.shots = bt.shots.filter((s) => s.t < 0.5);
  checkEnd(bt);
}

export function sideMen(bt: Battle, side: number, onlyOk = false): number {
  let n = 0;
  for (const b of bt.blocks) if (b.side === side && (onlyOk ? b.state === 'ok' : alive(b))) n += b.men;
  return n;
}

export function sideMorale(bt: Battle, side: number): number {
  let m = 0;
  let n = 0;
  for (const b of bt.blocks)
    if (b.side === side && alive(b)) {
      m += b.morale * b.men;
      n += b.men;
    }
  return n ? m / n : 0;
}

function checkEnd(bt: Battle): void {
  const a = bt.blocks.some((b) => b.side === 0 && b.state === 'ok');
  const b = bt.blocks.some((b) => b.side === 1 && b.state === 'ok');
  if (a && b && bt.tick < BATTLE.maxSec * 10) return;
  bt.phase = 'done';
  bt.winner = a && !b ? 0 : b && !a ? 1 : 2;
}
