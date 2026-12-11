/**
 * Economie: productie, verbruik, bevolking, onderhoud, honger en onrust.
 * `computeRates` is puur (leest alleen); `economyTick` past alles toe.
 */
import {
  BUILDINGS,
  CHURCH,
  COMBAT,
  FOOD_PER_POP_PER_SEC,
  LAND,
  LAND_YIELD,
  TICK_RATE,
  LEVEL_OUTPUT,
  MARKET_LOT,
  MARKET_PRICES,
  ResKey,
  POP_GROWTH_PER_SEC,
  POP_MIN_GROWTH_PER_SEC,
  POP_STARVE_PER_SEC,
  PRODUCTION,
  RES_KEYS,
  RESOURCE,
  SETTLEMENT_TIERS,
  T,
  TAVERN,
  TAX_PER_POP_PER_SEC,
  TERRAIN,
  UNITS,
  UNIT_COUNT,
  UNIT_IDS,
  UPKEEP,
} from '../config/balance';
import { canAfford, factionHas, pay } from './buildings';
import { Building, Comp, GameState, Resources, Settlement, log } from './state';

export function zeroRes(): Resources {
  return { food: 0, wood: 0, stone: 0, iron: 0, gold: 0 };
}

export function isActive(b: Building): boolean {
  return b.buildLeft === 0 || b.upgrading;
}

/** Productie per seconde van één gebouw. */
export function buildingOutput(s: GameState, b: Building, mills?: Building[], markets = 0): Resources {
  const out = zeroRes();
  if (!isActive(b)) return out;
  const def = BUILDINGS[b.type];
  const m = s.map;
  const i = m.idx(b.x, b.y);
  if (m.owner[i] !== b.owner) return out;
  let mult = LEVEL_OUTPUT[b.level] ?? 1;
  if (b.penalty > 0) mult *= PRODUCTION.capturedOutput;
  const f = s.factions[b.owner];
  mult *= 1 - f.unrest * PRODUCTION.unrestOutputPenalty;
  if (f.ai) mult *= f.ai.economy;
  const res = m.resource[i];
  switch (b.type) {
    case 'farm': {
      let farm = (def.produces!.food ?? 0) * mult * (TERRAIN[m.terrain[i]]?.farm || 1);
      if (res === RESOURCE.Fertile) farm *= PRODUCTION.fertileFarmBonus;
      // Akkerbouw: boerderijen bij elkaar werken samen.
      let near = 0;
      for (let dy = -2; dy <= 2 && near < PRODUCTION.farmClusterMax; dy++)
        for (let dx = -2; dx <= 2 && near < PRODUCTION.farmClusterMax; dx++) {
          if (!dx && !dy) continue;
          const x = b.x + dx;
          const y = b.y + dy;
          if (!m.inBounds(x, y)) continue;
          const id = m.building[m.idx(x, y)];
          if (!id) continue;
          const o = s.buildings.get(id - 1);
          if (o && o.type === 'farm' && o.owner === b.owner) near++;
        }
      farm *= 1 + near * PRODUCTION.farmClusterBonus;
      let millBonus = 0;
      for (const mill of mills ?? []) {
        if (mill.owner !== b.owner || !isActive(mill)) continue;
        if ((mill.x - b.x) ** 2 + (mill.y - b.y) ** 2 <= PRODUCTION.millRadius ** 2) millBonus += PRODUCTION.millBonusPerLevel * mill.level;
      }
      out.food = farm * (1 + millBonus);
      break;
    }
    case 'lumber': {
      const forest = Math.min(PRODUCTION.woodForestCap, m.countTerrain(b.x, b.y, T.Forest, 2));
      out.wood = ((def.produces!.wood ?? 0) + forest * PRODUCTION.woodPerForestTile) * mult;
      break;
    }
    case 'fishery': {
      let water = 0;
      for (let dy = -2; dy <= 2; dy++)
        for (let dx = -2; dx <= 2; dx++) {
          const x = b.x + dx;
          const y = b.y + dy;
          if (!m.inBounds(x, y)) continue;
          const t = m.terrain[m.idx(x, y)];
          if (t === T.Water || t === T.River) water++;
        }
      out.food = ((def.produces!.food ?? 0) + Math.min(PRODUCTION.fishWaterCap, water) * PRODUCTION.fishPerWaterTile) * mult;
      break;
    }
    case 'quarry':
      out.stone = (def.produces!.stone ?? 0) * mult * (res === RESOURCE.Stone ? PRODUCTION.stoneFieldBonus : 1);
      break;
    case 'ironmine':
      out.iron = (def.produces!.iron ?? 0) * mult * (res === RESOURCE.Iron ? PRODUCTION.ironVeinBonus : 1);
      break;
    case 'market':
      out.gold = ((def.produces!.gold ?? 0) + Math.min(PRODUCTION.tradeMaxPartners, Math.max(0, markets - 1)) * PRODUCTION.tradePerMarket) * mult;
      break;
    default:
      if (def.produces) for (const k of RES_KEYS) out[k] = (def.produces[k] ?? 0) * mult;
  }
  return out;
}

