/**
 * Simulatie: opzet van een nieuw spel en één tick (10 per seconde).
 * Deze module kent geen DOM of canvas.
 */
import { tr } from '../i18n';
import {
  AI,
  BUILDINGS,
  CASTLE,
  SETTLEMENT_TIERS,
  START_GARRISON_LEVY,
  START_LAND_RADIUS,
  START_POP,
  T,
  TICK_RATE,
  TOWER,
  TERRAIN,
  TERRITORY,
  U,
  UNITS,
  UNIT_COUNT,
  UNIT_IDS,
  VICTORY,
  CULTURES,
  FAST,
  Perk,
  UnitId,
  WAR_MODE,
  TERR,
} from '../config/balance';
import { Rng } from '../core/rng';
import { generateMap } from '../world/mapgen';
import { aiThink } from './ai';
import { tickLandings, tickTroops, tickWaves } from './waves';
import { tickFleetMovement, tickNaval, tickShipyards, updateFleetVisibility } from './naval';
import {
  armySize,
  buildGrid,
  createArmy,
  mergeArmies,
  orderMove,
  ensureGarrison,
  removeArmy,
  resetContested,
  tickCombat,
  tickContested,
  tickFront,
  tickMovement,
  tickOrders,
  tickRecruitment,
  tickSieges,
  tickSupply,
} from './armies';
import { tickBuildings } from './buildings';
import { aiDiplomacy, recomputeRelations, tickDiplomacy, tickVassals, warsOf } from './diplomacy';
import { AI_GEAR } from '../config/balance';
import { tickExchange } from './economy';
import { aiReviewGear, initialGear } from './doctrine';
import { economyTick, isActive, tickLand } from './economy';
import { tickConvoySecond, tickConvoys } from './convoys';
import { tickFronts } from './fronts';
import { reconcileLevies } from './levy';
import { NameGen } from './names';
import { Building, Comp, GameState, REL, Settlement, armyPos, atWar, convoyPos, createState, emptyComp, log, newId, setRelation } from './state';
import { claimAround, controlPass, recomputeSupply, recomputeSupport, recomputeZones, tickExpansions } from './territory';

export interface NewGameOptions {
  seed: number;
  factions: number;
  difficulty: string;
  width?: number;
  height?: number;
  /** Speler-factie (1..n). 0 = alleen AI (toeschouwer/test). */
  playerId?: number;
  /** Kaarttype (zie MAP_TYPES). */
  mapType?: string;
  /** Cultuur van de speler (-1 of weglaten = standaard). */
  culture?: number;
  /** Zelfgekozen startplek van de speler (zie startSpotProblem). */
  playerStart?: { x: number; y: number };
  /** Eigen land: naam, kleur, wapen, naam van de hoofdstad en startbonus. */
  custom?: { name?: string; color?: [number, number, number]; emblem?: number; capital?: string; perk?: Perk };
  /** 'snel' (standaard) of 'normaal'. */
  pace?: 'snel' | 'normaal';
  /** 'normaal' of 'oorlog'. */
  mode?: 'normaal' | 'oorlog';
  /** Spelstijl: 'territoriaal' (eenvoudig: troepen en aanvalsgolven) of 'klassiek'. */
  style?: 'territoriaal' | 'klassiek';
}

function colorDist(a: [number, number, number], b: [number, number, number]): number {
  return Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]);
}

function compOf(mix: Partial<Record<UnitId, number>>, total = 1): Comp {
  const c = emptyComp();
  for (const [k, v] of Object.entries(mix)) c[UNIT_IDS.indexOf(k as UnitId)] = Math.round((v ?? 0) * total);
  return c;
}

/** Minimale afstand van een zelfgekozen startplek tot een andere hoofdstad. */
export const START_MIN_DIST = 14;

/**
 * Kan de speler hier beginnen? Geeft een reden terug, of '' als het mag.
 * Werkt op een bestaande staat (dezelfde kaart als bij een nieuw spel met dezelfde seed).
 */
