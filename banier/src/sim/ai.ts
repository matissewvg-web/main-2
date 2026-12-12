/**
 * AI voor computerfacties. Eenvoudig maar volledig: economie opbouwen,
 * uitbreiden, rekruteren met counters, gehuchten innemen en zwakke buren
 * aanvallen met een veldleger (met belegeringswapens als er muren zijn).
 */
import { aiCombat } from './encircle';
import {
  AI,
  BUILDINGS,
  BuildingType,
  EXPANSION,
  SETTLEMENT_TIERS,
  SUPPLY,
  T,
  TICK_RATE,
  U,
  UNIT_COUNT,
  UnitId,
  WALLS,
  RESOURCE,
  AI_TRADE,
  EXCHANGE,
} from '../config/balance';
import {
  armySize,
  armyStrength,
  canRecruit,
  ensureGarrison,
  garrisonOfSettlement,
  mergeArmies,
  orderMove,
  recruit,
  stationArmy,
  canHire,
  hire,
  mercCost,
} from './armies';
import {
  buildWalls,
  canAfford,
  buildingsOf,
  canBuildWalls,
  canGrow,
  canPlace,
  canUpgrade,
  demolish,
  growSettlement,
  placeBuilding,
  slotsUsed,
  upgradeBuilding,
} from './buildings';
import { strength } from './combat';
import { F, isFlat } from '../world/map';
import { aiNaval } from './naval';
import { aiSimple } from './waves';
import { ExRes, canExchange, canResearch, exchange, exchangePrice, hasMarket, research } from './economy';
import { Army, Comp, Faction, GameState, Settlement, armyPos, atWar, emptyComp } from './state';
import { warsOf } from './diplomacy';
import { convoyFor, sendConvoy } from './convoys';
import { canDisband, disbandLevies, raiseLevy } from './levy';
import { canStartExpansion, claimable, startExpansion, totalPop } from './territory';

function count(s: GameState, fid: number, type: BuildingType): number {
  let n = 0;
  for (const b of s.buildings.values()) if (b.owner === fid && b.type === type) n++;
  return n;
}

/**
 * Zoek een goede plek voor een gebouw binnen de eigen nederzettingen.
 * Eerst goedkoop kandidaten scoren, daarna alleen de beste paar volledig
 * controleren met canPlace (dat is duur door de bouwplekkentelling).
 */
function findSpot(s: GameState, fid: number, type: BuildingType, near?: { x: number; y: number }): [number, number] | null {
  const m = s.map;
  const def = BUILDINGS[type];
  const rule = def.rule;
  const sts = s.settlements.filter((st) => st.owner === fid);
  const generic = type === 'tower' || type === 'castle' || type === 'granary';
  const cands: { x: number; y: number; score: number }[] = [];
  for (const st of sts) {
    if (def.usesSlot && slotsUsed(s, st) >= SETTLEMENT_TIERS[st.tier].slots) continue;
    if (rule === 'inVillage' && st.tier < 1) continue;
    if (rule === 'inTown' && st.tier < 2) continue;
    const r = generic ? SETTLEMENT_TIERS[st.tier].radius + 8 : rule === 'inVillage' || rule === 'inTown' ? 4 : SETTLEMENT_TIERS[st.tier].radius;
    for (let k = 0; k < 90; k++) {
      const dx = Math.round((s.rng.next() * 2 - 1) * r);
      const dy = Math.round((s.rng.next() * 2 - 1) * r);
      const x = st.x + dx;
      const y = st.y + dy;
      if (!m.inBounds(x, y)) continue;
      const i = m.idx(x, y);
      if (m.owner[i] !== fid || m.building[i] || m.settlement[i]) continue;
      const t = m.terrain[i];
      if (t === T.Water || t === T.River || t === T.Mountain) continue;
      // Snelle voorfilter op terrein.
      if ((rule === 'plains' || rule === 'plainsOrRiver') && !isFlat(t)) continue;
      if (rule === 'hills' && t !== T.Hills) continue;
      if (rule === 'goldVein' && m.resource[i] !== RESOURCE.Gold) continue;
      if (rule === 'nearForest' && (t === T.Forest || !m.nearTerrain(x, y, T.Forest, 1))) continue;
      if (rule === 'nearWater' && !m.nearTerrain(x, y, T.Water, 1) && !m.nearTerrain(x, y, T.River, 1)) continue;
      if (rule === 'coast' && !(m.flags[i] & F.Coast)) continue;
      let score = -Math.hypot(dx, dy) * 0.3 + s.rng.next();
      const res = m.resource[i];
      if (type === 'farm') {
        if (res === RESOURCE.Fertile) score += 6;
        if (t === T.Heath) score -= 3;
        for (let q = 0; q < 8; q++) {
          const nx = x + ((q % 3) - 1) * 2;
          const ny = y + (Math.floor(q / 3) - 1) * 2;
          if (m.inBounds(nx, ny) && m.building[m.idx(nx, ny)]) score += 0.6;
        }
      }
      if (type === 'quarry' && res === RESOURCE.Stone) score += 6;
      if (type === 'ironmine' && res === RESOURCE.Iron) score += 6;
      if (type === 'lumber') score += m.countTerrain(x, y, T.Forest, 2) * 0.5;
      if (type === 'castle' && t === T.Hills) score += 5;
      if (generic) score += Math.min(20, s.supportDist[i] === 65535 ? 0 : s.supportDist[i]) * 0.2 + Math.hypot(dx, dy) * 0.5;
      if (near) score -= Math.hypot(near.x - x, near.y - y) * 0.6;
      cands.push({ x, y, score });
    }
  }
  cands.sort((a, b) => b.score - a.score);
  for (let k = 0; k < Math.min(10, cands.length); k++) {
    const c = cands[k];
    if (canPlace(s, fid, type, c.x, c.y).ok) return [c.x, c.y];
  }
  return null;
}

