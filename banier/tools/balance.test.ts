/**
 * Balanstool: `npm run balance`.
 * Speelt honderden slagen af met de slag-AI aan beide kanten en drukt tabellen af:
 *   1. eenheid tegen eenheid bij gelijke kosten,
 *   2. uitrusting (varianten) tegen hun bedoelde tegenstander,
 *   3. cultuur tegen cultuur met hetzelfde gemengde leger.
 * Winkans is voor de rij (A). 50% = in evenwicht. Alles boven 70% of onder 30% verdient een blik.
 */
import { test } from 'vitest';
import { CULTURES, U, UNITS, UNIT_COUNT, UNIT_IDS, UnitId, VARIANTS } from '../src/config/balance';
import { MERCENARY } from '../src/config/balance';
import { SideSpec, quickBattle } from '../src/battle/sandbox';

const N = Number(process.env.BAL_N ?? 8);
const BUDGET = 3000;

function goldValue(u: UnitId): number {
  let v = 0;
  for (const [k, x] of Object.entries(UNITS[u].cost)) v += (x ?? 0) * (MERCENARY.goldValue[k] ?? 1);
  // De heerban is gratis maar kost oogst en werkkracht: reken hem als halve militie.
  return v > 0 ? v : 4;
}

function pure(u: UnitId, budget = BUDGET): number[] {
  const c = new Array(UNIT_COUNT).fill(0);
  c[U[u]] = Math.round(budget / goldValue(u));
  return c;
}

function run(a: SideSpec, b: SideSpec, terrain = false): { win: number; ratio: number } {
  let win = 0;
  let la = 0;
  let lb = 0;
  for (let k = 0; k < N; k++) {
    // Kanten wisselen zodat links/rechts geen rol speelt.
    if (k % 2 === 0) {
      const r = quickBattle(a, b, 1000 + k, terrain);
      if (r.winner === 0) win++;
      else if (r.winner < 0) win += 0.5;
      la += r.lost[0] / r.start[0];
      lb += r.lost[1] / r.start[1];
    } else {
      const r = quickBattle(b, a, 1000 + k, terrain);
      if (r.winner === 1) win++;
      else if (r.winner < 0) win += 0.5;
      la += r.lost[1] / r.start[1];
      lb += r.lost[0] / r.start[0];
    }
  }
  return { win: win / N, ratio: lb / Math.max(0.01, la) };
}

const pct = (x: number) => `${Math.round(x * 100)}%`.padStart(5);
const flag = (x: number) => (x >= 0.75 ? '!' : x <= 0.25 ? '?' : ' ');

test('balans', () => {
  const t0 = performance.now();
  const units: UnitId[] = ['levy', 'militia', 'spear', 'sword', 'archer', 'crossbow', 'scout', 'knight'];
  const lines: string[] = [];
  lines.push(`\n=== 1. Eenheid tegen eenheid (gelijke kosten ${BUDGET} goud-waarde, ${N} slagen, winkans rij) ===`);
  lines.push('            ' + units.map((u) => u.slice(0, 6).padStart(7)).join(''));
  for (const a of units) {
    let row = a.padEnd(12);
    for (const b of units) {
      if (a === b) {
        row += '     - ';
        continue;
      }
      const r = run({ comp: pure(a) }, { comp: pure(b) });
      row += pct(r.win) + flag(r.win) + ' ';
    }
    lines.push(row);
  }

  lines.push(`\n=== 1b. Eenheid tegen eenheid (gelijk aantal mannen: 150 tegen 150; bevolking is ook een grens) ===`);
  lines.push('            ' + units.map((u) => u.slice(0, 6).padStart(7)).join(''));
  const men = (u: UnitId) => {
    const c = new Array(UNIT_COUNT).fill(0);
    c[U[u]] = 150;
    return c;
  };
  for (const a of units) {
    let row = a.padEnd(12);
    for (const b of units) {
      if (a === b) {
        row += '     - ';
        continue;
      }
      const r = run({ comp: men(a) }, { comp: men(b) });
      row += pct(r.win) + flag(r.win) + ' ';
    }
    lines.push(row);
  }

  lines.push(`\n=== 2. Uitrusting tegen haar bedoelde tegenstander (zelfde mannen, met/zonder variant) ===`);
  const vtests: [string, UnitId, number, UnitId, number][] = [
    ['Lange pieken vs ridders', 'spear', 1, 'knight', 0],
    ['Torenschild vs boogschutters', 'spear', 2, 'archer', 0],
    ['Hellebaarden vs ridders', 'militia', 1, 'knight', 0],
    ['Schilden (militie) vs boogschutters', 'militia', 2, 'archer', 0],
    ['Pavese vs boogschutters', 'crossbow', 1, 'archer', 0],
    ['Tweehanders vs speren', 'sword', 1, 'spear', 0],
  ];
  for (const [name, ua, va, ub, vb] of vtests) {
    const base = run({ comp: pure(ua) }, { comp: pure(ub) });
    const vA = new Array(UNIT_COUNT).fill(0);
    vA[U[ua]] = va;
    const vB = new Array(UNIT_COUNT).fill(0);
    vB[U[ub]] = vb;
    const withV = run({ comp: pure(ua), variants: vA }, { comp: pure(ub), variants: vB });
    const vname = VARIANTS[ua]?.[va]?.name ?? `v${va}`;
    lines.push(`${name.padEnd(38)} zonder ${pct(base.win)}  met ${pct(withV.win)}  (${vname})`);
  }

  lines.push(`\n=== 3. Cultuur tegen cultuur (zelfde gemengde leger, op terrein) ===`);
  const mixed = new Array(UNIT_COUNT).fill(0);
  mixed[U.spear] = 80;
  mixed[U.sword] = 60;
  mixed[U.archer] = 50;
  mixed[U.crossbow] = 20;
  mixed[U.knight] = 30;
  mixed[U.militia] = 40;
  lines.push('            ' + CULTURES.map((c) => c.nameEn.slice(0, 7).padStart(8)).join(''));
  for (let a = 0; a < CULTURES.length; a++) {
    let row = CULTURES[a].nameEn.slice(0, 11).padEnd(12);
    for (let b = 0; b < CULTURES.length; b++) {
      if (a === b) {
        row += '      - ';
        continue;
      }
      const r = run({ comp: mixed, culture: a }, { comp: mixed, culture: b }, true);
      row += ' ' + pct(r.win) + flag(r.win) + ' ';
    }
    lines.push(row);
  }

  lines.push(`\n=== 4. Gemengd leger tegen eenzijdig leger (zelfde kosten) ===`);
  let mixedCost = 0;
  for (let u = 0; u < UNIT_COUNT; u++) mixedCost += mixed[u] * goldValue(UNIT_IDS[u]);
  for (const u of ['spear', 'sword', 'archer', 'knight'] as UnitId[]) {
    const r = run({ comp: mixed }, { comp: pure(u, mixedCost) }, true);
    lines.push(`gemengd vs alleen ${u.padEnd(10)} ${pct(r.win)}${flag(r.win)}  verliesverhouding ${r.ratio.toFixed(2)}`);
  }
  lines.push(`\nKlaar in ${((performance.now() - t0) / 1000).toFixed(0)} s. '!' = rij wint vaak (≥75%), '?' = rij verliest vaak (≤25%).`);
  console.log(lines.join('\n'));
});
