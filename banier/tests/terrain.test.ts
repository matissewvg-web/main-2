import { describe, expect, it } from 'vitest';
import { GRANARY, MAP_TYPES, PRODUCTION, SUPPLY, T, TERRAIN, TERRITORY, U } from '../src/config/balance';
import { armySpeed, createArmy, recruit, tickRecruitment, tickSupply } from '../src/sim/armies';
import { canPlace } from '../src/sim/buildings';
import { casualties, makeSide } from '../src/sim/combat';
import { buildingOutput } from '../src/sim/economy';
import { emptyComp } from '../src/sim/state';
import { controlPass } from '../src/sim/territory';
import { F } from '../src/world/map';
import { generateMap } from '../src/world/mapgen';
import { addBuilding, addSettlement, flatState, refresh } from './helpers';

const comp = (u: number, n: number) => {
  const c = emptyComp();
  c[u] = n;
  return c;
};

describe('terrein per eenheidsklasse', () => {
  it('ridders zijn traag in bos en snel op heide; voetvolk merkt minder', () => {
    const s = flatState();
    const m = s.map;
    const plain = m.idx(5, 5);
    const forest = m.idx(6, 5);
    const heath = m.idx(7, 5);
    m.terrain[forest] = T.Forest;
    m.terrain[heath] = T.Heath;
    const knights = createArmy(s, 1, 5, 5, comp(U.knight, 10));
    const spears = createArmy(s, 1, 5, 5, comp(U.spear, 10));
    expect(armySpeed(knights, m, forest)).toBeLessThan(armySpeed(knights, m, plain));
    expect(armySpeed(knights, m, heath)).toBeGreaterThan(armySpeed(knights, m, plain));
    // Voetvolk: geen klassestraf in bos (alleen de gewone bewegingskost).
    expect(armySpeed(spears, m, forest)).toBeCloseTo(armySpeed(spears, m, plain));
  });

  it('een weg heft de terreinstraf voor ruiters op', () => {
    const s = flatState();
    const i = s.map.idx(5, 5);
    s.map.terrain[i] = T.Forest;
    const knights = createArmy(s, 1, 5, 5, comp(U.knight, 10));
    const slow = armySpeed(knights, s.map, i);
    s.map.flags[i] |= F.Road;
    expect(armySpeed(knights, s.map, i)).toBeGreaterThan(slow);
  });

  it('voetvolk vecht beter vanuit een bos (hinderlaag)', () => {
    const att = (t: number) => makeSide(comp(U.sword, 50), { terrain: t });
    const def = makeSide(comp(U.sword, 50));
    const fromForest = casualties(att(T.Forest), def)[U.sword];
    const fromPlain = casualties(att(T.Plains), def)[U.sword];
    expect(fromForest).toBeCloseTo(fromPlain * TERRAIN[T.Forest].infantry);
  });

  it('moeras maakt een veldleger ziek', () => {
    const s = flatState();
    addSettlement(s, 1, 10, 10);
    s.map.terrain[s.map.idx(12, 10)] = T.Swamp;
    refresh(s);
    const a = createArmy(s, 1, 12, 10, comp(U.spear, 100));
    tickSupply(s, 10);
    expect(a.comp[U.spear]).toBeLessThan(100);
    const b = createArmy(s, 1, 13, 10, comp(U.spear, 100));
    tickSupply(s, 10);
    expect(b.comp[U.spear]).toBe(100);
  });
});