export function compUpkeep(comp: Comp, into: Resources): void {
  for (let u = 0; u < UNIT_COUNT; u++) {
    if (comp[u] <= 0) continue;
    const up = UNITS[UNIT_IDS[u]].upkeep;
    for (const k of RES_KEYS) into[k] += (up[k] ?? 0) * comp[u];
  }
}

export interface Rates {
  prod: Resources;
  cons: Resources;
  pop: number;
  maxPop: number;
}

/** Berekent productie en verbruik per seconde van een factie. */
export function computeRates(s: GameState, fid: number): Rates {
  const prod = zeroRes();
  const cons = zeroRes();
  const mills: Building[] = [];
  let markets = 0;
  for (const b of s.buildings.values()) {
    if (b.owner !== fid || !isActive(b)) continue;
    if (b.type === 'mill') mills.push(b);
    if (b.type === 'market') markets++;
  }
  for (const b of s.buildings.values()) {
    if (b.owner !== fid) continue;
    const o = buildingOutput(s, b, mills, markets);
    for (const k of RES_KEYS) prod[k] += o[k];
  }
  let pop = 0;
  let maxPop = 0;
  for (const st of s.settlements) {
    if (st.owner !== fid) continue;
    pop += st.pop;
    maxPop += SETTLEMENT_TIERS[st.tier].maxPop;
  }
  const f = s.factions[fid];
  // Opbrengst van het bewerkte land rond de nederzettingen.
  const landMult = (1 - f.unrest * PRODUCTION.unrestOutputPenalty) * (f.ai ? f.ai.economy : 1);
  for (const st of s.settlements) {
    if (st.owner !== fid || !st.landYield) continue;
    const capMult = st.capturedTicks > 0 ? PRODUCTION.capturedOutput : 1;
    for (const k of RES_KEYS) prod[k] += st.landYield[k] * landMult * capMult;
  }
  prod.gold += pop * TAX_PER_POP_PER_SEC * (1 - f.unrest * PRODUCTION.unrestOutputPenalty) * (f.ai ? f.ai.economy : 1);
  cons.food += pop * FOOD_PER_POP_PER_SEC;
  for (const a of s.armies.values()) if (a.owner === fid) compUpkeep(a.comp, cons);
  return { prod, cons, pop, maxPop };
}

/**
 * Landopbrengst per nederzetting: eigen land binnen de straal levert volgens het
 * terrein, maar alleen zoveel tegels als er boeren zijn om ze te bewerken.
 */
