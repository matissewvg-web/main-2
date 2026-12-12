/**
 * Zee: havens, oorlogsschepen en vloten.
 * - Een haven laat de legers van een huis inschepen (zie findPath in armies.ts).
 * - In een haven bouw je oorlogsschepen; die vormen een vloot.
 * - Vloten vechten tegen vijandelijke vloten, slachten ingescheepte legers af en
 *   blokkeren vijandelijke havens (geen goud).
 */
import { NAVAL, T, TERR, TICK_RATE, UNIT_COUNT, Cost } from '../config/balance';
import { tr } from '../i18n';
import { MinHeap } from '../core/heap';
import { canAfford, pay } from './buildings';
import { Army, Building, Fleet, GameState, allied, armyPos, atWar, isSimple, log, newId } from './state';
import { armySize } from './armies';

export function fleetsOf(s: GameState): Map<number, Fleet> {
  return (s.fleets ??= new Map());
}

const isActiveB = (b: Building) => b.buildLeft <= 0 || b.upgrading;

/** Heeft dit huis een werkende haven (dan mogen zijn legers over zee)? Per tick gecachet. */
let navyTick = -1;
let navyState: GameState | null = null;
let navySet = new Set<number>();
export function hasNavy(s: GameState, fid: number): boolean {
  if (navyTick !== s.tick || navyState !== s || navySet.size === 0) {
    navyTick = s.tick;
    navyState = s;
    navySet = new Set();
    for (const b of s.buildings.values()) if (b.type === 'harbour' && isActiveB(b)) navySet.add(b.owner);
    if (!navySet.size) navySet.add(-1);
  }
  return navySet.has(fid);
}

export function isWater(s: GameState, i: number): boolean {
  return s.map.terrain[i] === T.Water;
}

export function armyAtSea(s: GameState, a: Army): boolean {
  return a.garrisonOf < 0 && s.map.terrain[s.map.idx(a.x, a.y)] === T.Water;
}

/** Tegel naast zee (geen meer) voor een haven. */
export function isSeaCoast(s: GameState, x: number, y: number): boolean {
  const m = s.map;
  for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
    const nx = x + dx;
    const ny = y + dy;
    if (!m.inBounds(nx, ny)) continue;
    const j = m.idx(nx, ny);
    if (m.terrain[j] === T.Water) return true;
  }
  return false;
}

// ---------------------------------------------------------------------------
// Schepen bouwen
// ---------------------------------------------------------------------------

export function canBuildShip(s: GameState, b: Building): { ok: boolean; reason: string } {
  if (b.type !== 'harbour') return { ok: false, reason: '' };
  if (!isActiveB(b)) return { ok: false, reason: tr('De haven is nog niet af', 'The harbour is not finished') };
  if ((b.shipQueue ?? 0) >= NAVAL.maxQueue) return { ok: false, reason: tr('Wachtrij vol', 'Queue full') };
  if (isSimple(s)) {
    if ((s.factions[b.owner].troops ?? 0) < TERR.shipCost) return { ok: false, reason: tr('Te weinig troepen', 'Not enough troops') };
  } else if (!canAfford(s.factions[b.owner].res, NAVAL.ship.cost)) return { ok: false, reason: tr('Niet genoeg grondstoffen', 'Not enough resources') };
  return { ok: true, reason: '' };
}

export function buildShip(s: GameState, b: Building): boolean {
  if (!canBuildShip(s, b).ok) return false;
  if (isSimple(s)) s.factions[b.owner].troops = (s.factions[b.owner].troops ?? 0) - TERR.shipCost;
  else pay(s.factions[b.owner].res, NAVAL.ship.cost as Cost);
  if (!b.shipQueue) b.shipLeft = NAVAL.ship.buildTime * TICK_RATE;
  b.shipQueue = (b.shipQueue ?? 0) + 1;
  return true;
}

/** Waterplek naast de haven waar nieuwe schepen verschijnen. */
function harbourWater(s: GameState, b: Building): { x: number; y: number } | null {
  const m = s.map;
  for (let r = 1; r <= 3; r++)
    for (let dy = -r; dy <= r; dy++)
      for (let dx = -r; dx <= r; dx++) {
        const x = b.x + dx;
        const y = b.y + dy;
        if (m.inBounds(x, y) && m.terrain[m.idx(x, y)] === T.Water) return { x, y };
      }
  return null;
}

