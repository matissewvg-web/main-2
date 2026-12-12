/** Tekent een veldslag: terrein, blokken met figuurtjes, pijlen en selectie. */
import { BATTLE, UNIT_IDS } from '../config/balance';
import { Battle, Block, C, alive, blockById, formationOf, isRanged, rangeOf, ranksOf, sizeOf, visibleTo } from '../battle/core';
import { chargeColor, drawUnitGlyph, rgb } from './icons';

const PX = 10;

const ROLE_TAG: Record<string, string> = { front: 'I', second: 'II', reserve: 'R', flank: 'F', skirm: 'S' };

function hash(x: number, y: number): number {
  let h = (x * 374761393 + y * 668265263) | 0;
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
}

const BASE: Record<number, [number, number, number]> = {
  [C.Open]: [118, 142, 72],
  [C.Forest]: [52, 86, 44],
  [C.Hill]: [150, 146, 92],
  [C.Swamp]: [88, 104, 78],
  [C.Ford]: [96, 138, 160],
  [C.Road]: [168, 146, 104],
  [C.Water]: [52, 92, 132],
  [C.Rock]: [118, 112, 104],
};

export class BattleView {
  /** Cel → scherm. */
  cs = 10;
  ox = 0;
  oy = 0;
  private img: HTMLCanvasElement | null = null;
  private imgFor: Battle | null = null;

  layout(bt: Battle, w: number, h: number, top: number, bottom: number): void {
    const f = bt.field;
    this.cs = Math.max(4, Math.min((w - 24) / f.w, (h - top - bottom - 12) / f.h));
    this.ox = (w - f.w * this.cs) / 2;
    this.oy = top + (h - top - bottom - f.h * this.cs) / 2;
  }

  toCell(sx: number, sy: number): [number, number] {
    return [(sx - this.ox) / this.cs, (sy - this.oy) / this.cs];
  }
  toScreen(x: number, y: number): [number, number] {
    return [this.ox + x * this.cs, this.oy + y * this.cs];
  }

  /** Blok onder de muis (alleen zichtbare). */
  pick(bt: Battle, side: number, sx: number, sy: number): Block | null {
    const [x, y] = this.toCell(sx, sy);
    let best: Block | null = null;
    let bd = Infinity;
    for (const b of bt.blocks) {
      if (!alive(b) || !visibleTo(bt, side, b)) continue;
      const { w, d } = sizeOf(b);
      // In het assenstelsel van het blok.
      const dx = x - b.x;
      const dy = y - b.y;
      const fx = Math.cos(b.face);
      const fy = Math.sin(b.face);
      const along = dx * fx + dy * fy;
      const across = -dx * fy + dy * fx;
      const ok = Math.abs(along) <= d / 2 + 0.6 && Math.abs(across) <= w / 2 + 0.6;
      const dist = Math.hypot(dx, dy);
      if (ok && dist < bd) {
        bd = dist;
        best = b;
      }
    }
    return best;
  }

