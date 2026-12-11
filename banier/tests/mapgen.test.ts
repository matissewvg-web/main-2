import { describe, expect, it } from 'vitest';
import { RESOURCE, T } from '../src/config/balance';
import { generateMap } from '../src/world/mapgen';
import { neighbors4 } from '../src/world/map';

describe('kaartgeneratie', () => {
  const W = 400;
  const H = 250;

  it('dezelfde seed geeft dezelfde kaart, een andere seed een andere', () => {
    const a = generateMap(42, W, H, 8);
    const b = generateMap(42, W, H, 8);
    const c = generateMap(43, W, H, 8);
    const same = (x: Uint8Array, y: Uint8Array) => x.every((v, i) => v === y[i]);
    expect(same(a.map.terrain, b.map.terrain)).toBe(true);
    expect(a.starts).toEqual(b.starts);
    expect(same(a.map.terrain, c.map.terrain)).toBe(false);
  });

  for (const seed of [1, 777, 31337]) {
    it(`seed ${seed}: alle startposities en gehuchten zijn over land bereikbaar`, () => {
      const { map, starts, hamlets } = generateMap(seed, W, H, 8);
      expect(starts.length).toBe(8);
      expect(hamlets.length).toBeGreaterThan(20);
      const seen = new Uint8Array(map.size);
      const q = [map.idx(starts[0].x, starts[0].y)];
      seen[q[0]] = 1;
      const n = new Int32Array(4);
      while (q.length) {
        const c = q.pop()!;
        const k = neighbors4(map, c, n);
        for (let j = 0; j < k; j++) {
          const i = n[j];
          if (!seen[i] && map.passable(i)) {
            seen[i] = 1;
            q.push(i);
          }
        }
      }
      for (const p of [...starts, ...hamlets]) expect(seen[map.idx(p.x, p.y)]).toBe(1);
    });

    it(`seed ${seed}: eerlijke startposities met vergelijkbare grondstoffen`, () => {
      const { map, starts } = generateMap(seed, W, H, 8);
      for (const s of starts) {
        let fertile = 0;
        let forest = 0;
        let stone = 0;
        let iron = 0;
        for (let dy = -10; dy <= 10; dy++)
          for (let dx = -10; dx <= 10; dx++) {
            if (!map.inBounds(s.x + dx, s.y + dy)) continue;
            const i = map.idx(s.x + dx, s.y + dy);
            if (map.resource[i] === RESOURCE.Fertile) fertile++;
            if (map.terrain[i] === T.Forest) forest++;
            if (map.resource[i] === RESOURCE.Stone && map.terrain[i] === T.Hills) stone++;
            if (map.resource[i] === RESOURCE.Iron && map.terrain[i] === T.Hills) iron++;
          }
        expect(fertile).toBeGreaterThanOrEqual(4);
        expect(forest).toBeGreaterThanOrEqual(8);
        expect(stone).toBeGreaterThanOrEqual(1);
        expect(iron).toBeGreaterThanOrEqual(1);
        expect(map.terrain[map.idx(s.x, s.y)]).toBe(T.Plains);
      }
      // Startposities liggen niet op elkaar.
      for (let a = 0; a < starts.length; a++)
        for (let b = a + 1; b < starts.length; b++) expect(Math.hypot(starts[a].x - starts[b].x, starts[a].y - starts[b].y)).toBeGreaterThan(30);
    });
  }

  it('bevat alle terreinsoorten, rivieren met doorwaadbare plaatsen en goudaders', () => {
    const { map } = generateMap(5, W, H, 8);
    const counts = new Array(7).fill(0);
    let gold = 0;
    for (let i = 0; i < map.size; i++) {
      counts[map.terrain[i]]++;
      if (map.resource[i] === RESOURCE.Gold) gold++;
    }
    for (let t = 0; t < 7; t++) expect(counts[t]).toBeGreaterThan(0);
    expect(gold).toBeGreaterThan(3);
  });
});
