/**
 * Karavanen en konvooien: dingen die over de kaart rijden en onderschept kunnen worden.
 *
 * - Handelsroute: een karavaan rijdt heen en weer tussen een eigen nederzetting
 *   met markt en een dorp of stad (eigen of van een huis waarmee je niet in
 *   oorlog bent). Bij vertrek laadt ze voedsel, bij aankomst levert ze goud op:
 *   meer voor een langere route en voor handel met een ander huis.
 * - Bevoorradingskonvooi: wagens van de dichtstbijzijnde eigen bron naar een
 *   leger buiten bevoorradingsbereik. Bij aankomst is het leger weer volledig
 *   bevoorraad.
 * - Een vijandelijk leger (in oorlog) dat dichtbij komt, plundert ze.
 */
import { tr } from '../i18n';
import { CONVOY, SUPPLY, TICK_RATE, TRADE } from '../config/balance';
import { armyName, armySize, findPath, orderMove } from './armies';
import { settlementFor } from './buildings';
import { addOpinion } from './diplomacy';
import { isActive } from './economy';
import { Army, Convoy, GameState, Settlement, TradeRoute, armyPos, atWar, convoyPos, log, newId } from './state';

type Check = { ok: boolean; reason: string };

/** Aantal afgewerkte markten van deze nederzetting. */
export function marketCount(s: GameState, st: Settlement): number {
  let n = 0;
  for (const b of s.buildings.values()) {
    if (b.type !== 'market' || b.owner !== st.owner || !isActive(b)) continue;
    if (settlementFor(s, b.owner, b.x, b.y) === st) n++;
  }
  return n;
}

export function routesFrom(s: GameState, st: Settlement): TradeRoute[] {
  return s.routes.filter((r) => r.from === st.id && r.owner === st.owner);
}

function reached(s: GameState, path: number[] | null, sx: number, sy: number, tx: number, ty: number): boolean {
  if (!path) return false;
  if (!path.length) return sx === tx && sy === ty;
  const e = path[path.length - 1];
  const ex = e % s.map.w;
  const ey = (e - ex) / s.map.w;
  return Math.abs(ex - tx) <= 1 && Math.abs(ey - ty) <= 1;
}

function tradePath(s: GameState, fid: number, a: { x: number; y: number }, b: { x: number; y: number }): number[] | null {
  const p = findPath(s, fid, a.x, a.y, b.x, b.y, 40000, true);
  if (!reached(s, p, a.x, a.y, b.x, b.y) || p!.length > TRADE.maxPath) return null;
  return p;
}

export function canStartRoute(s: GameState, fid: number, from: Settlement): Check {
  if (from.owner !== fid) return { ok: false, reason: tr('Niet jouw nederzetting', 'Not your settlement') };
  const m = marketCount(s, from);
  if (!m) return { ok: false, reason: tr('Bouw eerst een markt bij deze nederzetting', 'Build a market at this settlement first') };
  if (routesFrom(s, from).length >= m * TRADE.perMarket) return { ok: false, reason: tr('Elke markt heeft één route: bouw nog een markt', 'Each market has one route: build another market') };
  return { ok: true, reason: '' };
}

export function canCreateRoute(s: GameState, fid: number, from: Settlement, to: Settlement): Check {
  const c = canStartRoute(s, fid, from);
  if (!c.ok) return c;
  if (to === from) return { ok: false, reason: tr('Kies een andere nederzetting', 'Pick another settlement') };
  if (!to.owner) return { ok: false, reason: tr('Neutrale gehuchten drijven geen handel', 'Neutral hamlets do not trade') };
  if (to.tier < 1) return { ok: false, reason: tr('Handel kan alleen met een dorp of stad', 'You can only trade with a village or town') };
  if (atWar(s, fid, to.owner)) return { ok: false, reason: tr('Geen handel met een vijand', 'No trade with an enemy') };
  if (s.routes.some((r) => r.owner === fid && ((r.from === from.id && r.to === to.id) || (r.from === to.id && r.to === from.id))))
    return { ok: false, reason: tr('Die route bestaat al', 'That route already exists') };
  if (!tradePath(s, fid, from, to)) return { ok: false, reason: tr(`Geen weg (te ver: max. ${TRADE.maxPath} tegels, of door vijandelijk land)`, `No way through (too far: max. ${TRADE.maxPath} tiles, or through enemy land)`) };
  return { ok: true, reason: '' };
}

