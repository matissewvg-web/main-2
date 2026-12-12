import { describe, expect, it } from 'vitest';
import { newGame } from '../src/sim/sim';
import { T, TERR } from '../src/config/balance';
import { armyZone, cancelWave, cityCost, disbandToPool, launchWave, recruitCost, recruitCount, simpleBuild, simpleRecruit, tickTroops, tickWaves, tileCost, troops } from '../src/sim/waves';
import { U } from '../src/config/balance';
import { createArmy } from '../src/sim/armies';
import { REL, setRelation } from '../src/sim/state';
import { deserializeGame, serializeGame } from '../src/sim/save';

const game = () => newGame({ seed: 4242, factions: 6, difficulty: 'normaal', mapType: 'continent', playerId: 1, style: 'territoriaal' });

/** Neutrale landtegel het dichtst bij de hoofdstad van fid. */
function neutralNear(s: ReturnType<typeof game>, fid: number) {
  const cap = s.settlements[s.factions[fid].capitalId];
  let best = { x: -1, y: -1 };
  let bd = Infinity;
  for (let i = 0; i < s.map.size; i++) {
    if (s.map.owner[i] !== 0 || !s.map.isLand(i) || s.map.settlement[i]) continue;
    const x = i % s.map.w;
    const y = Math.floor(i / s.map.w);
    const d = (x - cap.x) ** 2 + (y - cap.y) ** 2;
    if (d < bd) {
      bd = d;
      best = { x, y };
    }
  }
  return best;
}

describe('Territoriaal', () => {
  it('start met een troepenpool die groeit', () => {
    const s = game();
    const f = s.factions[1];
    expect(s.style).toBe('territoriaal');
    expect(troops(f)).toBeGreaterThanOrEqual(TERR.startTroops);
    const t0 = troops(f);
    for (let k = 0; k < 10; k++) tickTroops(s);
    expect(troops(f)).toBeGreaterThan(t0);
    expect(troops(f)).toBeLessThanOrEqual(f.troopCap!);
  });

  it('een golf neemt neutraal land in en kost troepen', () => {
    const s = game();
    const f = s.factions[1];
    const land0 = f.landTiles;
    const t0 = troops(f);
    const p = neutralNear(s, 1);
    const w = launchWave(s, 1, 200, p.x + 10, p.y);
    expect(w).not.toBeNull();
    expect(troops(f)).toBe(t0 - 200);
    for (let k = 0; k < 600 && f.waves!.length; k++) tickWaves(s);
    expect(f.landTiles).toBeGreaterThan(land0 + 20);
    expect(f.waves!.length).toBe(0);
    // Wat over is komt terug, maar nooit meer dan er vertrok.
    expect(troops(f)).toBeLessThan(t0);
  });

  it('terugroepen geeft de troepen terug', () => {
    const s = game();
    const f = s.factions[1];
    const t0 = troops(f);
    const p = neutralNear(s, 1);
    const w = launchWave(s, 1, 100, p.x, p.y)!;
    cancelWave(s, 1, w.id);
    expect(troops(f)).toBe(t0);
    expect(f.waves!.length).toBe(0);
  });

  it('vijandelijk land: alleen in oorlog, en duurder dan neutraal land', () => {
    const s = game();
    let enemyTile = -1;
    for (let i = 0; i < s.map.size; i++) if (s.map.owner[i] === 2 && s.map.terrain[i] === T.Plains && !s.map.settlement[i]) enemyTile = i;
    expect(enemyTile).toBeGreaterThanOrEqual(0);
    expect(tileCost(s, 1, enemyTile)).toBe(Infinity);
    setRelation(s, 1, 2, REL.War);
    const enemy = tileCost(s, 1, enemyTile);
    let neutral = -1;
    for (let i = 0; i < s.map.size; i++) if (s.map.owner[i] === 0 && s.map.terrain[i] === T.Plains && !s.map.settlement[i]) neutral = i;
    expect(enemy).toBeGreaterThan(tileCost(s, 1, neutral));
  });

  it('een stad kopen kost troepen en elke volgende is duurder', () => {
    const s = game();
    const f = s.factions[1];
    f.troops = 5000;
    const c1 = cityCost(s, 1);
    const cap = s.settlements[f.capitalId];
    let built = false;
    for (let r = 12; r < 30 && !built; r++)
      for (let a = 0; a < 16 && !built; a++) {
        const x = Math.round(cap.x + Math.cos(a) * r);
        const y = Math.round(cap.y + Math.sin(a) * r);
        if (!s.map.inBounds(x, y)) continue;
        s.map.owner[s.map.idx(x, y)] = 1;
        built = simpleBuild(s, 1, 'city', x, y);
      }
    expect(built).toBe(true);
    expect(troops(f)).toBe(5000 - c1);
    expect(cityCost(s, 1)).toBeGreaterThan(c1);
  });

  it('golven overleven opslaan en laden', () => {
    const s = game();
    const p = neutralNear(s, 1);
    launchWave(s, 1, 150, p.x, p.y);
    const s2 = deserializeGame(serializeGame(s));
    const w = s2.factions[1].waves![0];
    expect(w.troops).toBe(150);
    expect(w.inFrontier instanceof Set).toBe(true);
    for (let k = 0; k < 50; k++) tickWaves(s2);
  });

  it('legers rekruteren kost troepen en ontbinden geeft een deel terug', () => {
    const s = game();
    const f = s.factions[1];
    f.troops = 2000;
    const cap = s.settlements[f.capitalId];
    const a = simpleRecruit(s, cap, 'spear')!;
    expect(a).not.toBeNull();
    expect(a.comp[U.spear]).toBe(recruitCount('spear'));
    expect(troops(f)).toBe(2000 - recruitCost('spear'));
    // Tweede klik voegt bij hetzelfde leger.
    const b = simpleRecruit(s, cap, 'archer')!;
    expect(b.id).toBe(a.id);
    const before = troops(f);
    expect(disbandToPool(s, a)).toBe(true);
    expect(troops(f)).toBeGreaterThan(before);
    expect(troops(f)).toBeLessThan(2000);
  });

  it('een vijandelijk leger maakt golven duurder', () => {
    const s = game();
    setRelation(s, 1, 2, REL.War);
    let tile = -1;
    for (let i = 0; i < s.map.size && tile < 0; i++) if (s.map.owner[i] === 2 && s.map.terrain[i] === T.Plains && !s.map.settlement[i]) tile = i;
    const c0 = tileCost(s, 1, tile);
    const comp = new Array(10).fill(0);
    comp[U.spear] = 100;
    createArmy(s, 2, tile % s.map.w, Math.floor(tile / s.map.w), comp);
    s.tick += 10; // nieuwe seconde: zone opnieuw berekenen
    expect(armyZone(s)[tile]).toBe(2);
    expect(tileCost(s, 1, tile)).toBeGreaterThan(c0 * 2);
  });
});