function tryBuild(s: GameState, f: Faction, type: BuildingType, near?: { x: number; y: number }): boolean {
  const spot = findSpot(s, f.id, type, near);
  if (!spot) return false;
  return placeBuilding(s, f.id, type, spot[0], spot[1]) !== null;
}

// ---------------------------------------------------------------------------
// Economie
// ---------------------------------------------------------------------------

function thinkEconomy(s: GameState, f: Faction): void {
  const pop = totalPop(s, f.id);
  const has = (t: BuildingType) => count(s, f.id, t);
  const r = f.rates;
  const wants: BuildingType[] = [];
  const sts = s.settlements.filter((st) => st.owner === f.id);
  let freeSlots = 0;
  for (const st of sts) freeSlots += SETTLEMENT_TIERS[st.tier].slots - slotsUsed(s, st);
  const late = (sec: number) => s.tick > sec * TICK_RATE;
  if (r.food < 0.8 || f.res.food < 100) wants.push('farm');
  if (!has('barracks')) wants.push('barracks');
  if (!has('market')) wants.push('market');
  if (has('lumber') < 2) wants.push('lumber');
  if (!has('quarry')) wants.push('quarry');
  if (!has('range') && late(60)) wants.push('range');
  if (!has('ironmine') && late(60)) wants.push('ironmine');
  wants.push('goldmine');
  if (!has('smithy') && late(180)) wants.push('smithy');
  if (!has('stable') && late(200)) wants.push('stable');
  if (freeSlots > 2) {
    if (has('farm') < 2 + Math.floor(pop / 120)) wants.push('farm');
    if (r.wood < 1.5 && has('lumber') < 3) wants.push('lumber');
    if (r.stone < 1 && has('quarry') < 2) wants.push('quarry');
    if (r.iron < 0.8 && has('ironmine') < 2) wants.push('ironmine');
    if (has('market') < sts.filter((st) => st.tier >= 1).length) wants.push('market');
  }
  if (!has('siegeworks') && sts.some((st) => st.tier >= 2)) wants.push('siegeworks');
  if (late(150) && has('tower') < 1 + Math.floor(f.landTiles / 600)) wants.push('tower');
  if (late(360) && has('castle') < Math.floor(f.landTiles / 1400)) wants.push('castle');
  // Haven: op eilandkaarten vroeg en belangrijk, elders later.
  {
    const islands = s.shape === 'archipel' || s.shape === 'kust';
    const coastal = sts.some((st) => s.map.nearTerrain(st.x, st.y, T.Water, SETTLEMENT_TIERS[st.tier].radius));
    if (coastal && late(islands ? 45 : 240) && has('harbour') < (islands ? Math.min(3, 1 + Math.floor(f.landTiles / 1500)) : 1)) {
      if (islands) wants.unshift('harbour');
      else wants.push('harbour');
    }
  }

  // Vol dorp zonder markt: een boerderij of houthakker opofferen voor een markt
  // (zonder markt geen handel, en zonder steen groeit het dorp nooit).
  if (!has('market') && freeSlots === 0 && late(240) && r.food > 3 && canAfford(f.res, BUILDINGS.market.cost)) {
    const victim = buildingsOf(s, f.id)
      .filter((b) => (b.type === 'farm' && has('farm') > 2) || (b.type === 'lumber' && has('lumber') > 1))
      .sort((a, b) => a.level - b.level)[0];
    if (victim) demolish(s, victim);
  }

  let actions = 0;
  const tried = new Set<BuildingType>();
  for (const t of wants) {
    if (actions >= 2) break;
    if (tried.has(t)) continue;
    tried.add(t);
    if (!canAfford(f.res, BUILDINGS[t].cost)) continue;
    if (tryBuild(s, f, t)) actions++;
  }
  // Voorraadschuur richting het doelwit van de veldtocht.
  const ai = f.ai;
  if (ai && ai.campaign && late(200) && has('granary') < 1 + Math.floor(f.landTiles / 3000)) {
    if (canAfford(f.res, BUILDINGS.granary.cost)) tryBuild(s, f, 'granary', ai.campaign);
  }

  // Nederzettingen laten groeien.
  for (const st of s.settlements) if (st.owner === f.id && canGrow(s, st).ok && s.rng.chance(0.6)) growSettlement(s, st);

  // Muren: eerst de hoofdstad, daarna grensnederzettingen.
  if (s.tick > 200 * TICK_RATE && f.res.wood > 300) {
    for (const st of s.settlements) {
      if (st.owner !== f.id || st.walls >= (st.tier >= 1 ? 2 : 1)) continue;
      if (st.walls === 1 && f.res.stone < 450) continue;
      if (canBuildWalls(s, st).ok) {
        buildWalls(s, st);
        break;
      }
    }
  }

  // Opwaarderen: vooral als de bouwplekken vol zitten.
  const rich = f.res.gold > AI_TRADE.richGold;
  if (freeSlots <= 1 || (f.res.wood > 500 && f.res.gold > 350) || rich) {
    const order = ['market', 'farm', 'goldmine', 'lumber', 'quarry', 'ironmine', 'smithy', 'barracks', 'stable', 'range'];
    const list = buildingsOf(s, f.id).filter((b) => b.buildLeft === 0 && order.includes(b.type));
    list.sort((a, b) => a.level - b.level || order.indexOf(a.type) - order.indexOf(b.type));
    for (const b of list.slice(0, rich ? 4 : 2)) if (canUpgrade(s, b).ok && f.res.gold > 120) upgradeBuilding(s, b);
  }
  // Rijk: extra torens en burchten aan de grens.
  if (rich && late(240)) {
    if (has('tower') < 2 + Math.floor(f.landTiles / 400) && canAfford(f.res, BUILDINGS.tower.cost)) tryBuild(s, f, 'tower');
    if (has('castle') < 1 + Math.floor(f.landTiles / 1000) && canAfford(f.res, BUILDINGS.castle.cost)) tryBuild(s, f, 'castle');
  }
  if (f.res.iron > 150 && f.res.gold > 250) {
    if (canResearch(s, f.id, 'weapon').ok) research(s, f.id, 'weapon');
    else if (canResearch(s, f.id, 'armor').ok) research(s, f.id, 'armor');
  }
}

