import { describe, expect, it } from 'vitest';
import { deserializeGame, serializeGame } from '../src/sim/save';
import { newGame, step } from '../src/sim/sim';
import { GameState } from '../src/sim/state';

function fingerprint(s: GameState): string {
  let h = 0;
  for (let i = 0; i < s.map.size; i++) h = (h * 31 + s.map.owner[i]) | 0;
  const armies = [...s.armies.values()].map((a) => `${a.id}:${a.owner}:${a.x.toFixed(3)},${a.y.toFixed(3)}:${a.comp.map((n) => n.toFixed(2)).join('/')}`).join(';');
  const res = s.factions.map((f) => Object.values(f.res).map((v) => (v as number).toFixed(3)).join(',')).join('|');
  return `${s.tick}#${h}#${armies.length}#${armies}#${res}#${s.buildings.size}#${s.settlements.length}`;
}

describe('opslaan en laden', () => {
  it('een geladen spel loopt exact gelijk met het origineel', () => {
    const a = newGame({ seed: 4242, factions: 5, difficulty: 'normaal', width: 120, height: 90 });
    for (let k = 0; k < 2500; k++) step(a);
    const text = serializeGame(a);
    const b = deserializeGame(text);
    expect(fingerprint(b)).toBe(fingerprint(a));
    for (let k = 0; k < 2500; k++) {
      step(a);
      step(b);
    }
    expect(fingerprint(b)).toBe(fingerprint(a));
    expect(b.armies).toBeInstanceOf(Map);
    expect(b.map.passable(0)).toBe(a.map.passable(0));
  });

  it('gedeelde verwijzingen blijven gedeeld', () => {
    const a = newGame({ seed: 7, factions: 3, difficulty: 'normaal', width: 80, height: 60 });
    for (let k = 0; k < 600; k++) step(a);
    a.dirtyList = [];
    a.terrainDirty = [];
    a.influenceDirty = true;
    const b = deserializeGame(serializeGame(a));
    expect(b.factions.length).toBe(a.factions.length);
    expect(serializeGame(b).length).toBe(serializeGame(a).length);
  });
});