export function createRoute(s: GameState, fid: number, from: Settlement, to: Settlement): TradeRoute | null {
  if (!canCreateRoute(s, fid, from, to).ok) return null;
  const r: TradeRoute = {
    id: newId(s),
    owner: fid,
    from: from.id,
    to: to.id,
    path: tradePath(s, fid, from, to) ?? [],
    convoyId: -1,
    nextDepart: s.tick,
    status: 'ok',
    trips: 0,
    lastGold: 0,
    earned: 0,
  };
  s.routes.push(r);
  return r;
}

export function removeRoute(s: GameState, r: TradeRoute): void {
  s.convoys.delete(r.convoyId);
  s.routes = s.routes.filter((x) => x !== r);
}

/** Goud per rit voor een route van deze lengte. */
export function tripGold(s: GameState, r: TradeRoute, len: number): number {
  const to = s.settlements[r.to];
  const foreign = to && to.owner !== r.owner;
  return Math.round((TRADE.goldBase + TRADE.goldPerTile * len) * (foreign ? TRADE.foreignMult : 1));
}

/** Geschatte opbrengst in goud per minuut (voor de interface). */
export function routeGoldPerMin(s: GameState, r: TradeRoute): number {
  const len = Math.max(1, r.path.length);
  const trip = (2 * len) / TRADE.speed + TRADE.loadSec;
  return (tripGold(s, r, len) / trip) * 60;
}

// ---------------------------------------------------------------------------
// Bevoorradingskonvooien

function inSupply(s: GameState, a: Army): boolean {
  const i = s.map.idx(a.x, a.y);
  return s.map.owner[i] === a.owner && s.supplyCost[i] <= SUPPLY.range;
}

export function convoyCost(a: Army): { food: number; gold: number } {
  return { food: Math.round(CONVOY.foodBase + CONVOY.foodPerSoldier * armySize(a)), gold: CONVOY.gold };
}

export function convoyFor(s: GameState, a: Army): Convoy | undefined {
  for (const c of s.convoys.values()) if (c.kind === 'supply' && c.armyId === a.id) return c;
  return undefined;
}

/** Eigen bevoorradingsbronnen, dichtstbijzijnde eerst. */
function supplySources(s: GameState, fid: number, x: number, y: number): { x: number; y: number }[] {
  const out: { x: number; y: number; d: number }[] = [];
  for (const st of s.settlements) if (st.owner === fid) out.push({ x: st.x, y: st.y, d: (st.x - x) ** 2 + (st.y - y) ** 2 });
  for (const b of s.buildings.values())
    if (b.owner === fid && (b.type === 'castle' || b.type === 'granary') && isActive(b)) out.push({ x: b.x, y: b.y, d: (b.x - x) ** 2 + (b.y - y) ** 2 });
  return out.sort((p, q) => p.d - q.d);
}

export function canSendConvoy(s: GameState, a: Army): Check {
  const f = s.factions[a.owner];
  if (!f || a.garrisonOf >= 0) return { ok: false, reason: '' };
  if (convoyFor(s, a)) return { ok: false, reason: tr('Er is al een konvooi onderweg', 'A convoy is already on its way') };
  if (inSupply(s, a) && a.supply > 0.95) return { ok: false, reason: tr('Dit leger is al bevoorraad', 'This army is already supplied') };
  const c = convoyCost(a);
  if (f.res.food < c.food || f.res.gold < c.gold) return { ok: false, reason: tr('Niet genoeg voedsel of goud', 'Not enough food or gold') };
  return { ok: true, reason: '' };
}