/** Elke tick: scheepsbouw in havens. */
export function tickShipyards(s: GameState): void {
  for (const b of s.buildings.values()) {
    if (b.type !== 'harbour' || !b.shipQueue) continue;
    if (!isActiveB(b) || b.penalty > 0) continue;
    if ((b.shipLeft = (b.shipLeft ?? 0) - 1) > 0) continue;
    b.shipQueue--;
    b.shipLeft = b.shipQueue ? NAVAL.ship.buildTime * TICK_RATE : 0;
    const w = harbourWater(s, b);
    if (!w) continue;
    // Bij een eigen vloot in de buurt: aansluiten, anders een nieuwe vloot.
    let f: Fleet | undefined;
    for (const o of fleetsOf(s).values()) if (o.owner === b.owner && Math.hypot(o.x - w.x, o.y - w.y) < 4 && o.pathIdx >= o.path.length) f = o;
    if (f) {
      f.hp += NAVAL.ship.hp;
      f.ships = Math.ceil(f.hp / NAVAL.ship.hp - 1e-6);
    } else {
      f = createFleet(s, b.owner, w.x, w.y, 1, b.id);
      if (s.factions[b.owner].isPlayer) log(s, b.owner, tr(`Nieuwe vloot: ${f.name}`, `New fleet: ${f.name}`), w.x, w.y);
    }
  }
}

const FLEET_NAMES = ['Zeearend', 'Stormvogel', 'Zeeleeuw', 'Golfbreker', 'Noordster', 'Kraken', 'Zwaardvis', 'Meeuw', 'Walvis', 'Branding'];

export function createFleet(s: GameState, owner: number, x: number, y: number, ships: number, home: number): Fleet {
  const n = [...fleetsOf(s).values()].filter((f) => f.owner === owner).length;
  const f: Fleet = {
    id: newId(s),
    owner,
    x,
    y,
    nx: x,
    ny: y,
    progress: 0,
    path: [],
    pathIdx: 0,
    hp: ships * NAVAL.ship.hp,
    ships,
    target: null,
    name: FLEET_NAMES[n % FLEET_NAMES.length] + (n >= FLEET_NAMES.length ? ` ${Math.floor(n / FLEET_NAMES.length) + 1}` : ''),
    inCombat: false,
    visible: true,
    home,
  };
  fleetsOf(s).set(f.id, f);
  return f;
}

export function fleetPos(f: Fleet): { x: number; y: number } {
  return { x: f.x + (f.nx - f.x) * f.progress + 0.5, y: f.y + (f.ny - f.y) * f.progress + 0.5 };
}

// ---------------------------------------------------------------------------
// Varen
// ---------------------------------------------------------------------------

let g = new Float32Array(0);
let came = new Int32Array(0);
let stamp = new Uint32Array(0);
let gen = 0;
const heap = new MinHeap(1024);

/** A* over water (8 richtingen, geen hoeken afsnijden over land). */
export function findSeaPath(s: GameState, sx: number, sy: number, tx: number, ty: number, maxNodes = 40000): number[] | null {
  const m = s.map;
  if (g.length !== m.size) {
    g = new Float32Array(m.size);
    came = new Int32Array(m.size);
    stamp = new Uint32Array(m.size);
  }
  let goal = m.idx(tx, ty);
  if (m.terrain[goal] !== T.Water) {
    let best = -1;
    let bd = Infinity;
    for (let dy = -4; dy <= 4; dy++)
      for (let dx = -4; dx <= 4; dx++) {
        const x = tx + dx;
        const y = ty + dy;
        if (!m.inBounds(x, y) || m.terrain[m.idx(x, y)] !== T.Water) continue;
        const d = dx * dx + dy * dy;
        if (d < bd) {
          bd = d;
          best = m.idx(x, y);
        }
      }
    if (best < 0) return null;
    goal = best;
  }
  const start = m.idx(sx, sy);
  if (start === goal) return [];
  gen++;
  const gx = goal % m.w;
  const gy = (goal - gx) / m.w;
  const h = (x: number, y: number) => Math.hypot(x - gx, y - gy);
  heap.clear();
  g[start] = 0;
  stamp[start] = gen;
  came[start] = -1;
  heap.push(h(sx, sy), start);
  let n = 0;
  let found = false;
  while (heap.size) {
    const key = heap.peekKey();
    const c = heap.pop();
    const cx = c % m.w;
    const cy = (c - cx) / m.w;
    if (key - h(cx, cy) > g[c] + 1e-4) continue;
    if (c === goal) {
      found = true;
      break;
    }
    if (++n > maxNodes) break;
    for (let dy = -1; dy <= 1; dy++)
      for (let dx = -1; dx <= 1; dx++) {
        if (!dx && !dy) continue;
        const x = cx + dx;
        const y = cy + dy;
        if (!m.inBounds(x, y)) continue;
        const j = y * m.w + x;
        if (m.terrain[j] !== T.Water) continue;
        if (dx && dy && (m.terrain[cy * m.w + x] !== T.Water || m.terrain[y * m.w + cx] !== T.Water)) continue;
        const ng = g[c] + (dx && dy ? Math.SQRT2 : 1);
        if (stamp[j] !== gen || ng < g[j]) {
          stamp[j] = gen;
          g[j] = ng;
          came[j] = c;
          heap.push(ng + h(x, y), j);
        }
      }
  }
  if (!found) return null;
  const path: number[] = [];
  for (let c = goal; c !== start; c = came[c]) path.push(c);
  return path.reverse();
}

