import { T } from '../src/config/balance';
import { ensureGarrison } from '../src/sim/armies';
import { Building, GameState, REL, Settlement, createState, setRelation } from '../src/sim/state';
import { claimAround, recomputeSupply, recomputeSupport, recomputeZones } from '../src/sim/territory';
import { GameMap } from '../src/world/map';
import { BUILDINGS, BuildingType } from '../src/config/balance';

/** Kleine kaart van vlakte met n facties, zonder nederzettingen. */
export function flatState(w = 60, h = 40, factions = 2): GameState {
  const m = new GameMap(w, h);
  m.terrain.fill(T.Plains);
  const s = createState(m, 1, factions, 1);
  s.totalLand = w * h;
  // Standaard zijn alle facties in de tests met elkaar in oorlog.
  for (let a = 1; a <= factions; a++) for (let b = a + 1; b <= factions; b++) setRelation(s, a, b, REL.War);
  return s;
}

export function addSettlement(s: GameState, owner: number, x: number, y: number, tier = 1, pop = 150, land = 6): Settlement {
  const st: Settlement = { id: s.settlements.length, name: `S${s.settlements.length}`, x, y, owner, tier, pop, walls: 0, wallHp: 0, queue: [], garrisonId: -1, capturedTicks: 0, levied: 0, levyCooldown: 0, landYield: { food: 0, wood: 0, stone: 0, iron: 0, gold: 0 }, landWorked: 0, landTiles: 0 };
  s.settlements.push(st);
  s.map.settlement[s.map.idx(x, y)] = st.id + 1;
  if (owner) {
    if (s.factions[owner].capitalId < 0) s.factions[owner].capitalId = st.id;
    claimAround(s, x, y, land, owner, 100);
  }
  ensureGarrison(s, 'settlement', st.id);
  return st;
}

export function addBuilding(s: GameState, owner: number, type: BuildingType, x: number, y: number, level = 1): Building {
  const b: Building = { id: s.nextId++, type, x, y, owner, level, buildLeft: 0, buildTotal: 0, upgrading: false, hp: BUILDINGS[type].hp, penalty: 0, wallHp: 0, garrisonId: -1 };
  s.buildings.set(b.id, b);
  s.map.building[s.map.idx(x, y)] = b.id + 1;
  return b;
}

export function refresh(s: GameState): void {
  recomputeSupport(s);
  recomputeSupply(s);
  recomputeZones(s);
}
