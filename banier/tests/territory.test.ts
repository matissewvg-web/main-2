import { describe, expect, it } from 'vitest';
import { EXPANSION, SUPPLY, T, TERRITORY, TICK_RATE, U } from '../src/config/balance';
import { createArmy, tickSupply } from '../src/sim/armies';
import { buildRoadTile } from '../src/sim/buildings';
import { emptyComp } from '../src/sim/state';
import { controlPass, startExpansion, tickExpansions } from '../src/sim/territory';
import { F } from '../src/world/map';
import { addSettlement, flatState, refresh } from './helpers';

function runExpansion(s: ReturnType<typeof flatState>, ticks: number) {
  for (let t = 0; t < ticks; t++) {
    s.tick++;
    tickExpansions(s);
  }
}

describe('uitbreiden in neutraal land', () => {
  it('kost voedsel, goud en kolonisten en neemt land in richting het doel', () => {
    const s = flatState(80, 40);
    const st = addSettlement(s, 1, 10, 20, 1, 200);
    refresh(s);
    const f = s.factions[1];
    f.res.food = 1000;
    f.res.gold = 1000;
    const before = f.landTiles;
    expect(startExpansion(s, 1, 0, 60, 20)).toBe(true);
    expect(f.res.food).toBe(1000 - EXPANSION.packages[0].cost.food!);
    expect(st.pop).toBe(200 - EXPANSION.packages[0].colonists);
    runExpansion(s, 200);
    expect(f.landTiles - before).toBeGreaterThan(EXPANSION.packages[0].points * 0.9);
    // Meer land oostwaarts (richting doel) dan westwaarts.
    let east = 0;
    let west = 0;
    for (let y = 0; y < 40; y++)
      for (let x = 0; x < 80; x++)
        if (s.map.owner[s.map.idx(x, y)] === 1) {
          if (x > 18) east++;
          if (x < 2) west++;
        }
    expect(east).toBeGreaterThan(west * 3);
  });

  it('stopt bij bergen zonder pas en rivieren zonder oversteekplaats', () => {
    const s = flatState(60, 30);
    for (let y = 0; y < 30; y++) s.map.terrain[s.map.idx(20, y)] = T.River;
    for (let y = 0; y < 30; y++) s.map.terrain[s.map.idx(21, y)] = T.Mountain;
    addSettlement(s, 1, 10, 15, 1, 300);
    refresh(s);
    s.factions[1].res.food = 9999;
    s.factions[1].res.gold = 9999;
    startExpansion(s, 1, 2, 50, 15);
    runExpansion(s, 600);
    for (let y = 0; y < 30; y++) for (let x = 20; x < 60; x++) expect(s.map.owner[s.map.idx(x, y)]).toBe(0);
    // Met een doorwaadbare plaats en een pas komt de grens er wel door.
    s.map.flags[s.map.idx(20, 15)] |= F.Ford;
    s.map.flags[s.map.idx(21, 15)] |= F.Pass;
    startExpansion(s, 1, 2, 50, 15);
    runExpansion(s, 600);
    let beyond = 0;
    for (let y = 0; y < 30; y++) for (let x = 22; x < 60; x++) if (s.map.owner[s.map.idx(x, y)] === 1) beyond++;
    expect(beyond).toBeGreaterThan(20);
  });

  it('bos is duurder dan vlakte', () => {
    const plain = flatState(80, 40);
    const forest = flatState(80, 40);
    for (let i = 0; i < forest.map.size; i++) forest.map.terrain[i] = T.Forest;
    for (const s of [plain, forest]) {
      addSettlement(s, 1, 10, 20, 1, 300);
      refresh(s);
      s.factions[1].res.food = 999;
      s.factions[1].res.gold = 999;
    }
    const p0 = plain.factions[1].landTiles;
    const f0 = forest.factions[1].landTiles;
    startExpansion(plain, 1, 1, 60, 20);
    startExpansion(forest, 1, 1, 60, 20);
    runExpansion(plain, 400);
    runExpansion(forest, 400);
    expect(plain.factions[1].landTiles - p0).toBeGreaterThan((forest.factions[1].landTiles - f0) * 1.7);
  });
});