export function settlementLand(s: GameState, st: Settlement): { yield: Resources; tiles: number; worked: number } {
  const m = s.map;
  const r = SETTLEMENT_TIERS[st.tier].radius;
  const sum = zeroRes();
  let tiles = 0;
  for (let dy = -r; dy <= r; dy++)
    for (let dx = -r; dx <= r; dx++) {
      if (dx * dx + dy * dy > r * r) continue;
      const x = st.x + dx;
      const y = st.y + dy;
      if (!m.inBounds(x, y)) continue;
      const i = m.idx(x, y);
      if (m.owner[i] !== st.owner || m.building[i] || m.settlement[i]) continue;
      const t = m.terrain[i];
      const ly = LAND_YIELD[t];
      if (!ly || t === T.Water || t === T.River || t === T.Mountain) continue;
      tiles++;
      for (const k of RES_KEYS) sum[k] += ly[k] ?? 0;
      const res = m.resource[i];
      if (res === RESOURCE.Fertile) sum.food += LAND.fertileFood;
      if (res === RESOURCE.Gold) sum.gold += LAND.goldVein;
      if (m.nearTerrain(x, y, T.Water, 1) || m.nearTerrain(x, y, T.River, 1)) sum.food += LAND.coastFood;
    }
  const worked = Math.min(tiles, Math.floor(st.pop / LAND.popPerTile));
  const out = zeroRes();
  if (tiles > 0) for (const k of RES_KEYS) out[k] = (sum[k] / tiles) * worked;
  return { yield: out, tiles, worked };
}

/** Werkt de gecachete landopbrengst bij (gespreid over de ticks). */
export function tickLand(s: GameState, force = false): void {
  const every = LAND.cacheSec * TICK_RATE;
  for (const st of s.settlements) {
    if (!st.owner) continue;
    if (!force && (s.tick + st.id * 7) % every !== 0) continue;
    const l = settlementLand(s, st);
    st.landYield = l.yield;
    st.landTiles = l.tiles;
    st.landWorked = l.worked;
  }
}

function churchNear(s: GameState, st: Settlement): Building | null {
  for (const b of s.buildings.values())
    if (b.owner === st.owner && b.type === 'church' && isActive(b) && (b.x - st.x) ** 2 + (b.y - st.y) ** 2 <= CHURCH.radius ** 2) return b;
  return null;
}

