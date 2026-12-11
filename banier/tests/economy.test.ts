import { describe, expect, it } from 'vitest';
import { FOOD_PER_POP_PER_SEC, LEVEL_OUTPUT, MARKET_LOT, MARKET_PRICES, PRODUCTION, RESOURCE, TAX_PER_POP_PER_SEC, U, UNITS } from '../src/config/balance';
import { createArmy } from '../src/sim/armies';
import { canPlace, placeBuilding } from '../src/sim/buildings';
import { buildingOutput, computeRates, economyTick, sell } from '../src/sim/economy';
import { emptyComp } from '../src/sim/state';
import { addBuilding, addSettlement, flatState } from './helpers';

describe('productie', () => {
  it('een boerderij op vruchtbare grond levert meer op', () => {
    const s = flatState();
    addSettlement(s, 1, 20, 20);
    const plain = addBuilding(s, 1, 'farm', 22, 20);
    s.map.resource[s.map.idx(18, 20)] = RESOURCE.Fertile;
    const fertile = addBuilding(s, 1, 'farm', 18, 20);
    expect(buildingOutput(s, fertile).food).toBeCloseTo(buildingOutput(s, plain).food * PRODUCTION.fertileFarmBonus);
  });

  it('niveaus en molens verhogen de voedselproductie', () => {
    const s = flatState();
    addSettlement(s, 1, 20, 20);
    const farm = addBuilding(s, 1, 'farm', 22, 20);
    const base = buildingOutput(s, farm).food;
    farm.level = 3;
    expect(buildingOutput(s, farm).food).toBeCloseTo(base * LEVEL_OUTPUT[3]);
    farm.level = 1;
    const mill = addBuilding(s, 1, 'mill', 23, 21);
    expect(buildingOutput(s, farm, [mill]).food).toBeCloseTo(base * (1 + PRODUCTION.millBonusPerLevel));
  });

  it('een ingenomen gebouw draait eerst op halve productie', () => {
    const s = flatState();
    addSettlement(s, 1, 20, 20);
    const farm = addBuilding(s, 1, 'farm', 22, 20);
    const base = buildingOutput(s, farm).food;
    farm.penalty = 100;
    expect(buildingOutput(s, farm).food).toBeCloseTo(base * PRODUCTION.capturedOutput);
  });

  it('gebouwen onder constructie produceren niets', () => {
    const s = flatState();
    addSettlement(s, 1, 20, 20);
    s.factions[1].res.wood = 1000;
    s.factions[1].res.gold = 1000;
    const b = placeBuilding(s, 1, 'farm', 22, 20)!;
    expect(b.buildLeft).toBeGreaterThan(0);
    expect(buildingOutput(s, b).food).toBe(0);
  });

  it('handel: elke extra markt geeft meer goud per markt', () => {
    const s = flatState(80, 40);
    addSettlement(s, 1, 20, 20);
    addSettlement(s, 1, 50, 20);
    const m1 = addBuilding(s, 1, 'market', 21, 20);
    const alone = buildingOutput(s, m1, [], 1).gold;
    const trading = buildingOutput(s, m1, [], 2).gold;
    expect(trading - alone).toBeCloseTo(PRODUCTION.tradePerMarket);
  });
});

describe('verbruik, honger en groei', () => {
  it('bevolking eet voedsel en betaalt belasting; legers kosten onderhoud', () => {
    const s = flatState();
    addSettlement(s, 1, 20, 20, 1, 100);
    const r0 = computeRates(s, 1);
    expect(r0.cons.food).toBeCloseTo(100 * FOOD_PER_POP_PER_SEC);
    expect(r0.prod.gold).toBeCloseTo(100 * TAX_PER_POP_PER_SEC);
    const c = emptyComp();
    c[U.knight] = 50;
    createArmy(s, 1, 25, 20, c);
    const r1 = computeRates(s, 1);
    expect(r1.cons.food - r0.cons.food).toBeCloseTo(50 * UNITS.knight.upkeep.food!);
    expect(r1.cons.gold - r0.cons.gold).toBeCloseTo(50 * UNITS.knight.upkeep.gold!);
  });

  it('een groot leger zonder economie maakt je arm', () => {
    const s = flatState();
    addSettlement(s, 1, 20, 20, 1, 100);
    const c = emptyComp();
    c[U.knight] = 400;
    createArmy(s, 1, 25, 20, c);
    const r = computeRates(s, 1);
    expect(r.prod.gold - r.cons.gold).toBeLessThan(0);
    expect(r.prod.food - r.cons.food).toBeLessThan(0);
  });

  it('bij voedseloverschot groeit de bevolking', () => {
    const s = flatState();
    const st = addSettlement(s, 1, 20, 20, 1, 100);
    addBuilding(s, 1, 'farm', 22, 20);
    addBuilding(s, 1, 'farm', 18, 20);
    for (let t = 0; t < 30; t++) economyTick(s, 1);
    expect(st.pop).toBeGreaterThan(105);
  });

  it('honger: bevolking krimpt, soldaten deserteren, onrust stijgt', () => {
    const s = flatState();
    const st = addSettlement(s, 1, 20, 20, 1, 200);
    s.factions[1].res.food = 0;
    const c = emptyComp();
    c[U.spear] = 100;
    const army = createArmy(s, 1, 25, 20, c);
    for (let t = 0; t < 20; t++) economyTick(s, 1);
    expect(s.factions[1].starving).toBe(true);
    expect(st.pop).toBeLessThan(200);
    expect(army.comp[U.spear]).toBeLessThan(100);
    expect(s.factions[1].unrest).toBeGreaterThan(0);
  });

  it('verkopen op de markt vraagt een markt en levert goud op', () => {
    const s = flatState();
    addSettlement(s, 1, 20, 20);
    s.factions[1].res.food = 500;
    const gold = s.factions[1].res.gold;
    expect(sell(s, 1, 'food')).toBe(false);
    addBuilding(s, 1, 'market', 21, 20);
    expect(sell(s, 1, 'food')).toBe(true);
    expect(s.factions[1].res.gold).toBeCloseTo(gold + MARKET_LOT * MARKET_PRICES.food!);
  });
});

describe('plaatsingsregels', () => {
  it('terrein en bouwplekken worden gerespecteerd', () => {
    const s = flatState();
    addSettlement(s, 1, 20, 20, 0, 50);
    s.factions[1].res = { food: 9999, wood: 9999, stone: 9999, iron: 9999, gold: 9999 };
    expect(canPlace(s, 1, 'quarry', 22, 20).ok).toBe(false); // geen heuvels
    expect(canPlace(s, 1, 'market', 22, 20).ok).toBe(false); // gehucht, geen dorp
    expect(canPlace(s, 1, 'farm', 40, 20).ok).toBe(false); // niet eigen gebied
    // Gehucht: 4 bouwplekken.
    for (let k = 0; k < 4; k++) expect(placeBuilding(s, 1, 'farm', 21 + k, 22)).not.toBeNull();
    expect(canPlace(s, 1, 'farm', 21, 18).ok).toBe(false);
  });
});
