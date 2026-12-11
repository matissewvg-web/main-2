/**
 * Linies en offensiefplannen. Een linie is een getekende lijn; de toegewezen
 * legers verdelen zich er gelijkmatig over en houden stand. Een plan is een
 * pijl: bij uitvoering trekken de legers naast elkaar langs de pijl en vallen
 * aan. Daarna schuift de linie mee naar het einde van de pijl.
 */
import { tr } from '../i18n';
import { armySize, orderMove } from './armies';
import { Army, Front, GameState, armyPos, log, newId } from './state';

export type Pt = { x: number; y: number };

/** Lengte van een polylijn. */
export function polyLength(pts: Pt[]): number {
  let L = 0;
  for (let k = 1; k < pts.length; k++) L += Math.hypot(pts[k].x - pts[k - 1].x, pts[k].y - pts[k - 1].y);
  return L;
}

/** Punt op afstand d langs de polylijn. */
export function pointAt(pts: Pt[], d: number): Pt {
  if (pts.length === 1) return { ...pts[0] };
  for (let k = 1; k < pts.length; k++) {
    const a = pts[k - 1];
    const b = pts[k];
    const l = Math.hypot(b.x - a.x, b.y - a.y);
    if (d <= l || k === pts.length - 1) {
      const t = l > 0 ? Math.min(1, Math.max(0, d / l)) : 0;
      return { x: a.x + (b.x - a.x) * t, y: a.y + (b.y - a.y) * t };
    }
    d -= l;
  }
  return { ...pts[pts.length - 1] };
}

/** n gelijk verdeelde posities langs een lijn (midden van elk segment). */
export function lineSlots(pts: Pt[], n: number): Pt[] {
  if (n <= 0 || !pts.length) return [];
  const L = polyLength(pts);
  const out: Pt[] = [];
  for (let k = 0; k < n; k++) out.push(pointAt(pts, (L * (k + 0.5)) / n));
  return out;
}

/** Hoe ver ligt p langs de lijn (projectie), voor een stabiele volgorde. */
function along(pts: Pt[], p: Pt): number {
  let best = Infinity;
  let bestD = 0;
  let acc = 0;
  for (let k = 1; k < pts.length; k++) {
    const a = pts[k - 1];
    const b = pts[k];
    const vx = b.x - a.x;
    const vy = b.y - a.y;
    const l2 = vx * vx + vy * vy || 1;
    const t = Math.max(0, Math.min(1, ((p.x - a.x) * vx + (p.y - a.y) * vy) / l2));
    const qx = a.x + vx * t;
    const qy = a.y + vy * t;
    const d = (p.x - qx) ** 2 + (p.y - qy) ** 2;
    if (d < best) {
      best = d;
      bestD = acc + t * Math.sqrt(l2);
    }
    acc += Math.sqrt(l2);
  }
  return bestD;
}

export function frontArmies(s: GameState, f: Front): Army[] {
  const out: Army[] = [];
  for (const id of f.armies) {
    const a = s.armies.get(id);
    if (a && a.owner === f.owner && a.garrisonOf < 0 && a.frontId === f.id) out.push(a);
  }
  return out;
}

export function createFront(s: GameState, owner: number, points: Pt[]): Front {
  const n = s.fronts.filter((f) => f.owner === owner).length;
  const f: Front = { id: newId(s), owner, name: tr(`Linie ${n + 1}`, `Line ${n + 1}`), points: points.map((p) => ({ x: p.x, y: p.y })), armies: [], plan: null, attacking: false };
  s.fronts.push(f);
  return f;
}

export function getFront(s: GameState, id: number): Front | undefined {
  return s.fronts.find((f) => f.id === id);
}

export function unassign(s: GameState, a: Army): void {
  if (a.frontId < 0) return;
  const f = getFront(s, a.frontId);
  if (f) f.armies = f.armies.filter((id) => id !== a.id);
  a.frontId = -1;
}

export function assignToFront(s: GameState, f: Front, armies: Army[]): number {
  let n = 0;
  for (const a of armies) {
    if (a.owner !== f.owner || a.garrisonOf >= 0) continue;
    unassign(s, a);
    a.frontId = f.id;
    a.followId = -1;
    a.joinId = -1;
    a.waypoints = [];
    f.armies.push(a.id);
    n++;
  }
  f.attacking = false;
  return n;
}