  private buildImage(bt: Battle): void {
    const f = bt.field;
    const cv = document.createElement('canvas');
    cv.width = f.w * PX;
    cv.height = f.h * PX;
    const g = cv.getContext('2d')!;
    for (let y = 0; y < f.h; y++)
      for (let x = 0; x < f.w; x++) {
        const c = f.cells[y * f.w + x];
        const base = BASE[c] ?? BASE[C.Open];
        const n = 0.92 + hash(x, y) * 0.16;
        g.fillStyle = rgb(base, n);
        g.fillRect(x * PX, y * PX, PX, PX);
        // Grassprietjes, bomen, golven.
        if (c === C.Open || c === C.Road) {
          if (hash(x * 3, y * 7) < 0.35) {
            g.fillStyle = rgb(base, 0.8);
            g.fillRect(x * PX + hash(x, y * 5) * 8, y * PX + hash(x * 9, y) * 8, 1.5, 2.5);
          }
        } else if (c === C.Hill) {
          // Hoogtelijnen.
          const up = y > 0 && f.cells[(y - 1) * f.w + x] !== C.Hill;
          const left = x > 0 && f.cells[y * f.w + x - 1] !== C.Hill;
          g.fillStyle = 'rgba(255,250,220,0.18)';
          if (up) g.fillRect(x * PX, y * PX, PX, 2);
          if (left) g.fillRect(x * PX, y * PX, 2, PX);
          const down = y < f.h - 1 && f.cells[(y + 1) * f.w + x] !== C.Hill;
          g.fillStyle = 'rgba(40,30,10,0.25)';
          if (down) g.fillRect(x * PX, y * PX + PX - 2, PX, 2);
        } else if (c === C.Swamp) {
          if (hash(x, y * 3) < 0.5) {
            g.fillStyle = 'rgba(70,110,120,0.55)';
            g.fillRect(x * PX + 2, y * PX + 3, 6, 3);
          }
        } else if (c === C.Ford || c === C.Water) {
          g.strokeStyle = 'rgba(220,240,255,0.25)';
          g.lineWidth = 1;
          g.beginPath();
          const yy = y * PX + 3 + hash(x, y) * 4;
          g.moveTo(x * PX + 1, yy);
          g.quadraticCurveTo(x * PX + 5, yy - 2, x * PX + 9, yy);
          g.stroke();
          if (c === C.Ford && hash(x * 7, y) < 0.4) {
            g.fillStyle = 'rgba(190,170,130,0.6)';
            g.fillRect(x * PX + 3, y * PX + 5, 3, 2);
          }
        } else if (c === C.Rock) {
          g.fillStyle = 'rgba(60,55,50,0.5)';
          g.beginPath();
          g.moveTo(x * PX + 2, y * PX + 8);
          g.lineTo(x * PX + 5, y * PX + 2);
          g.lineTo(x * PX + 8, y * PX + 8);
          g.fill();
        }
      }
    // Bomen bovenop (lopen over celranden).
    for (let y = 0; y < f.h; y++)
      for (let x = 0; x < f.w; x++) {
        if (f.cells[y * f.w + x] !== C.Forest) continue;
        for (let k = 0; k < 2; k++) {
          const tx = x * PX + hash(x * 13 + k, y) * PX;
          const ty = y * PX + hash(x, y * 17 + k) * PX;
          const r = 2.5 + hash(x + k, y + k) * 2.5;
          g.fillStyle = 'rgba(20,40,18,0.55)';
          g.beginPath();
          g.arc(tx + 1, ty + 1.5, r, 0, Math.PI * 2);
          g.fill();
          g.fillStyle = rgb([44 + hash(x, k) * 20, 92 + hash(k, y) * 30, 40], 1);
          g.beginPath();
          g.arc(tx, ty, r, 0, Math.PI * 2);
          g.fill();
        }
      }
    this.img = cv;
    this.imgFor = bt;
  }

