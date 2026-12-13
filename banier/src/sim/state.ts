import { tr } from '../i18n';
import {
  BuildingType,
  CASTLE,
  CULTURES,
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
  /** Volgende tick waarop de AI aan diplomatie denkt. */
  nextDiplo: number;
  /** Hoe vaak de AI geen vrij land meer vond om naar uit te breiden (ingesloten). */
  stuck?: number;
}

/** Aanvalsgolf (spelstijl Territoriaal). */
export interface Wave {
  id: number;
  troops: number;
  /** Troepen bij vertrek (voor de weergave). */
  sent: number;
  tx: number;
  ty: number;
  ox: number;
  oy: number;
  carry: number;
  frontier: number[];
  inFrontier: Set<number>;
  wide: boolean;
}

export interface Faction {
  id: number;
  /** Territoriaal: troepen, plafond, groei per seconde, lopende golven. */
  troops?: number;
  troopCap?: number;
  troopGrowth?: number;
  /** Territoriaal: troepen die nu in veldlegers zitten. */
  armyTroops?: number;
  waves?: Wave[];
  /** Markthandel: prijsdruk per grondstof (koop > 0, verkoop < 0). */
  exPressure?: Record<string, number>;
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
  /** Leger waar nieuwe rekruten naartoe marcheren (-1 = blijven bij de nederzetting). */
  rallyArmy: number;
  /** Teller voor legernamen. */
  armyCount: number;
  /** Cultuur (index in CULTURES, -1 = geen). */
  culture: number;
  /** Gekozen uitrusting per eenheidstype (index in VARIANTS). */
  variants: number[];
  /** Leenheer (0 = onafhankelijk). */
  overlord?: number;
  /** Tick waarop deze factie vazal werd. */
  vassalSince?: number;
}

export interface RecruitOrder {
  unit: UnitId;
  count: number;
  ticksLeft: number;
  ticksTotal: number;
  /** Leger waar deze compagnie zich bij voegt (-1 = geen). */
  armyId: number;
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
  /** Aantal opgeroepen boeren (heerban) dat van hier komt en nog onder de wapens is. */
  levied: number;
  /** Tick tot wanneer er geen nieuwe heerban kan worden opgeroepen. */
  levyCooldown: number;
  /** Gecachete landopbrengst per seconde en aantal bewerkte tegels. */
  landYield: Resources;
  landWorked: number;
  landTiles: number;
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
  /** Haven: schepen in aanbouw (aantal) en resterende ticks voor het eerste. */
  shipQueue?: number;
  shipLeft?: number;
}

/** Vloot oorlogsschepen. */
export interface Fleet {
  id: number;
  owner: number;
  x: number;
  y: number;
  nx: number;
  ny: number;
  progress: number;
  path: number[];
  pathIdx: number;
  /** Totale scheepspunten; schepen = ceil(hp / NAVAL.ship.hp). */
  hp: number;
  ships: number;
  target: { x: number; y: number } | null;
  name: string;
  inCombat: boolean;
  visible: boolean;
  /** Haven waar de vloot vandaan komt (id), voor herstel en terugkeer. */
  home: number;
}

export type Stance = 'hold' | 'attack' | 'plunder';

export interface Army {
  id: number;
  /** Ingegraven (0..1): groeit als het leger stilstaat. */
  dig?: number;
  /** Wordt uit twee richtingen aangevallen (dit gevechtstick). */
  flanked?: boolean;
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
  /** Territoriaal: landingsleger dat bij aankomst een golf wordt. */
  landing?: boolean;
  /** Ticks dat het leger voor vijandelijk land wacht zonder dat de tegel valt. */
  blocked?: number;
  /** Doel waar dit leger net op vastliep: de AI kiest het een tijdje niet opnieuw. */
  avoid?: { x: number; y: number; until: number };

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
  name: string;
  /** Versterking: marcheert naar dit leger en voegt zich erbij (-1 = geen). */
  joinId: number;
  /** Achtervolgt dit (vijandelijke) leger (-1 = geen). */
  followId: number;
  /** Volgende tussenpunten na het huidige doel (offensiefplan, shift+rechtsklik). */
  waypoints: { x: number; y: number }[];
  /** Linie waaraan dit leger is toegewezen (-1 = geen). */
  frontId: number;
  /** Laatste tick waarop de speler een melding kreeg over dit (vijandelijke) leger. */
  spottedTick: number;
  /** Automatisch bevoorradingskonvooien sturen als de bevoorrading laag is. */
  autoConvoy: boolean;
  /** AI: niet eerder dan deze tick opnieuw een konvooi proberen. */
  convoyTryAt?: number;
}