// ---------------------------------------------------------------------------
// Handel: markt en handelsroutes
// ---------------------------------------------------------------------------

/** Wat de AI de komende tijd aan grondstoffen nodig heeft (groeien, muren). */
function stockGoal(s: GameState, f: Faction): Record<ExRes, number> {
  const goal: Record<ExRes, number> = { wood: AI_TRADE.minWood, stone: AI_TRADE.minStone, iron: AI_TRADE.minIron, food: AI_TRADE.minFood };
  for (const st of s.settlements) {
    if (st.owner !== f.id) continue;
    const next = SETTLEMENT_TIERS[st.tier + 1];
    if (next && st.pop >= next.upgradePop * 0.85) {
      goal.stone = Math.max(goal.stone, (next.upgradeCost.stone ?? 0) + 40);
      goal.wood = Math.max(goal.wood, (next.upgradeCost.wood ?? 0) + 40);
    }
    if (st.walls === 1 && s.tick > 200 * TICK_RATE) goal.stone = Math.max(goal.stone, 450);
  }
  return goal;
}

function thinkTrade(s: GameState, f: Faction): void {
  if (!hasMarket(s, f.id)) return;
  const goal = stockGoal(s, f);
  const reserve = AI_TRADE.goldReserve + (warsOf(s, f.id).length ? AI_TRADE.warReserve : 0);
  let lots = 0;
  // Kopen wat ontbreekt (steen eerst: zonder steen groeit niets).
  for (const r of ['stone', 'wood', 'iron', 'food'] as ExRes[]) {
    while (lots < AI_TRADE.lotsPerThink && f.res[r] < goal[r] && canExchange(s, f.id, r, true).ok) {
      const price = exchangePrice(s, f.id, r, true);
      if (f.res.gold - price < reserve || price > AI_TRADE.maxPriceMult * EXCHANGE.buy[r] * EXCHANGE.lot) break;
      exchange(s, f.id, r, true);
      lots++;
    }
  }
  // Overschot verkopen.
  for (const r of ['food', 'wood', 'stone', 'iron'] as ExRes[]) {
    const keep = Math.max(goal[r] * 2, r === 'food' ? AI_TRADE.keepFood : AI_TRADE.keepOther);
    while (lots < AI_TRADE.lotsPerThink && f.res[r] > keep && canExchange(s, f.id, r, false).ok) {
      exchange(s, f.id, r, false);
      lots++;
    }
  }
  // Handelsroutes opent convoys.ts (aiTrade) al, met een rem op de padzoekkosten.
}

