import {
  BuildingType,
  CASTLE,
  FACTION_STYLES,
  NEUTRAL_COLOR,
  ResKey,
  SETTLEMENT_TIERS,
  START_RESOURCES,
  UNIT_COUNT,
  UnitId,
  WALLS,
} from '../config/balance';
import { Rng } from '../core/rng';
import { GameMap } from '../world/map';

export type Resources = Record<ResKey, number>;
/** Samenstelling van een leger: aantallen per eenheidstype (index = U[...]). */
export type Comp = number[];

export function emptyComp(): Comp {
  return new Array(UNIT_COUNT).fill(0);
}
export function compTotal(c: Comp): number {
  let n = 0;
  for (let i = 0; i < c.length; i++) n += c[i];
  return n;
}

export interface Expansion {
  id: number;
  points: number;
  tx: number;
  ty: number;
  ox: number;
  oy: number;
  carry: number;
  frontier: number[];
  inFrontier: Set<number>;
  wide: boolean;
}

export interface AIState {
  nextThink: number;
  aggression: number;
  economy: number;
  targetSettlement: number;
  lastAttackTick: number;
  buildOrderIndex: number;
  /** Grensoorlog: tot deze tick blijft het veldleger aan het front. */
  raidUntil: number;
  /** Laatste veldtochtdoel (voor voorraadschuren). */
  campaign: { x: number; y: number } | null;
}

export interface Faction {
  id: number;
  name: string;
  color: [number, number, number];
  emblem: number;
  isPlayer: boolean;
  alive: boolean;
  res: Resources;
  /** Productie/verbruik per seconde (laatste berekening, voor de HUD). */
  rates: Resources;
  unrest: number;
  starving: boolean;
  unpaid: boolean;
  weaponLvl: number;
  armorLvl: number;
  capitalId: number;
  expansions: Expansion[];
  ai: AIState | null;
  landTiles: number;
}

export interface RecruitOrder {
  unit: UnitId;
  count: number;
  ticksLeft: number;
  ticksTotal: number;
}

export interface Settlement {
  id: number;
  name: string;
  x: number;
  y: number;
  owner: number;
  tier: number;
  pop: number;
  walls: number;
  wallHp: number;
  queue: RecruitOrder[];
  garrisonId: number;
  /** Ticks dat de nederzetting nog onrustig is na verovering. */
  capturedTicks: number;
  /** Herberg: extra rekruteersnelheid (gecachet). */
  tavernBonus?: number;
}

export interface Building {
  id: number;
  type: BuildingType;
  x: number;
  y: number;
  owner: number;
  level: number;
  /** Ticks tot de bouw/upgrade klaar is (0 = klaar). */
  buildLeft: number;
  buildTotal: number;
  /** Bij een upgrade blijft het gebouw op het oude niveau werken. */
  upgrading: boolean;
  hp: number;
  /** Ticks met verminderde productie na inname. */
  penalty: number;
  /** Burcht: muurpunten. */
  wallHp: number;
  garrisonId: number;
}

export type Stance = 'hold' | 'attack' | 'plunder';

export interface Army {
  id: number;
  owner: number;
  /** Huidige tegel. */
  x: number;
  y: number;
  /** Volgende tegel op het pad en voortgang daarheen (0..1). */
  nx: number;
  ny: number;
  progress: number;
  comp: Comp;
  morale: number;
  supply: number;
  stance: Stance;
  target: { x: number; y: number } | null;
  path: number[];
  pathIdx: number;
  /** Doel-nederzetting (aanval op gehucht/stad) of -1. */
  targetSettlement: number;
  /** -1 voor veldlegers, anders het id van de nederzetting/burcht. */
  garrisonOf: number;
  garrisonKind: 'settlement' | 'castle' | null;
  routTicks: number;
  combatTicks: number;
  inCombat: boolean;
  visible: boolean;
  repathAt: number;
}

export interface GameEvent {
  tick: number;
  text: string;
  faction: number;
  x?: number;
  y?: number;
}