  draw(ctx: CanvasRenderingContext2D, bt: Battle, side: number, sel: Set<number>, opts: { box?: { x0: number; y0: number; x1: number; y1: number } | null; hover?: Block | null; time: number; dragTarget?: { x: number; y: number; face?: number } | null }): void {
    if (this.imgFor !== bt) this.buildImage(bt);
    const f = bt.field;
    const cs = this.cs;
    ctx.fillStyle = '#16120d';
    ctx.fillRect(0, 0, ctx.canvas.width, ctx.canvas.height);
    ctx.save();
    ctx.imageSmoothingEnabled = true;
    ctx.shadowColor = 'rgba(0,0,0,0.6)';
    ctx.shadowBlur = 18;
    ctx.drawImage(this.img!, this.ox, this.oy, f.w * cs, f.h * cs);
    ctx.restore();
    ctx.strokeStyle = 'rgba(201,161,58,0.6)';
    ctx.lineWidth = 2;
    ctx.strokeRect(this.ox, this.oy, f.w * cs, f.h * cs);
    // Opstellingszones.
    if (bt.phase === 'deploy') {
      const zw = f.w * BATTLE.deployFrac * cs;
      const ownLeft = side === 0;
      ctx.fillStyle = 'rgba(242,201,76,0.12)';
      ctx.fillRect(ownLeft ? this.ox : this.ox + f.w * cs - zw, this.oy, zw, f.h * cs);
      ctx.setLineDash([6, 5]);
      ctx.strokeStyle = 'rgba(242,201,76,0.8)';
      ctx.strokeRect(ownLeft ? this.ox : this.ox + f.w * cs - zw, this.oy, zw, f.h * cs);
      ctx.fillStyle = 'rgba(168,57,44,0.12)';
      ctx.fillRect(ownLeft ? this.ox + f.w * cs - zw : this.ox, this.oy, zw, f.h * cs);
      ctx.strokeStyle = 'rgba(232,115,94,0.7)';
      ctx.strokeRect(ownLeft ? this.ox + f.w * cs - zw : this.ox, this.oy, zw, f.h * cs);
      ctx.setLineDash([]);
      if (!bt.sides[side].scouts) {
        ctx.fillStyle = 'rgba(243,234,210,0.55)';
        ctx.font = `bold ${Math.round(cs * 4)}px Georgia, serif`;
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.fillText('?', ownLeft ? this.ox + f.w * cs - zw / 2 : this.ox + zw / 2, this.oy + (f.h * cs) / 2);
      }
    }
    // Bevelen van geselecteerde blokken.
    for (const b of bt.blocks) {
      if (!sel.has(b.id) || !alive(b)) continue;
      const [sx, sy] = this.toScreen(b.x, b.y);
      let tx = NaN;
      let ty = NaN;
      if (b.order.kind === 'move') [tx, ty] = this.toScreen(b.order.x, b.order.y);
      else if (b.order.kind === 'attack') {
        const t = blockById(bt, b.order.target);
        if (t) [tx, ty] = this.toScreen(t.x, t.y);
      }
      if (!isNaN(tx)) {
        ctx.strokeStyle = b.order.kind === 'attack' ? 'rgba(232,115,94,0.9)' : 'rgba(242,201,76,0.85)';
        ctx.setLineDash([5, 4]);
        ctx.lineWidth = 1.5;
        ctx.beginPath();
        ctx.moveTo(sx, sy);
        ctx.lineTo(tx, ty);
        ctx.stroke();
        ctx.setLineDash([]);
      }
      if (isRanged(b) && bt.phase !== 'done') {
        ctx.strokeStyle = 'rgba(242,201,76,0.25)';
        ctx.beginPath();
        ctx.arc(sx, sy, rangeOf(bt, b) * cs, 0, Math.PI * 2);
        ctx.stroke();
      }
    }
    // Blokken (vluchters en doden eerst, zodat levende erboven liggen).
    const list = bt.blocks.filter((b) => (alive(b) || b.state === 'dead') && visibleTo(bt, side, b) || (b.side === side && alive(b)));
    list.sort((a, b) => (a.state === 'ok' ? 1 : 0) - (b.state === 'ok' ? 1 : 0) || a.y - b.y);
    for (const b of list) this.drawBlock(ctx, bt, b, sel.has(b.id), opts.hover === b, opts.time);
    // Pijlen.
    ctx.lineWidth = 1;
    for (const s of bt.shots) {
      const k = s.t / 0.5;
      const x = s.x0 + (s.x1 - s.x0) * k;
      const y = s.y0 + (s.y1 - s.y0) * k - Math.sin(k * Math.PI) * 2.5;
      const [sx, sy] = this.toScreen(x, y);
      const ang = Math.atan2(s.y1 - s.y0, s.x1 - s.x0);
      ctx.strokeStyle = 'rgba(30,22,15,0.85)';
      ctx.beginPath();
      ctx.moveTo(sx - Math.cos(ang) * cs * 0.8, sy - Math.sin(ang) * cs * 0.8);
      ctx.lineTo(sx, sy);
      ctx.stroke();
    }
    // Richting-slepen.
    if (opts.dragTarget) {
      const [sx, sy] = this.toScreen(opts.dragTarget.x, opts.dragTarget.y);
      ctx.fillStyle = 'rgba(242,201,76,0.9)';
      ctx.beginPath();
      ctx.arc(sx, sy, 4, 0, Math.PI * 2);
      ctx.fill();
      if (opts.dragTarget.face !== undefined) {
        ctx.strokeStyle = 'rgba(242,201,76,0.9)';
        ctx.lineWidth = 3;
        ctx.beginPath();
        ctx.moveTo(sx, sy);
        ctx.lineTo(sx + Math.cos(opts.dragTarget.face) * cs * 5, sy + Math.sin(opts.dragTarget.face) * cs * 5);
        ctx.stroke();
      }
    }
    if (opts.box) {
      const { x0, y0, x1, y1 } = opts.box;
      ctx.fillStyle = 'rgba(242,201,76,0.12)';
      ctx.strokeStyle = 'rgba(242,201,76,0.9)';
      ctx.lineWidth = 1;
      ctx.fillRect(Math.min(x0, x1), Math.min(y0, y1), Math.abs(x1 - x0), Math.abs(y1 - y0));
      ctx.strokeRect(Math.min(x0, x1), Math.min(y0, y1), Math.abs(x1 - x0), Math.abs(y1 - y0));
    }
  }