export function orderFleet(s: GameState, f: Fleet, tx: number, ty: number): boolean {
  const p = findSeaPath(s, f.x, f.y, tx, ty);
  if (!p) return false;
  f.path = p;
  f.pathIdx = 0;
  f.target = { x: tx, y: ty };
  return true;
}

export function tickFleetMovement(s: GameState): void {
  const m = s.map;
  for (const f of fleetsOf(s).values()) {
    if (f.pathIdx >= f.path.length) {
      f.progress = 0;
      f.nx = f.x;
      f.ny = f.y;
      continue;
    }
    if (f.inCombat && f.ships > 0 && s.rng.next() < 0.5) continue; // in gevecht trager
    const next = f.path[f.pathIdx];
    f.nx = next % m.w;
    f.ny = (next - f.nx) / m.w;
    const diag = f.nx !== f.x && f.ny !== f.y;
    f.progress += NAVAL.fleetSpeed / TICK_RATE / (diag ? Math.SQRT2 : 1);
    if (f.progress >= 1) {
      f.x = f.nx;
      f.y = f.ny;
      f.progress = 0;
      f.pathIdx++;
      if (f.pathIdx >= f.path.length) {
        f.path = [];
        f.pathIdx = 0;
        f.target = null;
      }
    }
  }
}

// ---------------------------------------------------------------------------
// Zeeslagen (elke seconde)
// ---------------------------------------------------------------------------

function hostileOwners(s: GameState, a: number, b: number): boolean {
  return a !== b && a > 0 && b > 0 && atWar(s, a, b) && !allied(s, a, b);
}