// ---------------------------------------------------------------------------
// Uitbreiding
// ---------------------------------------------------------------------------

function thinkExpansion(s: GameState, f: Faction): void {
  if (f.expansions.length) return;
  const cap = s.settlements[f.capitalId];
  if (!cap) return;
  let pop = 0;
  let maxPop = 0;
  for (const st of s.settlements)
    if (st.owner === f.id) {
      pop += st.pop;
      maxPop += SETTLEMENT_TIERS[st.tier].maxPop;
    }
  if (pop < maxPop * 0.5) return;
  let pkg = -1;
  for (let p = EXPANSION.packages.length - 1; p >= 0; p--) {
    const c = EXPANSION.packages[p].cost;
    if (f.res.food > (c.food ?? 0) + 100 && f.res.gold > (c.gold ?? 0) + 50 && canStartExpansion(s, f.id, p).ok) {
      pkg = p;
      break;
    }
  }
  if (pkg < 0) return;
  // Kies een richting: neutraal land dicht bij een eigen nederzetting.
  const m = s.map;
  let best: [number, number] | null = null;
  let bestScore = -Infinity;
  const sts = s.settlements.filter((st) => st.owner === f.id);
  for (let k = 0; k < 160; k++) {
    const st = s.rng.pick(sts);
    const ang = s.rng.next() * Math.PI * 2;
    const d = 8 + s.rng.next() * 22;
    const x = Math.round(st.x + Math.cos(ang) * d);
    const y = Math.round(st.y + Math.sin(ang) * d);
    if (!m.inBounds(x, y)) continue;
    const i = m.idx(x, y);
    if (!claimable(s, i)) continue;
    let score = -d * 0.4 + s.rng.next() * 2;
    const res = m.resource[i];
    if (res) score += 4;
    // Richting een neutraal gehucht is aantrekkelijk (daarna innemen).
    for (const h of s.settlements) if (!h.owner && Math.hypot(h.x - x, h.y - y) < 8) score += 3;
    if (score > bestScore) {
      bestScore = score;
      best = [x, y];
    }
  }
  const ai = f.ai!;
  if (best) {
    startExpansion(s, f.id, pkg, best[0], best[1]);
    ai.stuck = Math.max(0, (ai.stuck ?? 0) - 2);
  } else ai.stuck = Math.min(30, (ai.stuck ?? 0) + 1);
}

// ---------------------------------------------------------------------------
// Leger
// ---------------------------------------------------------------------------

function enemyCompNear(s: GameState, f: Faction, x: number, y: number, r: number): Comp {
  const c = emptyComp();
  for (const a of s.armies.values()) {
    if (a.owner === f.id || !a.owner || !atWar(s, f.id, a.owner)) continue;
    const p = armyPos(a);
    if ((p.x - x) ** 2 + (p.y - y) ** 2 > r * r) continue;
    for (let u = 0; u < UNIT_COUNT; u++) c[u] += a.comp[u];
  }
  return c;
}

/** Welke eenheid rekruteren, gegeven wat de vijand in de buurt heeft? */
function pickUnit(s: GameState, f: Faction, enemy: Comp, own: Comp): UnitId[] {
  const total = enemy.reduce((a, b) => a + b, 0);
  const share = (u: number) => (total > 0 ? enemy[u] / total : 0);
  const cav = share(U.knight) + share(U.scout);
  const ranged = share(U.archer) + share(U.crossbow);
  const armored = share(U.sword) + share(U.knight);
  const infantry = share(U.militia) + share(U.spear);
  const ownTotal = own.reduce((a, b) => a + b, 0) || 1;
  const pref: UnitId[] = [];
  if (cav > 0.25) pref.push('spear');
  if (armored > 0.3) pref.push('crossbow');
  if (ranged > 0.3) pref.push('knight', 'scout');
  if (infantry > 0.4) pref.push('sword', 'archer');
  // Basismix.
  const mix: [UnitId, number][] = [
    ['spear', 0.25],
    ['sword', 0.25],
    ['archer', 0.2],
    ['crossbow', 0.1],
    ['knight', 0.15],
    ['scout', 0.05],
  ];
  mix.sort((a, b) => own[U[a[0]]] / ownTotal - a[1] - (own[U[b[0]]] / ownTotal - b[1]));
  for (const [u] of mix) pref.push(u);
  pref.push('militia');
  return pref;
}

