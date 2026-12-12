import { describe, expect, it } from 'vitest';
import { T, U, UNIT_COUNT } from '../src/config/balance';
import { Rng } from '../src/core/rng';
import { battleThink, chooseTemplate, deploy } from '../src/battle/ai';
import { Battle, Block, C, battleTick, findCellPath, gapBetween, makeBlock, makeField, sideMen } from '../src/battle/core';
import { applyResult, autoResolve, createBattle, fieldFromMap, runToEnd } from '../src/battle/resolve';
import { createArmy, tickCombat, buildGrid } from '../src/sim/armies';
import { effUnit } from '../src/sim/doctrine';
import { emptyComp } from '../src/sim/state';
import { flatState } from './helpers';

function blank(): Battle {
  return {
    field: makeField(80, 50),
    blocks: [],
    tick: 0,
    phase: 'fight',
    winner: -1,
    retreated: -1,
    sides: [
      { owner: 1, name: 'A', color: [200, 0, 0], culture: -1, scouts: true, ai: true, startMen: 0, template: 'line' },
      { owner: 2, name: 'B', color: [0, 0, 200], culture: -1, scouts: true, ai: true, startMen: 0, template: 'line' },
    ],
    rng: new Rng(1),
    shots: [],
    mapX: 0,
    mapY: 0,
    place: 'X',
    axis: 0,
  };
}

let nid = 1;
function add(bt: Battle, side: 0 | 1, unit: number, men: number, x: number, y: number, face: number, variant = 0, culture = -1): Block {
  const b = makeBlock(nid++, side, side + 1, side + 1, unit, men, culture, variant);
  b.x = x;
  b.y = y;
  b.face = face;
  b.stance = 'hold';
  bt.blocks.push(b);
  return b;
}

/** Laat twee blokken n ticks vechten zonder bewegen; geeft verliezen terug. */
function melee(setup: (bt: Battle) => [Block, Block], ticks = 30): { lostA: number; lostB: number } {
  const bt = blank();
  const [a, b] = setup(bt);
  // A tegen B schuiven tot ze elkaar raken.
  for (let k = 0; k < 400 && gapBetween(a, b) > 0.2; k++) {
    const d = Math.hypot(b.x - a.x, b.y - a.y);
    a.x += ((b.x - a.x) / d) * 0.02;
    a.y += ((b.y - a.y) / d) * 0.02;
  }
  for (let k = 0; k < 400 && gapBetween(a, b) < 0.1; k++) {
    const d = Math.hypot(b.x - a.x, b.y - a.y);
    a.x -= ((b.x - a.x) / d) * 0.02;
    a.y -= ((b.y - a.y) / d) * 0.02;
  }
  const a0 = a.men;
  const b0 = b.men;
  for (let t = 0; t < ticks; t++) battleTick(bt);
  return { lostA: a0 - a.men, lostB: b0 - b.men };
}

function army(units: Partial<Record<number, number>>, side: 0 | 1, bt: Battle): void {
  for (const [u, n] of Object.entries(units)) {
    const size = Number(u) === U.knight || Number(u) === U.scout ? 20 : Number(u) === U.archer || Number(u) === U.crossbow ? 30 : 40;
    const k = Math.max(1, Math.round((n as number) / size));
    for (let q = 0; q < k; q++) add(bt, side, Number(u), (n as number) / k, 0, 0, 0);
  }
}

function fight(a: Partial<Record<number, number>>, b: Partial<Record<number, number>>, field?: (bt: Battle) => void): Battle {
  const bt = blank();
  bt.phase = 'deploy';
  if (field) field(bt);
  army(a, 0, bt);
  army(b, 1, bt);
  for (const b of bt.blocks) b.stance = 'free';
  deploy(bt, 0, chooseTemplate(bt, 0));
  deploy(bt, 1, chooseTemplate(bt, 1));
  runToEnd(bt);
  return bt;
}