export function tickNaval(s: GameState): void {
  for (const [id, f] of fleetsOf(s)) if (!s.factions[f.owner]?.alive) fleetsOf(s).delete(id);
  const fl = [...fleetsOf(s).values()];
  for (const f of fl) f.inCombat = false;
  const dmg = new Map<number, number>();
  const R = NAVAL.engageRange;
  // Vloot tegen vloot.
  for (let i = 0; i < fl.length; i++)
    for (let j = i + 1; j < fl.length; j++) {
      const a = fl[i];
      const b = fl[j];
      if (!hostileOwners(s, a.owner, b.owner)) continue;
      const pa = fleetPos(a);
      const pb = fleetPos(b);
      if ((pa.x - pb.x) ** 2 + (pa.y - pb.y) ** 2 > R * R) continue;
      a.inCombat = b.inCombat = true;
      dmg.set(b.id, (dmg.get(b.id) ?? 0) + a.ships * NAVAL.ship.attack * (0.8 + s.rng.next() * 0.4));
      dmg.set(a.id, (dmg.get(a.id) ?? 0) + b.ships * NAVAL.ship.attack * (0.8 + s.rng.next() * 0.4));
    }
  // Vloot tegen ingescheepte legers.
  for (const a of s.armies.values()) {
    if (!armyAtSea(s, a)) continue;
    const pa = armyPos(a);
    let kill = 0;
    let hitter: Fleet | null = null;
    for (const f of fl) {
      if (!hostileOwners(s, f.owner, a.owner)) continue;
      const pf = fleetPos(f);
      if ((pa.x - pf.x) ** 2 + (pa.y - pf.y) ** 2 > R * R) continue;
      f.inCombat = true;
      kill += f.ships * NAVAL.killPerShip;
      if (!hitter || f.ships > hitter.ships) hitter = f;
    }
    if (!hitter) continue;
    const n = armySize(a);
    dmg.set(hitter.id, (dmg.get(hitter.id) ?? 0) + (n / 100) * NAVAL.armyHitBack);
    const frac = Math.min(1, kill / Math.max(1, n));
    for (let u = 0; u < UNIT_COUNT; u++) a.comp[u] *= 1 - frac;
    a.morale = Math.max(0, a.morale - 0.04);
    a.inCombat = true;
    if (s.factions[a.owner]?.isPlayer && s.tick % (TICK_RATE * 10) === 0) log(s, a.owner, tr('Je ingescheepte leger wordt aangevallen door een vijandelijke vloot!', 'Your embarked army is under attack by an enemy fleet!'), a.x, a.y);
  }
  for (const f of fl) {
    const d = dmg.get(f.id) ?? 0;
    if (d > 0) f.hp -= d;
    else if (!f.inCombat) {
      // Herstel bij een eigen haven.
      const h = s.buildings.get(f.home);
      if (h && h.owner === f.owner && Math.hypot(h.x - f.x, h.y - f.y) < 5) f.hp = Math.min(f.ships * NAVAL.ship.hp, f.hp + NAVAL.repairPerSec);
    }
    f.ships = Math.max(0, Math.ceil(f.hp / NAVAL.ship.hp - 1e-6));
    if (f.hp <= 0) {
      fleetsOf(s).delete(f.id);
      const owner = s.factions[f.owner];
      if (owner?.isPlayer) log(s, f.owner, tr(`Vloot ${f.name} is gezonken`, `Fleet ${f.name} was sunk`), f.x, f.y);
    }
  }
}

/** Ligt een vijandelijke vloot voor deze haven? */
export function blockaded(s: GameState, b: Building): boolean {
  const R = NAVAL.blockadeRadius;
  for (const f of fleetsOf(s).values())
    if (hostileOwners(s, f.owner, b.owner) && (f.x - b.x) ** 2 + (f.y - b.y) ** 2 <= R * R) return true;
  return false;
}

/** Vloot samenvoegen met een andere eigen vloot die er vlakbij ligt. */
export function mergeFleets(s: GameState, list: Fleet[]): Fleet | null {
  if (!list.length) return null;
  const [main, ...rest] = list.sort((a, b) => b.ships - a.ships);
  for (const f of rest) {
    main.hp += f.hp;
    fleetsOf(s).delete(f.id);
  }
  main.ships = Math.ceil(main.hp / NAVAL.ship.hp - 1e-6);
  return main;
}

/** Vloot opsplitsen (helft). */
export function splitFleet(s: GameState, f: Fleet): Fleet | null {
  if (f.ships < 2) return null;
  const half = Math.floor(f.ships / 2);
  const hp = (f.hp * half) / f.ships;
  f.hp -= hp;
  f.ships = Math.ceil(f.hp / NAVAL.ship.hp - 1e-6);
  const n = createFleet(s, f.owner, f.x, f.y, half, f.home);
  n.hp = hp;
  return n;
}

// ---------------------------------------------------------------------------
// AI
// ---------------------------------------------------------------------------

