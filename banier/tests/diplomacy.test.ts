import { describe, expect, it } from 'vitest';
import { LEVY, TICK_RATE, U, UNIT_COUNT } from '../src/config/balance';
import { armySize, buildGrid, canRecruit, createArmy, orderMove, sendReinforcement, tickCombat, tickFront, tickMovement, tickOrders } from '../src/sim/armies';
import { aiAcceptsPeace, declareWar, formAlliance, makePeace, propose, recomputeRelations, warScore, addWarScore, answerOffer } from '../src/sim/diplomacy';
import { settlementLand, computeRates, tickLand } from '../src/sim/economy';
import { assignToFront, createFront, executePlan, lineSlots, setPlan, tickFronts } from '../src/sim/fronts';
import { canRaiseLevy, disbandLevies, raiseLevy, reconcileLevies } from '../src/sim/levy';
import { newGame } from '../src/sim/sim';
import { AIState, Comp, GameState, REL, atWar, armyPos, setRelation } from '../src/sim/state';
import { addSettlement, flatState, refresh } from './helpers';

function comp(u: number, n: number): Comp {
  const c = new Array(UNIT_COUNT).fill(0);
  c[u] = n;
  return c;
}

function peaceState(factions = 3): GameState {
  const s = flatState(120, 40, factions);
  for (let a = 1; a <= factions; a++) for (let b = a + 1; b <= factions; b++) setRelation(s, a, b, REL.Peace);
  return s;
}

function fakeAi(): AIState {
  return { nextThink: 0, aggression: 1, economy: 1, targetSettlement: -1, lastAttackTick: 0, buildOrderIndex: 0, raidUntil: 0, campaign: null, nextDiplo: 0 };
}

describe('heerban', () => {
  it('oproepen haalt boeren uit de bevolking; ontbinden brengt ze terug', () => {
    const s = flatState();
    const st = addSettlement(s, 1, 10, 10, 1, 200);
    const c = canRaiseLevy(s, st);
    expect(c.ok).toBe(true);
    expect(c.n).toBe(Math.floor(Math.min(200 * LEVY.raiseFraction, LEVY.maxPerTier[1])));
    const a = raiseLevy(s, st)!;
    expect(a.comp[U.levy]).toBe(c.n);
    expect(st.pop).toBe(200 - c.n);
    expect(st.levied).toBe(c.n);
    expect(a.morale).toBe(LEVY.startMorale);
    // Meteen opnieuw: niets meer over (limiet bereikt).
    expect(canRaiseLevy(s, st).ok).toBe(false);
    expect(disbandLevies(s, a)).toBe(c.n);
    expect(st.pop).toBeCloseTo(200);
    expect(st.levied).toBe(0);
    expect(s.armies.has(a.id)).toBe(false);
    // Afkoelperiode na ontbinden.
    expect(canRaiseLevy(s, st).ok).toBe(false);
    s.tick += LEVY.cooldownSec * TICK_RATE + 1;
    expect(canRaiseLevy(s, st).ok).toBe(true);
  });

  it('gesneuvelde heerban komt niet terug', () => {
    const s = flatState();
    const st = addSettlement(s, 1, 10, 10, 1, 200);
    const a = raiseLevy(s, st)!;
    const n = a.comp[U.levy];
    a.comp[U.levy] = n / 2;
    reconcileLevies(s);
    expect(st.levied).toBeCloseTo(n / 2, 0);
    disbandLevies(s, a);
    expect(st.pop).toBeCloseTo(200 - n / 2, 0);
  });

  it('heerban kan niet via de rekruteerlijst en beroepssoldaten vragen een kazerne', () => {
    const s = flatState();
    const st = addSettlement(s, 1, 10, 10, 1, 200);
    expect(canRecruit(s, st, 'levy').ok).toBe(false);
    expect(canRecruit(s, st, 'militia').reason).toMatch(/Kazerne/);
  });

  it('heerban vecht slechter dan militie van gelijke omvang', () => {
    const s = flatState();
    const levy = createArmy(s, 1, 20, 10, comp(U.levy, 100));
    const mil = createArmy(s, 2, 21, 10, comp(U.militia, 100));
    levy.stance = mil.stance = 'attack';
    for (let t = 0; t < 600 && levy.routTicks <= 0 && mil.routTicks <= 0; t++) tickCombat(s, buildGrid(s));
    expect(armySize(levy)).toBeLessThan(armySize(mil));
  });
});