function thinkMilitary(s: GameState, f: Faction): void {
  const ai = f.ai!;
  const cap = s.settlements[f.capitalId];
  if (!cap) return;
  const pop = totalPop(s, f.id);
  const field: Army[] = [];
  let soldiers = 0;
  const own = emptyComp();
  for (const a of s.armies.values()) {
    if (a.owner !== f.id) continue;
    soldiers += armySize(a);
    for (let u = 0; u < UNIT_COUNT; u++) own[u] += a.comp[u];
    if (a.garrisonOf < 0) field.push(a);
  }

  const target = Math.max(30, pop * AI.armyPerPop * ai.aggression);
  const wars = warsOf(s, f.id);
  const hasBarracks = count(s, f.id, 'barracks') > 0;
  const prof = soldiers - own[U.levy];

  // 0. Heerban: oproepen bij oorlog of zolang er nog geen beroepsleger is
  //    (gehuchten innemen); naar huis sturen in vredestijd zodra het kan.
  const threatened = s.settlements.some((st) => st.owner === f.id && enemyCompNear(s, f, st.x, st.y, 12).some((v) => v > 0.5));
  if ((wars.length && (threatened || soldiers < target)) || (!hasBarracks && s.tick > 30 * TICK_RATE && soldiers < 70)) {
    const sts = s.settlements.filter((st) => st.owner === f.id).sort((a, b) => (a.id === f.capitalId ? -1 : 0) - (b.id === f.capitalId ? -1 : 0) || b.pop - a.pop);
    for (const st of sts.slice(0, wars.length ? 4 : 1)) raiseLevy(s, st);
  } else if (!wars.length && prof >= 30 && own[U.levy] > 0) {
    for (const a of field) if (!a.path.length && !a.inCombat && a.targetSettlement < 0 && canDisband(s, a).ok) disbandLevies(s, a);
  }

  // 1. Rekruteren tot het doel.
  if (soldiers < target && f.res.food > 80) {
    const enemy = enemyCompNear(s, f, cap.x, cap.y, 60);
    const prefs = pickUnit(s, f, enemy, own);
    const wantSiege = ai.targetSettlement >= 0 && targetNeedsSiege(s, ai.targetSettlement) && own[U.ram] + own[U.trebuchet] < 2;
    if (wantSiege) prefs.unshift('ram', 'trebuchet');
    let done = 0;
    for (const st of s.settlements.filter((x) => x.owner === f.id).sort((a, b) => b.pop - a.pop)) {
      if (done >= 2) break;
      if (st.queue.length >= 2) continue;
      for (const u of prefs) {
        if (canRecruit(s, st, u).ok) {
          recruit(s, st, u);
          done++;
          break;
        }
      }
    }
  }

  // 1b. Huurlingen: goud omzetten in soldaten als de bevolking de grens is.
  if (f.res.gold > AI_TRADE.richGold || (wars.length && f.res.gold > AI_TRADE.richGold * 0.5)) {
    const cap2 = soldiers < target * (wars.length ? 1.6 : 1.2);
    if (cap2) {
      const enemy = enemyCompNear(s, f, cap.x, cap.y, 60);
      const prefs = pickUnit(s, f, enemy, own);
      const sts = s.settlements.filter((x) => x.owner === f.id && x.tier >= 1).sort((a, b) => b.tier - a.tier || b.pop - a.pop);
      outer: for (const st of sts.slice(0, 2)) {
        for (const u of prefs) {
          if (canHire(s, st, u).ok && f.res.gold - mercCost(s, f.id, u) > AI_TRADE.goldReserve * 2) {
            hire(s, st, u);
            break outer;
          }
        }
      }
    }
  }

  // 2. Garnizoenen: elke nederzetting een minimum; hoofdstad meer.
  for (const st of s.settlements) {
    if (st.owner !== f.id) continue;
    const g = garrisonOfSettlement(s, st);
    const want = st.id === f.capitalId ? 25 : 12;
    if ((g ? armySize(g) : 0) >= want) continue;
    const local = field.find((a) => a.x === st.x && a.y === st.y && !a.path.length && armySize(a) <= want * 1.5);
    if (local) {
      ensureGarrison(s, 'settlement', st.id);
      stationArmy(s, local);
      field.splice(field.indexOf(local), 1);
    }
  }

  // 3. Veldlegers verzamelen bij de hoofdstad.
  const idle = field.filter((a) => !a.path.length && a.routTicks <= 0 && !a.inCombat && s.armies.has(a.id));
  const home = idle.filter((a) => Math.hypot(a.x - cap.x, a.y - cap.y) < 10);
  if (home.length > 1) mergeArmies(s, home);
  for (const a of idle) {
    if (!s.armies.has(a.id)) continue;
    const raiding = s.tick < ai.raidUntil && a.supply >= SUPPLY.lowThreshold;
    if (Math.hypot(a.x - cap.x, a.y - cap.y) >= 10 && !raiding && (a.targetSettlement < 0 || (a.supply < SUPPLY.lowThreshold && !convoyFor(s, a)))) orderMove(s, a, cap.x + 1, cap.y + 1);
  }

  // 4. Terugtrekken bij slechte bevoorrading of moraal. Een leger op
  // veldtocht vraagt vroeg een konvooi en wacht erop in plaats van om te keren.
  for (const a of field) {
    if (!s.armies.has(a.id) || a.inCombat) continue;
    const t = a.targetSettlement >= 0 ? s.settlements[a.targetSettlement] : undefined;
    if (t && a.supply < 0.8 && f.res.food >= 120 && s.tick >= (a.convoyTryAt ?? 0) && !convoyFor(s, a)) {
      if (!sendConvoy(s, a)) a.convoyTryAt = s.tick + 60 * TICK_RATE;
    }
    const cv = convoyFor(s, a);
    const tDist = t ? Math.hypot(a.x - t.x, a.y - t.y) : 0;
    if (t && cv && a.supply < 0.6 && a.path.length && tDist > 6) a.path = []; // wachten op het konvooi
    else if (t && !a.path.length && a.supply > 0.9 && tDist > 1.5) orderMove(s, a, t.x, t.y); // verder
    const fed = !!cv && Math.hypot(cv.x - a.x, cv.y - a.y) < 25;
    if ((a.supply < 0.2 && !fed) || a.morale < 0.35) {
      a.stance = 'hold';
      a.targetSettlement = -1;
      orderMove(s, a, cap.x + 1, cap.y + 1);
    }
  }

  // 5. Verdedigen: vijand bij een eigen nederzetting?
  const main = [...s.armies.values()]
    .filter((a) => a.owner === f.id && a.garrisonOf < 0 && a.routTicks <= 0)
    .sort((a, b) => armySize(b) - armySize(a))[0];
  if (!main) return;
  for (const st of s.settlements) {
    if (st.owner !== f.id) continue;
    const threat = enemyCompNear(s, f, st.x, st.y, 10);
    const tsize = threat.reduce((a, b) => a + b, 0);
    if (tsize > 5) {
      const ours = armyStrength(s, main, threat);
      const theirs = strength({ comp: threat, morale: 1, supply: 1, weaponLvl: 0, armorLvl: 0, terrain: T.Plains, fortDef: 1, behindWalls: false, onFord: false }, main.comp);
      if (ours > theirs * 0.9 && main.targetSettlement < 0) {
        main.stance = 'attack';
        orderMove(s, main, st.x, st.y);
        return;
      }
    }
  }

  // 5b. Een veel sterkere vijand bij de hoofdstad: veldleger terug naar huis (muren en heerban helpen).
  {
    const threat = enemyCompNear(s, f, cap.x, cap.y, 16);
    if (threat.reduce((a, b) => a + b, 0) > 20) {
      const ours = armyStrength(s, main, threat);
      const theirs = strength({ comp: threat, morale: 1, supply: 1, weaponLvl: 0, armorLvl: 0, terrain: T.Plains, fortDef: 1, behindWalls: false, onFord: false }, main.comp);
      if (theirs > ours * 1.15 && Math.hypot(main.x - cap.x, main.y - cap.y) > 3) {
        main.targetSettlement = -1;
        main.stance = 'hold';
        orderMove(s, main, cap.x, cap.y);
        return;
      }
    }
  }

  // 5c. Kans grijpen: een zwakker vijandelijk veldleger vlakbij aanvallen.
  if (!main.path.length || main.targetSettlement < 0) {
    const prey = weakEnemyArmyNear(s, f, main, AI_TRADE.preyRange);
    if (prey) {
      main.stance = 'attack';
      orderMove(s, main, prey.x, prey.y);
      ai.lastAttackTick = s.tick;
      return;
    }
  }

  // 6. Aanvallen: gehucht of vijandelijke nederzetting.
  const size = armySize(main);
  if (main.targetSettlement >= 0) {
    const tgt = s.settlements[main.targetSettlement];
    if (!tgt || tgt.owner === f.id || (tgt.owner && !atWar(s, f.id, tgt.owner))) main.targetSettlement = -1;
    return;
  }
  if (size < 20 || main.path.length) return;
  let bestT: Settlement | null = null;
  let bestScore = -Infinity;
  for (const st of s.settlements) {
    if (st.owner === f.id) continue;
    if (st.owner && (!atWar(s, f.id, st.owner) || size < AI.minAttackSize)) continue;
    const d = Math.hypot(st.x - cap.x, st.y - cap.y);
    if (d > AI.maxTargetDistance) continue;
    if (gapToOwnLand(s, f.id, st.x, st.y, st.owner ? AI.maxBorderGap : AI.maxHamletGap) < 0) continue;
    const g = garrisonOfSettlement(s, st);
    const defComp = g ? g.comp.slice() : emptyComp();
    const nearEnemy = st.owner ? enemyCompNear(s, f, st.x, st.y, 8) : emptyComp();
    for (let u = 0; u < UNIT_COUNT; u++) defComp[u] = Math.max(defComp[u], nearEnemy[u]);
    const defSide = { comp: defComp, morale: 1, supply: 1, weaponLvl: 0, armorLvl: 0, terrain: s.map.terrain[s.map.idx(st.x, st.y)], fortDef: st.walls ? WALLS[st.walls].defense : 1, behindWalls: st.walls > 0, onFord: false };
    const theirs = strength(defSide, main.comp) + 20;
    const ours = armyStrength(s, main, defComp);
    if (ours < theirs * AI.attackRatio) continue;
    if (st.walls >= 2 && st.wallHp > 0 && own[U.ram] + own[U.trebuchet] < 1) {
      ai.targetSettlement = st.id; // onthouden: belegeringswapens bouwen
      continue;
    }
    // In oorlog gaan vijandelijke dorpen voor op neutrale gehuchten.
    let score = -d + (st.owner ? (10 + AI.warTargetBonus) * ai.aggression : wars.length ? 5 : 15) + st.pop * 0.05;
    if (st.owner) {
      // Toeslaan waar het vijandelijke veldleger niet is.
      const away = enemyFieldDistance(s, st.owner, st.x, st.y);
      score += Math.min(30, away) * 0.6;
      if (st.id === s.factions[st.owner].capitalId) score += 8;
    }
    if (score > bestScore) {
      bestScore = score;
      bestT = st;
    }
  }
  if (bestT) {
    // Alle veldlegers in de buurt van de hoofdstad meenemen.
    mergeArmies(s, [main, ...field.filter((a) => a !== main && Math.hypot(a.x - main.x, a.y - main.y) < 4)]);
    main.stance = 'attack';
    orderMove(s, main, bestT.x, bestT.y);
    main.targetSettlement = bestT.id;
    ai.lastAttackTick = s.tick;
    ai.campaign = { x: bestT.x, y: bestT.y };
    return;
  }
  // 7. Grensoorlog: geen haalbare nederzetting? Druk dan de grens in bij een zwakke buur.
  if (wars.length && size >= AI.minAttackSize * 0.7 && s.tick >= ai.raidUntil) {
    const tgt = findBorderTarget(s, f, main);
    if (tgt) {
      mergeArmies(s, [main, ...field.filter((a) => a !== main && Math.hypot(a.x - main.x, a.y - main.y) < 4)]);
      main.stance = 'attack';
      orderMove(s, main, tgt.x, tgt.y);
      ai.raidUntil = s.tick + AI.raidSeconds * TICK_RATE;
      ai.lastAttackTick = s.tick;
      ai.campaign = tgt;
    }
  }
}

