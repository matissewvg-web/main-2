import { describe, expect, it } from 'vitest';
import { CONVOY, TRADE } from '../src/config/balance';
import { createArmy, tickMovement } from '../src/sim/armies';
import { canCreateRoute, convoyFor, createRoute, marketCount, sendConvoy, tickConvoySecond, tickConvoys } from '../src/sim/convoys';
import { GameState, emptyComp } from '../src/sim/state';
import { addBuilding, addSettlement, flatState } from './helpers';

function own(s: GameState, fid: number, x0: number, x1: number, y0: number, y1: number): void {
  for (let y = y0; y <= y1; y++) for (let x = x0; x <= x1; x++) s.map.owner[s.map.idx(x, y)] = fid;
}

function run(s: GameState, secs: number): void {
  for (let t = 0; t < secs * 10; t++) {
    s.tick++;
    tickMovement(s);
    tickConvoys(s);
    if (s.tick % 10 === 0) tickConvoySecond(s);
  }
}

describe('handelsroutes', () => {
  it('karavaan zet voedsel om in goud', () => {
    const s = flatState();
    own(s, 1, 0, 40, 0, 10);
    const a = addSettlement(s, 1, 5, 5);
    const b = addSettlement(s, 1, 30, 5);
    addBuilding(s, 1, 'market', 6, 5);
    expect(marketCount(s, a)).toBe(1);
    expect(canCreateRoute(s, 1, a, b).ok).toBe(true);
    const r = createRoute(s, 1, a, b)!;
    expect(canCreateRoute(s, 1, a, b).ok).toBe(false);
    const f = s.factions[1];
    f.res.food = 1000;
    f.res.gold = 0;
    run(s, 60);
    expect(r.trips).toBeGreaterThan(0);
    expect(f.res.gold).toBeGreaterThan(0);
    expect(f.res.food).toBeLessThan(1000);
    expect(r.earned).toBeGreaterThanOrEqual(TRADE.goldBase);
  });

  it('vijandelijk leger plundert de karavaan', () => {
    const s = flatState();
    own(s, 1, 0, 40, 0, 10);
    const a = addSettlement(s, 1, 5, 5);
    const b = addSettlement(s, 1, 30, 5);
    addBuilding(s, 1, 'market', 6, 5);
    const r = createRoute(s, 1, a, b)!;
    s.factions[1].res.food = 1000;
    s.factions[2].res.gold = 0;
    const c = emptyComp();
    c[0] = 50;
    createArmy(s, 2, 15, 5, c);
    run(s, 20);
    expect(r.status).toBe('raided');
    expect(s.factions[2].res.gold).toBeGreaterThan(0);
  });
});

describe('AI jaagt op karavanen', () => {
  it('stilstaand AI-leger onderschept een karavaan in de buurt', () => {
    const s = flatState();
    const a = addSettlement(s, 1, 5, 5, 1, 150, 3);
    const b = addSettlement(s, 1, 35, 5, 1, 150, 3);
    own(s, 1, 0, 40, 4, 6);
    addBuilding(s, 1, 'market', 6, 5);
    const r = createRoute(s, 1, a, b)!;
    s.factions[1].res.food = 1000;
    s.factions[2].ai = { economy: 1 } as never;
    s.factions[2].res.food = 0;
    s.factions[2].res.gold = 0;
    const c = emptyComp();
    c[0] = 40;
    const hunter = createArmy(s, 2, 20, 11, c);
    run(s, 20);
    expect(hunter.y).toBeLessThan(11);
    expect(r.status).toBe('raided');
    expect(s.factions[2].res.gold).toBeGreaterThan(0);
  });
});

describe('bevoorradingskonvooi', () => {
  it('bevoorraadt een leger buiten bereik', () => {
    const s = flatState();
    own(s, 1, 0, 40, 0, 10);
    const st = addSettlement(s, 1, 5, 5);
    const comp = emptyComp();
    comp[0] = 100;
    const army = createArmy(s, 1, 25, 5, comp);
    army.supply = 0.2;
    s.supplyCost.fill(CONVOY.maxPath);
    s.factions[1].res.food = 1000;
    s.factions[1].res.gold = 100;
    expect(sendConvoy(s, army)).toBe(true);
    expect(convoyFor(s, army)).toBeTruthy();
    expect(st.owner).toBe(1);
    run(s, 30);
    expect(army.supply).toBe(1);
    expect(convoyFor(s, army)).toBeUndefined();
  });
});