describe('slagveld: mechanieken', () => {
  it('flankaanval en rugaanval doen meer schade dan frontaal', () => {
    // Blok B kijkt naar het oosten; A staat ervoor, ernaast of erachter.
    const front = melee((bt) => [add(bt, 0, U.sword, 40, 36, 25, Math.PI), add(bt, 1, U.sword, 40, 30, 25, 0)]);
    const flank = melee((bt) => [add(bt, 0, U.sword, 40, 30, 31, -Math.PI / 2), add(bt, 1, U.sword, 40, 30, 25, 0)]);
    const rear = melee((bt) => [add(bt, 0, U.sword, 40, 24, 25, 0), add(bt, 1, U.sword, 40, 30, 25, 0)]);
    expect(flank.lostB).toBeGreaterThan(front.lostB * 1.3);
    expect(rear.lostB).toBeGreaterThan(flank.lostB);
    // Wie in de flank zit, vecht ook minder hard terug.
    expect(flank.lostA).toBeLessThan(front.lostA);
  });

  it('een smal front (kolom) verliest van een brede linie', () => {
    const r = melee((bt) => {
      const a = add(bt, 0, U.sword, 40, 36, 25, Math.PI);
      const b = add(bt, 1, U.sword, 40, 30, 25, 0);
      b.formation = 'column';
      return [a, b];
    });
    expect(r.lostB).toBeGreaterThan(r.lostA * 1.5);
  });

  it('een charge van ruiters slaat hard in, maar breekt op speren van voren', () => {
    const charge = (unit: number) => {
      const bt = blank();
      const k = add(bt, 0, U.knight, 20, 18, 25, 0);
      const d = add(bt, 1, unit, 40, 30, 25, Math.PI);
      k.order = { kind: 'attack', target: d.id };
      k.path = findCellPath(bt.field, k.x, k.y, d.x, d.y, k.cls);
      const k0 = k.men;
      const d0 = d.men;
      for (let t = 0; t < 70; t++) battleTick(bt);
      return { kLost: k0 - k.men, dLost: d0 - d.men };
    };
    const vsArchers = charge(U.archer);
    const vsSpears = charge(U.spear);
    expect(vsArchers.dLost).toBeGreaterThan(vsSpears.dLost * 2);
    expect(vsSpears.kLost).toBeGreaterThan(vsArchers.kLost * 2);
  });

  it('een kring (schiltrom) houdt stand tegen een flankcharge, een linie breekt', () => {
    const flankCharge = (square: boolean) => {
      const bt = blank();
      const k = add(bt, 0, U.knight, 20, 30, 10, Math.PI / 2);
      const d = add(bt, 1, U.militia, 40, 30, 25, Math.PI);
      add(bt, 1, U.militia, 10, 70, 45, Math.PI); // zodat de slag niet meteen eindigt
      if (square) d.formation = 'square';
      k.order = { kind: 'attack', target: d.id };
      k.path = findCellPath(bt.field, k.x, k.y, d.x, d.y, k.cls);
      for (let t = 0; t < 90; t++) battleTick(bt);
      return d;
    };
    const line = flankCharge(false);
    const sq = flankCharge(true);
    expect(line.state).toBe('rout');
    expect(sq.state).toBe('ok');
    expect(sq.morale).toBeGreaterThan(line.morale + 0.15);
  });

  it('ruiters zijn zwak in bos', () => {
    const run = (forest: boolean) =>
      melee((bt) => {
        if (forest) bt.field.cells.fill(C.Forest);
        return [add(bt, 0, U.knight, 20, 36, 25, Math.PI), add(bt, 1, U.sword, 40, 30, 25, 0)];
      });
    expect(run(true).lostB).toBeLessThan(run(false).lostB * 0.75);
  });

  it('boogschutters schieten op afstand en raken door met munitie', () => {
    const bt = blank();
    const a = add(bt, 0, U.archer, 30, 20, 25, 0);
    const d = add(bt, 1, U.militia, 40, 34, 25, Math.PI);
    for (let t = 0; t < 100; t++) battleTick(bt);
    expect(d.men).toBeLessThan(40);
    expect(a.men).toBe(30);
    expect(a.ammo).toBeLessThan(40);
  });

  it('vluchtende blokken doen buren schrikken (kettingreactie)', () => {
    const bt = blank();
    const a = add(bt, 0, U.levy, 40, 20, 25, 0);
    const n = add(bt, 0, U.levy, 40, 20, 29, 0);
    a.morale = 0.1;
    const before = n.morale;
    battleTick(bt);
    expect(a.state).toBe('rout');
    expect(n.morale).toBeLessThan(before - 0.03);
  });

  it('pad zoeken gaat om een rivier heen via de doorwaadbare plaats', () => {
    const f = makeField(40, 30);
    for (let y = 0; y < 30; y++) for (let x = 18; x < 22; x++) f.cells[y * 40 + x] = y >= 24 && y < 27 ? C.Ford : C.Water;
    const p = findCellPath(f, 5, 5, 35, 5, 'infantry');
    expect(p.length).toBeGreaterThan(0);
    const ys = p.map((c) => Math.floor(c / 40));
    expect(Math.max(...ys)).toBeGreaterThanOrEqual(24);
  });
});

describe('slagveld: uitkomsten', () => {
  it('het grotere leger wint', () => {
    const bt = fight({ [U.militia]: 300 }, { [U.militia]: 150 });
    expect(bt.winner).toBe(0);
  });

  it('speren kloppen ridders, ridders kloppen schutters', () => {
    expect(fight({ [U.spear]: 160 }, { [U.knight]: 80 }).winner).toBe(0);
    expect(fight({ [U.knight]: 80 }, { [U.archer]: 150 }).winner).toBe(0);
  });

  it('gemengd leger met flankruiters klopt een even duur leger zonder', () => {
    const bt = fight({ [U.spear]: 80, [U.sword]: 80, [U.archer]: 60, [U.knight]: 40 }, { [U.militia]: 520 });
    expect(bt.winner).toBe(0);
  });

  it('een slag eindigt binnen de tijdslimiet', () => {
    const bt = fight({ [U.sword]: 200 }, { [U.sword]: 200 });
    expect(bt.phase).toBe('done');
    expect(bt.tick).toBeLessThanOrEqual(3000);
  });
});