export function sendConvoy(s: GameState, a: Army): boolean {
  if (!canSendConvoy(s, a).ok) return false;
  const f = s.factions[a.owner];
  // Probeer de dichtstbijzijnde bronnen; het pad moet het leger echt bereiken.
  for (const src of supplySources(s, a.owner, a.x, a.y).slice(0, 3)) {
    // Konvooipaden zijn hoogstens CONVOY.maxPath lang: een kleine zoeklimiet volstaat.
    const p = findPath(s, a.owner, src.x, src.y, a.x, a.y, 12000);
    if (!reached(s, p, src.x, src.y, a.x, a.y) || p!.length > CONVOY.maxPath) continue;
    const cost = convoyCost(a);
    f.res.food -= cost.food;
    f.res.gold -= cost.gold;
    const c: Convoy = {
      id: newId(s),
      owner: a.owner,
      kind: 'supply',
      x: src.x,
      y: src.y,
      nx: src.x,
      ny: src.y,
      progress: 0,
      path: p!,
      pathIdx: 0,
      routeId: -1,
      outbound: true,
      armyId: a.id,
      repathAt: s.tick + 3 * TICK_RATE,
      value: Math.round(cost.gold + cost.food / 4),
      visible: false,
    };
    s.convoys.set(c.id, c);
    return true;
  }
  return false;
}

// ---------------------------------------------------------------------------
// Beweging en aankomst (elke tick)

function spawnCaravan(s: GameState, r: TradeRoute, from: Settlement, path: number[]): Convoy {
  const c: Convoy = {
    id: newId(s),
    owner: r.owner,
    kind: 'trade',
    x: from.x,
    y: from.y,
    nx: from.x,
    ny: from.y,
    progress: 0,
    path,
    pathIdx: 0,
    routeId: r.id,
    outbound: true,
    armyId: -1,
    repathAt: 0,
    value: tripGold(s, r, path.length),
    visible: false,
  };
  s.convoys.set(c.id, c);
  r.convoyId = c.id;
  return c;
}

function arrive(s: GameState, c: Convoy): void {
  if (c.kind === 'supply') return;
  const r = s.routes.find((x) => x.id === c.routeId);
  if (!r) {
    s.convoys.delete(c.id);
    return;
  }
  const from = s.settlements[r.from];
  const to = s.settlements[r.to];
  if (c.outbound) {
    // Aankomst bij de handelspartner: goud.
    const gold = tripGold(s, r, r.path.length);
    s.factions[r.owner].res.gold += gold;
    r.lastGold = gold;
    r.earned += gold;
    r.trips++;
    if (to.owner && to.owner !== r.owner) {
      s.factions[to.owner].res.gold += gold * TRADE.partnerShare;
      addOpinion(s, to.owner, r.owner, TRADE.partnerOpinion);
    }
    const back = tradePath(s, r.owner, to, from);
    if (!back) {
      s.convoys.delete(c.id);
      r.convoyId = -1;
      r.nextDepart = s.tick + TRADE.retrySec * TICK_RATE;
      return;
    }
    c.outbound = false;
    c.path = back;
    c.pathIdx = 0;
    c.progress = 0;
    c.value = Math.round(gold * 0.5);
  } else {
    s.convoys.delete(c.id);
    r.convoyId = -1;
    r.nextDepart = s.tick + TRADE.loadSec * TICK_RATE;
  }
}