export function startSpotProblem(s: GameState, x: number, y: number): string {
  const m = s.map;
  const edge = START_LAND_RADIUS + 1;
  if (x < edge || y < edge || x >= m.w - edge || y >= m.h - edge) return tr('Te dicht bij de rand van de kaart', 'Too close to the edge of the map');
  const t = m.terrain[m.idx(x, y)];
  if (t === T.Water || t === T.Mountain || t === T.River || t === T.Swamp) return tr('Kies vlakte, bos, heuvels of heide', 'Pick plains, forest, hills or heath');
  for (const f of s.factions) {
    if (!f.id || f.id === s.playerId) continue;
    const c = s.settlements[f.capitalId];
    if (c && Math.hypot(c.x - x, c.y - y) < START_MIN_DIST) return tr(`Te dicht bij ${f.name}`, `Too close to ${f.name}`);
  }
  return '';
}

function addSettlement(s: GameState, names: NameGen, x: number, y: number, owner: number, tier: number, pop: number): Settlement {
  const st: Settlement = {
    id: s.settlements.length,
    name: names.next(),
    x,
    y,
    owner,
    tier,
    pop,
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
  s.map.settlement[s.map.idx(x, y)] = st.id + 1;
  return st;
}

function addReadyBuilding(s: GameState, owner: number, type: Building['type'], x: number, y: number): void {
  const b: Building = {
    id: newId(s),
    type,
    x,
    y,
    owner,
    level: 1,
    buildLeft: 0,
    buildTotal: 0,
    upgrading: false,
    hp: BUILDINGS[type].hp,
    penalty: 0,
    wallHp: 0,
    garrisonId: -1,
  };
  s.buildings.set(b.id, b);
  s.map.building[s.map.idx(x, y)] = b.id + 1;
}

export function newGame(opts: NewGameOptions): GameState {
  const w = opts.width ?? 400;
  const h = opts.height ?? 250;
  const gen = generateMap(opts.seed, w, h, opts.factions, opts.mapType);
  const playerId = opts.playerId ?? 1;
  if (opts.playerStart && playerId >= 1 && playerId <= gen.starts.length) {
    const ps = opts.playerStart;
    gen.starts[playerId - 1] = { x: ps.x, y: ps.y };
    // Gehuchten op of vlak naast de nieuwe hoofdstad verdwijnen.
    gen.hamlets = gen.hamlets.filter((hm) => Math.hypot(hm.x - ps.x, hm.y - ps.y) > START_LAND_RADIUS + 3);
  }
  const s = createState(gen.map, opts.seed, opts.factions, playerId);
  s.difficulty = opts.difficulty;
  s.climate = gen.climate;
  s.shape = gen.shape;
  s.pace = opts.pace ?? 'snel';
  s.mode = opts.mode ?? 'normaal';
  s.style = opts.style ?? 'klassiek';
  const simple = s.style === 'territoriaal';
  const fast = s.pace === 'snel';
  const war = s.mode === 'oorlog';
  for (const f of s.factions) {
    if (!f.id) continue;
    if (war) f.res = { ...WAR_MODE.startRes };
    else if (fast) for (const k of Object.keys(f.res) as (keyof typeof f.res)[]) f.res[k] *= FAST.startResMult;
  }
  const cu = opts.custom;
  const me = s.factions[playerId];
  if (me && cu) {
    if (cu.name && cu.name.trim()) me.name = cu.name.trim().slice(0, 28);
    if (cu.emblem !== undefined) me.emblem = cu.emblem;
    if (cu.color) {
      // Lijkt een ander huis te veel op je kleur? Dan krijgt dat huis jouw oude kleur.
      const clash = s.factions.find((f) => f.id && f.id !== playerId && colorDist(f.color, cu.color!) < 70);
      if (clash) clash.color = me.color;
      me.color = cu.color;
    }
  }
  const pc = opts.culture ?? -1;
  const pf = s.factions[playerId];
  if (pf && pc >= 0 && pc < CULTURES.length && pf.culture !== pc) {
    const other = s.factions.find((f) => f.id && f.culture === pc);
    if (other) other.culture = pf.culture;
    pf.culture = pc;
  }
  resetContested();
  const rng = new Rng(opts.seed ^ 0x1234567);
  const names = new NameGen(rng);
  const m = s.map;

  let land = 0;
  for (let i = 0; i < m.size; i++) {
    const t = m.terrain[i];
    if (t !== T.Water && t !== T.Mountain && t !== T.River) land++;
  }
  s.totalLand = land;

  gen.starts.forEach((p, k) => {
    const fid = k + 1;
    const f = s.factions[fid];
    const st = addSettlement(s, names, p.x, p.y, fid, 1, fast || war ? FAST.startPop : START_POP);
    st.name = names.next();
    if (fid === playerId && cu?.capital?.trim()) st.name = cu.capital.trim().slice(0, 24);
    f.capitalId = st.id;
    claimAround(s, p.x, p.y, START_LAND_RADIUS, fid, TERRITORY.controlMax);
    const g = ensureGarrison(s, 'settlement', st.id);
    g.comp[U.levy] = START_GARRISON_LEVY;
    st.levied = START_GARRISON_LEVY;
    // Startgebouwen: een boerderij (bij voorkeur op vruchtbare grond) en een houthakkershut.
    let farm: [number, number] | null = null;
    let lumber: [number, number] | null = null;
    for (let r = 1; r <= START_LAND_RADIUS - 1; r++)
      for (let dy = -r; dy <= r; dy++)
        for (let dx = -r; dx <= r; dx++) {
          const x = p.x + dx;
          const y = p.y + dy;
          if (!m.inBounds(x, y) || (dx === 0 && dy === 0)) continue;
          const i = m.idx(x, y);
          if (m.owner[i] !== fid || m.building[i] || m.settlement[i]) continue;
          if (!farm && m.terrain[i] === T.Plains && m.resource[i] === 1) farm = [x, y];
          if (!lumber && m.terrain[i] !== T.Forest && m.terrain[i] === T.Plains && m.nearTerrain(x, y, T.Forest, 1)) lumber = [x, y];
        }
    if (!farm) farm = [p.x + 1, p.y + 1];
    addReadyBuilding(s, fid, 'farm', farm[0], farm[1]);
    if (lumber && (lumber[0] !== farm[0] || lumber[1] !== farm[1])) addReadyBuilding(s, fid, 'lumber', lumber[0], lumber[1]);
    if (fid !== playerId) {
      const d = AI.difficulty[opts.difficulty] ?? AI.difficulty.normaal;
      f.ai = {
        nextThink: 20 + k * 3,
        aggression: d.aggression * (0.8 + rng.next() * 0.45),
        economy: d.economy,
        targetSettlement: -1,
        lastAttackTick: 0,
        buildOrderIndex: 0,
        raidUntil: 0,
        campaign: null,
        nextDiplo: Math.round((AI.peaceSeconds * 0.5 + k * 7) * TICK_RATE),
      };
      initialGear(f, rng);
    }
  });

  if (simple) for (const f of s.factions) if (f.id) f.troops = TERR.startTroops;
  // Startbonus van de speler.
  if (me && cu?.perk) {
    const cap = s.settlements[me.capitalId];
    if (cu.perk === 'handel') {
      me.res.gold += 400;
      me.res.food += 200;
    } else if (cu.perk === 'bouw') {
      me.res.wood += 250;
      me.res.stone += 200;
    } else if (cu.perk === 'krijg' && simple) {
      me.troops = (me.troops ?? 0) + 250;
    } else if (cu.perk === 'krijg' && cap) {
      const a = createArmy(s, playerId, cap.x + 1, cap.y + 1, compOf({ militia: 25, spear: 20, archer: 10 }));
      a.name = tr('Lijfwacht', 'Household guard');
      me.res.iron += 60;
    } else if (cu.perk === 'groei' && cap) {
      cap.pop = Math.min(SETTLEMENT_TIERS[cap.tier].maxPop, cap.pop + 60);
      claimAround(s, cap.x, cap.y, START_LAND_RADIUS + 3, playerId, TERRITORY.controlMax, 0);
    }
  }
  // Alleen oorlog: iedereen tegen iedereen, met een startleger.
  if (war) {
    for (const f of s.factions) {
      if (!f.id) continue;
      const cap = s.settlements[f.capitalId];
      if (simple) f.troops = (f.troops ?? 0) + 400;
      else if (cap) {
        const a = createArmy(s, f.id, cap.x + 1, cap.y, compOf(WAR_MODE.army));
        a.name = tr('Hoofdleger', 'Main army');
      }
      if (f.ai) f.ai.aggression *= WAR_MODE.aggressionMult;
      for (const g of s.factions) if (g.id > f.id) setRelation(s, f.id, g.id, REL.War);
    }
  }

  for (const hm of gen.hamlets) {
    const st = addSettlement(s, names, hm.x, hm.y, 0, 0, 25 + Math.floor(rng.next() * 30));
    const g = ensureGarrison(s, 'settlement', st.id);
    g.comp[U.militia] = Math.round(hm.garrison * 0.7);
    g.comp[U.spear] = Math.round(hm.garrison * 0.3);
  }

  recomputeSupport(s);
  recomputeSupply(s);
  recomputeZones(s);
  s.influenceDirty = false;
  tickLand(s, true);
  recomputeRelations(s);
  updateVisibility(s);
  if (s.style === 'territoriaal') log(s, playerId, tr('Welkom! Kies onderaan een aanvalsgrootte en klik op neutraal land om uit te breiden.', 'Welcome! Pick an attack size at the bottom and click neutral land to expand.'));
  else log(s, playerId, tr('Welkom! Breid uit, bouw je economie en verdedig je hoofdstad.', 'Welcome! Expand, build your economy and defend your capital.'));
  return s;
}

/** Eén simulatietick. */
export function step(s: GameState): void {
  if (s.ended || s.pendingBattle) return;
  s.tick++;
  const sub = s.tick % TICK_RATE;
  const simple = s.style === 'territoriaal';
  // Invloed elke 2 s (of meteen na een wijziging), bevoorrading per derde van
  // de facties elke seconde: de kaarten hoeven niet tick-precies te zijn.
  const second = (s.tick - sub) / TICK_RATE;
  // Territoriaal: geen bevoorrading en geen verval, invloed is minder belangrijk.
  if ((s.influenceDirty && (!simple || sub === 0)) || (sub === 0 && second % (simple ? 6 : 2) === 0)) {
    recomputeSupport(s);
    s.influenceDirty = false;
  }
  if (sub === 3 && !simple) recomputeSupply(s, second % 3, 3);
  if (sub === 0 || sub === 5) recomputeZones(s);

  tickBuildings(s);
  tickRecruitment(s);
  tickLand(s);
  if (sub === 1 || sub === 6) {
    tickOrders(s);
    tickFronts(s);
  }
  tickExpansions(s);
  if (simple) tickWaves(s);
  const grid = buildGrid(s);
  tickCombat(s, grid);
  tickFront(s, grid);
  tickSieges(s, grid);
  tickMovement(s);
  tickShipyards(s);
  tickFleetMovement(s);
  tickConvoys(s);
  tickContested(s);
  controlPass(s, sub, TICK_RATE);

  if (sub === 0 && simple) {
    tickTroops(s);
    tickLandings(s);
    tickSupply(s, 1);
    tickNaval(s);
    tickVassals(s);
    tickDiplomacy(s);
    checkFactions(s);
  } else if (sub === 0) {
    economyTick(s, 1);
    tickSupply(s, 1);
    tickNaval(s);
    tickConvoySecond(s);
    tickExchange(s);
    if (s.mode === 'oorlog') tickReinforcements(s);
    tickVassals(s);
    tickDiplomacy(s);
    reconcileLevies(s);
    checkFactions(s);
    const sec = s.tick / TICK_RATE;
    for (const f of s.factions) {
      if (f.alive && f.ai && (sec + f.id * 11) % AI_GEAR.reviewSec === 0) aiReviewGear(s, f.id, warsOf(s, f.id));
    }
  }
  if (sub % 5 === 2) {
    updateVisibility(s);
    updateFleetVisibility(s);
  }
  for (const f of s.factions) {
    if (!f.alive || !f.ai) continue;
    if (s.tick >= f.ai.nextThink) aiThink(s, f);
    if (s.tick >= f.ai.nextDiplo) aiDiplomacy(s, f);
  }
}

/** Alleen oorlog: elke paar seconden gratis troepen bij elke hoofdstad. */
function tickReinforcements(s: GameState): void {
  const sec = Math.floor(s.tick / TICK_RATE);
  if (sec === 0 || sec % WAR_MODE.reinforceSec !== 0) return;
  const count = new Array(s.factions.length).fill(0);
  for (const st of s.settlements) if (st.owner) count[st.owner]++;
  for (const f of s.factions) {
    if (!f.id || !f.alive) continue;
    const cap = s.settlements[f.capitalId];
    if (!cap || cap.owner !== f.id) continue;
    const n = Math.min(WAR_MODE.reinforceMax, WAR_MODE.reinforceBase + WAR_MODE.reinforcePerSettlement * count[f.id]);
    const comp = compOf(WAR_MODE.mix, n);
    // Bij een verzamelleger of een leger dat bij de hoofdstad staat; anders een nieuw leger.
    const rally = f.rallyArmy >= 0 ? s.armies.get(f.rallyArmy) : undefined;
    const near = rally && rally.owner === f.id && rally.garrisonOf < 0 ? null : [...s.armies.values()].find((a) => a.owner === f.id && a.garrisonOf < 0 && !a.inCombat && Math.hypot(a.x - cap.x, a.y - cap.y) < 3);
    const fresh = createArmy(s, f.id, cap.x + 1, cap.y + 1, comp);
    fresh.name = tr('Versterkingen', 'Reinforcements');
    if (near) mergeArmies(s, [near, fresh]);
    else if (rally && rally.owner === f.id && rally.garrisonOf < 0) {
      fresh.stance = 'hold';
      orderMove(s, fresh, Math.round(rally.x), Math.round(rally.y));
      fresh.joinId = rally.id;
    }
    if (f.id === s.playerId) log(s, f.id, tr(`${n} man versterkingen bij ${cap.name}.`, `${n} men of reinforcements at ${cap.name}.`), cap.x, cap.y);
  }
}

function checkFactions(s: GameState): void {
  const counts = new Array(s.factions.length).fill(0);
  for (const st of s.settlements) if (st.owner) counts[st.owner]++;
  for (const f of s.factions) {
    if (!f.alive || f.id === 0) continue;
    if (counts[f.id] === 0) {
      f.alive = false;
      f.expansions = [];
      for (const a of [...s.armies.values()]) if (a.owner === f.id) removeArmy(s, a);
      log(s, f.id, tr(`${f.name} is verslagen!`, `${f.name} has been defeated!`));
    }
  }
  const alive = s.factions.filter((f) => f.alive && f.id !== 0);
  const player = s.factions[s.playerId];
  if (player && s.playerId && !player.alive) {
    s.ended = true;
    s.winner = alive.length === 1 ? alive[0].id : -1;
    return;
  }
  // Vazallen tellen mee voor hun leenheer.
  const free = alive.filter((f) => !f.overlord);
  if (free.length === 1) {
    s.ended = true;
    s.winner = free[0].id;
    return;
  }
  const land = new Array(s.factions.length).fill(0);
  for (const f of alive) land[f.overlord || f.id] += f.landTiles;
  for (const f of free) {
    if (land[f.id] >= s.totalLand * VICTORY.landShare) {
      s.ended = true;
      s.winner = f.id;
      log(s, f.id, tr(`${f.name} beheerst ${Math.round(VICTORY.landShare * 100)}% van het land!`, `${f.name} controls ${Math.round(VICTORY.landShare * 100)}% of the land!`));
      return;
    }
  }
}

/** Welke vijandelijke legers ziet de speler? */
export function updateVisibility(s: GameState): void {
  const pid = s.playerId;
  const sources: { x: number; y: number; r: number }[] = [];
  for (const st of s.settlements) if (st.owner === pid) sources.push({ x: st.x + 0.5, y: st.y + 0.5, r: SETTLEMENT_TIERS[st.tier].vision });
  for (const b of s.buildings.values()) {
    if (b.owner !== pid || !isActive(b)) continue;
    if (b.type === 'tower') sources.push({ x: b.x + 0.5, y: b.y + 0.5, r: TOWER.vision[b.level] });
    if (b.type === 'castle') sources.push({ x: b.x + 0.5, y: b.y + 0.5, r: CASTLE.vision[b.level] });
  }
  for (const a of s.armies.values()) {
    if (a.owner !== pid) continue;
    let v = 3;
    for (let u = 0; u < UNIT_COUNT; u++) if (a.comp[u] > 0.5) v = Math.max(v, UNITS[UNIT_IDS[u]].vision);
    const p = armyPos(a);
    v = Math.max(2, v + (TERRAIN[s.map.terrain[s.map.idx(a.x, a.y)]]?.vision ?? 0));
    sources.push({ x: p.x, y: p.y, r: v });
  }
  const m = s.map;
  for (const a of s.armies.values()) {
    if (a.owner === pid || !pid) {
      a.visible = true;
      continue;
    }
    const p = armyPos(a);
    let vis = false;
    // In bos verborgen: alleen van dichterbij te zien.
    const hide = s.map.terrain[s.map.idx(a.x, a.y)] === T.Forest ? 2 : 0;
    for (const src of sources) {
      const r = Math.max(1.5, src.r - hide);
      if ((src.x - p.x) ** 2 + (src.y - p.y) ** 2 <= r * r) {
        vis = true;
        break;
      }
    }
    if (!vis) {
      const cx = Math.floor(p.x);
      const cy = Math.floor(p.y);
      for (let dy = -2; dy <= 2 && !vis; dy++)
        for (let dx = -2; dx <= 2 && !vis; dx++)
          if (m.inBounds(cx + dx, cy + dy) && m.owner[m.idx(cx + dx, cy + dy)] === pid) vis = true;
    }
    // Melding: vijandelijk leger (in oorlog) duikt op in eigen land.
    if (vis && !a.visible && pid && a.owner && a.garrisonOf < 0 && atWar(s, pid, a.owner) && s.tick - a.spottedTick > 60 * TICK_RATE) {
      const i = m.idx(a.x, a.y);
      if (m.owner[i] === pid || s.supportDist[i] === 0) {
        a.spottedTick = s.tick;
        log(s, pid, tr(`Vijand gezien: ${s.factions[a.owner].name}, ~${Math.round(armySize(a))} man.`, `Enemy sighted: ${s.factions[a.owner].name}, ~${Math.round(armySize(a))} men.`), a.x, a.y);
      }
    }
    a.visible = vis;
  }
  for (const c of s.convoys.values()) {
    if (c.owner === pid || !pid) {
      c.visible = true;
      continue;
    }
    const p = convoyPos(c);
    let vis = m.owner[m.idx(c.x, c.y)] === pid;
    for (const src of sources) {
      if (vis) break;
      if ((src.x - p.x) ** 2 + (src.y - p.y) ** 2 <= src.r * src.r) vis = true;
    }
    c.visible = vis;
  }
}

export function totalSoldiers(s: GameState, fid: number): number {
  let n = 0;
  for (const a of s.armies.values()) if (a.owner === fid) n += armySize(a);
  return n;
}
