import { isSeaCoast } from './naval';
import { getLang, tr } from '../i18n';
import {
  FAST,
  BUILDINGS,
  BuildingType,
  CASTLE,
  GRANARY,
  Cost,
  LEVEL_UPGRADE_COST,
  MAX_BUILDING_LEVEL,
  RES_KEYS,
  RESOURCE,
  SETTLEMENT_TIERS,
  T,
  TICK_RATE,
  WALLS,
} from '../config/balance';
import { F, isFlat } from '../world/map';
import { isFast, Building, GameState, Resources, Settlement, log, markDirty, newId } from './state';

// ---------------------------------------------------------------------------
// Kosten
// ---------------------------------------------------------------------------

export function canAfford(res: Resources, cost: Cost, mult = 1): boolean {
  for (const k of RES_KEYS) if ((cost[k] ?? 0) * mult > res[k] + 1e-9) return false;
  return true;
}
export function pay(res: Resources, cost: Cost, mult = 1): void {
  for (const k of RES_KEYS) res[k] -= (cost[k] ?? 0) * mult;
}
export function refund(res: Resources, cost: Cost, mult = 1): void {
  for (const k of RES_KEYS) res[k] += (cost[k] ?? 0) * mult;
}
export function costText(cost: Cost, mult = 1): string {
  const short: Record<string, string> = getLang() === 'en' ? { food: 'F', wood: 'W', stone: 'S', iron: 'I', gold: 'G' } : { food: 'V', wood: 'H', stone: 'S', iron: 'IJ', gold: 'G' };
  return RES_KEYS.filter((k) => (cost[k] ?? 0) > 0)
    .map((k) => `${Math.ceil((cost[k] ?? 0) * mult)}${short[k]}`)
    .join(' ');
}

// ---------------------------------------------------------------------------
// Nederzettingen en bouwplekken
// ---------------------------------------------------------------------------

/** Dichtstbijzijnde eigen nederzetting waarvan de invloed (x,y) dekt. */
export function settlementFor(s: GameState, fid: number, x: number, y: number): Settlement | null {
  let best: Settlement | null = null;
  let bestD = Infinity;
  for (const st of s.settlements) {
    if (st.owner !== fid) continue;
    const r = SETTLEMENT_TIERS[st.tier].radius;
    const d = (st.x - x) ** 2 + (st.y - y) ** 2;
    if (d <= r * r && d < bestD) {
      bestD = d;
      best = st;
    }
  }
  return best;
}

export function slotsUsed(s: GameState, st: Settlement): number {
  let n = 0;
  for (const b of s.buildings.values()) {
    if (b.owner !== st.owner || !BUILDINGS[b.type].usesSlot) continue;
    const own = settlementFor(s, b.owner, b.x, b.y);
    if (own === st) n++;
  }
  return n;
}

export function buildingsOf(s: GameState, fid: number): Building[] {
  const out: Building[] = [];
  for (const b of s.buildings.values()) if (b.owner === fid) out.push(b);
  return out;
}

/** Heeft deze nederzetting een afgewerkt gebouw van dit type binnen haar invloed? */
export function settlementHas(s: GameState, st: Settlement, type: BuildingType): Building | null {
  const r = SETTLEMENT_TIERS[st.tier].radius;
  for (const b of s.buildings.values()) {
    if (b.owner !== st.owner || b.type !== type || (b.buildLeft > 0 && !b.upgrading)) continue;
    if ((b.x - st.x) ** 2 + (b.y - st.y) ** 2 <= r * r) return b;
  }
  return null;
}

export function factionHas(s: GameState, fid: number, type: BuildingType): Building | null {
  let best: Building | null = null;
  for (const b of s.buildings.values())
    if (b.owner === fid && b.type === type && (b.buildLeft === 0 || b.upgrading) && (!best || b.level > best.level)) best = b;
  return best;
}

// ---------------------------------------------------------------------------
// Plaatsing
// ---------------------------------------------------------------------------

export interface PlaceCheck {
  ok: boolean;
  reason: string;
}

const fail = (reason: string): PlaceCheck => ({ ok: false, reason });
const OK: PlaceCheck = { ok: true, reason: '' };