/** Karavaan (handel) of konvooi (bevoorrading) dat over de kaart rijdt. */
export interface Convoy {
  id: number;
  owner: number;
  kind: 'trade' | 'supply';
  /** Huidige tegel, volgende tegel en voortgang (zoals bij legers). */
  x: number;
  y: number;
  nx: number;
  ny: number;
  progress: number;
  path: number[];
  pathIdx: number;
  /** Handel: id van de route; heen (true) of terug. */
  routeId: number;
  outbound: boolean;
  /** Bevoorrading: doel-leger. */
  armyId: number;
  repathAt: number;
  /** Waarde (goud) voor de plunderaar. */
  value: number;
  visible: boolean;
}

/** Handelsroute van een eigen nederzetting met markt naar een andere nederzetting. */
export interface TradeRoute {
  id: number;
  owner: number;
  from: number;
  to: number;
  /** Laatst gebruikte pad (voor de kaart). */
  path: number[];
  convoyId: number;
  /** Tick waarop de volgende karavaan vertrekt. */
  nextDepart: number;
  status: 'ok' | 'blocked' | 'raided';
  trips: number;
  /** Goud van de laatste rit. */
  lastGold: number;
  /** Totaal goud verdiend. */
  earned: number;
}

/** Een getekende frontlinie met toegewezen legers en eventueel een offensiefplan. */
export interface Front {
  id: number;
  owner: number;
  name: string;
  points: { x: number; y: number }[];
  armies: number[];
  /** Offensiefpijl (begin → eind), of null. */
  plan: { x: number; y: number }[] | null;
  /** Offensief is bezig: legers volgen de pijl i.p.v. de linie. */
  attacking: boolean;
}

export const REL = { Peace: 0, War: 1, Alliance: 2 } as const;

export interface DiploOffer {
  id: number;
  from: number;
  to: number;
  kind: 'peace' | 'alliance' | 'demand' | 'vassal';
  /** Goud dat `from` betaalt (vrede) of eist (demand); negatief = `from` ontvangt. */
  gold: number;
  expires: number;
}

/** Diplomatie tussen facties: n x n matrices (index a * n + b). */
export interface Diplo {
  n: number;
  rel: Uint8Array;
  /** Mening van a over b (-100..100). */
  opinion: Float32Array;
  truceUntil: Int32Array;
  warStart: Int32Array;
  /** Oorlogsscore van a tegen b (wat a gewonnen heeft). */
  score: Float32Array;
  /** Aantal gedeelde grensranden tussen a en b (periodiek herberekend). */
  border: Uint16Array;
  /** Militaire en economische kracht per factie (periodiek herberekend). */
  power: Float32Array;
  /** Tick waarop a weer een voorstel aan b mag doen (na een weigering). */
  nextAsk: Int32Array;
  offers: DiploOffer[];
}

export interface GameEvent {
  tick: number;
  text: string;
  faction: number;
  x?: number;
  y?: number;
}

export interface GameState {
  /** Tempo: 'snel' = eenvoudiger en vlotter begin. */
  pace?: 'snel' | 'normaal';
  /** Spelmodus: 'oorlog' = iedereen in oorlog, gratis versterkingen. */
  mode?: 'normaal' | 'oorlog';
  /** Spelstijl: 'territoriaal' = één troepenpool en aanvalsgolven (eenvoudig); anders klassiek. */
  style?: 'territoriaal' | 'klassiek' | 'strijd';
  /** Klimaat van de kaart (alleen kleuren). */
  climate?: string;
  /** Vorm van de kaart (eilanden enz.). */
  shape?: string;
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
  /** Vloten (optioneel voor oude opslag). */
  fleets?: Map<number, Fleet>;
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
  diplo: Diplo;
  fronts: Front[];
  convoys: Map<number, Convoy>;
  routes: TradeRoute[];
  /** Grote veldslagen tactisch laten spelen (alleen in de browser). */
  tacticalBattles: boolean;
  /** Veldslag die op een keuze van de speler wacht (kaart staat stil). */
  pendingBattle: PendingBattle | null;
  /** Leger-id → tick tot wanneer het geen nieuwe veldslag start. */
  battleCd: Map<number, number>;
  /** Frontdruk: opgespaarde fractie van een tegel per leger. */
  frontCarry?: Map<number, number>;
  /** Mislukte padzoektochten (sleutel → tot wanneer, en het beste deelpad). */
  pathFail?: Map<string, { until: number; path: number[] }>;
}

