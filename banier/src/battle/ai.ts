/**
 * Slag-AI: opstellen in linies en per blok een doel kiezen, volgens zijn
 * positie in de slagorde:
 *
 * - voorste linie: rukt als één muur op (houdt de pas van de traagste) en
 *   valt aan wat voor haar komt; schildmuur tegen ruiters en pijlen;
 * - tweede linie: volgt een blok van de voorste linie, lost het af als het
 *   moe of gehavend is, en vult gaten;
 * - reserve: wacht tot er een gat valt of iemand in de flank wordt aangevallen;
 * - flank (ruiters): wacht tot de linies vechten en trekt dan om;
 * - schutters: houden afstand en schieten.
 *
 * Wordt gebruikt voor de vijand, voor automatisch uitvechten (beide kanten) en
 * voor eigen blokken op 'vrij'.
 */
import { BATTLE } from '../config/balance';
import { Battle, Block, C, LineRole, alive, blockById, canFormation, cellAt, facingOf, isRanged, nearestPassable, normAngle, orderAttack, orderMove, orderRetreat, orderWithdraw, passableCell, rangeOf, setFormation, sideMen, sideMorale } from './core';

export type Template = 'line' | 'defend' | 'hook' | 'wedge';
export const TEMPLATES: Template[] = ['line', 'defend', 'hook', 'wedge'];

function place(bt: Battle, b: Block, x: number, y: number): void {
  const f = bt.field;
  const zone = f.w * BATTLE.deployFrac;
  x = b.side === 0 ? Math.max(1.5, Math.min(zone - 1, x)) : Math.min(f.w - 1.5, Math.max(f.w - zone + 1, x));
  y = Math.max(1.5, Math.min(f.h - 1.5, y));
  let i = Math.floor(y) * f.w + Math.floor(x);
  if (!passableCell(f.cells[i])) i = nearestPassable(f, i);
  b.x = (i % f.w) + 0.5 + (x % 1) - 0.5;
  b.y = Math.floor(i / f.w) + 0.5;
  b.homeY = b.y;
  b.face = b.side === 0 ? 0 : Math.PI;
  b.order = { kind: 'none' };
  b.path = [];
  b.withdraw = false;
  b.reform = 0;
}

/** Hoe graag een voetvolkblok vooraan staat (lager = eerder vooraan). */
function frontRank(b: Block): number {
  if (b.unit === 1) return 0; // speren
  if (b.eff.shield) return 1;
  if (b.unit === 2) return 2; // zwaarden
  if (b.unit === 0) return 3;
  return 4; // heerban
}

