/**
 * Spelstijl Strijd: bevoorrading, omsingeling en inzetten.
 * - Eigen land dat via eigen land met een eigen nederzetting of fort verbonden is,
 *   is bevoorraad. Afgesneden land (een zak) brokkelt na enkele seconden af naar
 *   de vijand eromheen, tenzij er een eigen leger staat.
 * - Legers buiten bevoorraad land verliezen bevoorrading (en dus kracht en manschappen).
 * - Legers inzetten mag alleen op bevoorrade eigen grond, niet vlak bij de vijand.
 * Ingraven (stilstaan) geldt in alle stijlen.
 */
import { tr } from '../i18n';
import { COMBAT_X, COMPANY_SIZE, STRIJD, T, TICK_RATE, U, UNIT_COUNT, UNIT_IDS, TERR, UnitId } from '../config/balance';
import { neighbors4 } from '../world/map';
import { Army, Faction, GameState, atWar, avoided, log } from './state';
import { armySize, captureTile, createArmy, orderMove } from './armies';
import { armyZone, simpleBuild, troopCap, troops } from './waves';
import { warsOf } from './diplomacy';

const N4 = new Int32Array(4);

// ---------------------------------------------------------------------------
// Bevoorradingsnet: welk eigen land is verbonden met een nederzetting of fort?
// ---------------------------------------------------------------------------

let sup = new Uint8Array(0);
let supState: GameState | null = null;
let supTick = -1;
let queue = new Int32Array(0);

export function suppliedMap(s: GameState): Uint8Array {
  const m = s.map;
  const sec = Math.floor(s.tick / TICK_RATE);
  if (supState === s && supTick === sec && sup.length === m.size) return sup;
  supState = s;
  supTick = sec;
  if (sup.length !== m.size) {
    sup = new Uint8Array(m.size);
    queue = new Int32Array(m.size);
  } else sup.fill(0);
  let h = 0;
  let t = 0;
  const seed = (x: number, y: number, o: number) => {
    const i = m.idx(x, y);
    if (o && m.owner[i] === o && !sup[i]) {
      sup[i] = 1;
      queue[t++] = i;
    }
  };
  for (const st of s.settlements) if (st.owner) seed(st.x, st.y, st.owner);
  for (const b of s.buildings.values()) if (b.type === 'castle' && b.owner) seed(b.x, b.y, b.owner);
  while (h < t) {
    const c = queue[h++];
    const o = m.owner[c];
    const n = neighbors4(m, c, N4);
    for (let k = 0; k < n; k++) {
      const j = N4[k];
      if (!sup[j] && m.owner[j] === o) {
        sup[j] = 1;
        queue[t++] = j;
      }
    }
  }
  return sup;
}

export function isSupplied(s: GameState, i: number): boolean {
  return suppliedMap(s)[i] === 1;
}

// ---------------------------------------------------------------------------
// Startverdeling: al het bruikbare land gaat naar het dichtstbijzijnde huis.
// ---------------------------------------------------------------------------

export function partitionLand(s: GameState): void {
  const m = s.map;
  const q = new Int32Array(m.size);
  let h = 0;
  let t = 0;
  for (let i = 0; i < m.size; i++) if (m.owner[i]) q[t++] = i;
  while (h < t) {
    const c = q[h++];
    const o = m.owner[c];
    const n = neighbors4(m, c, N4);
    for (let k = 0; k < n; k++) {
      const j = N4[k];
      if (m.owner[j] || !isFinite(m.expandCost(j))) continue;
      m.owner[j] = o;
      m.control[j] = 100;
      s.factions[o].landTiles++;
      q[t++] = j;
    }
  }
  // Neutrale gehuchten op verdeeld land gaan mee.
  for (const st of s.settlements) {
    if (st.owner) continue;
    const o = m.owner[m.idx(st.x, st.y)];
    if (!o) continue;
    st.owner = o;
    for (const a of s.armies.values()) if (a.garrisonKind === 'settlement' && a.garrisonOf === st.id) a.owner = o;
  }
}

// ---------------------------------------------------------------------------
// Omsingeling: zakken brokkelen af
// ---------------------------------------------------------------------------

