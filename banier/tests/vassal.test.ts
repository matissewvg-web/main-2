import { describe, expect, it } from 'vitest';
import { newGame, step } from '../src/sim/sim';
import { annex, canAnnex, declareWar, makeVassal } from '../src/sim/diplomacy';
import { atWar } from '../src/sim/state';
import { VASSAL, TICK_RATE } from '../src/config/balance';

describe('vazallen', () => {
  it('vazal volgt oorlogen, betaalt schatting en kan ingelijfd worden', () => {
    const s = newGame({ seed: 11, factions: 4, difficulty: 'normaal', width: 160, height: 100, playerId: 1 });
    for (let t = 0; t < 50; t++) step(s);
    makeVassal(s, 2, 1);
    expect(s.factions[2].overlord).toBe(1);
    declareWar(s, 1, 3);
    for (let t = 0; t < 20; t++) step(s);
    expect(atWar(s, 2, 3)).toBe(true);
    expect(canAnnex(s, 1, 2).ok).toBe(false);
    s.tick += VASSAL.annexAfterSec * TICK_RATE;
    s.factions[1].res.gold = 1e6;
    const land = s.factions[2].landTiles;
    expect(annex(s, 1, 2)).toBe(true);
    expect(s.factions[2].alive).toBe(false);
    expect(s.factions[2].landTiles).toBe(0);
    expect(s.settlements.some((st) => st.owner === 2)).toBe(false);
    expect(s.factions[1].landTiles).toBeGreaterThanOrEqual(land);
  });
  it('alleen oorlog: iedereen in oorlog en met een startleger', () => {
    const s = newGame({ seed: 5, factions: 5, difficulty: 'normaal', width: 160, height: 100, playerId: 1, mode: 'oorlog' });
    for (let a = 1; a <= 5; a++) for (let b = a + 1; b <= 5; b++) expect(atWar(s, a, b)).toBe(true);
    for (let a = 1; a <= 5; a++) expect([...s.armies.values()].some((x) => x.owner === a && x.garrisonOf < 0)).toBe(true);
  });
});
