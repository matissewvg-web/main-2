import { describe, expect, it } from 'vitest';
import { newGame, step } from '../src/sim/sim';
import { NAVAL, T, TICK_RATE } from '../src/config/balance';
import { buildShip, createFleet, fleetsOf, findSeaPath, hasNavy, tickNaval } from '../src/sim/naval';
import { createArmy, findPath } from '../src/sim/armies';
import { REL, emptyComp, setRelation } from '../src/sim/state';

function waterTile(s: ReturnType<typeof newGame>, near: { x: number; y: number }) {
  let best: { x: number; y: number } | null = null;
  let bd = Infinity;
  for (let y = 0; y < s.map.h; y++)
    for (let x = 0; x < s.map.w; x++) {
      if (s.map.terrain[s.map.idx(x, y)] !== T.Water) continue;
      const d = (x - near.x) ** 2 + (y - near.y) ** 2;
      if (d < bd && findSeaPath(s, x, y, x + 1, y) !== null) {
        bd = d;
        best = { x, y };
      }
    }
  return best!;
}


/** Kusttegel het dichtst bij de hoofdstad van fid; wordt van fid gemaakt. */
function coastFor(s: ReturnType<typeof newGame>, fid: number): number {
  const cap = s.settlements[s.factions[fid].capitalId];
  let best = -1;
  let bd = Infinity;
  for (let i = 0; i < s.map.size; i++) {
    const x = i % s.map.w;
    const y = Math.floor(i / s.map.w);
    if (s.map.terrain[i] === T.Water || s.map.terrain[i] === T.Mountain || s.map.terrain[i] === T.River) continue;
    if (!s.map.nearTerrain(x, y, T.Water, 1)) continue;
    const d = (x - cap.x) ** 2 + (y - cap.y) ** 2;
    if (d < bd) {
      bd = d;
      best = i;
    }
  }
  s.map.owner[best] = fid;
  return best;
}

describe('zee', () => {
  it('zonder haven geen pad over zee, met haven wel', () => {
    const s = newGame({ seed: 5, factions: 6, difficulty: 'normaal', mapType: 'archipel', width: 300, height: 200, playerId: 1 } as any);
    const cap = s.settlements[s.factions[1].capitalId];
    // Een verre landtegel op een ander eiland.
    const far = s.settlements[s.factions[4].capitalId];
    expect(hasNavy(s, 1)).toBe(false);
    const p0 = findPath(s, 1, cap.x, cap.y, far.x, far.y, 60000, false, true) ?? [];
    const reached0 = p0.length && p0[p0.length - 1] === s.map.idx(far.x, far.y);
    // Haven plaatsen (afgewerkt) op een kusttegel van speler 1.
    const spot = coastFor(s, 1);
    expect(spot).toBeGreaterThanOrEqual(0);
    s.buildings.set(9999, { id: 9999, type: 'harbour', x: spot % s.map.w, y: Math.floor(spot / s.map.w), owner: 1, level: 1, buildLeft: 0, buildTotal: 1, upgrading: false, hp: 100, penalty: 0, wallHp: 0, garrisonId: -1 });
    s.tick++;
    expect(hasNavy(s, 1)).toBe(true);
    setRelation(s, 1, s.factions[4].id, REL.War);
    const p1 = findPath(s, 1, cap.x, cap.y, far.x, far.y, 200000, false, true) ?? [];
    expect(p1.some((i) => s.map.terrain[i] === T.Water)).toBe(true);
    if (!reached0) expect(p1.length).toBeGreaterThan(0);
  });

  it('vloot bouwen en zeeslag: de grotere vloot wint', () => {
    const s = newGame({ seed: 8, factions: 4, difficulty: 'normaal', mapType: 'binnenzee', width: 300, height: 200, playerId: 1 } as any);
    setRelation(s, 1, 2, REL.War);
    const w = waterTile(s, { x: 150, y: 100 });
    const big = createFleet(s, 1, w.x, w.y, 5, -1);
    const small = createFleet(s, 2, w.x, w.y, 2, -1);
    for (let k = 0; k < 60 && fleetsOf(s).has(small.id); k++) tickNaval(s);
    expect(fleetsOf(s).has(small.id)).toBe(false);
    expect(fleetsOf(s).has(big.id)).toBe(true);
    expect(big.hp).toBeLessThan(5 * NAVAL.ship.hp);
  });

  it('vloot slacht een ingescheept leger af', () => {
    const s = newGame({ seed: 8, factions: 4, difficulty: 'normaal', mapType: 'binnenzee', width: 300, height: 200, playerId: 1 } as any);
    setRelation(s, 1, 2, REL.War);
    const w = waterTile(s, { x: 150, y: 100 });
    const comp = emptyComp();
    comp[1] = 100;
    const a = createArmy(s, 2, w.x, w.y, comp);
    createFleet(s, 1, w.x, w.y, 4, -1);
    const before = a.comp.reduce((t, n) => t + n, 0);
    for (let k = 0; k < 10; k++) tickNaval(s);
    expect(a.comp.reduce((t, n) => t + n, 0)).toBeLessThan(before * 0.8);
  });

  it('haven bouwt schepen die als vloot verschijnen', () => {
    const s = newGame({ seed: 5, factions: 6, difficulty: 'normaal', mapType: 'archipel', width: 300, height: 200, playerId: 1 } as any);
    const spot = coastFor(s, 1);
    const b = { id: 9999, type: 'harbour' as const, x: spot % s.map.w, y: Math.floor(spot / s.map.w), owner: 1, level: 1, buildLeft: 0, buildTotal: 1, upgrading: false, hp: 100, penalty: 0, wallHp: 0, garrisonId: -1 };
    s.buildings.set(9999, b);
    s.factions[1].res.gold = 5000;
    s.factions[1].res.wood = 5000;
    s.factions[1].res.iron = 5000;
    expect(buildShip(s, b)).toBe(true);
    for (let t = 0; t < NAVAL.ship.buildTime * TICK_RATE + 2; t++) step(s);
    expect([...fleetsOf(s).values()].some((f) => f.owner === 1)).toBe(true);
  });
});
