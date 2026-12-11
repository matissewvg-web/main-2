import { describe, expect, it } from 'vitest';
import { RES_KEYS } from '../src/config/balance';
import { armySize } from '../src/sim/armies';
import { newGame, step } from '../src/sim/sim';

describe('volledige simulatie', () => {
  it('8 AI-facties spelen 5 minuten zonder fouten, binnen het tijdsbudget', () => {
    const s = newGame({ seed: 2024, factions: 8, difficulty: 'normaal', playerId: 0 });
    const t0 = performance.now();
    const TICKS = 3000;
    for (let t = 0; t < TICKS; t++) step(s);
    const msPerTick = (performance.now() - t0) / TICKS;
    // Ruim budget (CI-machines zijn traag); in de browser is dit ~1-2 ms.
    expect(msPerTick).toBeLessThan(20);
    for (const f of s.factions.slice(1)) for (const k of RES_KEYS) expect(Number.isFinite(f.res[k]) && f.res[k] >= 0).toBe(true);
    // landTiles klopt met de kaart.
    const counts = new Array(s.factions.length).fill(0);
    for (let i = 0; i < s.map.size; i++) counts[s.map.owner[i]]++;
    for (const f of s.factions.slice(1)) expect(f.landTiles).toBe(counts[f.id]);
    for (const a of s.armies.values()) {
      expect(Number.isFinite(armySize(a))).toBe(true);
      expect(a.morale).toBeGreaterThanOrEqual(0);
    }
    // Facties zijn gegroeid.
    const grown = s.factions.slice(1).filter((f) => f.landTiles > 300).length;
    expect(grown).toBeGreaterThanOrEqual(6);
  }, 120000);

  it('is deterministisch voor dezelfde seed', () => {
    const run = () => {
      const s = newGame({ seed: 99, factions: 4, difficulty: 'normaal', playerId: 0, width: 200, height: 130 });
      for (let t = 0; t < 1500; t++) step(s);
      return s.factions.map((f) => f.landTiles).join(',');
    };
    expect(run()).toBe(run());
  }, 120000);
});