/** Zet de blokken van een kant op volgens een sjabloon, in linies. */
export function deploy(bt: Battle, side: 0 | 1, tpl: Template): void {
  const f = bt.field;
  const mine = bt.blocks.filter((b) => b.side === side && b.state === 'ok');
  const dir = side === 0 ? 1 : -1;
  const front = side === 0 ? f.w * BATTLE.deployFrac - 3 : f.w * (1 - BATTLE.deployFrac) + 3;
  const cy = f.h / 2;
  const inf = mine.filter((b) => b.cls === 'infantry').sort((a, b) => frontRank(a) - frontRank(b));
  const rng = mine.filter((b) => b.cls === 'ranged' || (b.cls === 'cavalry' && isRanged(b)));
  const cav = mine.filter((b) => b.cls === 'cavalry' && !isRanged(b));
  const siege = mine.filter((b) => b.cls === 'siege');
  for (const b of mine) setFormation(b, b.cls === 'ranged' ? 'loose' : 'line', true);
  // Voorste en tweede linie.
  let first = inf;
  let second: Block[] = [];
  let reserve: Block[] = [];
  if (inf.length >= 4) {
    const n = tpl === 'wedge' ? Math.ceil(inf.length * 0.5) : Math.ceil(inf.length * 0.6);
    first = inf.slice(0, n);
    second = inf.slice(n);
    if (tpl === 'line' && second.length >= 3) reserve = [second.pop()!];
  }
  const role = (list: Block[], r: LineRole) => list.forEach((b) => (b.line = r));
  role(first, 'front');
  role(second, 'second');
  role(reserve, 'reserve');
  role(rng, 'skirm');
  role(siege, 'reserve');
  role(cav, tpl === 'defend' || tpl === 'wedge' ? 'reserve' : 'flank');
  const row = (list: Block[], x: number, gap = 1.2, centerY = cy, wedge = 0): void => {
    let total = 0;
    for (const b of list) total += width(b) + gap;
    let y = centerY - total / 2;
    const order = centerFirst(list);
    const slots: number[] = [];
    for (const b of list) {
      const w = width(b);
      slots.push(y + w / 2);
      y += w + gap;
    }
    order.forEach((b, k) => place(bt, b, x - dir * Math.abs(slots[k] - centerY) * wedge, slots[k]));
  };
  if (tpl === 'line') {
    row(first, front);
    row(rng, front - dir * 5);
    row(second, front - dir * 9);
    row(reserve, front - dir * 14);
    flanks(bt, cav, first, front, dir, cy, 0.5);
  } else if (tpl === 'defend') {
    row(first, front - dir * 4);
    row(rng, front - dir * 8);
    row(second, front - dir * 12);
    row(cav, front - dir * 16);
    // Schildmuur of pikenhaag vooraan.
    for (const b of first) setFormation(b, 'wall', true);
  } else if (tpl === 'hook') {
    row(first, front, 1.2, cy + 3);
    row(rng, front - dir * 5, 1.2, cy + 3);
    row(second, front - dir * 9, 1.2, cy + 3);
    // Alle ruiters op één flank, in een wig.
    const span = first.reduce((n, b) => n + width(b) + 1.2, 0);
    row(cav, front - dir * 2, 1, Math.max(4, cy + 3 - span / 2 - 6));
    for (const b of cav) setFormation(b, 'wedge', true);
  } else {
    row(first, front, 0.8, cy, 0.45);
    row(rng, front - dir * 8, 1.2);
    row(second, front - dir * 11, 1.2);
    row(cav, front - dir * 14, 1);
    // De punt van de wig.
    const tip = [...first].sort((a, b) => Math.abs(a.y - cy) - Math.abs(b.y - cy))[0];
    if (tip) setFormation(tip, 'wedge', true);
  }
  row(siege, front - dir * 17);
  bt.sides[side].template = tpl;
}

function width(b: Block): number {
  const n = Math.max(1, b.men);
  const spacing = BATTLE.cellsPerMan * (b.cls === 'cavalry' ? 1.7 : 1) * (b.formation === 'loose' || b.cls === 'ranged' ? 1.6 : 1);
  return b.cls === 'siege' ? 1.6 : Math.max(1, Math.ceil(n / (b.cls === 'cavalry' ? 2 : b.cls === 'ranged' ? 2 : 4)) * spacing);
}

function centerFirst<T>(list: T[]): T[] {
  // Volgorde zodat de eerste in het midden staat, dan afwisselend links/rechts.
  const n = list.length;
  const out: T[] = new Array(n);
  const mid = Math.floor((n - 1) / 2);
  let l = mid;
  let r = mid + 1;
  for (let k = 0; k < n; k++) {
    if (k % 2 === 0 && l >= 0) out[l--] = list[k];
    else if (r < n) out[r++] = list[k];
    else out[l--] = list[k];
  }
  return out;
}

function flanks(bt: Battle, cav: Block[], inf: Block[], front: number, dir: number, cy: number, back: number): void {
  const span = inf.reduce((n, b) => n + width(b) + 1.2, 0);
  cav.forEach((b, k) => {
    const sideSign = k % 2 === 0 ? -1 : 1;
    const lane = Math.floor(k / 2);
    place(bt, b, front - dir * back * 4, cy + sideSign * (span / 2 + 3 + lane * (width(b) + 1.5)));
  });
}

/** Kiest de sjabloon die bij een leger past. */
export function chooseTemplate(bt: Battle, side: 0 | 1): Template {
  const mine = bt.blocks.filter((b) => b.side === side);
  const men = (f: (b: Block) => boolean) => mine.filter(f).reduce((n, b) => n + b.men, 0);
  const total = men(() => true) || 1;
  const cav = men((b) => b.cls === 'cavalry') / total;
  const spears = men((b) => b.unit === 1) / total;
  const ranged = men((b) => isRanged(b)) / total;
  const culture = bt.sides[side].culture;
  if (cav > 0.3) return 'hook';
  if (spears > 0.3 || ranged > 0.35) return 'defend';
  if (culture === 2) return 'wedge';
  if (culture === 1 && cav > 0.15) return 'hook';
  return 'line';
}

// ---------------------------------------------------------------------------
// Hulpjes
// ---------------------------------------------------------------------------