/** Afstand van (x, y) tot het grootste veldleger van factie `owner`. */
function enemyFieldDistance(s: GameState, owner: number, x: number, y: number): number {
  let best: Army | null = null;
  for (const a of s.armies.values()) if (a.owner === owner && a.garrisonOf < 0 && (!best || armySize(a) > armySize(best))) best = a;
  if (!best) return 99;
  const p = armyPos(best);
  return Math.hypot(p.x - x, p.y - y);
}

/** Een vijandelijk veldleger binnen `r` tegels dat we duidelijk aankunnen. */
function weakEnemyArmyNear(s: GameState, f: Faction, main: Army, r: number): { x: number; y: number } | null {
  const mp = armyPos(main);
  let best: { x: number; y: number } | null = null;
  let bestD = Infinity;
  for (const a of s.armies.values()) {
    if (!a.owner || a.owner === f.id || a.garrisonOf >= 0 || !atWar(s, f.id, a.owner)) continue;
    const p = armyPos(a);
    const d = Math.hypot(p.x - mp.x, p.y - mp.y);
    if (d > r || d >= bestD) continue;
    if (s.fortZone[s.map.idx(Math.round(p.x), Math.round(p.y))] === a.owner) continue;
    const near = enemyCompNear(s, f, p.x, p.y, 6);
    const ours = armyStrength(s, main, near);
    const theirs = strength({ comp: near, morale: a.morale, supply: 1, weaponLvl: s.factions[a.owner].weaponLvl ?? 0, armorLvl: s.factions[a.owner].armorLvl ?? 0, terrain: s.map.terrain[s.map.idx(Math.round(p.x), Math.round(p.y))], fortDef: 1, behindWalls: false, onFord: false }, main.comp);
    if (ours < theirs * AI_TRADE.preyRatio) continue;
    best = { x: Math.round(p.x), y: Math.round(p.y) };
    bestD = d;
  }
  return best;
}