describe('controle en verval', () => {
  it('land ver buiten invloed verliest controle en wordt neutraal, nabij land niet', () => {
    const s = flatState(120, 20);
    addSettlement(s, 1, 5, 10, 1, 100);
    // Een lange strook eigen land naar het oosten.
    for (let x = 0; x < 120; x++) for (let y = 8; y < 12; y++) {
      const i = s.map.idx(x, y);
      if (s.map.owner[i] !== 1) {
        s.map.owner[i] = 1;
        s.map.control[i] = 40;
        s.factions[1].landTiles++;
      }
    }
    refresh(s);
    const near = s.map.idx(5 + 10 + TERRITORY.graceDistance - 2, 10);
    const far = s.map.idx(118, 10);
    for (let sec = 0; sec < 400; sec++) for (let k = 0; k < TICK_RATE; k++) controlPass(s, k, TICK_RATE);
    expect(s.map.owner[near]).toBe(1);
    expect(s.map.owner[far]).toBe(0);
  });

  it('een leger houdt land vast', () => {
    const s = flatState(120, 20);
    addSettlement(s, 1, 5, 10, 1, 100);
    const far = s.map.idx(100, 10);
    s.map.owner[far] = 1;
    s.map.control[far] = 40;
    const c = emptyComp();
    c[U.militia] = 20;
    createArmy(s, 1, 100, 10, c);
    refresh(s);
    for (let sec = 0; sec < 400; sec++) for (let k = 0; k < TICK_RATE; k++) controlPass(s, k, TICK_RATE);
    expect(s.map.owner[far]).toBe(1);
  });
});

describe('bevoorrading', () => {
  it('legers ver van een nederzetting of in vreemd land raken uitgeput', () => {
    const s = flatState(120, 20);
    addSettlement(s, 1, 5, 10, 1, 100, 4);
    for (let x = 0; x < 120; x++) for (let y = 9; y < 12; y++) {
      const i = s.map.idx(x, y);
      if (!s.map.owner[i]) {
        s.map.owner[i] = 1;
        s.map.control[i] = 100;
      }
    }
    refresh(s);
    const c = emptyComp();
    c[U.spear] = 100;
    const home = createArmy(s, 1, 8, 10, c);
    const away = createArmy(s, 1, 110, 10, c);
    expect(s.supplyCost[s.map.idx(8, 10)]).toBeLessThanOrEqual(SUPPLY.range);
    expect(s.supplyCost[s.map.idx(110, 10)]).toBeGreaterThan(SUPPLY.range);
    for (let t = 0; t < 60; t++) tickSupply(s, 1);
    expect(home.supply).toBe(1);
    expect(away.supply).toBeLessThan(SUPPLY.lowThreshold);
    expect(away.comp[U.spear]).toBeLessThan(100);
    expect(home.comp[U.spear]).toBe(100);
  });

  it('wegen vergroten het bevoorradingsbereik', () => {
    const s = flatState(120, 20);
    addSettlement(s, 1, 5, 10, 1, 100, 4);
    for (let x = 0; x < 120; x++) {
      const i = s.map.idx(x, 10);
      s.map.owner[i] = 1;
      s.map.control[i] = 100;
    }
    refresh(s);
    const probe = s.map.idx(5 + SUPPLY.range + 10, 10);
    expect(s.supplyCost[probe]).toBeGreaterThan(SUPPLY.range);
    s.factions[1].res.wood = 9999;
    s.factions[1].res.stone = 9999;
    for (let x = 5; x < 70; x++) buildRoadTile(s, 1, s.map.idx(x, 10));
    refresh(s);
    expect(s.supplyCost[probe]).toBeLessThanOrEqual(SUPPLY.range);
  });

  it('afgesneden land heeft geen bevoorrading', () => {
    const s = flatState(80, 20);
    addSettlement(s, 1, 5, 10, 1, 100, 4);
    for (let x = 0; x < 30; x++) {
      const i = s.map.idx(x, 10);
      s.map.owner[i] = 1;
    }
    s.map.owner[s.map.idx(12, 10)] = 2; // vijand snijdt de strook door
    refresh(s);
    expect(s.supplyCost[s.map.idx(14, 10)]).toBe(Infinity);
  });
});