let pocket = new Uint8Array(0);
let pocketState: GameState | null = null;
/** Aantal afgesneden tegels per huis (voor meldingen en de interface). */
export const pocketTiles: number[] = [];

export function tickEncirclement(s: GameState): void {
  const m = s.map;
  const sm = suppliedMap(s);
  if (pocketState !== s || pocket.length !== m.size) {
    pocket = new Uint8Array(m.size);
    pocketState = s;
  }
  const zone = armyZone(s);
  const prev = pocketTiles.slice();
  pocketTiles.length = 0;
  for (let k = 0; k < s.factions.length; k++) pocketTiles.push(0);
  const flips: [number, number][] = [];
  for (let i = 0; i < m.size; i++) {
    const o = m.owner[i];
    if (!o || sm[i]) {
      pocket[i] = 0;
      continue;
    }
    pocketTiles[o]++;
    if (pocket[i] < 255) pocket[i]++;
    if (pocket[i] < STRIJD.pocketSec || zone[i] === o) continue;
    // Naar een vijand die ernaast ligt (van buiten naar binnen).
    const n = neighbors4(m, i, N4);
    for (let k = 0; k < n; k++) {
      const p = m.owner[N4[k]];
      if (p && p !== o && atWar(s, o, p)) {
        flips.push([i, p]);
        break;
      }
    }
  }
  for (const [i, p] of flips) captureTile(s, i, p, false);
  const pid = s.playerId;
  if (pid && (pocketTiles[pid] ?? 0) > 5 && (prev[pid] ?? 0) <= 5) {
    log(s, pid, tr(`Omsingeld! ${pocketTiles[pid]} tegels van je land zijn afgesneden en brokkelen af.`, `Encircled! ${pocketTiles[pid]} of your tiles are cut off and crumbling.`));
  }
}

/** Afgesneden: eigen land zonder verbinding, of diep in vijandelijk land. */
export function encircled(s: GameState, a: Army): boolean {
  if (a.garrisonOf >= 0) return false;
  const i = s.map.idx(a.x, a.y);
  return s.map.owner[i] === a.owner && !isSupplied(s, i);
}

// ---------------------------------------------------------------------------
// Ingraven (alle stijlen)
// ---------------------------------------------------------------------------

export function tickDig(s: GameState): void {
  const sm = s.style === 'strijd' ? suppliedMap(s) : null;
  for (const a of s.armies.values()) {
    if (a.garrisonOf >= 0) continue;
    const moving = a.pathIdx < a.path.length;
    if (moving || a.routTicks > 0) a.dig = 0;
    else if (!a.inCombat) a.dig = Math.min(1, (a.dig ?? 0) + 1 / COMBAT_X.digSeconds);
    // Strijd: afgesneden legers verliezen moraal.
    if (sm && a.owner) {
      const i = s.map.idx(a.x, a.y);
      if (s.map.owner[i] === a.owner && !sm[i]) a.morale = Math.max(0.05, a.morale - COMBAT_X.encircledMoraleDrain);
    }
  }
}

// ---------------------------------------------------------------------------
// Inzetten
// ---------------------------------------------------------------------------

export type Preset = 'infanterie' | 'schutters' | 'ruiters' | 'gemengd';
export const PRESETS: Preset[] = ['infanterie', 'schutters', 'ruiters', 'gemengd'];

export function canDeploy(s: GameState, fid: number, x: number, y: number, amount: number): { ok: boolean; reason: string } {
  const m = s.map;
  if (!m.inBounds(x, y)) return { ok: false, reason: tr('Buiten de kaart', 'Off the map') };
  const i = m.idx(x, y);
  if (m.owner[i] !== fid) return { ok: false, reason: tr('Alleen op eigen land', 'Only on own land') };
  const t = m.terrain[i];
  if (t === T.Water || t === T.Mountain) return { ok: false, reason: tr('Hier kan geen leger staan', 'No army can stand here') };
  if (!isSupplied(s, i)) return { ok: false, reason: tr('Afgesneden land: geen bevoorrading, hier kun je niet inzetten', 'Cut-off land: no supply, you cannot deploy here') };
  const d2 = STRIJD.deployEnemyDist ** 2;
  for (const a of s.armies.values()) {
    if (a.owner === fid || a.garrisonOf >= 0 || !a.owner || !atWar(s, fid, a.owner)) continue;
    if ((a.x - x) ** 2 + (a.y - y) ** 2 <= d2) return { ok: false, reason: tr('Te dicht bij een vijandelijk leger', 'Too close to an enemy army') };
  }
  if (amount < STRIJD.deployMin) return { ok: false, reason: tr('Te weinig troepen', 'Not enough troops') };
  if (troops(s.factions[fid]) < amount) return { ok: false, reason: tr('Te weinig troepen', 'Not enough troops') };
  return { ok: true, reason: '' };
}