/** Zwak verdedigd vijandelijk grensland dicht bij het veldleger. */
function findBorderTarget(s: GameState, f: Faction, main: Army): { x: number; y: number } | null {
  const m = s.map;
  const R = AI.raidRange;
  const cands: { x: number; y: number; d: number }[] = [];
  for (let dy = -R; dy <= R; dy += 2)
    for (let dx = -R; dx <= R; dx += 2) {
      const x = main.x + dx;
      const y = main.y + dy;
      if (!m.inBounds(x, y)) continue;
      const o = m.owner[y * m.w + x];
      if (!o || o === f.id || !s.factions[o].alive || !atWar(s, f.id, o)) continue;
      if (s.fortZone[y * m.w + x]) continue;
      cands.push({ x, y, d: Math.hypot(dx, dy) });
    }
  cands.sort((a, b) => a.d - b.d);
  let tested = 0;
  for (const c of cands) {
    if (tested++ > 20) break;
    if (gapToOwnLand(s, f.id, c.x, c.y, 6) < 0) continue;
    const enemy = enemyCompNear(s, f, c.x, c.y, 10);
    const ours = armyStrength(s, main, enemy);
    const theirs = strength({ comp: enemy, morale: 1, supply: 1, weaponLvl: 0, armorLvl: 0, terrain: m.terrain[m.idx(c.x, c.y)], fortDef: 1, behindWalls: false, onFord: false }, main.comp) + 30;
    if (ours >= theirs * AI.attackRatio) return { x: c.x, y: c.y };
  }
  return null;
}

