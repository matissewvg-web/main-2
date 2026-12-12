/**
 * Koppeling tussen de kaart en het slagveld: een veldslag maken uit legers op
 * de kaart (terrein uit de echte tegels) en de uitslag terugschrijven.
 */
import { BATTLE, DIPLOMACY, T, TICK_RATE, UNITS, UNIT_COUNT, UNIT_IDS } from '../config/balance';
import { Rng } from '../core/rng';
import { tr } from '../i18n';
import { rout } from '../sim/armies';
import { addWarScore } from '../sim/diplomacy';
import { Army, GameState, PendingBattle, armyPos, log } from '../sim/state';
import { F } from '../world/map';
import { battleThink, chooseTemplate, deploy } from './ai';
import { Battle, BattleStats, Block, C, Field, battleTick, makeBlock, makeField } from './core';

function hash(x: number, y: number, s: number): number {
  let h = (x * 374761393 + y * 668265263 + s * 2147483647) | 0;
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
}

/** Bouwt het slagveld uit de kaarttegels rond (cx, cy), gedraaid langs `axis`. */
export function fieldFromMap(s: GameState, cx: number, cy: number, axis: number): Field {
  const W = BATTLE.w;
  const H = BATTLE.h;
  const cpt = BATTLE.cellsPerTile;
  const f = makeField(W, H);
  const m = s.map;
  const ca = Math.cos(axis);
  const sa = Math.sin(axis);
  const seed = (Math.floor(cx) * 31 + Math.floor(cy) * 17) | 0;
  for (let j = 0; j < H; j++)
    for (let i = 0; i < W; i++) {
      // Natuurlijke randen: een beetje ruis op de positie.
      const jx = (hash(i >> 1, j >> 1, seed) - 0.5) * 0.5;
      const jy = (hash(j >> 1, i >> 1, seed + 1) - 0.5) * 0.5;
      const u = (i + 0.5 - W / 2) / cpt + jx;
      const v = (j + 0.5 - H / 2) / cpt + jy;
      const wx = cx + u * ca - v * sa;
      const wy = cy + u * sa + v * ca;
      const tx = Math.floor(wx);
      const ty = Math.floor(wy);
      let c: number = C.Open;
      if (!m.inBounds(tx, ty)) c = C.Water;
      else {
        const k = m.idx(tx, ty);
        const t = m.terrain[k];
        const fl = m.flags[k];
        if (t === T.Forest) c = hash(i, j, seed + 7) < 0.1 ? C.Open : C.Forest;
        else if (t === T.Hills) c = C.Hill;
        else if (t === T.Mountain) c = fl & F.Pass ? C.Hill : C.Rock;
        else if (t === T.Swamp) c = hash(i, j, seed + 3) < 0.25 ? C.Open : C.Swamp;
        else if (t === T.Water) c = C.Water;
        else if (t === T.River) c = fl & F.Bridge ? C.Road : fl & F.Ford ? C.Ford : C.Water;
        else if (fl & F.Road) c = C.Road;
        else c = C.Open;
      }
      f.cells[j * W + i] = c;
    }
  // Wat kleine obstakels op open land: bosjes en heuveltjes.
  const rng = new Rng(seed ^ 0x5bd1e995);
  const feats = 5 + rng.int(0, 5);
  for (let k = 0; k < feats; k++) {
    const x0 = rng.range(W * 0.2, W * 0.8);
    const y0 = rng.range(4, H - 4);
    const kind = rng.next() < 0.6 ? C.Forest : C.Hill;
    const r = rng.range(1.5, kind === C.Hill ? 4.5 : 3.2);
    for (let y = Math.floor(y0 - r); y <= y0 + r; y++)
      for (let x = Math.floor(x0 - r); x <= x0 + r; x++) {
        if (x < 0 || y < 0 || x >= W || y >= H) continue;
        const d = Math.hypot(x + 0.5 - x0, y + 0.5 - y0) / r;
        if (d > 1 - hash(x, y, seed + 11) * 0.35) continue;
        const i = y * W + x;
        if (f.cells[i] === C.Open) f.cells[i] = kind;
      }
  }
  return f;
}