export function tickConvoys(s: GameState): void {
  const m = s.map;
  for (const c of [...s.convoys.values()]) {
    if (c.kind === 'supply') {
      const a = s.armies.get(c.armyId);
      if (!a || a.owner !== c.owner || a.garrisonOf >= 0) {
        s.convoys.delete(c.id);
        continue;
      }
      const ap = armyPos(a);
      const cp = convoyPos(c);
      if ((ap.x - cp.x) ** 2 + (ap.y - cp.y) ** 2 <= CONVOY.reach * CONVOY.reach) {
        a.supply = 1;
        s.convoys.delete(c.id);
        if (c.owner === s.playerId) log(s, c.owner, tr(`Konvooi heeft ${armyName(s, a)} bevoorraad.`, `Convoy has supplied ${armyName(s, a)}.`), a.x, a.y);
        continue;
      }
      // Het leger beweegt: af en toe het pad bijsturen.
      if (s.tick >= c.repathAt) {
        c.repathAt = s.tick + 3 * TICK_RATE;
        const end = c.path.length ? c.path[c.path.length - 1] : -1;
        if (end !== m.idx(a.x, a.y)) {
          const p = findPath(s, c.owner, c.x, c.y, a.x, a.y, 15000);
          if (p) {
            c.path = p;
            c.pathIdx = 0;
          }
        }
      }
    }
    if (c.pathIdx >= c.path.length) {
      c.nx = c.x;
      c.ny = c.y;
      c.progress = 0;
      if (c.kind === 'trade') arrive(s, c);
      continue;
    }
    const next = c.path[c.pathIdx];
    const nx = next % m.w;
    const ny = (next - nx) / m.w;
    c.nx = nx;
    c.ny = ny;
    let cost = m.moveCost(next);
    if (!isFinite(cost)) {
      c.path = [];
      continue;
    }
    if (nx !== c.x && ny !== c.y) cost *= Math.SQRT2;
    c.progress += (c.kind === 'trade' ? TRADE.speed : CONVOY.speed) / TICK_RATE / cost;
    if (c.progress >= 1) {
      c.x = nx;
      c.y = ny;
      c.progress = 0;
      c.pathIdx++;
    }
  }
}

// ---------------------------------------------------------------------------
// Elke seconde: routes laten vertrekken, plunderingen, auto-konvooien

function raid(s: GameState): void {
  if (!s.convoys.size) return;
  const r2 = CONVOY.raidRange * CONVOY.raidRange;
  for (const c of [...s.convoys.values()]) {
    const cp = convoyPos(c);
    for (const a of s.armies.values()) {
      if (!a.owner || a.owner === c.owner || a.garrisonOf >= 0 || a.routTicks > 0) continue;
      if (!atWar(s, a.owner, c.owner)) continue;
      const ap = armyPos(a);
      if ((ap.x - cp.x) ** 2 + (ap.y - cp.y) ** 2 > r2) continue;
      const loot = Math.round(c.value * TRADE.lootShare);
      s.factions[a.owner].res.gold += loot;
      s.convoys.delete(c.id);
      const what = c.kind === 'trade' ? tr('karavaan', 'caravan') : tr('konvooi', 'convoy');
      log(s, c.owner, tr(`${s.factions[a.owner].name} heeft je ${what} geplunderd!`, `${s.factions[a.owner].name} plundered your ${what}!`), c.x, c.y);
      log(s, a.owner, tr(`${armyName(s, a)} plundert een ${what} van ${s.factions[c.owner].name}: +${loot} goud.`, `${armyName(s, a)} plunders a ${what} of ${s.factions[c.owner].name}: +${loot} gold.`), c.x, c.y);
      if (c.kind === 'trade') {
        const r = s.routes.find((x) => x.id === c.routeId);
        if (r) {
          r.convoyId = -1;
          r.status = 'raided';
          r.nextDepart = s.tick + TRADE.retrySec * TICK_RATE;
        }
      }
      break;
    }
  }
}

function tickRoutes(s: GameState): void {
  for (const r of [...s.routes]) {
    const from = s.settlements[r.from];
    const to = s.settlements[r.to];
    const f = s.factions[r.owner];
    // Route vervalt: nederzetting verloren, markt weg, of oorlog met de partner.
    const broken = !f.alive || from.owner !== r.owner || !marketCount(s, from) || !to.owner || atWar(s, r.owner, to.owner);
    if (broken) {
      if (r.owner === s.playerId) log(s, r.owner, tr(`Handelsroute ${from.name} → ${to.name} opgeheven.`, `Trade route ${from.name} → ${to.name} cancelled.`), from.x, from.y);
      removeRoute(s, r);
      continue;
    }
    if (r.convoyId >= 0 && s.convoys.has(r.convoyId)) continue;
    r.convoyId = -1;
    if (s.tick < r.nextDepart) continue;
    if (f.res.food < TRADE.cargoFood) {
      r.nextDepart = s.tick + 5 * TICK_RATE;
      continue;
    }
    const p = tradePath(s, r.owner, from, to);
    if (!p) {
      r.status = 'blocked';
      r.nextDepart = s.tick + TRADE.retrySec * TICK_RATE;
      continue;
    }
    f.res.food -= TRADE.cargoFood;
    r.path = p;
    r.status = 'ok';
    spawnCaravan(s, r, from, p);
  }
}

