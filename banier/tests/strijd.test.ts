import { describe, expect, it } from 'vitest';
import { newGame } from '../src/sim/sim';
import { STRIJD, T, TICK_RATE, U } from '../src/config/balance';
import { canDeploy, deployArmy, isSupplied, suppliedMap, tickEncirclement } from '../src/sim/encircle';
import { atWar, avoided } from '../src/sim/state';
import { createArmy, tickCombat, buildGrid, tickMovement } from '../src/sim/armies';

const game = () => newGame({ seed: 99, factions: 6, difficulty: 'normaal', mapType: 'continent', playerId: 1, style: 'strijd' });

describe('Strijd', () => {
  it('verdeelt de kaart en zet iedereen in oorlog', () => {
    const s = game();
    expect(s.style).toBe('strijd');
    expect(atWar(s, 1, 2)).toBe(true);
    // Alleen losse eilanden zonder hoofdstad blijven neutraal.
    let neutralLand = 0;
    let land = 0;
    for (let i = 0; i < s.map.size; i++) if (isFinite(s.map.expandCost(i))) {
      land++;
      if (!s.map.owner[i]) neutralLand++;
    }
    expect(neutralLand / land).toBeLessThan(0.05);
    for (const st of s.settlements) if (s.map.owner[s.map.idx(st.x, st.y)]) expect(st.owner).toBe(s.map.owner[s.map.idx(st.x, st.y)]);
  });

  it('afgesneden land is niet bevoorraad en brokkelt af', () => {
    const s = game();
    const m = s.map;
    // Maak een eiland van speler 1 midden in land van 2, zonder nederzetting.
    let cx = -1;
    let cy = -1;
    for (let i = 0; i < m.size && cx < 0; i++) {
      const x = i % m.w;
      const y = Math.floor(i / m.w);
      if (x < 5 || y < 5 || x > m.w - 6 || y > m.h - 6) continue;
      let ok = true;
      for (let dy = -3; dy <= 3 && ok; dy++) for (let dx = -3; dx <= 3 && ok; dx++) {
        const j = m.idx(x + dx, y + dy);
        if (m.owner[j] !== 2 || m.settlement[j] || m.building[j] || m.terrain[j] === T.Water) ok = false;
      }
      if (ok) {
        cx = x;
        cy = y;
      }
    }
    expect(cx).toBeGreaterThan(0);
    for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) {
      const j = m.idx(cx + dx, cy + dy);
      s.factions[2].landTiles--;
      s.factions[1].landTiles++;
      m.owner[j] = 1;
    }
    s.tick += TICK_RATE;
    expect(isSupplied(s, m.idx(cx, cy))).toBe(false);
    // Niet inzetten op afgesneden land.
    s.factions[1].troops = 5000;
    expect(canDeploy(s, 1, cx, cy, 500).ok).toBe(false);
    for (let k = 0; k <= STRIJD.pocketSec + 3; k++) {
      s.tick += TICK_RATE;
      tickEncirclement(s);
    }
    expect(m.owner[m.idx(cx, cy)]).toBe(2);
  });

  it('inzetten op bevoorrade grond kost troepen', () => {
    const s = game();
    const f = s.factions[1];
    f.troops = 3000;
    const cap = s.settlements[f.capitalId];
    expect(suppliedMap(s)[s.map.idx(cap.x, cap.y)]).toBe(1);
    let a = null;
    for (let r = 1; r < 6 && !a; r++) a = deployArmy(s, 1, cap.x + r, cap.y, 'infanterie', 1000);
    expect(a).not.toBeNull();
    expect(a!.comp[U.spear]).toBeGreaterThan(0);
    expect(f.troops).toBeLessThan(3000);
    expect(f.troops).toBeGreaterThanOrEqual(2000);
  });

  it('een leger aangevallen uit twee kanten is geflankeerd', () => {
    const s = game();
    const comp = () => {
      const c = new Array(10).fill(0);
      c[U.spear] = 100;
      return c;
    };
    const x = 50;
    const y = 50;
    const mid = createArmy(s, 1, x, y, comp());
    createArmy(s, 2, x - 1, y, comp());
    createArmy(s, 2, x + 1, y, comp());
    s.tacticalBattles = false;
    tickCombat(s, buildGrid(s));
    expect(mid.flanked).toBe(true);
  });
  it('een leger dat niet door vijandelijk land komt, geeft het na 30 s op', () => {
    const s = game();
    const m = s.map;
    // Zoek een eigen tegel van 1 naast vijandelijk land.
    let from = -1;
    let to = -1;
    for (let i = 0; i < m.size && from < 0; i++) {
      if (m.owner[i] !== 1 || m.terrain[i] === T.Water) continue;
      const x = i % m.w;
      const y = Math.floor(i / m.w);
      for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
        if (!m.inBounds(x + dx, y + dy) || from >= 0) continue;
        const j = m.idx(x + dx, y + dy);
        if (m.owner[j] > 1 && atWar(s, 1, m.owner[j]) && m.terrain[j] !== T.Water && m.terrain[j] !== T.Mountain) {
          from = i;
          to = j;
        }
      }
    }
    expect(from).toBeGreaterThanOrEqual(0);
    const comp = new Array(10).fill(0);
    comp[U.spear] = 50;
    const a = createArmy(s, 1, from % m.w, Math.floor(from / m.w), comp);
    a.stance = 'attack';
    a.target = { x: to % m.w, y: Math.floor(to / m.w) };
    a.path = [to];
    a.pathIdx = 0;
    a.repathAt = 1e9;
    for (let t = 0; t < 29 * TICK_RATE; t++) tickMovement(s);
    expect(a.target).not.toBeNull();
    for (let t = 0; t < 3 * TICK_RATE; t++) tickMovement(s);
    expect(a.target).toBeNull();
    expect(a.path.length).toBe(0);
    expect(avoided(s, a, to % m.w, Math.floor(to / m.w))).toBe(true);
  });
});