function blocksFor(s: GameState, bt: Battle, armies: Army[], side: 0 | 1, id: { n: number }): void {
  for (const a of armies) {
    const fac = s.factions[a.owner];
    for (let u = 0; u < UNIT_COUNT; u++) {
      const n = a.comp[u];
      if (n < 0.5) continue;
      const cls = UNITS[UNIT_IDS[u]].cls;
      const size = BATTLE.blockSize[cls];
      const k = Math.max(1, Math.round(n / size));
      for (let q = 0; q < k; q++) {
        bt.blocks.push(makeBlock(id.n++, side, a.owner, a.id, u, n / k, fac?.culture ?? -1, fac?.variants[u] ?? 0, fac?.weaponLvl ?? 0, fac?.armorLvl ?? 0, Math.max(0.35, a.morale)));
      }
    }
  }
}

export function placeName(s: GameState, x: number, y: number): string {
  let best = '';
  let bd = Infinity;
  for (const st of s.settlements) {
    const d = (st.x - x) ** 2 + (st.y - y) ** 2;
    if (d < bd) {
      bd = d;
      best = st.name;
    }
  }
  return best;
}

export function pendingArmies(s: GameState, p: PendingBattle): { own: Army[]; enemy: Army[] } {
  const get = (ids: number[]) => ids.map((id) => s.armies.get(id)).filter((a): a is Army => !!a);
  return { own: get(p.own), enemy: get(p.enemy) };
}

/** Maakt een veldslag. Kant 0 = speler, kant 1 = vijand. */
export function createBattle(s: GameState, p: PendingBattle, playerLeads: boolean): Battle {
  const { own, enemy } = pendingArmies(s, p);
  const cen = (list: Army[]) => {
    let x = 0;
    let y = 0;
    for (const a of list) {
      const q = armyPos(a);
      x += q.x;
      y += q.y;
    }
    return { x: x / Math.max(1, list.length), y: y / Math.max(1, list.length) };
  };
  const ca = cen(own);
  const cb = cen(enemy);
  const axis = Math.atan2(cb.y - ca.y, cb.x - ca.x) || 0;
  const mx = (ca.x + cb.x) / 2 + 0.5;
  const my = (ca.y + cb.y) / 2 + 0.5;
  const fa = s.factions[own[0]?.owner ?? s.playerId];
  const fb = s.factions[p.enemyOwner];
  const bt: Battle = {
    field: fieldFromMap(s, mx, my, axis),
    blocks: [],
    tick: 0,
    phase: 'deploy',
    winner: -1,
    retreated: -1,
    sides: [
      { owner: fa.id, name: fa.name, color: fa.color, culture: fa.culture, scouts: false, ai: !playerLeads, startMen: 0, template: 'line' },
      { owner: fb.id, name: fb.name, color: fb.color, culture: fb.culture, scouts: false, ai: true, startMen: 0, template: 'line' },
    ],
    rng: new Rng((s.tick * 7919) ^ s.seed),
    shots: [],
    mapX: mx,
    mapY: my,
    place: placeName(s, mx, my),
    axis,
  };
  const id = { n: 1 };
  blocksFor(s, bt, own, 0, id);
  blocksFor(s, bt, enemy, 1, id);
  for (const side of [0, 1] as const) {
    const mine = bt.blocks.filter((b) => b.side === side);
    bt.sides[side].scouts = mine.some((b) => b.unit === 5);
    bt.sides[side].startMen = mine.reduce((n, b) => n + b.men, 0);
    deploy(bt, side, chooseTemplate(bt, side));
    if (side === 0 && playerLeads) for (const b of mine) b.stance = 'hold';
  }
  return bt;
}

export function startFight(bt: Battle): void {
  bt.phase = 'fight';
}

/** Draait de slag tot het einde zonder tekenen. */
export function runToEnd(bt: Battle, maxTicks = BATTLE.maxSec * 10 + 10): void {
  if (bt.phase === 'deploy') bt.phase = 'fight';
  let t = 0;
  while (bt.phase === 'fight' && t++ < maxTicks) {
    battleThink(bt);
    battleTick(bt);
  }
}

export interface BattleSummary {
  place: string;
  winner: number;
  retreated: number;
  start: [number, number];
  lost: [number, number];
  /** Verliezen per eenheidstype per kant. */
  lostBy: [number[], number[]];
  pursuit: number;
  names: [string, string];
  /** Nabespreking: verliezen per oorzaak, gebeurtenissen, verloop. */
  stats?: BattleStats;
  ticks?: number;
  colors?: [[number, number, number], [number, number, number]];
}