/** Afstand van (x,y) tot het dichtstbijzijnde eigen land, of -1 als verder dan maxGap. */
function gapToOwnLand(s: GameState, fid: number, x: number, y: number, maxGap: number): number {
  const m = s.map;
  for (let r = 0; r <= maxGap; r += 2) {
    for (let k = 0; k < Math.max(8, r * 6); k++) {
      const a = (k / Math.max(8, r * 6)) * Math.PI * 2;
      const xx = Math.round(x + Math.cos(a) * r);
      const yy = Math.round(y + Math.sin(a) * r);
      if (m.inBounds(xx, yy) && m.owner[yy * m.w + xx] === fid) return r;
    }
  }
  return -1;
}

function targetNeedsSiege(s: GameState, id: number): boolean {
  const st = s.settlements[id];
  return !!st && st.walls >= 2 && st.wallHp > 0;
}

export function aiThink(s: GameState, f: Faction): void {
  const ai = f.ai!;
  ai.nextThink = s.tick + Math.round(AI.thinkEverySec * TICK_RATE * (0.8 + s.rng.next() * 0.4));
  if (!f.alive) return;
  if (!s.settlements[f.capitalId] || s.settlements[f.capitalId].owner !== f.id) {
    const other = s.settlements.find((st) => st.owner === f.id);
    f.capitalId = other ? other.id : -1;
    if (!other) return;
  }
  if (s.style === 'strijd') {
    ai.nextThink = s.tick + Math.round(TICK_RATE * (1.5 + s.rng.next() * 1.5));
    aiCombat(s, f);
    return;
  }
  if (s.style === 'territoriaal') {
    ai.nextThink = s.tick + Math.round(TICK_RATE * (1 + s.rng.next() * 1.5));
    aiSimple(s, f);
    aiNaval(s, f.id);
    return;
  }
  thinkEconomy(s, f);
  thinkTrade(s, f);
  thinkExpansion(s, f);
  thinkMilitary(s, f);
  aiNaval(s, f.id);
}