function dist(a: Block, b: Block): number {
  return Math.hypot(a.x - b.x, a.y - b.y);
}

function nearestEnemy(bt: Battle, b: Block, filter?: (o: Block) => boolean, maxD = Infinity): Block | null {
  let best: Block | null = null;
  let bd = maxD;
  for (const o of bt.blocks) {
    if (o.side === b.side || o.state !== 'ok') continue;
    if (filter && !filter(o)) continue;
    // Liefst iemand recht tegenover (zelfde hoogte).
    const d = Math.hypot(o.x - b.x, (o.y - b.y) * 1.6);
    if (d < bd) {
      bd = d;
      best = o;
    }
  }
  return best;
}

/** Vijand voor het blok (binnen ±80° van de kijkrichting naar de vijandelijke kant). */
function enemyInFront(bt: Battle, b: Block, maxD: number): Block | null {
  const toward = b.side === 0 ? 0 : Math.PI;
  return nearestEnemy(bt, b, (o) => Math.abs(normAngle(Math.atan2(o.y - b.y, o.x - b.x) - toward)) < 1.4, maxD);
}

function enemyNear(bt: Battle, b: Block, r: number, cls?: string): boolean {
  return bt.blocks.some((o) => o.side !== b.side && o.state === 'ok' && (!cls || o.cls === cls) && dist(o, b) < r);
}

/** Voortgang richting de vijand (groter = verder). */
function progress(b: Block): number {
  return b.side === 0 ? b.x : -b.x;
}

function moveIfFar(bt: Battle, b: Block, x: number, y: number, face?: number): void {
  const f = bt.field;
  x = Math.max(1, Math.min(f.w - 1, x));
  y = Math.max(1, Math.min(f.h - 1, y));
  if (b.order.kind === 'move' && Math.hypot(b.order.x - x, b.order.y - y) < 0.8) return;
  if (b.order.kind === 'none' && Math.hypot(b.x - x, b.y - y) < 0.8) {
    if (face !== undefined) b.face = face;
    return;
  }
  orderMove(bt, b, x, y, face);
}

function attack(bt: Battle, b: Block, t: Block): void {
  if (b.order.kind === 'attack' && b.order.target === t.id) return;
  orderAttack(bt, b, t);
}

// ---------------------------------------------------------------------------
// Denken
// ---------------------------------------------------------------------------

/** Eén denkstap voor alle blokken die de AI bestuurt. */
export function battleThink(bt: Battle): void {
  if (bt.tick % 50 === 25 && bt.retreated < 0) for (const side of [0, 1] as const) if (bt.sides[side].ai && shouldRetreat(bt, side)) orderRetreat(bt, side);
  for (const b of bt.blocks) {
    if (b.state !== 'ok' || b.order.kind === 'retreat') continue;
    const ai = bt.sides[b.side].ai;
    if (!ai && b.stance === 'hold') continue;
    // Een bevel van de speler gaat voor, tot het uitgevoerd is.
    if (!ai && !b.auto) {
      if (b.order.kind === 'move') continue;
      if (b.order.kind === 'attack') {
        const t = blockById(bt, b.order.target);
        if (t && t.state === 'ok') continue;
      }
    }
    if ((b.id + bt.tick) % 5 !== 0) continue;
    if (b.withdraw) continue;
    // 'Vrij' betekent: de slag-AI bestuurt dit blok, net als bij automatisch uitvechten.
    thinkBlock(bt, b);
    b.auto = true;
  }
}

/**
 * Een verloren slag afbreken: liever met de helft naar huis dan alles verliezen.
 * Alleen als de verhouding echt slecht is en de moraal wegzakt.
 */
function shouldRetreat(bt: Battle, side: 0 | 1): boolean {
  if (bt.tick < BATTLE.aiRetreatAfter * 10) return false;
  const ours = sideMen(bt, side, true);
  const theirs = sideMen(bt, 1 - side, true);
  if (ours <= 0) return false;
  const lostShare = 1 - ours / Math.max(1, bt.sides[side].startMen);
  return ours < theirs * BATTLE.aiRetreatRatio && sideMorale(bt, side) < BATTLE.aiRetreatMorale && lostShare > 0.3;
}