/** Past de economie toe voor `dt` seconden (wordt elke seconde aangeroepen). */
export function economyTick(s: GameState, dt: number): void {
  for (const f of s.factions) {
    if (!f.alive || f.id === 0) continue;
    const r = computeRates(s, f.id);
    for (const k of RES_KEYS) {
      f.res[k] += (r.prod[k] - r.cons[k]) * dt;
      f.rates[k] = r.prod[k] - r.cons[k];
    }
    f.starving = f.res.food < 0;
    f.unpaid = f.res.gold < 0;
    if (f.res.food < 0) f.res.food = 0;
    if (f.res.gold < 0) f.res.gold = 0;
    for (const k of RES_KEYS) if (f.res[k] < 0) f.res[k] = 0;

    // Bevolking per nederzetting.
    const netFood = r.prod.food - r.cons.food;
    const growth = Math.max(0, Math.min(1, netFood / Math.max(1, r.pop * FOOD_PER_POP_PER_SEC * 0.5)));
    let churches = 0;
    let taverns = 0;
    for (const b of s.buildings.values()) if (b.owner === f.id && b.type === 'tavern' && isActive(b)) taverns += b.level;
    for (const st of s.settlements) {
      if (st.owner !== f.id) continue;
      if (st.capturedTicks > 0) st.capturedTicks = Math.max(0, st.capturedTicks - dt * 10);
      const max = SETTLEMENT_TIERS[st.tier].maxPop;
      const church = churchNear(s, st);
      if (church) churches++;
      if (f.starving) st.pop -= st.pop * POP_STARVE_PER_SEC * dt;
      else if (st.pop < max) {
        const bonus = church ? 1 + CHURCH.popGrowthBonus * church.level : 1;
        st.pop = Math.min(max, st.pop + Math.max(POP_MIN_GROWTH_PER_SEC * growth, st.pop * POP_GROWTH_PER_SEC * growth * bonus) * dt);
      } else if (st.pop > max) st.pop = Math.max(max, st.pop - st.pop * 0.01 * dt);
      if (st.pop < 1) st.pop = 1;
    }

    // Onrust.
    if (f.starving) f.unrest += UPKEEP.unrestGainStarvingPerSec * dt;
    if (f.unpaid) f.unrest += UPKEEP.unrestGainUnpaidPerSec * dt;
    if (!f.starving && !f.unpaid) f.unrest -= (UPKEEP.unrestDecayPerSec + churches * CHURCH.unrestReductionPerSec + Math.min(4, taverns) * TAVERN.unrestReductionPerSec) * dt;
    f.unrest = Math.max(0, Math.min(1, f.unrest));

    // Legers: desertie bij honger of geen soldij, moraal.
    for (const a of s.armies.values()) {
      if (a.owner !== f.id) continue;
      let desert = 0;
      if (f.starving) desert += UPKEEP.starveDesertionPerSec * dt;
      if (f.unpaid) desert += UPKEEP.unpaidDesertionPerSec * dt;
      if (desert > 0) {
        for (let u = 0; u < UNIT_COUNT; u++) a.comp[u] *= 1 - desert;
        a.morale = Math.max(0, a.morale - UPKEEP.starveMoraleLossPerSec * dt);
      } else if (!a.inCombat && a.routTicks <= 0) {
        a.morale = Math.min(1, a.morale + (COMBAT.moraleRegenPerSec + churches * 0.002) * dt);
      }
    }
    if ((f.starving || f.unpaid) && f.isPlayer && s.tick % 150 < 10)
      log(s, f.id, f.starving ? 'Honger! Je soldaten deserteren en je bevolking krimpt.' : 'Geen goud voor soldij: soldaten deserteren.');
  }
}

/** Smidse-onderzoek: wapens of harnassen een niveau hoger. */
export function smithyResearchCost(level: number) {
  return COMBAT.smithyCost(level);
}

export function canResearch(s: GameState, fid: number, kind: 'weapon' | 'armor'): { ok: boolean; reason: string } {
  const f = s.factions[fid];
  const cur = kind === 'weapon' ? f.weaponLvl : f.armorLvl;
  if (cur >= COMBAT.smithyMaxLevel) return { ok: false, reason: 'Maximaal' };
  const smithy = factionHas(s, fid, 'smithy');
  if (!smithy) return { ok: false, reason: 'Smidse nodig' };
  if (smithy.level < cur + 1) return { ok: false, reason: `Smidse niveau ${cur + 1} nodig` };
  if (!canAfford(f.res, smithyResearchCost(cur + 1))) return { ok: false, reason: 'Niet genoeg grondstoffen' };
  return { ok: true, reason: '' };
}

export function research(s: GameState, fid: number, kind: 'weapon' | 'armor'): boolean {
  if (!canResearch(s, fid, kind).ok) return false;
  const f = s.factions[fid];
  const cur = kind === 'weapon' ? f.weaponLvl : f.armorLvl;
  pay(f.res, smithyResearchCost(cur + 1));
  if (kind === 'weapon') f.weaponLvl++;
  else f.armorLvl++;
  return true;
}


/** Verkoop een partij grondstoffen voor goud op de markt. */
export function canSell(s: GameState, fid: number, res: ResKey): boolean {
  return !!MARKET_PRICES[res] && !!factionHas(s, fid, 'market') && s.factions[fid].res[res] >= MARKET_LOT;
}

export function sell(s: GameState, fid: number, res: ResKey): boolean {
  if (!canSell(s, fid, res)) return false;
  const f = s.factions[fid];
  f.res[res] -= MARKET_LOT;
  f.res.gold += MARKET_LOT * (MARKET_PRICES[res] ?? 0);
  return true;
}
