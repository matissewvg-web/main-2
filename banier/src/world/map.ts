import { BRIDGE, FORD, PASS, ROAD_MOVE_MULT, T, TERRAIN, UnitClass } from '../config/balance';

/** Bitvlaggen per tegel. */
export const F = {
  Ford: 1,
  Pass: 2,
  Road: 4,
  Bridge: 8,
  Coast: 16,
  /** Binnenwater (meer) in plaats van zee. */
  Lake: 32,
} as const;

/** Vlak, open land waarop boerderijen en molens mogen. */
export function isFlat(t: number): boolean {
  return t === T.Plains || t === T.Heath;
}

/** Alle kaartdata in typed arrays, geïndexeerd met idx = y * w + x. */
export class GameMap {
  readonly w: number;
  readonly h: number;
  readonly size: number;
  terrain: Uint8Array;
  flags: Uint8Array;
  resource: Uint8Array;
  /** Hoogte 0..1 (alleen voor schaduw in de rendering). */
  height: Float32Array;
  /** Eigenaar: 0 = neutraal, 1..8 = factie. */
  owner: Uint8Array;
  /** Controle 0..100 over de tegel. */
  control: Float32Array;
  /** Gebouw-id + 1 op deze tegel (0 = geen). */
  building: Int32Array;
  /** Nederzetting-id + 1 op deze tegel (0 = geen). */
  settlement: Int32Array;

  constructor(w: number, h: number) {
    this.w = w;
    this.h = h;
    this.size = w * h;
    this.terrain = new Uint8Array(this.size);
    this.flags = new Uint8Array(this.size);
    this.resource = new Uint8Array(this.size);
    this.height = new Float32Array(this.size);
    this.owner = new Uint8Array(this.size);
    this.control = new Float32Array(this.size);
    this.building = new Int32Array(this.size);
    this.settlement = new Int32Array(this.size);
  }

  idx(x: number, y: number): number {
    return y * this.w + x;
  }
  inBounds(x: number, y: number): boolean {
    return x >= 0 && y >= 0 && x < this.w && y < this.h;
  }

  /** Kan een leger/kolonist deze tegel betreden (puur terrein)? */
  passable(i: number): boolean {
    const t = this.terrain[i];
    if (t === T.Water) return false;
    if (t === T.Mountain) return (this.flags[i] & F.Pass) !== 0;
    if (t === T.River) return (this.flags[i] & (F.Ford | F.Bridge)) !== 0;
    return true;
  }

  /** Bewegingskost (vlakte = 1). Infinity = onbegaanbaar. */
  moveCost(i: number): number {
    const t = this.terrain[i];
    const fl = this.flags[i];
    let c: number;
    if (t === T.Mountain) c = fl & F.Pass ? PASS.move : Infinity;
    else if (t === T.River) c = fl & F.Bridge ? BRIDGE.move : fl & F.Ford ? FORD.move : Infinity;
    else c = TERRAIN[t].move;
    if (fl & F.Road) c *= ROAD_MOVE_MULT;
    return c;
  }

  /**
   * Snelheidsvermenigvuldiger voor een eenheidsklasse op deze tegel. Wegen en
   * bruggen heffen de terreinstraf op.
   */
  classSpeed(i: number, cls: UnitClass): number {
    if (this.flags[i] & (F.Road | F.Bridge)) return 1;
    return TERRAIN[this.terrain[i]].speed[cls];
  }

  /** Kost om deze tegel in neutraal land op te nemen. */
  expandCost(i: number): number {
    const t = this.terrain[i];
    const fl = this.flags[i];
    if (t === T.Mountain) return fl & F.Pass ? PASS.expand : Infinity;
    if (t === T.River) return fl & F.Bridge ? BRIDGE.expand : fl & F.Ford ? FORD.expand : Infinity;
    return TERRAIN[t].expand;
  }

  defenseBonus(i: number): number {
    const t = this.terrain[i];
    if (t === T.Mountain) return PASS.defense;
    return TERRAIN[t].defense;
  }

  isLand(i: number): boolean {
    return this.terrain[i] !== T.Water;
  }

  /** Is een tegel "rivierachtig" (water dat stroomt) of grenst hij eraan? */
  nearTerrain(x: number, y: number, t: number, r = 1): boolean {
    for (let dy = -r; dy <= r; dy++)
      for (let dx = -r; dx <= r; dx++) {
        const nx = x + dx;
        const ny = y + dy;
        if (this.inBounds(nx, ny) && this.terrain[ny * this.w + nx] === t) return true;
      }
    return false;
  }

  countTerrain(x: number, y: number, t: number, r: number): number {
    let n = 0;
    for (let dy = -r; dy <= r; dy++)
      for (let dx = -r; dx <= r; dx++) {
        const nx = x + dx;
        const ny = y + dy;
        if (this.inBounds(nx, ny) && this.terrain[ny * this.w + nx] === t) n++;
      }
    return n;
  }
}

/** 4-buren van een index (schrijft in out, geeft aantal terug). */
export function neighbors4(m: GameMap, i: number, out: Int32Array): number {
  const x = i % m.w;
  const y = (i - x) / m.w;
  let n = 0;
  if (x > 0) out[n++] = i - 1;
  if (x < m.w - 1) out[n++] = i + 1;
  if (y > 0) out[n++] = i - m.w;
  if (y < m.h - 1) out[n++] = i + m.w;
  return n;
}

/** 8-buren. */
export function neighbors8(m: GameMap, i: number, out: Int32Array): number {
  const x = i % m.w;
  const y = (i - x) / m.w;
  let n = 0;
  for (let dy = -1; dy <= 1; dy++) {
    const ny = y + dy;
    if (ny < 0 || ny >= m.h) continue;
    for (let dx = -1; dx <= 1; dx++) {
      if (!dx && !dy) continue;
      const nx = x + dx;
      if (nx < 0 || nx >= m.w) continue;
      out[n++] = ny * m.w + nx;
    }
  }
  return n;
}