describe('nieuwe gebouwen', () => {
  it('visserij: alleen aan het water, meer water = meer vis', () => {
    const s = flatState();
    addSettlement(s, 1, 20, 20);
    expect(canPlace(s, 1, 'fishery', 22, 20, false).ok).toBe(false);
    s.map.terrain[s.map.idx(23, 20)] = T.Water;
    expect(canPlace(s, 1, 'fishery', 22, 20, false).ok).toBe(true);
    const f = addBuilding(s, 1, 'fishery', 22, 20);
    const little = buildingOutput(s, f).food;
    for (let y = 18; y <= 22; y++) s.map.terrain[s.map.idx(24, y)] = T.Water;
    expect(buildingOutput(s, f).food).toBeGreaterThan(little + PRODUCTION.fishPerWaterTile * 4);
  });

  it('akkerbouw: boerderijen naast elkaar leveren meer op', () => {
    const s = flatState();
    addSettlement(s, 1, 20, 20);
    const a = addBuilding(s, 1, 'farm', 22, 20);
    const alone = buildingOutput(s, a).food;
    addBuilding(s, 1, 'farm', 23, 20);
    addBuilding(s, 1, 'farm', 22, 21);
    expect(buildingOutput(s, a).food).toBeCloseTo(alone * (1 + 2 * PRODUCTION.farmClusterBonus));
  });

  it('boerderij op heide brengt minder op dan op vlakte', () => {
    const s = flatState();
    addSettlement(s, 1, 20, 20);
    s.map.terrain[s.map.idx(17, 20)] = T.Heath;
    const heath = addBuilding(s, 1, 'farm', 17, 20);
    const plain = addBuilding(s, 1, 'farm', 24, 20);
    expect(buildingOutput(s, heath).food).toBeCloseTo(buildingOutput(s, plain).food * TERRAIN[T.Heath].farm);
  });

  it('voorraadschuur is een bevoorradingsbron aan het front', () => {
    const s = flatState(80, 20);
    addSettlement(s, 1, 5, 10, 1, 150, 4);
    // Lange strook eigen land naar het oosten.
    for (let x = 5; x < 78; x++) for (let y = 8; y <= 12; y++) s.map.owner[s.map.idx(x, y)] = 1;
    refresh(s);
    const far = s.map.idx(70, 10);
    expect(s.supplyCost[far]).toBeGreaterThan(SUPPLY.range);
    addBuilding(s, 1, 'granary', 66, 10);
    refresh(s);
    expect(s.supplyCost[far]).toBeLessThanOrEqual(SUPPLY.range);
    // Te dicht bij een andere schuur mag niet.
    expect(canPlace(s, 1, 'granary', 66 + GRANARY.minSpacing - 2, 10, false).ok).toBe(false);
  });

  it('herberg: sneller rekruteren', () => {
    const run = (tavern: boolean) => {
      const s = flatState();
      const st = addSettlement(s, 1, 20, 20);
      addBuilding(s, 1, 'barracks', 22, 20);
      if (tavern) addBuilding(s, 1, 'tavern', 21, 22);
      s.factions[1].res.food = 999;
      s.factions[1].res.gold = 999;
      recruit(s, st, 'militia');
      let ticks = 0;
      while (st.queue.length && ticks < 1000) {
        s.tick++;
        tickRecruitment(s);
        ticks++;
      }
      return ticks;
    };
    expect(run(true)).toBeLessThan(run(false));
  });
});

describe('opstand', () => {
  it('land brokkelt van buiten af af, niet in het midden', () => {
    const s = flatState(60, 40);
    // Groot blok land zonder enige invloedsbron in de buurt.
    for (let y = 5; y < 35; y++) for (let x = 5; x < 55; x++) {
      s.map.owner[s.map.idx(x, y)] = 1;
      s.map.control[s.map.idx(x, y)] = TERRITORY.rebelThreshold - 5;
    }
    s.factions[1].landTiles = 50 * 30;
    refresh(s);
    for (let k = 0; k < 150; k++) for (let strip = 0; strip < 10; strip++) controlPass(s, strip, 10);
    // De rand brokkelt af, het hart van het blok is nog van factie 1 en zonder gaten.
    let owned = 0;
    for (let i = 0; i < s.map.size; i++) if (s.map.owner[i] === 1) owned++;
    expect(owned).toBeLessThan(1500);
    for (let y = 15; y < 25; y++) for (let x = 20; x < 40; x++) expect(s.map.owner[s.map.idx(x, y)]).toBe(1);
  });
});

describe('kaarttypes', () => {
  for (const type of Object.keys(MAP_TYPES)) {
    it(`${type}: speelbare kaart met 8 startplekken`, () => {
      const { map, starts } = generateMap(99, 400, 250, 8, type);
      expect(starts.length).toBe(8);
      let land = 0;
      for (let i = 0; i < map.size; i++) if (map.terrain[i] !== T.Water) land++;
      expect(land / map.size).toBeGreaterThan(0.5);
    });
  }
  it('heidekaart heeft meer heide, hooglanden meer bergen', () => {
    const count = (type: string, t: number) => {
      const { map } = generateMap(5, 400, 250, 8, type);
      let n = 0;
      for (let i = 0; i < map.size; i++) if (map.terrain[i] === t) n++;
      return n;
    };
    expect(count('heide', T.Heath)).toBeGreaterThan(count('continent', T.Heath));
    expect(count('hooglanden', T.Mountain)).toBeGreaterThan(count('continent', T.Mountain));
  });
});