function thinkBlock(bt: Battle, b: Block): void {
  if (b.cls === 'siege') return;
  if (isRanged(b)) return thinkRanged(bt, b);
  if (b.contacts.length) return keepFormation(bt, b, true);
  keepFormation(bt, b, false);
  if (b.reform > 0) return;
  if (b.line === 'reserve') return thinkReserve(bt, b);
  if (b.cls === 'cavalry') return thinkCavalry(bt, b);
  if (b.line === 'second') return thinkSecond(bt, b);
  return thinkFront(bt, b);
}

/** Schildmuur, kring, wig of linie naargelang de dreiging. */
function keepFormation(bt: Battle, b: Block, engaged: boolean): void {
  if (b.cls !== 'infantry') return;
  const cavNear = bt.blocks.filter((o) => o.side !== b.side && o.state === 'ok' && o.cls === 'cavalry' && !isRanged(o) && dist(o, b) < 13);
  const infNear = enemyNear(bt, b, 8, 'infantry');
  const shotAt = bt.blocks.some((o) => o.side !== b.side && o.state === 'ok' && isRanged(o) && dist(o, b) < rangeOf(bt, o) + 1);
  const holding = isHolding(bt, b.side);
  if (engaged) {
    // In de melee niet meer wisselen, behalve kring tegen ruiters in de rug.
    return;
  }
  // Al gesloten tegen ruiters: niet heen en weer wisselen (elke wissel maakt het blok kwetsbaar).
  if (cavNear.length && (b.formation === 'wall' || b.formation === 'square')) return;
  if (b.reform > 0) return;
  const flankCav = cavNear.some((o) => facingOf(b, o.x, o.y) !== 'front');
  if (cavNear.length && flankCav && !infNear && canFormation(b, 'square')) return setFormation(b, 'square');
  if (cavNear.length && canFormation(b, 'wall')) return setFormation(b, 'wall');
  if ((holding || (shotAt && !infNear && b.line !== 'front')) && canFormation(b, 'wall') && b.eff.shield) return setFormation(b, 'wall');
  if (holding && canFormation(b, 'wall')) return setFormation(b, 'wall');
  // Oprukken: schildmuur is te traag, behalve onder pijlregen.
  if ((b.formation === 'square' || b.formation === 'wall') && !cavNear.length && !(shotAt && b.eff.shield && !infNear && enemyFarAway(bt, b))) setFormation(b, 'line');
  // Oprukken onder pijlvuur: verspreid (loose), pas vlak voor het contact weer sluiten.
  if (shotAt && !infNear && !cavNear.length && !holding && b.formation !== 'wall' && !enemyNear(bt, b, 10)) return setFormation(b, 'loose');
  if (b.formation === 'loose' && (infNear || cavNear.length || !shotAt || enemyNear(bt, b, 8))) return setFormation(b, 'line');
  if (b.formation === 'column' && enemyNear(bt, b, 14)) setFormation(b, 'line');
  if (b.formation === 'line' && cellAt(bt.field, b.x, b.y) === C.Forest && !enemyNear(bt, b, 18)) setFormation(b, 'column');
}

/** Ranged-kracht van een kant (mannen × aanval van schutters). */
function rangedPower(bt: Battle, side: number): number {
  let p = 0;
  for (const o of bt.blocks) if (o.side === side && o.state === 'ok' && isRanged(o) && o.ammo > 0) p += o.men * o.eff.attack;
  return p;
}

/**
 * Verdedigingsopstelling: de eerste 50 s blijven staan en de vijand laten komen.
 * Alleen zinvol als de vijand ons niet van ver kan bestoken: wie minder schutters
 * heeft, moet oprukken in plaats van stil te staan onder pijlregen.
 */
function isHolding(bt: Battle, side: number): boolean {
  if (bt.sides[side].template !== 'defend' || bt.tick >= 500) return false;
  return rangedPower(bt, side) >= rangedPower(bt, 1 - side) * 0.8;
}

function enemyFarAway(bt: Battle, b: Block): boolean {
  return !enemyNear(bt, b, 16, 'infantry');
}