/** Samenstelling voor `amount` troepen volgens een voorkeur. */
export function presetComp(preset: Preset, amount: number): number[] {
  const comp = new Array(UNIT_COUNT).fill(0);
  const mix = STRIJD.presets[preset];
  for (const [u, share] of Object.entries(mix)) comp[U[u as keyof typeof U]] = Math.floor((amount * share) / (TERR.unitTroops[u] ?? 1));
  return comp;
}

export function deployArmy(s: GameState, fid: number, x: number, y: number, preset: Preset, amount: number): Army | null {
  amount = Math.floor(amount);
  if (!canDeploy(s, fid, x, y, amount).ok) return null;
  const comp = presetComp(preset, amount);
  let cost = 0;
  for (let u = 0; u < UNIT_COUNT; u++) cost += comp[u] * (TERR.unitTroops[UNIT_IDS[u]] ?? 1);
  if (cost <= 0) return null;
  const f = s.factions[fid];
  f.troops = troops(f) - cost;
  const a = createArmy(s, fid, x, y, comp);
  a.stance = 'hold';
  return a;
}

// ---------------------------------------------------------------------------
// AI
// ---------------------------------------------------------------------------

/** Een bevoorrade eigen tegel in de buurt van (x, y), een paar tegels achter het front. */
function deploySpot(s: GameState, fid: number, x: number, y: number, amount: number): [number, number] | null {
  const f = s.factions[fid];
  const cap = s.settlements[f.capitalId];
  // Een stukje terug richting hoofdstad.
  let bx = x;
  let by = y;
  if (cap) {
    const d = Math.hypot(cap.x - x, cap.y - y) || 1;
    bx = Math.round(x + ((cap.x - x) / d) * 6);
    by = Math.round(y + ((cap.y - y) / d) * 6);
  }
  for (let r = 0; r <= 8; r++)
    for (let k = 0; k < 8; k++) {
      const xx = bx + Math.round(Math.cos(k * 0.785) * r);
      const yy = by + Math.round(Math.sin(k * 0.785) * r);
      if (canDeploy(s, fid, xx, yy, amount).ok) return [xx, yy];
    }
  return null;
}

/** Bij de start: een of twee legers naar de dichtstbijzijnde grenzen. */
export function aiDeployStart(s: GameState, f: Faction): void {
  const cap = s.settlements[f.capitalId];
  if (!cap) return;
  const amt = Math.floor(troops(f) * 0.35);
  for (const ang of [s.rng.next() * 6.28, s.rng.next() * 6.28]) {
    const x = Math.round(cap.x + Math.cos(ang) * 10);
    const y = Math.round(cap.y + Math.sin(ang) * 10);
    const p = deploySpot(s, f.id, x, y, amt);
    if (p) deployArmy(s, f.id, p[0], p[1], s.rng.chance(0.5) ? 'gemengd' : 'infanterie', amt);
  }
}

/** Grenstegel naar een vijand (dichtst bij onze hoofdstad), en die vijand. */
function frontTile(s: GameState, f: Faction, wars: number[]): { i: number; foe: number } | null {
  const m = s.map;
  const cap = s.settlements[f.capitalId];
  if (!cap) return null;
  let best = -1;
  let foe = 0;
  let bd = Infinity;
  // Steekproef: genoeg om een goede grens te vinden zonder de hele kaart te doorlopen.
  for (let k = 0; k < 1500; k++) {
    const i = s.rng.int(0, m.size - 1);
    if (m.owner[i] !== f.id) continue;
    const n = neighbors4(m, i, N4);
    for (let q = 0; q < n; q++) {
      const p = m.owner[N4[q]];
      if (!p || p === f.id || !wars.includes(p)) continue;
      // Voorkeur: zwakke buur, dichtbij.
      const x = i % m.w;
      const y = (i - x) / m.w;
      const d = Math.hypot(x - cap.x, y - cap.y) * (0.5 + troops(s.factions[p]) / Math.max(1, troops(f) + troops(s.factions[p])));
      if (d < bd) {
        bd = d;
        best = i;
        foe = p;
      }
    }
  }
  return best >= 0 ? { i: best, foe } : null;
}