export function canPlace(s: GameState, fid: number, type: BuildingType, x: number, y: number, checkCost = true): PlaceCheck {
  const m = s.map;
  if (!m.inBounds(x, y)) return fail(tr('Buiten de kaart', 'Off the map'));
  const i = m.idx(x, y);
  if (m.owner[i] !== fid) return fail(tr('Niet in je eigen gebied', 'Not in your territory'));
  if (m.building[i]) return fail(tr('Hier staat al een gebouw', 'There is already a building here'));
  if (m.settlement[i]) return fail(tr('Hier ligt een nederzetting', 'There is a settlement here'));
  const t = m.terrain[i];
  if (t === T.Water || t === T.River || t === T.Mountain) return fail(tr('Hier kun je niet bouwen', 'You cannot build here'));
  const def = BUILDINGS[type];
  const st = settlementFor(s, fid, x, y);
  switch (def.rule) {
    case 'plains':
    case 'plainsOrRiver':
      if (!isFlat(t)) return fail(tr('Alleen op vlakte of heide', 'Plains or heath only'));
      break;
    case 'coast':
      if (!isSeaCoast(s, x, y)) return fail(tr('Moet aan zee of een meer liggen', 'Must be on the sea or a lake shore'));
      break;
    case 'nearWater':
      if (!m.nearTerrain(x, y, T.Water, 1) && !m.nearTerrain(x, y, T.River, 1)) return fail(tr('Moet aan zee, meer of rivier staan', 'Must be next to sea, lake or river'));
      break;
    case 'nearForest':
      if (t === T.Forest) return fail(tr('Naast bos, niet erin', 'Next to forest, not inside it'));
      if (!m.nearTerrain(x, y, T.Forest, 1)) return fail(tr('Moet naast bos staan', 'Must be next to forest'));
      break;
    case 'hills':
      if (t !== T.Hills) return fail(tr('Alleen op heuvels', 'Hills only'));
      break;
    case 'hillsOrMountainEdge':
      if (t !== T.Hills && !(t === T.Plains && m.nearTerrain(x, y, T.Mountain, 1))) return fail(tr('Op heuvels of aan de rand van een berg', 'On hills or at the edge of a mountain'));
      break;
    case 'goldVein':
      if (m.resource[i] !== RESOURCE.Gold) return fail(tr('Alleen op een goudader', 'Only on a gold vein'));
      break;
    case 'inVillage':
      if (!st || st.tier < 1 || Math.hypot(st.x - x, st.y - y) > 4) return fail(tr('Binnen 4 tegels van een dorp of stad', 'Within 4 tiles of a village or town'));
      break;
    case 'inTown':
      if (!st || st.tier < 2 || Math.hypot(st.x - x, st.y - y) > 4) return fail(tr('Binnen 4 tegels van een stad', 'Within 4 tiles of a town'));
      break;
    case 'land':
      break;
  }
  if (def.usesSlot) {
    if (!st) return fail(tr('Moet binnen de invloed van een eigen nederzetting', 'Must be within the influence of your own settlement'));
    if (slotsUsed(s, st) >= SETTLEMENT_TIERS[st.tier].slots) return fail(`${st.name} heeft geen vrije bouwplek`);
  }
  if (type === 'castle') {
    for (const b of s.buildings.values())
      if (b.type === 'castle' && b.owner === fid && Math.hypot(b.x - x, b.y - y) < 10) return fail('Te dicht bij een andere burcht');
  }
  if (type === 'granary') {
    for (const b of s.buildings.values())
      if (b.type === 'granary' && b.owner === fid && Math.hypot(b.x - x, b.y - y) < GRANARY.minSpacing) return fail('Te dicht bij een andere voorraadschuur');
  }
  if (type === 'tower') {
    for (const b of s.buildings.values())
      if (b.type === 'tower' && b.owner === fid && Math.hypot(b.x - x, b.y - y) < 5) return fail('Te dicht bij een andere toren');
  }
  if (checkCost && !canAfford(s.factions[fid].res, def.cost)) return fail(tr('Niet genoeg grondstoffen', 'Not enough resources'));
  return OK;
}