  private drawBlock(ctx: CanvasRenderingContext2D, bt: Battle, b: Block, selected: boolean, hover: boolean, time: number): void {
    const cs = this.cs;
    const color = bt.sides[b.side].color;
    const [sx, sy] = this.toScreen(b.x, b.y);
    const { w, d } = sizeOf(b);
    const W = w * cs;
    const D = d * cs;
    const dead = b.state === 'dead';
    const rout = b.state === 'rout';
    ctx.save();
    ctx.translate(sx, sy);
    ctx.rotate(b.face);
    ctx.globalAlpha = dead ? 0.25 : rout ? 0.55 + 0.2 * Math.sin(time * 12) : 1;
    // Schaduw.
    ctx.fillStyle = 'rgba(0,0,0,0.35)';
    ctx.fillRect(-D / 2 + 1.5, -W / 2 + 2, D, W);
    // Vlak.
    ctx.fillStyle = rgb(color, b.hit > 0 ? 1.3 : 0.85, dead ? 0.4 : 0.55);
    ctx.fillRect(-D / 2, -W / 2, D, W);
    if (b.hit > 0 && !dead) {
      ctx.fillStyle = 'rgba(255,60,40,0.25)';
      ctx.fillRect(-D / 2, -W / 2, D, W);
    }
    // Figuurtjes: rijen achter elkaar.
    if (!dead && b.men >= 1) {
      const ranks = b.formation === 'square' ? Math.max(2, Math.round(Math.sqrt(b.men))) : Math.min(ranksOf(b), Math.max(1, Math.ceil(b.men / 2)));
      const perRank = Math.ceil(b.men / ranks);
      const showR = Math.min(ranks, 8);
      const showP = Math.min(perRank, 18);
      const r = Math.max(1, Math.min(cs * 0.22, (W / showP) * 0.35, (D / showR) * 0.35));
      const light = chargeColor(color);
      for (let i = 0; i < showR; i++)
        for (let j = 0; j < showP; j++) {
          const px = -D / 2 + ((i + 0.5) / showR) * D;
          const py = -W / 2 + ((j + 0.5) / showP) * W;
          const jx = rout ? (hash(i, j + b.id) - 0.5) * cs : 0;
          ctx.fillStyle = b.cls === 'cavalry' ? rgb(color, 0.55) : rgb(color, 0.7);
          ctx.beginPath();
          if (b.cls === 'cavalry') ctx.ellipse(px + jx, py, r * 1.5, r, 0, 0, Math.PI * 2);
          else ctx.arc(px + jx, py, r, 0, Math.PI * 2);
          ctx.fill();
          ctx.fillStyle = light;
          ctx.beginPath();
          ctx.arc(px + jx + r * 0.3, py, r * 0.45, 0, Math.PI * 2);
          ctx.fill();
        }
    }
    // Frontlijn (laat zien waar het blok naar kijkt).
    if (!dead && !rout && b.formation !== 'square') {
      ctx.strokeStyle = rgb(color, 1.35);
      ctx.lineWidth = Math.max(2, cs * 0.3);
      ctx.beginPath();
      ctx.moveTo(D / 2, -W / 2);
      ctx.lineTo(D / 2, W / 2);
      ctx.stroke();
      // Kleine pijlpunt.
      ctx.fillStyle = rgb(color, 1.35);
      ctx.beginPath();
      ctx.moveTo(D / 2 + cs * 0.9, 0);
      ctx.lineTo(D / 2 + cs * 0.2, -cs * 0.5);
      ctx.lineTo(D / 2 + cs * 0.2, cs * 0.5);
      ctx.fill();
    }
    // Schildmuur: schilden langs het front. Pieken/speren steken naar voren.
    if (!dead && !rout && b.men >= 1) {
      const n = Math.max(3, Math.min(14, Math.round(W / (cs * 0.9))));
      const sp = W / n;
      if (b.formation === 'wall' && b.eff.shield) {
        ctx.fillStyle = rgb(color, 1.15);
        ctx.strokeStyle = 'rgba(20,15,10,0.85)';
        ctx.lineWidth = 1;
        for (let k = 0; k < n; k++) {
          const py = -W / 2 + (k + 0.5) * sp;
          ctx.beginPath();
          ctx.ellipse(D / 2 + cs * 0.15, py, cs * 0.22, sp * 0.48, 0, 0, Math.PI * 2);
          ctx.fill();
          ctx.stroke();
        }
      }
      const spear = UNIT_IDS[b.unit] === 'spear' || (UNIT_IDS[b.unit] === 'militia' && b.eff.pike);
      if (spear || b.eff.pike) {
        const len = cs * (b.eff.pike ? 1.6 : 0.9) * (b.formation === 'wall' ? 1 : 0.7);
        ctx.strokeStyle = 'rgba(225,215,190,0.85)';
        ctx.lineWidth = 1;
        ctx.beginPath();
        for (let k = 0; k < n; k++) {
          const py = -W / 2 + (k + 0.5) * sp;
          ctx.moveTo(D / 2 - cs * 0.2, py);
          ctx.lineTo(D / 2 + len, py);
        }
        ctx.stroke();
      }
    }
    if (b.formation === 'wedge' && !dead && !rout) {
      ctx.strokeStyle = rgb(color, 1.35);
      ctx.lineWidth = Math.max(1.5, cs * 0.2);
      ctx.beginPath();
      ctx.moveTo(-D / 2, -W / 2);
      ctx.lineTo(D / 2 + cs * 0.8, 0);
      ctx.lineTo(-D / 2, W / 2);
      ctx.stroke();
    }
    if (b.formation === 'square' && !dead) {
      ctx.strokeStyle = rgb(color, 1.35);
      ctx.lineWidth = Math.max(2, cs * 0.25);
      ctx.strokeRect(-D / 2, -W / 2, D, W);
    }
    // Charge: snelheidsstrepen.
    if (b.charge > 0) {
      ctx.strokeStyle = 'rgba(255,240,200,0.8)';
      ctx.lineWidth = 1.5;
      for (let k = -1; k <= 1; k++) {
        ctx.beginPath();
        ctx.moveTo(-D / 2 - cs * 0.5, k * W * 0.3);
        ctx.lineTo(-D / 2 - cs * 2, k * W * 0.3);
        ctx.stroke();
      }
    }
    if (selected || hover) {
      ctx.strokeStyle = selected ? '#f2c94c' : 'rgba(243,234,210,0.7)';
      ctx.lineWidth = selected ? 2 : 1;
      ctx.strokeRect(-D / 2 - 2, -W / 2 - 2, D + 4, W + 4);
    }
    ctx.restore();
    if (dead) return;
    // Icoon en moraal (altijd rechtop).
    const ir = Math.max(7, Math.min(13, cs * 1.1));
    ctx.fillStyle = rgb(color, 1, 0.95);
    ctx.strokeStyle = '#1b1612';
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    ctx.arc(sx, sy, ir, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();
    drawUnitGlyph(ctx, b.unit, sx, sy, ir * 1.3, chargeColor(color));
    const bw = ir * 2.6;
    const by = sy - ir - 7;
    ctx.fillStyle = 'rgba(0,0,0,0.6)';
    ctx.fillRect(sx - bw / 2, by, bw, 4);
    ctx.fillStyle = b.morale > 0.6 ? '#9fd07a' : b.morale > 0.35 ? '#f2c94c' : '#e2553a';
    ctx.fillRect(sx - bw / 2, by, bw * Math.max(0, Math.min(1, b.morale)), 4);
    if (isRanged(b)) {
      ctx.fillStyle = 'rgba(0,0,0,0.6)';
      ctx.fillRect(sx - bw / 2, by + 5, bw, 2);
      ctx.fillStyle = '#d9ccb0';
      ctx.fillRect(sx - bw / 2, by + 5, bw * (b.ammo / BATTLE.ammo), 2);
    }
    ctx.font = 'bold 10px Georgia, serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'top';
    ctx.fillStyle = '#f3ead2';
    ctx.strokeStyle = 'rgba(0,0,0,0.7)';
    ctx.lineWidth = 3;
    const label = `${Math.ceil(b.men)}`;
    ctx.strokeText(label, sx, sy + ir + 2);
    ctx.fillText(label, sx, sy + ir + 2);
    // Positie in de slagorde, formatie wisselen.
    if (!rout) {
      const tag = ROLE_TAG[b.line];
      ctx.font = 'bold 9px Georgia, serif';
      const tw = ctx.measureText(tag).width + 6;
      const tx = sx - ir - tw - 1;
      ctx.fillStyle = 'rgba(20,15,10,0.75)';
      ctx.fillRect(tx, sy - ir, tw, 11);
      ctx.fillStyle = '#e8d9b0';
      ctx.textAlign = 'center';
      ctx.fillText(tag, tx + tw / 2, sy - ir + 1);
      if (b.reform > 0) {
        ctx.strokeStyle = '#f2c94c';
        ctx.lineWidth = 2;
        ctx.beginPath();
        ctx.arc(sx, sy, ir + 3, -Math.PI / 2, -Math.PI / 2 + Math.PI * 2 * (1 - b.reform / BATTLE.reformSlowTicks));
        ctx.stroke();
      }
    }
    if (rout) {
      ctx.fillStyle = '#ffffff';
      ctx.fillRect(sx + ir - 1, sy - ir - 14, 1.5, 12);
      ctx.fillRect(sx + ir, sy - ir - 14, 7, 5);
    }
    void formationOf;
  }
}