describe('cultuur en uitrusting', () => {
  it('lange pieken counteren ruiters harder', () => {
    expect(effUnit(U.spear, -1, 1).vs.cavalry).toBeGreaterThan(effUnit(U.spear, -1, 0).vs.cavalry);
    const r = (v: number) => melee((bt) => [add(bt, 0, U.spear, 40, 36, 25, Math.PI, v), add(bt, 1, U.knight, 20, 30, 25, 0)]).lostB;
    expect(r(1)).toBeGreaterThan(r(0));
  });

  it('woudvolk vecht beter in bos', () => {
    const r = (culture: number) =>
      melee((bt) => {
        bt.field.cells.fill(C.Forest);
        return [add(bt, 0, U.sword, 40, 36, 25, Math.PI, 0, culture), add(bt, 1, U.sword, 40, 30, 25, 0)];
      }).lostB;
    expect(r(0)).toBeGreaterThan(r(-1) * 1.15);
  });

  it('uitrusting telt ook in het automatische gevecht', async () => {
    const { casualties, makeSide } = await import('../src/sim/combat');
    const sp = emptyComp();
    sp[U.spear] = 100;
    const kn = emptyComp();
    kn[U.knight] = 50;
    const base = casualties(makeSide(sp), makeSide(kn))[U.knight];
    const pikes = casualties(makeSide(sp, { variants: [0, 1, 0, 0, 0, 0, 0, 0, 0, 0] }), makeSide(kn))[U.knight];
    expect(pikes).toBeGreaterThan(base);
  });
});

describe('veldslag op de kaart', () => {
  it('terrein van het slagveld komt van de kaarttegels', () => {
    const s = flatState(60, 40);
    for (let y = 0; y < 40; y++) for (let x = 30; x < 40; x++) s.map.terrain[s.map.idx(x, y)] = T.Forest;
    const f = fieldFromMap(s, 30, 20, 0);
    let forestRight = 0;
    let forestLeft = 0;
    for (let y = 0; y < f.h; y++)
      for (let x = 0; x < f.w; x++) {
        if (f.cells[y * f.w + x] !== C.Forest) continue;
        if (x > f.w / 2 + 4) forestRight++;
        if (x < f.w / 2 - 8) forestLeft++;
      }
    expect(forestRight).toBeGreaterThan(forestLeft * 3);
  });

  it('een grote botsing wacht op de speler en wordt daarna uitgevochten', () => {
    const s = flatState(60, 40);
    s.tacticalBattles = true;
    const a = emptyComp();
    a[U.spear] = 120;
    a[U.sword] = 60;
    const b = emptyComp();
    b[U.militia] = 120;
    const own = createArmy(s, 1, 20, 20, a);
    const foe = createArmy(s, 2, 22, 20, b);
    tickCombat(s, buildGrid(s));
    expect(s.pendingBattle).not.toBeNull();
    expect(s.pendingBattle!.own).toContain(own.id);
    const sum = autoResolve(s, s.pendingBattle!);
    s.pendingBattle = null;
    expect(sum.winner).toBe(0);
    const left = (x: number[]) => x.reduce((p, q) => p + q, 0);
    expect(left(own.comp)).toBeLessThan(180);
    expect(left(foe.comp)).toBeLessThan(120);
    expect(foe.routTicks).toBeGreaterThan(0);
    // Geen nieuwe slag meteen daarna.
    tickCombat(s, buildGrid(s));
    expect(s.pendingBattle).toBeNull();
  });

  it('leiden met de standaardopstelling ≈ automatisch', () => {
    const s = flatState(60, 40);
    const a = emptyComp();
    a[U.spear] = 100;
    a[U.archer] = 60;
    const b = emptyComp();
    b[U.sword] = 70;
    b[U.knight] = 30;
    createArmy(s, 1, 20, 20, a);
    createArmy(s, 2, 22, 20, b);
    const p = { own: [...s.armies.values()].filter((x) => x.owner === 1).map((x) => x.id), enemy: [...s.armies.values()].filter((x) => x.owner === 2).map((x) => x.id), enemyOwner: 2, x: 21, y: 20 };
    const auto = createBattle(s, p, false);
    runToEnd(auto);
    const led = createBattle(s, p, true);
    // De speler doet niets behalve 'Ten aanval': alle blokken vrij.
    for (const bl of led.blocks) if (bl.side === 0) bl.stance = 'free';
    led.phase = 'fight';
    for (let t = 0; t < 3010 && led.phase === 'fight'; t++) {
      battleThink(led);
      battleTick(led);
    }
    expect(led.winner).toBe(auto.winner);
    const ratio = (bt: Battle) => sideMen(bt, 0) / Math.max(1, sideMen(bt, 1) + 1);
    expect(Math.abs(Math.log((ratio(led) + 0.1) / (ratio(auto) + 0.1)))).toBeLessThan(1);
    void applyResult;
    void UNIT_COUNT;
  });
});