/** Elke paar seconden per AI-huis: schepen bouwen en vloten op pad sturen. */
export function aiNaval(s: GameState, fid: number): void {
  const f = s.factions[fid];
  const harbours = [...s.buildings.values()].filter((b) => b.owner === fid && b.type === 'harbour' && isActiveB(b));
  const mine = [...fleetsOf(s).values()].filter((x) => x.owner === fid);
  const ships = mine.reduce((t, x) => t + x.ships, 0) + harbours.reduce((t, b) => t + (b.shipQueue ?? 0), 0);
  if (harbours.length) {
    const islands = s.shape === 'archipel' || s.shape === 'kust';
    const atWarAny = s.factions.some((o) => o.id && o.id !== fid && o.alive && atWar(s, fid, o.id));
    const want = (islands ? 4 : 2) + (atWarAny ? 2 : 0) + Math.floor(f.landTiles / 1500);
    if (ships < want && (isSimple(s) ? (f.troops ?? 0) > 800 : f.res.gold > 250 && f.res.wood > 250)) {
      const h = harbours[Math.floor(s.rng.next() * harbours.length)];
      buildShip(s, h);
    }
  }
  // Losse schepen bij elkaar voegen.
  for (const fl of mine) {
    if (!fleetsOf(s).has(fl.id) || fl.inCombat) continue;
    const near = mine.filter((o) => o !== fl && fleetsOf(s).has(o.id) && !o.inCombat && Math.hypot(o.x - fl.x, o.y - fl.y) < 5);
    if (near.length) mergeFleets(s, [fl, ...near]);
  }
  const merged = mine.filter((x) => fleetsOf(s).has(x.id));
  // Kleine vloten varen naar de grootste om samen te voegen.
  const biggest = merged.reduce<Fleet | null>((b, x) => (!b || x.ships > b.ships ? x : b), null);
  // Vloten: dichtstbijzijnde vijandelijke vloot of ingescheept leger opjagen,
  // anders eigen ingescheepte legers begeleiden, anders bij de haven blijven.
  for (const fl of merged) {
    if (fl.inCombat) continue;
    let best: { x: number; y: number } | null = null;
    let bd = 50 * 50;
    for (const o of fleetsOf(s).values()) {
      if (!hostileOwners(s, fid, o.owner)) continue;
      if (o.ships > fl.ships * 1.6) continue;
      const d = (o.x - fl.x) ** 2 + (o.y - fl.y) ** 2;
      if (d < bd) {
        bd = d;
        best = { x: o.x, y: o.y };
      }
    }
    for (const a of s.armies.values()) {
      if (!armyAtSea(s, a)) continue;
      const d = (a.x - fl.x) ** 2 + (a.y - fl.y) ** 2;
      if (hostileOwners(s, fid, a.owner) && d < bd) {
        bd = d;
        best = { x: a.x, y: a.y };
      }
    }
    if (!best) {
      for (const a of s.armies.values()) {
        if (a.owner !== fid || !armyAtSea(s, a)) continue;
        const d = (a.x - fl.x) ** 2 + (a.y - fl.y) ** 2;
        if (d < 60 * 60 && d > 9) {
          best = { x: a.x, y: a.y };
          break;
        }
      }
    }
    if (!best && biggest && biggest !== fl && fl.ships < 3 && Math.hypot(biggest.x - fl.x, biggest.y - fl.y) < 80) best = { x: biggest.x, y: biggest.y };
    if (!best) {
      const h = s.buildings.get(fl.home);
      if (h && h.owner === fid && Math.hypot(h.x - fl.x, h.y - fl.y) > 6) best = { x: h.x, y: h.y };
    }
    if (best && (!fl.target || Math.hypot(fl.target.x - best.x, fl.target.y - best.y) > 3)) orderFleet(s, fl, best.x, best.y);
  }
}

/** Welke vloten ziet de speler? Eigen vloten, en vreemde binnen zicht van eigen land, legers of vloten. */
export function updateFleetVisibility(s: GameState): void {
  const pid = s.playerId;
  const fl = [...fleetsOf(s).values()];
  if (!pid) {
    for (const f of fl) f.visible = true;
    return;
  }
  const own = fl.filter((f) => f.owner === pid);
  const m = s.map;
  for (const f of fl) {
    if (f.owner === pid) {
      f.visible = true;
      continue;
    }
    let vis = false;
    // Kustland van de speler in de buurt?
    for (let dy = -6; dy <= 6 && !vis; dy += 2)
      for (let dx = -6; dx <= 6 && !vis; dx += 2) {
        const x = f.x + dx;
        const y = f.y + dy;
        if (m.inBounds(x, y) && m.owner[m.idx(x, y)] === pid) vis = true;
      }
    for (const o of own) if (!vis && (o.x - f.x) ** 2 + (o.y - f.y) ** 2 <= NAVAL.vision ** 2) vis = true;
    if (!vis)
      for (const a of s.armies.values())
        if (a.owner === pid && (a.x - f.x) ** 2 + (a.y - f.y) ** 2 <= 64) {
          vis = true;
          break;
        }
    f.visible = vis;
  }
}