describe('landopbrengst', () => {
  it('eigen land levert voedsel, maar alleen zoveel tegels als er boeren zijn', () => {
    const s = flatState();
    const big = addSettlement(s, 1, 15, 15, 1, 200, 10);
    const small = addSettlement(s, 2, 60, 15, 1, 20, 10);
    const lb = settlementLand(s, big);
    const ls = settlementLand(s, small);
    expect(lb.tiles).toBeGreaterThan(100);
    expect(lb.worked).toBe(100);
    expect(ls.worked).toBe(10);
    expect(lb.yield.food).toBeGreaterThan(ls.yield.food * 5);
    tickLand(s, true);
    const before = computeRates(s, 1).prod.food;
    // Heerban oproepen: minder boeren op het land.
    raiseLevy(s, big);
    tickLand(s, true);
    expect(computeRates(s, 1).prod.food).toBeLessThan(before);
  });
});

describe('diplomatie', () => {
  it('in vrede vechten legers niet en drukken ze niet op elkaars grens', () => {
    const s = peaceState(2);
    addSettlement(s, 1, 10, 20, 1, 150, 12);
    addSettlement(s, 2, 40, 20, 1, 150, 12);
    refresh(s);
    const a = createArmy(s, 1, 21, 20, comp(U.sword, 80));
    const b = createArmy(s, 2, 23, 20, comp(U.spear, 40));
    a.stance = 'attack';
    const own2 = s.factions[2].landTiles;
    for (let t = 0; t < 200; t++) {
      const g = buildGrid(s);
      tickCombat(s, g);
      tickFront(s, g);
    }
    expect(a.inCombat || b.inCombat).toBe(false);
    expect(s.factions[2].landTiles).toBe(own2);
    // Oorlog: nu wel.
    expect(declareWar(s, 1, 2)).toBe(true);
    for (let t = 0; t < 50; t++) tickCombat(s, buildGrid(s));
    expect(a.inCombat || armySize(b) < 40).toBe(true);
  });

  it('in vrede kan een leger niet door vredesland trekken', () => {
    const s = peaceState(2);
    addSettlement(s, 2, 60, 20, 1, 150, 12);
    refresh(s);
    const a = createArmy(s, 1, 30, 20, comp(U.sword, 20));
    orderMove(s, a, 60, 20);
    // Het pad mag niet in vredesland eindigen.
    const last = a.path[a.path.length - 1];
    expect(last === undefined || s.map.owner[last] !== 2).toBe(true);
  });

  it('bondgenoten komen te hulp bij een oorlogsverklaring', () => {
    const s = peaceState(3);
    s.factions[3].ai = fakeAi();
    formAlliance(s, 2, 3);
    declareWar(s, 1, 2);
    expect(atWar(s, 1, 2)).toBe(true);
    expect(atWar(s, 1, 3)).toBe(true);
  });

  it('wapenstilstand na vrede, met schatting van de verliezer', () => {
    const s = peaceState(2);
    declareWar(s, 1, 2);
    s.factions[1].res.gold = 500;
    s.factions[2].res.gold = 500;
    expect(makePeace(s, 1, 2, 120)).toBe(true);
    expect(s.factions[1].res.gold).toBe(380);
    expect(s.factions[2].res.gold).toBe(620);
    expect(declareWar(s, 1, 2)).toBe(false);
  });

  it('de AI aanvaardt vrede als hij verliest, niet als hij net begonnen en aan de winnende hand is', () => {
    const s = peaceState(2);
    s.factions[2].ai = fakeAi();
    recomputeRelations(s);
    declareWar(s, 1, 2);
    s.tick += 30 * TICK_RATE;
    addWarScore(s, 2, 1, 30);
    expect(warScore(s, 2, 1)).toBe(30);
    expect(aiAcceptsPeace(s, 2, 1, 0)).toBe(false);
    // Nu verliest de AI zwaar.
    s.tick += 200 * TICK_RATE;
    addWarScore(s, 1, 2, 80);
    expect(aiAcceptsPeace(s, 2, 1, 0)).toBe(true);
    expect(propose(s, 1, 2, 'peace', 0)).toBe('accepted');
    expect(atWar(s, 1, 2)).toBe(false);
  });

  it('voorstellen aan de speler wachten op een antwoord', () => {
    const s = peaceState(2);
    s.factions[2].ai = fakeAi();
    declareWar(s, 1, 2);
    expect(propose(s, 2, 1, 'peace', 50)).toBe('pending');
    const o = s.diplo.offers[0];
    s.factions[2].res.gold = 200;
    expect(answerOffer(s, o.id, true)).toBe(true);
    expect(atWar(s, 1, 2)).toBe(false);
  });

  it('een nieuw spel begint in vrede', () => {
    const s = newGame({ seed: 5, factions: 4, difficulty: 'normaal', width: 160, height: 100 });
    for (let a = 1; a <= 4; a++) for (let b = 1; b <= 4; b++) expect(atWar(s, a, b)).toBe(false);
    const cap = s.settlements[s.factions[1].capitalId];
    expect(cap.levied).toBeGreaterThan(0);
    expect(cap.landWorked).toBeGreaterThan(0);
  });
});

