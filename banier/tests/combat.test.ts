import { describe, expect, it } from 'vitest';
import { T, U, UNIT_COUNT } from '../src/config/balance';
import { casualties, compValue, makeSide, simulateBattle, strength } from '../src/sim/combat';
import { Comp, compTotal } from '../src/sim/state';

function comp(parts: Partial<Record<keyof typeof U, number>>): Comp {
  const c = new Array(UNIT_COUNT).fill(0);
  for (const [k, v] of Object.entries(parts)) c[U[k as keyof typeof U]] = v!;
  return c;
}

describe('counters', () => {
  it('speerdragers verslaan ridders van vergelijkbare waarde', () => {
    const spears = comp({ spear: 100 });
    const knights = comp({ knight: 50 });
    expect(compValue(knights)).toBeGreaterThanOrEqual(compValue(spears) * 0.9);
    const r = simulateBattle(makeSide(spears), makeSide(knights));
    expect(r.winner).toBe('a');
  });

  it('ridders vermorzelen boogschutters in open veld', () => {
    const r = simulateBattle(makeSide(comp({ knight: 30 })), makeSide(comp({ archer: 90 })));
    expect(r.winner).toBe('a');
    expect(compTotal(r.a.comp)).toBeGreaterThan(20);
  });

  it('ridders lijden in bos: de verdediger in bos houdt beter stand dan op vlakte', () => {
    const knights = comp({ knight: 40 });
    const infantry = comp({ sword: 70 });
    const plains = simulateBattle(makeSide(knights), makeSide(infantry, { terrain: T.Plains }));
    const forest = simulateBattle(makeSide(knights), makeSide(infantry, { terrain: T.Forest }));
    const left = (r: typeof plains) => compTotal(r.b.comp);
    expect(left(forest)).toBeGreaterThan(left(plains));
  });

  it('kruisbogen doorboren pantser beter dan gewone bogen', () => {
    const target = makeSide(comp({ knight: 50 }));
    const xbow = casualties(makeSide(comp({ crossbow: 50 })), target);
    const bow = casualties(makeSide(comp({ archer: 50 })), target);
    expect(compTotal(xbow)).toBeGreaterThan(compTotal(bow) * 2);
  });
});

describe('klein en slim tegen groot', () => {
  it('60 zwaardvechters verslaan 150 boerenmilitie', () => {
    const r = simulateBattle(makeSide(comp({ sword: 60 })), makeSide(comp({ militia: 150 })));
    expect(r.winner).toBe('a');
  });

  it('een kleiner leger in de heuvels houdt een groter leger tegen', () => {
    const attackers = makeSide(comp({ spear: 50, sword: 50 }));
    const defenders = comp({ spear: 40, sword: 40 });
    const plainsDef = simulateBattle(attackers, makeSide(defenders, { terrain: T.Plains }));
    const hillDef = simulateBattle(attackers, makeSide(defenders, { terrain: T.Hills, fortDef: 1.15 }));
    expect(plainsDef.winner).toBe('a');
    expect(hillDef.winner).toBe('b');
  });

  it('boogschutters achter een stenen muur zijn veel sterker', () => {
    // Gelijke aantallen: in open veld winnen de zwaardvechters, achter een stenen muur de schutters.
    const open = simulateBattle(makeSide(comp({ sword: 50 })), makeSide(comp({ archer: 50 })));
    const walls = simulateBattle(makeSide(comp({ sword: 50 })), makeSide(comp({ archer: 50 }), { fortDef: 2.2, behindWalls: true }));
    expect(open.winner).toBe('a');
    expect(walls.winner).toBe('b');
  });
});

describe('moraal, bevoorrading en kracht', () => {
  it('een leger slaat op de vlucht voor het volledig sneuvelt', () => {
    const r = simulateBattle(makeSide(comp({ sword: 100 })), makeSide(comp({ militia: 60 })));
    expect(r.winner).toBe('a');
    expect(r.b.morale).toBeLessThan(0.3);
    expect(compTotal(r.b.comp)).toBeGreaterThan(5);
  });

  it('lage moraal en slechte bevoorrading verlagen de kracht', () => {
    const c = comp({ spear: 50 });
    const fresh = strength(makeSide(c), c);
    expect(strength(makeSide(c, { morale: 0.3 }), c)).toBeLessThan(fresh * 0.75);
    expect(strength(makeSide(c, { supply: 0.1 }), c)).toBeLessThan(fresh);
  });

  it('verliezen zijn nooit negatief en nooit meer dan het aantal soldaten', () => {
    const a = makeSide(comp({ knight: 500, trebuchet: 3 }));
    const b = makeSide(comp({ militia: 2, ram: 1 }));
    const cas = casualties(a, b, true);
    for (let u = 0; u < UNIT_COUNT; u++) {
      expect(cas[u]).toBeGreaterThanOrEqual(0);
      expect(cas[u]).toBeLessThanOrEqual(b.comp[u]);
    }
  });

  it('smidse-upgrades maken een leger sterker', () => {
    const c = comp({ sword: 50 });
    const plain = simulateBattle(makeSide(c), makeSide(c));
    const upgraded = simulateBattle(makeSide(c, { weaponLvl: 2, armorLvl: 2 }), makeSide(c));
    expect(plain.winner).not.toBe('a');
    expect(upgraded.winner).toBe('a');
  });
});