export function summarize(bt: Battle, pursuit = 0): BattleSummary {
  const lostBy: [number[], number[]] = [new Array(UNIT_COUNT).fill(0), new Array(UNIT_COUNT).fill(0)];
  for (const b of bt.blocks) lostBy[b.side][b.unit] += b.startMen - (b.state === 'dead' ? 0 : b.men);
  const sum = (a: number[]) => a.reduce((x, y) => x + y, 0);
  return {
    place: bt.place,
    winner: bt.winner,
    retreated: bt.retreated,
    start: [bt.sides[0].startMen, bt.sides[1].startMen],
    lost: [sum(lostBy[0]), sum(lostBy[1])],
    lostBy,
    pursuit,
    names: [bt.sides[0].name, bt.sides[1].name],
    stats: bt.stats,
    ticks: bt.tick,
    colors: [bt.sides[0].color, bt.sides[1].color],
  };
}

/** Schrijft de uitslag terug naar de legers op de kaart. */
export function applyResult(s: GameState, bt: Battle): BattleSummary {
  // Achtervolging: ruiters van de winnaar doden vluchters.
  let pursuit = 0;
  if (bt.winner === 0 || bt.winner === 1) {
    const w = bt.winner;
    const cav = bt.blocks.filter((b) => b.side === w && b.state === 'ok' && b.cls === 'cavalry').reduce((n, b) => n + b.men, 0);
    const losers = bt.blocks.filter((b) => b.side !== w && (b.state === 'rout' || b.state === 'fled'));
    const lm = losers.reduce((n, b) => n + b.men, 0);
    if (lm > 0 && cav > 0) {
      pursuit = Math.min(cav * BATTLE.pursuitPerCav, lm * BATTLE.pursuitMax) * (bt.retreated === 1 - w ? 0.5 : 1);
      for (const b of losers) b.men -= pursuit * (b.men / lm);
    }
  }
  const sum = summarize(bt, pursuit);
  // Per leger de overlevenden optellen.
  const comps = new Map<number, number[]>();
  const morale = new Map<number, [number, number]>();
  for (const b of bt.blocks) {
    let c = comps.get(b.armyId);
    if (!c) comps.set(b.armyId, (c = new Array(UNIT_COUNT).fill(0)));
    if (b.state !== 'dead') c[b.unit] += Math.max(0, b.men);
    const m = morale.get(b.armyId) ?? [0, 0];
    if (b.state !== 'dead') {
      m[0] += b.morale * b.men;
      m[1] += b.men;
    }
    morale.set(b.armyId, m);
  }
  const until = s.tick + BATTLE.cooldownSec * TICK_RATE;
  const owners = [bt.sides[0].owner, bt.sides[1].owner];
  for (const [id, c] of comps) {
    const a = s.armies.get(id);
    if (!a) continue;
    const before = a.comp.reduce((x, y) => x + y, 0);
    for (let u = 0; u < UNIT_COUNT; u++) a.comp[u] = c[u];
    const after = a.comp.reduce((x, y) => x + y, 0);
    const side = a.owner === owners[0] ? 0 : 1;
    addWarScore(s, owners[1 - side], a.owner, (before - after) * DIPLOMACY.scorePerSoldier);
    const m = morale.get(id)!;
    a.morale = Math.max(0.3, Math.min(1, m[1] ? m[0] / m[1] : 0.3));
    s.battleCd.set(id, until);
    if ((bt.winner === 0 || bt.winner === 1) && side !== bt.winner && after > 0) rout(s, a);
  }
  const p = s.playerId;
  const verb =
    bt.winner === 2
      ? tr('onbeslist', 'undecided')
      : (bt.winner === 0) === (owners[0] === p)
        ? tr('gewonnen', 'won')
        : tr('verloren', 'lost');
  if (owners.includes(p)) {
    const me = owners[0] === p ? 0 : 1;
    log(s, p, tr(`Veldslag bij ${bt.place} ${verb}. Jij verloor ${Math.round(sum.lost[me])}, de vijand ${Math.round(sum.lost[1 - me])}.`, `Battle of ${bt.place} ${verb}. You lost ${Math.round(sum.lost[me])}, the enemy ${Math.round(sum.lost[1 - me])}.`), Math.floor(bt.mapX), Math.floor(bt.mapY));
  }
  return sum;
}

/** Automatisch uitvechten: dezelfde slag, beide kanten door de AI. */
export function autoResolve(s: GameState, p: PendingBattle): BattleSummary {
  const bt = createBattle(s, p, false);
  runToEnd(bt);
  return applyResult(s, bt);
}

export type { Block };