function autoConvoys(s: GameState): void {
  for (const a of s.armies.values()) {
    if (!a.owner || a.garrisonOf >= 0 || a.supply >= CONVOY.autoBelow) continue;
    const f = s.factions[a.owner];
    if (!a.autoConvoy && !f.ai) continue;
    if (f.ai && f.res.food < 200) continue;
    if (inSupply(s, a) || armySize(a) < 5) continue;
    if (s.tick < (a.convoyTryAt ?? 0) || !canSendConvoy(s, a).ok) continue;
    if (!sendConvoy(s, a)) a.convoyTryAt = s.tick + 60 * TICK_RATE;
  }
}

/** AI: handelsroutes openen als er voedsel over is. */
function aiTrade(s: GameState): void {
  for (const f of s.factions) {
    if (!f.ai || !f.alive || (s.tick / TICK_RATE + f.id * 7) % 30 !== 0) continue;
    if (f.res.food < 250) continue;
    for (const from of s.settlements) {
      if (from.owner !== f.id || !canStartRoute(s, f.id, from).ok) continue;
      const cands = s.settlements
        .filter((t) => t !== from && t.owner && t.tier >= 1 && !atWar(s, f.id, t.owner))
        .map((t) => ({ t, d: Math.hypot(t.x - from.x, t.y - from.y) }))
        .filter((c) => c.d > 12 && c.d < 70)
        .sort((p, q) => p.d - q.d)
        .slice(0, 3);
      for (const c of cands) if (createRoute(s, f.id, from, c.t)) break;
      break;
    }
  }
}

/** Punt op het pad van een konvooi waar een leger het kan onderscheppen. */
export function interceptPoint(s: GameState, c: Convoy, a: Army): { x: number; y: number } {
  const m = s.map;
  const p = convoyPos(c);
  const ap = armyPos(a);
  const ahead = Math.min(c.path.length - c.pathIdx - 1, Math.round(Math.hypot(ap.x - p.x, ap.y - p.y) * 0.7));
  if (ahead <= 0) return { x: Math.floor(p.x), y: Math.floor(p.y) };
  const i = c.path[c.pathIdx + ahead];
  return { x: i % m.w, y: Math.floor(i / m.w) };
}

/** AI: een stilstaand veldleger in de buurt van een vijandelijke karavaan gaat erop af. */
function aiHunt(s: GameState): void {
  if (!s.convoys.size || (s.tick / TICK_RATE) % 3 !== 0) return;
  const r2 = CONVOY.aiHuntRange * CONVOY.aiHuntRange;
  for (const a of s.armies.values()) {
    if (!a.owner || !s.factions[a.owner].ai || a.garrisonOf >= 0 || a.inCombat || a.pathIdx < a.path.length || armySize(a) < 8) continue;
    const ap = armyPos(a);
    for (const c of s.convoys.values()) {
      if (c.owner === a.owner || !atWar(s, a.owner, c.owner)) continue;
      const cp = convoyPos(c);
      if ((ap.x - cp.x) ** 2 + (ap.y - cp.y) ** 2 > r2) continue;
      const p = interceptPoint(s, c, a);
      orderMove(s, a, p.x, p.y);
      break;
    }
  }
}

export function tickConvoySecond(s: GameState): void {
  raid(s);
  aiHunt(s);
  tickRoutes(s);
  autoConvoys(s);
  aiTrade(s);
}