export function deleteFront(s: GameState, f: Front): void {
  for (const a of frontArmies(s, f)) a.frontId = -1;
  s.fronts = s.fronts.filter((x) => x !== f);
}

export function setPlan(f: Front, pts: Pt[] | null): void {
  f.plan = pts && pts.length >= 2 ? pts.map((p) => ({ x: p.x, y: p.y })) : null;
  f.attacking = false;
}

/** Legers op de pijl zetten: elk een eigen baan naast elkaar. */
export function executePlan(s: GameState, f: Front): boolean {
  if (!f.plan || f.plan.length < 2) return false;
  const list = sortedArmies(s, f);
  if (!list.length) return false;
  const plan = f.plan;
  const n = list.length;
  const spacing = 4;
  list.forEach((a, k) => {
    const off = (k - (n - 1) / 2) * spacing;
    const lane = offsetPath(plan, off);
    a.stance = 'attack';
    a.followId = -1;
    a.joinId = -1;
    const first = lane.shift()!;
    // Eerst naar het beginpunt van de eigen baan, dan de pijl af.
    orderMove(s, a, Math.round(first.x), Math.round(first.y));
    a.waypoints = lane.map((p) => ({ x: Math.round(p.x), y: Math.round(p.y) }));
  });
  f.attacking = true;
  log(s, f.owner, tr(`${f.name}: offensief begint (${n} leger${n > 1 ? 's' : ''}).`, `${f.name}: offensive begins (${n} arm${n > 1 ? 'ies' : 'y'}).`));
  return true;
}

/** Polylijn evenwijdig verschoven (loodrecht op elk segment). */
export function offsetPath(pts: Pt[], off: number): Pt[] {
  if (!off) return pts.map((p) => ({ ...p }));
  const out: Pt[] = [];
  for (let k = 0; k < pts.length; k++) {
    const a = pts[Math.max(0, k - 1)];
    const b = pts[Math.min(pts.length - 1, k + 1)];
    const dx = b.x - a.x;
    const dy = b.y - a.y;
    const l = Math.hypot(dx, dy) || 1;
    out.push({ x: pts[k].x - (dy / l) * off, y: pts[k].y + (dx / l) * off });
  }
  return out;
}

function sortedArmies(s: GameState, f: Front): Army[] {
  const list = frontArmies(s, f);
  const ref = f.plan && f.attacking ? f.plan : f.points;
  list.sort((a, b) => along(ref, armyPos(a)) - along(ref, armyPos(b)) || a.id - b.id);
  return list;
}

/** Twee keer per seconde. */
export function tickFronts(s: GameState): void {
  for (const f of s.fronts) {
    f.armies = f.armies.filter((id) => {
      const a = s.armies.get(id);
      return !!a && a.frontId === f.id && armySize(a) >= 0.5;
    });
    const list = sortedArmies(s, f);
    if (!list.length) {
      f.attacking = false;
      continue;
    }
    if (f.attacking) {
      const done = list.every((a) => !a.waypoints.length && a.pathIdx >= a.path.length && !a.inCombat);
      if (done && f.plan) {
        // De linie schuift op naar het einde van de pijl.
        const st = f.plan[0];
        const en = f.plan[f.plan.length - 1];
        const dx = en.x - st.x;
        const dy = en.y - st.y;
        f.points = f.points.map((p) => ({ x: p.x + dx, y: p.y + dy }));
        f.plan = null;
        f.attacking = false;
        log(s, f.owner, tr(`${f.name}: offensief voltooid, de linie is opgeschoven.`, `${f.name}: offensive complete, the line has moved forward.`));
      }
      continue;
    }
    const slots = lineSlots(f.points, list.length);
    list.forEach((a, k) => {
      if (a.inCombat || a.routTicks > 0 || a.followId >= 0) return;
      const sl = slots[k];
      const tx = Math.round(sl.x);
      const ty = Math.round(sl.y);
      const p = armyPos(a);
      const far = Math.hypot(p.x - (tx + 0.5), p.y - (ty + 0.5)) > 1.5;
      const wrongTarget = !a.target || a.target.x !== tx || a.target.y !== ty;
      if (far && wrongTarget && s.tick >= a.repathAt - 25) {
        a.stance = 'hold';
        orderMove(s, a, tx, ty);
        a.stance = 'hold';
      }
    });
  }
}