export function placeBuilding(s: GameState, fid: number, type: BuildingType, x: number, y: number): Building | null {
  if (!canPlace(s, fid, type, x, y).ok) return null;
  const def = BUILDINGS[type];
  pay(s.factions[fid].res, def.cost);
  const b: Building = {
    id: newId(s),
    type,
    x,
    y,
    owner: fid,
    level: 1,
    buildLeft: Math.round(def.buildTime * TICK_RATE * (isFast(s) ? FAST.buildTimeMult : 1)),
    buildTotal: Math.round(def.buildTime * TICK_RATE * (isFast(s) ? FAST.buildTimeMult : 1)),
    upgrading: false,
    hp: def.hp,
    penalty: 0,
    wallHp: 0,
    garrisonId: -1,
  };
  s.buildings.set(b.id, b);
  s.map.building[s.map.idx(x, y)] = b.id + 1;
  markDirty(s, s.map.idx(x, y));
  return b;
}

export function upgradeCost(b: Building): Cost {
  const base = BUILDINGS[b.type].cost;
  const mult = LEVEL_UPGRADE_COST[b.level + 1] ?? 0;
  const c: Cost = {};
  for (const k of RES_KEYS) if (base[k]) c[k] = Math.ceil(base[k]! * mult);
  return c;
}

export function canUpgrade(s: GameState, b: Building): PlaceCheck {
  if (b.level >= MAX_BUILDING_LEVEL) return fail(tr('Maximaal niveau', 'Maximum level'));
  if (b.buildLeft > 0) return fail(tr('Nog in aanbouw', 'Still under construction'));
  if (!canAfford(s.factions[b.owner].res, upgradeCost(b))) return fail(tr('Niet genoeg grondstoffen', 'Not enough resources'));
  return OK;
}

export function upgradeBuilding(s: GameState, b: Building): boolean {
  if (!canUpgrade(s, b).ok) return false;
  pay(s.factions[b.owner].res, upgradeCost(b));
  const t = Math.round(BUILDINGS[b.type].buildTime * TICK_RATE * (0.6 + 0.4 * b.level) * (isFast(s) ? FAST.buildTimeMult : 1));
  b.buildLeft = t;
  b.buildTotal = t;
  b.upgrading = true;
  return true;
}

export function removeBuilding(s: GameState, b: Building): void {
  s.buildings.delete(b.id);
  const i = s.map.idx(b.x, b.y);
  s.map.building[i] = 0;
  markDirty(s, i);
  if (b.garrisonId >= 0) {
    const g = s.armies.get(b.garrisonId);
    if (g) {
      g.garrisonOf = -1;
      g.garrisonKind = null;
    }
  }
  if (b.type === 'tower' || b.type === 'castle') s.influenceDirty = true;
}

/** Bouwvoortgang en herstel. Elke tick. */
export function tickBuildings(s: GameState): void {
  for (const b of s.buildings.values()) {
    if (b.penalty > 0) b.penalty--;
    if (b.buildLeft > 0) {
      b.buildLeft--;
      if (b.buildLeft === 0) {
        if (b.upgrading) {
          b.level++;
          b.upgrading = false;
        }
        b.hp = BUILDINGS[b.type].hp * b.level;
        if (b.type === 'castle') {
          b.wallHp = CASTLE.wallHp[b.level];
          s.influenceDirty = true;
        }
        if (b.type === 'tower') s.influenceDirty = true;
        if (s.factions[b.owner].isPlayer) log(s, b.owner, tr(`${BUILDINGS[b.type].name} klaar (niveau ${b.level})`, `${BUILDINGS[b.type].name} finished (level ${b.level})`), b.x, b.y);
      }
    }
  }
}

// ---------------------------------------------------------------------------
// Muren, nederzettingsgroei, wegen en bruggen
// ---------------------------------------------------------------------------

export function canBuildWalls(s: GameState, st: Settlement): PlaceCheck {
  if (st.walls >= WALLS.length - 1) return fail(tr('Al de sterkste muur', 'Already the strongest wall'));
  if (!canAfford(s.factions[st.owner].res, WALLS[st.walls + 1].cost)) return fail(tr('Niet genoeg grondstoffen', 'Not enough resources'));
  return OK;
}

