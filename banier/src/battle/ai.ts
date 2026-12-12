/**
 * Slag-AI: opstellen en per blok een doel kiezen. Wordt gebruikt voor de
 * vijand, voor automatisch uitvechten (beide kanten) en voor eigen blokken op
 * 'vrij aanvallen'.
 */
import { BATTLE } from '../config/balance';
import { Battle, Block, C, alive, blockById, cellAt, isRanged, nearestPassable, orderAttack, orderMove, passableCell, rangeOf, setFormation } from './core';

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
  b.face = b.side === 0 ? 0 : Math.PI;
  b.order = { kind: 'none' };
  b.path = [];
}

/** Zet de blokken van een kant op volgens een sjabloon. */
export function deploy(bt: Battle, side: 0 | 1, tpl: Template): void {
  const f = bt.field;
  const mine = bt.blocks.filter((b) => b.side === side && b.state === 'ok');
  const dir = side === 0 ? 1 : -1;
  const front = side === 0 ? f.w * BATTLE.deployFrac - 3 : f.w * (1 - BATTLE.deployFrac) + 3;
  const cy = f.h / 2;
  const inf = mine.filter((b) => b.cls === 'infantry');
  const rng = mine.filter((b) => b.cls === 'ranged' || (b.cls === 'cavalry' && isRanged(b)));
  const cav = mine.filter((b) => b.cls === 'cavalry' && !isRanged(b));
  const siege = mine.filter((b) => b.cls === 'siege');
  // Speren in het midden van de voorste linie.
  inf.sort((a, b) => (a.unit === 1 ? 0 : 1) - (b.unit === 1 ? 0 : 1));
  const row = (list: Block[], x: number, gap = 1.2, centerY = cy, wedge = 0): void => {
    let total = 0;
    for (const b of list) total += width(b) + gap;
    let y = centerY - total / 2;
    const order = centerFirst(list);
    // Plaats in volgorde van boven naar onder, maar met de eerste in het midden.
    const slots: { b: Block; y: number }[] = [];
    for (const b of list) {
      const w = width(b);
      slots.push({ b, y: y + w / 2 });
      y += w + gap;
    }
    order.forEach((b, k) => {
      const s = slots[k];
      const off = Math.abs(s.y - centerY);
      place(bt, b, x - dir * off * wedge, s.y);
    });
  };
  for (const b of mine) setFormation(b, b.cls === 'ranged' ? 'loose' : 'line');
  if (tpl === 'line') {
    row(inf, front);
    row(rng, front - dir * 5);
    flanks(bt, cav, inf, front, dir, cy, 0.5);
  } else if (tpl === 'defend') {
    const spears = inf.filter((b) => b.unit === 1);
    const rest = inf.filter((b) => b.unit !== 1);
    row(spears.length ? spears : inf, front - dir * 4);
    if (spears.length) row(rest, front - dir * 9);
    row(rng, front - dir * (spears.length ? 13 : 8));
    row(cav, front - dir * 16);
  } else if (tpl === 'hook') {
    row(inf, front, 1.2, cy + 3);
    row(rng, front - dir * 5, 1.2, cy + 3);
    // Alle ruiters op één flank.
    const span = inf.reduce((n, b) => n + width(b) + 1.2, 0);
    row(cav, front - dir * 2, 1, Math.max(4, cy + 3 - span / 2 - 6));
  } else {
    row(inf, front, 0.8, cy, 0.45);
    row(rng, front - dir * 8, 1.2);
    row(cav, front - dir * 12, 1);
  }
  row(siege, front - dir * 15);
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

function nearestEnemy(bt: Battle, b: Block, filter?: (o: Block) => boolean): Block | null {
  let best: Block | null = null;
  let bd = Infinity;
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

/** Eén denkstap voor alle blokken die de AI bestuurt. */
export function battleThink(bt: Battle): void {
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
    // 'Vrij' betekent: de slag-AI bestuurt dit blok, net als bij automatisch uitvechten.
    thinkBlock(bt, b, true);
    b.auto = true;
  }
}

function thinkBlock(bt: Battle, b: Block, ai: boolean): void {
  const f = bt.field;
  const sec = bt.tick / 10;
  const enemyNear = (r: number, cls?: string) => bt.blocks.some((o) => o.side !== b.side && o.state === 'ok' && (!cls || o.cls === cls) && Math.hypot(o.x - b.x, o.y - b.y) < r);
  const defend = ai && bt.sides[b.side].template === 'defend' && sec < 50;
  if (b.cls === 'siege') return;
  if (isRanged(b)) {
    // Wegwezen als vijandelijk voetvolk of ruiters te dichtbij komen.
    const threat = bt.blocks.find((o) => o.side !== b.side && o.state === 'ok' && !isRanged(o) && Math.hypot(o.x - b.x, o.y - b.y) < 6);
    if (threat && !b.contacts.length && b.cls !== 'cavalry') {
      const away = Math.atan2(b.y - threat.y, b.x - threat.x);
      const tx = Math.max(1, Math.min(f.w - 2, b.x + Math.cos(away) * 6));
      const ty = Math.max(1, Math.min(f.h - 2, b.y + Math.sin(away) * 6));
      orderMove(bt, b, tx, ty, away + Math.PI);
      return;
    }
    if (b.cls === 'cavalry' && threat && !b.contacts.length) {
      const away = Math.atan2(b.y - threat.y, b.x - threat.x);
      orderMove(bt, b, Math.max(1, Math.min(f.w - 2, b.x + Math.cos(away) * 9)), Math.max(1, Math.min(f.h - 2, b.y + Math.sin(away) * 9)));
      return;
    }
    const t = nearestEnemy(bt, b);
    if (!t) return;
    if (Math.hypot(t.x - b.x, t.y - b.y) > rangeOf(bt, b) * 0.9) {
      if (defend && !enemyNear(rangeOf(bt, b) * 1.6)) return;
      if (b.ammo <= 0) {
        orderAttack(bt, b, t);
        return;
      }
      orderAttack(bt, b, t);
    } else if (b.order.kind !== 'attack' || b.order.target !== t.id) b.order = { kind: 'attack', target: t.id };
    return;
  }
  if (b.cls === 'cavalry') {
    // Ruiters zoeken schutters of een open flank.
    const target =
      nearestEnemy(bt, b, (o) => isRanged(o) && o.cls !== 'cavalry') ??
      nearestEnemy(bt, b, (o) => o.contacts.length > 0 && o.unit !== 1) ??
      nearestEnemy(bt, b, (o) => o.unit !== 1) ??
      nearestEnemy(bt, b);
    if (!target) return;
    if (defend && !enemyNear(18)) return;
    const d = Math.hypot(target.x - b.x, target.y - b.y);
    if (d > 9 && !isRanged(target)) {
      // Omtrekken: via een punt achter de flank van het doelwit.
      const back = target.face + Math.PI;
      const sideSign = target.y < f.h / 2 ? -1 : 1;
      let px = target.x + Math.cos(back) * 6;
      let py = target.y + sideSign * 7;
      px = Math.max(2, Math.min(f.w - 3, px));
      py = Math.max(2, Math.min(f.h - 3, py));
      if (Math.hypot(px - b.x, py - b.y) > 3 && passableCell(cellAt(f, px, py))) {
        orderMove(bt, b, px, py);
        b.stance = 'free';
        return;
      }
    }
    orderAttack(bt, b, target);
    return;
  }
  // Voetvolk.
  if (b.unit === 1 && ai) {
    const cavClose = enemyNear(10, 'cavalry');
    const infClose = enemyNear(9, 'infantry');
    if (cavClose && !infClose && !b.contacts.length) setFormation(b, 'square');
    else if (b.formation === 'square' && !cavClose) setFormation(b, 'line');
    if (b.formation === 'square') return;
  }
  const t = nearestEnemy(bt, b, (o) => o.cls !== 'cavalry' || o.contacts.length > 0) ?? nearestEnemy(bt, b);
  if (!t) return;
  if (defend && !enemyNear(14)) {
    // Verdedigen: blijven staan op een goede plek (bos of heuvel als het kan).
    return;
  }
  if (b.order.kind === 'attack' && b.order.target === t.id) return;
  orderAttack(bt, b, t);
  // In bos zonder formatie: kolom is sneller om te naderen.
  if (ai && cellAt(f, b.x, b.y) === C.Forest && Math.hypot(t.x - b.x, t.y - b.y) > 15) setFormation(b, 'column');
  else if (ai && b.formation === 'column' && Math.hypot(t.x - b.x, t.y - b.y) < 12) setFormation(b, 'line');
}

/** Alle blokken van een kant laten aanvallen (knop 'Ten aanval'). */
export function allAttack(bt: Battle, side: number): void {
  for (const b of bt.blocks) {
    if (b.side !== side || b.state !== 'ok') continue;
    b.stance = 'free';
    if (b.order.kind === 'move') b.order = { kind: 'none' };
  }
}

export function aliveBlocks(bt: Battle, side: number): Block[] {
  return bt.blocks.filter((b) => b.side === side && alive(b));
}