export function aiCombat(s: GameState, f: Faction): void {
  const m = s.map;
  const t = troops(f);
  const cap = f.troopCap ?? troopCap(s, f);
  const wars = warsOf(s, f.id);
  const mine = [...s.armies.values()].filter((a) => a.owner === f.id && a.garrisonOf < 0);
  const maxArmies = Math.min(8, 2 + Math.floor(f.landTiles / 2500));
  const front = wars.length ? frontTile(s, f, wars) : null;

  // 1. Inzetten aan het front.
  if (front && t > cap * 0.25 && mine.length < maxArmies) {
    const amt = Math.floor(t * (0.35 + 0.15 * (f.ai?.aggression ?? 0.5)));
    const p = deploySpot(s, f.id, front.i % m.w, Math.floor(front.i / m.w), amt);
    const pick = PRESETS[s.rng.int(0, PRESETS.length - 1)];
    if (p) {
      const a = deployArmy(s, f.id, p[0], p[1], pick === 'ruiters' && s.rng.chance(0.5) ? 'gemengd' : pick, amt);
      if (a) mine.push(a);
    }
  }
  // 2. Fort aan het front.
  if (front && t > 1200 && s.rng.chance(0.08)) {
    const x = front.i % m.w;
    const y = Math.floor(front.i / m.w);
    for (let k = 0; k < 12; k++) if (simpleBuild(s, f.id, 'fort', x + s.rng.int(-5, 5), y + s.rng.int(-5, 5))) break;
  }
  // 3. Legers aansturen.
  const sm = suppliedMap(s);
  for (const a of mine) {
    if (a.inCombat || a.routTicks > 0) continue;
    const i = m.idx(a.x, a.y);
    const n = armySize(a);
    // Weinig bevoorrading: terug naar bevoorrade grond.
    if (a.supply < 0.35 && !(m.owner[i] === f.id && sm[i])) {
      const home = nearestSupplied(s, f.id, a.x, a.y);
      if (home) {
        a.stance = 'hold';
        orderMove(s, a, home[0], home[1]);
      }
      continue;
    }
    if (a.pathIdx < a.path.length && s.rng.chance(0.7)) continue;
    if (!wars.length) continue;
    // Doel: zwakker vijandelijk leger dichtbij, anders een vijandelijke nederzetting die we kunnen bereiken.
    let tx = -1;
    let ty = -1;
    let follow = -1;
    let bd = 22 * 22;
    for (const e of s.armies.values()) {
      if (e.garrisonOf >= 0 || !wars.includes(e.owner)) continue;
      const d = (e.x - a.x) ** 2 + (e.y - a.y) ** 2;
      if (d < bd && armySize(e) < n * 1.1 && !avoided(s, a, e.x, e.y)) {
        bd = d;
        tx = e.x;
        ty = e.y;
        follow = e.id;
      }
    }
    if (tx < 0) {
      bd = Infinity;
      for (const st of s.settlements) {
        if (!wars.includes(st.owner) || avoided(s, a, st.x, st.y)) continue;
        const d = (st.x - a.x) ** 2 + (st.y - a.y) ** 2;
        if (d < bd) {
          bd = d;
          tx = st.x;
          ty = st.y;
        }
      }
      // Te ver weg: eerst de grens oprukken.
      if (bd > 45 * 45 && front && !avoided(s, a, front.i % m.w, Math.floor(front.i / m.w))) {
        tx = front.i % m.w;
        ty = Math.floor(front.i / m.w);
      }
    }
    if (tx < 0) continue;
    a.stance = 'attack';
    orderMove(s, a, tx, ty);
    a.followId = follow;
  }
}