function thinkFront(bt: Battle, b: Block): void {
  const defend = isHolding(bt, b.side);
  // Valt aan wat voor ons staat.
  const t = enemyInFront(bt, b, BATTLE.engageRange) ?? nearestEnemy(bt, b, (o) => o.contacts.length > 0, 6);
  if (t) return attack(bt, b, t);
  if (defend && !enemyNear(bt, b, 18)) return;
  // Geen vijand voor ons: als linie oprukken, in de pas van de traagste.
  const line = bt.blocks.filter((o) => o.side === b.side && o.state === 'ok' && o.line === 'front' && !o.contacts.length && o.cls !== 'cavalry');
  let minP = progress(b);
  for (const o of line) minP = Math.min(minP, progress(o));
  const anyAhead = enemyInFront(bt, b, 40);
  if (!anyAhead) {
    const n = nearestEnemy(bt, b);
    if (n) attack(bt, b, n);
    return;
  }
  const dir = b.side === 0 ? 1 : -1;
  const want = minP + BATTLE.lineStep;
  const tx = dir * want;
  // Wie te ver voor de linie loopt, wacht.
  if (progress(b) > want) {
    if (b.order.kind !== 'none') b.order = { kind: 'none' };
    b.face = b.side === 0 ? 0 : Math.PI;
    return;
  }
  // Iets naar de vijand toe buigen.
  const ty = b.homeY + (anyAhead.y - b.homeY) * 0.25;
  moveIfFar(bt, b, tx + dir * 1.5, ty, b.side === 0 ? 0 : Math.PI);
}

/** Tweede linie: volgen, aflossen, gaten vullen. */
function thinkSecond(bt: Battle, b: Block): void {
  const dir = b.side === 0 ? 1 : -1;
  const fronts = bt.blocks.filter((o) => o.side === b.side && o.state === 'ok' && o.line === 'front' && o.cls === 'infantry');
  let partner: Block | null = null;
  let pd = Infinity;
  for (const o of fronts) {
    const d = Math.abs(o.y - b.y) + Math.abs(o.x - b.x) * 0.3;
    if (d < pd) {
      pd = d;
      partner = o;
    }
  }
  // Geen voorste linie meer: zelf de voorste linie worden.
  if (!partner || pd > 14) {
    b.line = 'front';
    return thinkFront(bt, b);
  }
  // Aflossen: een vermoeid of gehavend blok vooraan wisselt met ons.
  const tired = partner.fatigue > BATTLE.reliefFatigue || partner.morale < BATTLE.reliefMorale || partner.men < partner.startMen * BATTLE.reliefMen;
  const fresh = b.fatigue < 0.3 && b.morale > 0.65 && b.men > b.startMen * 0.5;
  const ownSide = bt.sides[b.side].ai || partner.stance === 'free';
  if (partner.contacts.length && tired && fresh && ownSide && !partner.withdraw) {
    const foe = blockById(bt, partner.primary) ?? blockById(bt, partner.contacts[0]);
    orderWithdraw(bt, partner, partner.x - dir * 7, partner.y);
    partner.line = 'second';
    b.line = 'front';
    if (foe) attack(bt, b, foe);
    return;
  }
  // Gat vullen: een vijand die door de linie komt of een buur in de flank aanvalt.
  const breach = nearestEnemy(bt, b, (o) => -progress(o) < progress(b) + 1 || o.contacts.some((id) => { const x = blockById(bt, id); return !!x && x.side === b.side && facingOf(x, o.x, o.y) !== 'front'; }), 8);
  if (breach) return attack(bt, b, breach);
  // Volgen op een paar cellen achter de partner.
  moveIfFar(bt, b, partner.x - dir * 5.5, partner.y, b.side === 0 ? 0 : Math.PI);
}

/** Reserve: wachten tot er een gat valt of iemand in de flank zit. */
function thinkReserve(bt: Battle, b: Block): void {
  const sec = bt.tick / 10;
  // Iemand valt een eigen blok in de flank of rug aan.
  for (const o of bt.blocks) {
    if (o.side === b.side || o.state !== 'ok') continue;
    for (const id of o.contacts) {
      const x = blockById(bt, id);
      if (x && x.side === b.side && facingOf(x, o.x, o.y) !== 'front' && dist(o, b) < 30) return b.cls === 'cavalry' ? flankAttack(bt, b, o) : attack(bt, b, o);
    }
  }
  // Een vijand komt te dichtbij of door de linie.
  const close = nearestEnemy(bt, b, undefined, 12);
  if (close) return attack(bt, b, close);
  // Een gat: vooraan is een blok gevlucht of gesneuveld.
  const gap = bt.blocks.some((o) => o.side === b.side && o.line === 'front' && (o.state === 'rout' || o.state === 'dead' || o.state === 'fled'));
  if (gap || sec > 100) {
    b.line = b.cls === 'cavalry' ? 'flank' : 'second';
    return;
  }
  b.face = b.side === 0 ? 0 : Math.PI;
}