export function buildWalls(s: GameState, st: Settlement): boolean {
  if (!canBuildWalls(s, st).ok) return false;
  pay(s.factions[st.owner].res, WALLS[st.walls + 1].cost);
  st.walls++;
  st.wallHp = WALLS[st.walls].hp;
  return true;
}

export function canGrow(s: GameState, st: Settlement): PlaceCheck {
  const next = SETTLEMENT_TIERS[st.tier + 1];
  if (!next) return fail(tr('Al een stad', 'Already a town'));
  if (st.pop < next.upgradePop) return fail(tr(`Bevolking ${next.upgradePop} nodig`, `Needs ${next.upgradePop} population`));
  if (!canAfford(s.factions[st.owner].res, next.upgradeCost)) return fail(tr('Niet genoeg grondstoffen', 'Not enough resources'));
  return OK;
}

export function growSettlement(s: GameState, st: Settlement): boolean {
  if (!canGrow(s, st).ok) return false;
  pay(s.factions[st.owner].res, SETTLEMENT_TIERS[st.tier + 1].upgradeCost);
  st.tier++;
  s.influenceDirty = true;
  markDirty(s, s.map.idx(st.x, st.y));
  log(s, st.owner, tr(`${st.name} is gegroeid tot ${SETTLEMENT_TIERS[st.tier].name.toLowerCase()}`, `${st.name} has grown into a ${SETTLEMENT_TIERS[st.tier].name.toLowerCase()}`), st.x, st.y);
  return true;
}

export const ROAD_COST: Cost = { wood: 2, stone: 2 };
export const BRIDGE_COST: Cost = { wood: 60, stone: 40 };

export function canRoad(s: GameState, fid: number, i: number): boolean {
  const m = s.map;
  if (m.owner[i] !== fid) return false;
  const t = m.terrain[i];
  if (t === T.Water || t === T.Mountain) return false;
  if (t === T.River && !(m.flags[i] & F.Bridge)) return false;
  return !(m.flags[i] & F.Road);
}

export function buildRoadTile(s: GameState, fid: number, i: number): boolean {
  if (!canRoad(s, fid, i) || !canAfford(s.factions[fid].res, ROAD_COST)) return false;
  pay(s.factions[fid].res, ROAD_COST);
  s.map.flags[i] |= F.Road;
  s.terrainDirty.push(i);
  return true;
}

export function canBridge(s: GameState, fid: number, i: number): PlaceCheck {
  const m = s.map;
  if (m.terrain[i] !== T.River) return fail(tr('Alleen op een rivier', 'Rivers only'));
  if (m.flags[i] & F.Bridge) return fail(tr('Er ligt al een brug', 'There is already a bridge'));
  const x = i % m.w;
  const y = (i - x) / m.w;
  let adj = false;
  for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
    const nx = x + dx;
    const ny = y + dy;
    if (m.inBounds(nx, ny) && m.owner[ny * m.w + nx] === fid) adj = true;
  }
  if (!adj && m.owner[i] !== fid) return fail(tr('Moet aan je eigen gebied grenzen', 'Must border your territory'));
  if (!canAfford(s.factions[fid].res, BRIDGE_COST)) return fail(tr('Niet genoeg grondstoffen', 'Not enough resources'));
  return OK;
}

export function buildBridge(s: GameState, fid: number, i: number): boolean {
  if (!canBridge(s, fid, i).ok) return false;
  pay(s.factions[fid].res, BRIDGE_COST);
  s.map.flags[i] |= F.Bridge;
  s.terrainDirty.push(i);
  return true;
}


/** Afbreken: een kwart van de kosten terug. */
export function demolish(s: GameState, b: Building): void {
  refund(s.factions[b.owner].res, BUILDINGS[b.type].cost, 0.25 * b.level);
  if (b.garrisonId >= 0) {
    const g = s.armies.get(b.garrisonId);
    if (g) {
      g.garrisonOf = -1;
      g.garrisonKind = null;
    }
    b.garrisonId = -1;
  }
  removeBuilding(s, b);
}