function nearestSupplied(s: GameState, fid: number, x: number, y: number): [number, number] | null {
  const m = s.map;
  const sm = suppliedMap(s);
  for (let r = 1; r < 40; r += 2)
    for (let k = 0; k < 16; k++) {
      const xx = Math.round(x + Math.cos(k * 0.39) * r);
      const yy = Math.round(y + Math.sin(k * 0.39) * r);
      if (!m.inBounds(xx, yy)) continue;
      const i = m.idx(xx, yy);
      if (m.owner[i] === fid && sm[i]) return [xx, yy];
    }
  const cap = s.settlements[s.factions[fid].capitalId];
  return cap ? [cap.x, cap.y] : null;
}

// ---------------------------------------------------------------------------
// Legers samenstellen (sjablonen) en met één klik plaatsen
// ---------------------------------------------------------------------------

/** Een zelfgemaakte legersamenstelling: aantal man per soort (index = UNIT_IDS). */
export type ArmyTemplate = { name: string; comp: number[] };

/** Stapgrootte per soort in de samensteller (één compagnie). */
export function templateStep(unit: UnitId): number {
  return COMPANY_SIZE[unit];
}

export function templateMen(comp: number[]): number {
  return comp.reduce((a, b) => a + b, 0);
}

/** Troepen die het leger kost. */
export function templateCost(comp: number[]): number {
  let c = 0;
  for (let u = 0; u < UNIT_COUNT; u++) c += comp[u] * (TERR.unitTroops[UNIT_IDS[u]] ?? 1);
  return Math.round(c);
}

export function defaultTemplates(): ArmyTemplate[] {
  const mk = (name: string, parts: Partial<Record<UnitId, number>>): ArmyTemplate => {
    const comp = new Array(UNIT_COUNT).fill(0);
    for (const [k, v] of Object.entries(parts)) comp[U[k as UnitId]] = v!;
    return { name, comp };
  };
  return [
    mk(tr('Infanterie', 'Infantry'), { spear: 60, sword: 30, archer: 20 }),
    mk(tr('Schutters', 'Shooters'), { spear: 30, archer: 50, crossbow: 20 }),
    mk(tr('Ruiters', 'Riders'), { knight: 30, spear: 20 }),
  ];
}

export function canPlaceArmy(s: GameState, fid: number, x: number, y: number, comp: number[]): { ok: boolean; reason: string } {
  const m = s.map;
  if (templateMen(comp) <= 0) return { ok: false, reason: tr('Dit leger is leeg', 'This army is empty') };
  if (!m.inBounds(x, y)) return { ok: false, reason: tr('Buiten de kaart', 'Off the map') };
  const i = m.idx(x, y);
  if (m.owner[i] !== fid) return { ok: false, reason: tr('Alleen op eigen land', 'Only on own land') };
  const t = m.terrain[i];
  if (t === T.Water || t === T.Mountain) return { ok: false, reason: tr('Hier kan geen leger staan', 'No army can stand here') };
  if (s.style === 'strijd' && !isSupplied(s, i)) return { ok: false, reason: tr('Afgesneden land: hier kun je niet plaatsen', 'Cut-off land: you cannot place here') };
  if (troops(s.factions[fid]) < templateCost(comp)) return { ok: false, reason: tr(`Te weinig troepen (nodig: ${templateCost(comp)})`, `Not enough troops (needed: ${templateCost(comp)})`) };
  return { ok: true, reason: '' };
}

/** Zet een heel leger met deze samenstelling neer op (x, y). */
export function placeArmy(s: GameState, fid: number, x: number, y: number, comp: number[], name = ''): Army | null {
  if (!canPlaceArmy(s, fid, x, y, comp).ok) return null;
  const f = s.factions[fid];
  f.troops = troops(f) - templateCost(comp);
  const a = createArmy(s, fid, x, y, comp.slice());
  a.stance = 'hold';
  if (name) {
    let n = 1;
    for (const b of s.armies.values()) if (b !== a && b.owner === fid && b.name.startsWith(name + ' ')) n++;
    a.name = `${name} ${n}`;
  }
  return a;
}
