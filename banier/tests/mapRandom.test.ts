import { describe, expect, it } from 'vitest';
import { generateMap, randomMapParams } from '../src/world/mapgen';

describe('willekeurige kaart', () => {
  it('zelfde seed geeft dezelfde wereld, andere seed een andere', () => {
    expect(randomMapParams(42)).toEqual(randomMapParams(42));
    expect(randomMapParams(42)).not.toEqual(randomMapParams(43));
    const a = generateMap(42, 160, 100, 6, 'willekeurig');
    const b = generateMap(42, 160, 100, 6, 'willekeurig');
    expect(Array.from(a.map.terrain)).toEqual(Array.from(b.map.terrain));
  });
  it('elke factie krijgt een startplek', () => {
    for (const seed of [1, 99, 12345, 777777]) {
      const g = generateMap(seed, 200, 130, 8, 'willekeurig');
      expect(g.starts.length).toBe(8);
    }
  });
});
