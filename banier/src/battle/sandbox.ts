/**
 * Losse veldslag zonder kaart: voor de balanstool en tests.
 * Twee samenstellingen, culturen en varianten; beide kanten de slag-AI.
 */
import { BATTLE, UNITS, UNIT_COUNT, UNIT_IDS } from '../config/balance';
import { Rng } from '../core/rng';
import { chooseTemplate, deploy } from './ai';
import { Battle, C, makeBlock, makeField } from './core';
import { runToEnd } from './resolve';

export interface SideSpec {
  comp: number[];
  culture?: number;
  /** Variant per eenheidstype (index = eenheid). */
  variants?: number[];
  weaponLvl?: number;
  armorLvl?: number;
}

export interface QuickResult {
  winner: number;
  retreated: number;
  start: [number, number];
  lost: [number, number];
  ticks: number;
}

/** Open veld met een paar bosjes en heuvels (deterministisch per seed). */
function sandboxField(rng: Rng, terrain: boolean) {
  const f = makeField(80, 50);
  if (!terrain) return f;
  for (let k = 0; k < 6; k++) {
    const cx = 15 + rng.next() * 50;
    const cy = 5 + rng.next() * 40;
    const r = 2 + rng.next() * 4;
    const t = rng.chance(0.5) ? C.Forest : C.Hill;
    for (let y = Math.floor(cy - r); y <= cy + r; y++)
      for (let x = Math.floor(cx - r); x <= cx + r; x++)
        if (x >= 0 && y >= 0 && x < f.w && y < f.h && (x - cx) ** 2 + (y - cy) ** 2 <= r * r) f.cells[y * f.w + x] = t;
  }
  return f;
}

export function quickBattle(a: SideSpec, b: SideSpec, seed: number, terrain = false): QuickResult {
  const rng = new Rng(seed);
  const bt: Battle = {
    field: sandboxField(rng, terrain),
    blocks: [],
    tick: 0,
    phase: 'deploy',
    winner: -1,
    retreated: -1,
    sides: [
      { owner: 1, name: 'A', color: [200, 0, 0], culture: a.culture ?? -1, scouts: true, ai: true, startMen: 0, template: 'line' },
      { owner: 2, name: 'B', color: [0, 0, 200], culture: b.culture ?? -1, scouts: true, ai: true, startMen: 0, template: 'line' },
    ],
    rng: new Rng(seed ^ 0x5bd1e995),
    shots: [],
    mapX: 0,
    mapY: 0,
    place: 'Sandbox',
    axis: 0,
  };
  let id = 1;
  [a, b].forEach((spec, side) => {
    for (let u = 0; u < UNIT_COUNT; u++) {
      const n = spec.comp[u] ?? 0;
      if (n < 0.5) continue;
      const size = BATTLE.blockSize[UNITS[UNIT_IDS[u]].cls];
      const k = Math.max(1, Math.round(n / size));
      for (let q = 0; q < k; q++) bt.blocks.push(makeBlock(id++, side as 0 | 1, side + 1, side + 1, u, n / k, spec.culture ?? -1, spec.variants?.[u] ?? 0, spec.weaponLvl ?? 0, spec.armorLvl ?? 0));
    }
  });
  for (const side of [0, 1] as const) {
    const mine = bt.blocks.filter((x) => x.side === side);
    bt.sides[side].startMen = mine.reduce((n, x) => n + x.men, 0);
    bt.sides[side].scouts = true;
    deploy(bt, side, chooseTemplate(bt, side));
    // Kleine spreiding zodat elke seed een andere slag geeft.
    for (const x of mine) {
      x.x = Math.max(1, Math.min(bt.field.w - 2, x.x + (rng.next() - 0.5) * 3));
      x.y = Math.max(1, Math.min(bt.field.h - 2, x.y + (rng.next() - 0.5) * 4));
      x.homeY = x.y;
    }
  }
  runToEnd(bt);
  const lost: [number, number] = [0, 0];
  for (const x of bt.blocks) lost[x.side] += x.startMen - (x.state === 'dead' ? 0 : x.men);
  return { winner: bt.winner, retreated: bt.retreated, start: [bt.sides[0].startMen, bt.sides[1].startMen], lost, ticks: bt.tick };
}
