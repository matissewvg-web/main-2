import { describe, expect, it } from 'vitest';
import { EXCHANGE } from '../src/config/balance';
import { canExchange, exchange, exchangePrice, tickExchange } from '../src/sim/economy';
import { canHire, hire, mercCost } from '../src/sim/armies';
import { BattleSummary } from '../src/battle/resolve';
import { debriefLines } from '../src/ui/debrief';
import { aiThink } from '../src/sim/ai';
import { addBuilding, addSettlement, flatState } from './helpers';

describe('markthandel', () => {
  it('zonder markt kan je niet handelen, met markt wel', () => {
    const s = flatState();
    addSettlement(s, 1, 20, 20, 1, 150);
    s.factions[1].res.gold = 1000;
    expect(canExchange(s, 1, 'stone', true).ok).toBe(false);
    addBuilding(s, 1, 'market', 22, 20);
    expect(canExchange(s, 1, 'stone', true).ok).toBe(true);
    const stone0 = s.factions[1].res.stone;
    expect(exchange(s, 1, 'stone', true)).toBe(true);
    expect(s.factions[1].res.stone).toBe(stone0 + EXCHANGE.lot);
  });

  it('elke aankoop maakt de volgende duurder, en dat zakt terug', () => {
    const s = flatState();
    addSettlement(s, 1, 20, 20, 1, 150);
    addBuilding(s, 1, 'market', 22, 20);
    s.factions[1].res.gold = 5000;
    const p0 = exchangePrice(s, 1, 'stone', true);
    for (let k = 0; k < 5; k++) exchange(s, 1, 'stone', true);
    const p1 = exchangePrice(s, 1, 'stone', true);
    expect(p1).toBeGreaterThan(p0);
    for (let k = 0; k < 600; k++) tickExchange(s);
    expect(exchangePrice(s, 1, 'stone', true)).toBe(p0);
  });

  it('verkopen is altijd goedkoper dan kopen (geen gratis goud)', () => {
    const s = flatState();
    addSettlement(s, 1, 20, 20, 1, 150);
    addBuilding(s, 1, 'market', 22, 20);
    for (const r of ['wood', 'stone', 'iron', 'food'] as const) expect(exchangePrice(s, 1, r, false)).toBeLessThan(exchangePrice(s, 1, r, true));
  });
});

describe('huurlingen', () => {
  it('kosten goud maar geen bevolking', () => {
    const s = flatState();
    const st = addSettlement(s, 1, 20, 20, 1, 150);
    addBuilding(s, 1, 'barracks', 22, 20);
    s.factions[1].res.gold = 5000;
    const cost = mercCost(s, 1, 'sword');
    expect(canHire(s, st, 'sword').ok).toBe(true);
    const pop = st.pop;
    hire(s, st, 'sword');
    expect(st.pop).toBe(pop);
    expect(s.factions[1].res.gold).toBe(5000 - cost);
    expect(st.queue.length).toBe(1);
    expect(mercCost(s, 1, 'sword')).toBeGreaterThan(cost);
  });

  it('niet in een gehucht', () => {
    const s = flatState();
    const st = addSettlement(s, 1, 20, 20, 0, 60);
    addBuilding(s, 1, 'barracks', 22, 20);
    s.factions[1].res.gold = 5000;
    expect(canHire(s, st, 'sword').ok).toBe(false);
  });
});

describe('bots', () => {
  it('een bot zonder steen koopt steen op de markt', () => {
    const s = flatState();
    addSettlement(s, 1, 20, 20, 1, 200);
    addBuilding(s, 1, 'market', 22, 20);
    const f = s.factions[1];
    f.ai = { nextThink: 0, aggression: 1, economy: 1, targetSettlement: -1, lastAttackTick: 0, buildOrderIndex: 0, raidUntil: 0, campaign: null, nextDiplo: 0 };
    f.res.stone = 0;
    f.res.gold = 2000;
    aiThink(s, f);
    expect(f.res.stone).toBeGreaterThan(0);
  });
});

describe('nabespreking', () => {
  it('maakt zinnen uit de statistieken', () => {
    const stats = {
      lost: { melee: [10, 5], flank: [30, 0], charge: [0, 0], ranged: [5, 0], rout: [0, 0] },
      events: [
        { tick: 300, side: 0, kind: 'flank', unit: 1, zone: 0 },
        { tick: 320, side: 0, kind: 'flank', unit: 1, zone: 0 },
        { tick: 400, side: 0, kind: 'rout', unit: 1, zone: 0 },
      ],
      timeline: [],
      flankSeen: [],
    } as unknown as BattleSummary['stats'];
    const sum = { winner: 1, stats } as unknown as BattleSummary;
    const lines = debriefLines(sum, 0).join(' ');
    expect(lines).toMatch(/flank/);
    expect(lines).toMatch(/0:40/);
    expect(lines).toMatch(/Tip/);
  });
});