describe('bevelen en linies', () => {
  it('lineSlots verdeelt legers gelijkmatig over de lijn', () => {
    const sl = lineSlots(
      [
        { x: 0, y: 0 },
        { x: 30, y: 0 },
      ],
      3,
    );
    expect(sl.map((p) => p.x)).toEqual([5, 15, 25]);
  });

  it('versterkingen voegen zich bij het doelleger', () => {
    const s = flatState();
    const main = createArmy(s, 1, 30, 20, comp(U.sword, 50));
    const det = createArmy(s, 1, 20, 20, comp(U.militia, 30));
    sendReinforcement(s, det, main);
    for (let t = 0; t < 400 && s.armies.has(det.id); t++) {
      tickMovement(s);
      if (t % 5 === 0) tickOrders(s);
    }
    expect(s.armies.has(det.id)).toBe(false);
    expect(main.comp[U.militia]).toBeCloseTo(30);
  });

  it('een achtervolger blijft het doelwit volgen', () => {
    const s = flatState();
    const prey = createArmy(s, 2, 40, 20, comp(U.scout, 5));
    const hunter = createArmy(s, 1, 10, 20, comp(U.knight, 20));
    orderMove(s, prey, 40, 35);
    hunter.followId = prey.id;
    for (let t = 0; t < 300; t++) {
      tickMovement(s);
      if (t % 5 === 0) tickOrders(s);
    }
    const hp = armyPos(hunter);
    const pp = armyPos(prey);
    expect(Math.hypot(hp.x - pp.x, hp.y - pp.y)).toBeLessThan(6);
  });

  it('linie: legers nemen hun plek in; offensief laat ze langs de pijl trekken', () => {
    const s = flatState(80, 60, 2);
    const a = createArmy(s, 1, 10, 10, comp(U.sword, 20));
    const b = createArmy(s, 1, 12, 12, comp(U.sword, 20));
    const fr = createFront(s, 1, [
      { x: 20, y: 10 },
      { x: 20, y: 40 },
    ]);
    assignToFront(s, fr, [a, b]);
    for (let t = 0; t < 400; t++) {
      tickMovement(s);
      if (t % 5 === 0) tickFronts(s);
    }
    const ys = [armyPos(a).y, armyPos(b).y].sort((p, q) => p - q);
    expect(Math.abs(armyPos(a).x - 20.5)).toBeLessThan(2);
    expect(Math.abs(ys[0] - 18)).toBeLessThan(3);
    expect(Math.abs(ys[1] - 33)).toBeLessThan(3);
    setPlan(fr, [
      { x: 20, y: 25 },
      { x: 50, y: 25 },
    ]);
    expect(executePlan(s, fr)).toBe(true);
    expect(a.stance).toBe('attack');
    for (let t = 0; t < 900 && fr.attacking; t++) {
      tickMovement(s);
      if (t % 5 === 0) {
        tickOrders(s);
        tickFronts(s);
      }
    }
    expect(fr.attacking).toBe(false);
    expect(armyPos(a).x).toBeGreaterThan(45);
    expect(fr.points[0].x).toBe(50);
  });
});