export interface PendingBattle {
  /** Legers van de speler (en bondgenoten) en van de vijand. */
  own: number[];
  enemy: number[];
  enemyOwner: number;
  x: number;
  y: number;
}

export function newId(s: GameState): number {
  return s.nextId++;
}

export function makeFaction(id: number, isPlayer: boolean): Faction {
  const st = id === 0 ? { name: tr('Neutraal', 'Neutral'), color: NEUTRAL_COLOR, emblem: 0 } : FACTION_STYLES[(id - 1) % FACTION_STYLES.length];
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
    rallyArmy: -1,
    armyCount: 0,
    culture: id === 0 ? -1 : (id - 1) % CULTURES.length,
    variants: new Array(UNIT_COUNT).fill(0),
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
    fleets: new Map(),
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
    diplo: makeDiplo(factionCount + 1),
    fronts: [],
    convoys: new Map(),
    routes: [],
    tacticalBattles: false,
    pendingBattle: null,
    battleCd: new Map(),
  };
}

export function makeDiplo(n: number): Diplo {
  return {
    n,
    rel: new Uint8Array(n * n),
    opinion: new Float32Array(n * n),
    truceUntil: new Int32Array(n * n),
    warStart: new Int32Array(n * n),
    score: new Float32Array(n * n),
    border: new Uint16Array(n * n),
    power: new Float32Array(n),
    nextAsk: new Int32Array(n * n),
    offers: [],
  };
}

export function relation(s: GameState, a: number, b: number): number {
  if (a === b) return REL.Alliance;
  return s.diplo.rel[a * s.diplo.n + b];
}

/** Zijn twee facties (beide > 0) in oorlog? */
export function atWar(s: GameState, a: number, b: number): boolean {
  if (!a || !b || a === b) return false;
  return s.diplo.rel[a * s.diplo.n + b] === REL.War;
}

export function isFast(s: GameState): boolean {
  return s.pace === 'snel';
}

/** Troepenpool-stijlen: Territoriaal en Strijd. */
export function isSimple(s: GameState): boolean {
  return s.style === 'territoriaal' || s.style === 'strijd';
}

/** Strijd: alleen legers nemen land in. */
export function isCombat(s: GameState): boolean {
  return s.style === 'strijd';
}

export function isWarMode(s: GameState): boolean {
  return s.mode === 'oorlog';
}

/** Is `v` vazal van `o`? */
export function vassalOf(s: GameState, v: number, o: number): boolean {
  return !!v && !!o && s.factions[v]?.overlord === o;
}

export function allied(s: GameState, a: number, b: number): boolean {
  if (!a || !b) return false;
  return a === b || s.diplo.rel[a * s.diplo.n + b] === REL.Alliance;
}

/** Zet de relatie symmetrisch. */
export function setRelation(s: GameState, a: number, b: number, r: number): void {
  const n = s.diplo.n;
  s.diplo.rel[a * n + b] = r;
  s.diplo.rel[b * n + a] = r;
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
  return CASTLE.names[b.level] ?? tr('Burcht', 'Castle');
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
export function convoyPos(c: Convoy): { x: number; y: number } {
  return { x: c.x + (c.nx - c.x) * c.progress + 0.5, y: c.y + (c.ny - c.y) * c.progress + 0.5 };
}

export function armyPos(a: Army): { x: number; y: number } {
  return { x: a.x + (a.nx - a.x) * a.progress + 0.5, y: a.y + (a.ny - a.y) * a.progress + 0.5 };
}

/** Ligt (x, y) bij een doel waarop dit leger recent vastliep? */
export function avoided(s: GameState, a: Army, x: number, y: number): boolean {
  const v = a.avoid;
  return !!v && v.until > s.tick && (v.x - x) ** 2 + (v.y - y) ** 2 < 10 * 10;
}