function thinkCavalry(bt: Battle, b: Block): void {
  const sec = bt.tick / 10;
  const defend = bt.sides[b.side].template === 'defend' && sec < 50;
  // Flankruiters wachten tot de linies elkaar raken (behalve bij een haak).
  const fighting = bt.blocks.some((o) => o.side === b.side && o.contacts.length && o.cls !== 'cavalry');
  const hook = bt.sides[b.side].template === 'hook';
  const exposedArchers = nearestEnemy(bt, b, (o) => isRanged(o) && o.cls !== 'cavalry', 30);
  if (!fighting && !hook && !exposedArchers && sec < 30 && !enemyNear(bt, b, 14)) return;
  if (defend && !enemyNear(bt, b, 18)) return;
  const target =
    exposedArchers ??
    nearestEnemy(bt, b, (o) => o.contacts.length > 0 && o.unit !== 1 && o.formation !== 'wall' && o.formation !== 'square') ??
    nearestEnemy(bt, b, (o) => o.unit !== 1 && o.formation !== 'wall' && o.formation !== 'square') ??
    nearestEnemy(bt, b);
  if (!target) return;
  flankAttack(bt, b, target);
}

/** Omtrekken: via een punt naast/achter het doelwit, dan inslaan. */
function flankAttack(bt: Battle, b: Block, target: Block): void {
  const f = bt.field;
  const d = dist(b, target);
  if (d > 9 && !isRanged(target)) {
    const back = target.face + Math.PI;
    const sideSign = target.y < f.h / 2 ? -1 : 1;
    let px = target.x + Math.cos(back) * 6;
    let py = target.y + sideSign * 7;
    px = Math.max(2, Math.min(f.w - 3, px));
    py = Math.max(2, Math.min(f.h - 3, py));
    if (Math.hypot(px - b.x, py - b.y) > 3 && passableCell(cellAt(f, px, py))) {
      moveIfFar(bt, b, px, py);
      return;
    }
  }
  attack(bt, b, target);
}

function thinkRanged(bt: Battle, b: Block): void {
  const f = bt.field;
  const defend = isHolding(bt, b.side);
  // Wegwezen als vijandelijk voetvolk of ruiters te dichtbij komen.
  const threat = bt.blocks.find((o) => o.side !== b.side && o.state === 'ok' && !isRanged(o) && dist(o, b) < 6);
  if (threat && !b.contacts.length) {
    const away = Math.atan2(b.y - threat.y, b.x - threat.x);
    const r = b.cls === 'cavalry' ? 9 : 6;
    const tx = Math.max(1, Math.min(f.w - 2, b.x + Math.cos(away) * r));
    const ty = Math.max(1, Math.min(f.h - 2, b.y + Math.sin(away) * r));
    orderMove(bt, b, tx, ty, b.cls === 'cavalry' ? undefined : away + Math.PI);
    return;
  }
  // Pavesen: achter de schildmuur schieten als er vijandelijke schutters zijn.
  if (canFormation(b, 'wall') && b.eff.shield) {
    const archers = bt.blocks.some((o) => o.side !== b.side && o.state === 'ok' && isRanged(o) && dist(o, b) < rangeOf(bt, o) + 4);
    if (archers && b.formation !== 'wall') setFormation(b, 'wall');
    else if (!archers && b.formation === 'wall') setFormation(b, 'loose');
  }
  const t = nearestEnemy(bt, b);
  if (!t) return;
  if (dist(t, b) > rangeOf(bt, b) * 0.9) {
    if (defend && !enemyNear(bt, b, rangeOf(bt, b) * 1.6)) return;
    attack(bt, b, t);
  } else if (b.order.kind !== 'attack' || b.order.target !== t.id) b.order = { kind: 'attack', target: t.id };
}

/** Alle blokken van een kant laten aanvallen (knop 'Ten aanval'). */
export function allAttack(bt: Battle, side: number): void {
  for (const b of bt.blocks) {
    if (b.side !== side || b.state !== 'ok') continue;
    b.stance = 'free';
    if (b.order.kind === 'move' && !b.withdraw) b.order = { kind: 'none' };
  }
}

export function aliveBlocks(bt: Battle, side: number): Block[] {
  return bt.blocks.filter((b) => b.side === side && alive(b));
}