export interface GameState {
  map: GameMap;
  rng: Rng;
  seed: number;
  tick: number;
  nextId: number;
  playerId: number;
  factions: Faction[];
  settlements: Settlement[];
  buildings: Map<number, Building>;
  armies: Map<number, Army>;
  /** Afstand (tegels) tot de dichtstbijzijnde eigen invloed; 0 = binnen invloed. */
  supportDist: Uint16Array;
  /** Bevoorradingskost vanaf eigen bron (alleen geldig voor de eigenaar van de tegel). */
  supplyCost: Float32Array;
  /** Tegels die door een leger worden vastgehouden (factie-id). */
  held: Uint8Array;
  /** Tegels in de beschermingszone van een fort (factie-id). */
  fortZone: Uint8Array;
  /** Betwiste tegels (ticks resterend), voor arcering. */
  contested: Uint16Array;
  /** Tegels die opnieuw getekend moeten worden. */
  dirty: Uint8Array;
  dirtyList: number[];
  /** Tegels waarvan het terrein (weg/brug) veranderde. */
  terrainDirty: number[];
  events: GameEvent[];
  winner: number;
  ended: boolean;
  difficulty: string;
  /** Wordt op true gezet als invloedsbronnen veranderen. */
  influenceDirty: boolean;
  /** Aantal bewoonbare landtegels (voor de overwinningsvoorwaarde). */
  totalLand: number;
}

export function newId(s: GameState): number {
  return s.nextId++;
}

export function makeFaction(id: number, isPlayer: boolean): Faction {
  const st = id === 0 ? { name: 'Neutraal', color: NEUTRAL_COLOR, emblem: 0 } : FACTION_STYLES[(id - 1) % FACTION_STYLES.length];
  return {
    id,
    name: st.name,
    color: st.color,
    emblem: st.emblem,
    isPlayer,
    alive: true,
    res: { ...START_RESOURCES },
    rates: { food: 0, wood: 0, stone: 0, iron: 0, gold: 0 },
    unrest: 0,
    starving: false,
    unpaid: false,
    weaponLvl: 0,
    armorLvl: 0,
    capitalId: -1,
    expansions: [],
    ai: null,
    landTiles: 0,
  };
}

export function createState(map: GameMap, seed: number, factionCount: number, playerId = 1): GameState {
  const factions: Faction[] = [];
  for (let i = 0; i <= factionCount; i++) factions.push(makeFaction(i, i === playerId));
  factions[0].alive = false;
  return {
    map,
    rng: new Rng(seed ^ 0xabcdef),
    seed,
    tick: 0,
    nextId: 1,
    playerId,
    factions,
    settlements: [],
    buildings: new Map(),
    armies: new Map(),
    supportDist: new Uint16Array(map.size).fill(65535),
    supplyCost: new Float32Array(map.size).fill(Infinity),
    held: new Uint8Array(map.size),
    fortZone: new Uint8Array(map.size),
    contested: new Uint16Array(map.size),
    dirty: new Uint8Array(map.size),
    dirtyList: [],
    terrainDirty: [],
    events: [],
    winner: 0,
    ended: false,
    difficulty: 'normaal',
    influenceDirty: true,
    totalLand: 1,
  };
}

export function markDirty(s: GameState, i: number): void {
  if (!s.dirty[i]) {
    s.dirty[i] = 1;
    s.dirtyList.push(i);
  }
}

/** Zet eigenaar van een tegel en markeer de tegel + buren voor hertekenen (randen). */
export function setOwner(s: GameState, i: number, owner: number, control: number): void {
  const m = s.map;
  const prev = m.owner[i];
  m.owner[i] = owner;
  m.control[i] = control;
  if (prev === owner) return;
  if (prev) s.factions[prev].landTiles--;
  if (owner) s.factions[owner].landTiles++;
  markDirty(s, i);
  const x = i % m.w;
  if (x > 0) markDirty(s, i - 1);
  if (x < m.w - 1) markDirty(s, i + 1);
  if (i >= m.w) markDirty(s, i - m.w);
  if (i + m.w < m.size) markDirty(s, i + m.w);
}

export function log(s: GameState, faction: number, text: string, x?: number, y?: number): void {
  s.events.push({ tick: s.tick, text, faction, x, y });
  if (s.events.length > 200) s.events.splice(0, s.events.length - 200);
}

export function settlementRadius(st: Settlement): number {
  return SETTLEMENT_TIERS[st.tier].radius;
}

export function wallDef(st: Settlement): number {
  return st.walls > 0 && st.wallHp > 0 ? WALLS[st.walls].defense : 1;
}

export function castleName(b: Building): string {
  return CASTLE.names[b.level] ?? 'Burcht';
}

export function getArmy(s: GameState, id: number): Army | undefined {
  return id >= 0 ? s.armies.get(id) : undefined;
}

export function distSq(ax: number, ay: number, bx: number, by: number): number {
  const dx = ax - bx;
  const dy = ay - by;
  return dx * dx + dy * dy;
}

/** Positie van een leger met interpolatie (voor rendering en afstanden). */
export function armyPos(a: Army): { x: number; y: number } {
  return { x: a.x + (a.nx - a.x) * a.progress + 0.5, y: a.y + (a.ny - a.y) * a.progress + 0.5 };
}
