/**
 * Offscreen lagen op TP pixels per tegel:
 * - TerrainLayer: terrein, grondstoffen, wegen en bruggen (alleen hertekend bij wijziging).
 * - TerritoryLayer: eigendom, grenzen, betwiste zones (alleen gewijzigde tegels).
 */
import { RESOURCE, T } from '../config/balance';
import { GameState } from '../sim/state';
import { F, GameMap } from '../world/map';

export const TP = 4;

type RGB = [number, number, number];

const BASE: Record<number, RGB> = {
  [T.Plains]: [122, 152, 78],
  [T.Forest]: [56, 98, 50],
  [T.Hills]: [150, 138, 92],
  [T.Mountain]: [124, 118, 112],
  [T.Swamp]: [88, 106, 72],
  [T.River]: [70, 128, 190],
  [T.Water]: [44, 84, 140],
};

function makeCanvas(w: number, h: number): HTMLCanvasElement {
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  return c;
}

function hash2(x: number, y: number, k = 0): number {
  let h = (x * 374761393 + y * 668265263 + k * 1442695041) | 0;
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
}

export class TerrainLayer {
  canvas: HTMLCanvasElement;
  private ctx: CanvasRenderingContext2D;
  private img: ImageData;
  constructor(private s: GameState) {
    const m = s.map;
    this.canvas = makeCanvas(m.w * TP, m.h * TP);
    this.ctx = this.canvas.getContext('2d')!;
    this.img = this.ctx.createImageData(this.canvas.width, this.canvas.height);
    for (let i = 0; i < m.size; i++) this.paintTile(i);
    this.ctx.putImageData(this.img, 0, 0);
  }

  private put(px: number, py: number, c: RGB, a = 255): void {
    const d = this.img.data;
    const o = (py * this.canvas.width + px) * 4;
    if (a === 255) {
      d[o] = c[0];
      d[o + 1] = c[1];
      d[o + 2] = c[2];
    } else {
      const t = a / 255;
      d[o] = d[o] * (1 - t) + c[0] * t;
      d[o + 1] = d[o + 1] * (1 - t) + c[1] * t;
      d[o + 2] = d[o + 2] * (1 - t) + c[2] * t;
    }
    d[o + 3] = 255;
  }

  paintTile(i: number): void {
    const m: GameMap = this.s.map;
    const x = i % m.w;
    const y = (i - x) / m.w;
    const t = m.terrain[i];
    const fl = m.flags[i];
    const h = m.height[i];
    const base = BASE[t];
    const ox = x * TP;
    const oy = y * TP;
    // Schaduw op basis van helling (licht uit het noordwesten).
    const hl = x > 0 && y > 0 ? m.height[i - m.w - 1] : h;
    const shade = t === T.Water ? 0.55 + h * 1.6 : 1 + (hl - h) * (t === T.Mountain || t === T.Hills ? 5 : 2.5);
    for (let py = 0; py < TP; py++)
      for (let px = 0; px < TP; px++) {
        const n = hash2(ox + px, oy + py) * 0.12 - 0.06;
        let k = Math.max(0.4, Math.min(1.5, shade + n));
        let c: RGB = [base[0] * k, base[1] * k, base[2] * k];
        if (t === T.Forest && hash2(ox + px, oy + py, 3) < 0.35) c = [30 * k, 62 * k, 32 * k];
        if (t === T.Swamp && hash2(ox + px, oy + py, 5) < 0.2) c = [70, 110, 130];
        if (t === T.Mountain) {
          // Rotsige textuur en sneeuw op de hoogste toppen.
          if (hash2(ox + px, oy + py, 7) < 0.18) c = [96 * k, 90 * k, 86 * k];
          if (h > 0.993 && hash2(ox + px, oy + py, 11) < (h - 0.993) * 120) c = [232, 234, 238];
        }
        if (t === T.Hills && (px + py * 2 + x) % 5 === 0) {
          k *= 0.85;
          c = [base[0] * k, base[1] * k, base[2] * k];
        }
        if (t !== T.Water && t !== T.River && fl & F.Coast && hash2(ox + px, oy + py, 9) < 0.45) c = [196, 184, 136];
        this.put(ox + px, oy + py, c);
      }
    // Bergpas: pad over de berg.
    if (t === T.Mountain && fl & F.Pass) {
      for (let p = 0; p < TP; p++) this.put(ox + p, oy + ((p + y) % TP), [150, 120, 84]);
      this.put(ox + 1, oy + 1, [168, 140, 100]);
    }
    // Doorwaadbare plaats: lichter water met stenen.
    if (t === T.River && fl & F.Ford) {
      for (let py = 0; py < TP; py++) for (let px = 0; px < TP; px++) this.put(ox + px, oy + py, [120, 168, 200]);
      this.put(ox + 1, oy + 1, [160, 150, 128]);
      this.put(ox + 3, oy + 2, [160, 150, 128]);
      this.put(ox + 0, oy + 3, [160, 150, 128]);
    }
    // Grondstoffen.
    const r = m.resource[i];
    if (r === RESOURCE.Fertile) {
      for (let px = 0; px < TP; px += 2) this.put(ox + px, oy + ((x + px) % 2) + 1, [214, 190, 96]);
    } else if (r === RESOURCE.Stone) {
      this.put(ox + 1, oy + 1, [210, 208, 200]);
      this.put(ox + 2, oy + 1, [190, 188, 180]);
      this.put(ox + 2, oy + 2, [170, 168, 160]);
    } else if (r === RESOURCE.Iron) {
      this.put(ox + 1, oy + 2, [150, 72, 44]);
      this.put(ox + 2, oy + 1, [176, 88, 50]);
    } else if (r === RESOURCE.Gold) {
      this.put(ox + 1, oy + 1, [255, 222, 70]);
      this.put(ox + 2, oy + 2, [255, 236, 120]);
      this.put(ox + 2, oy + 1, [232, 190, 40]);
    }
    // Wegen: pixels naar buur-wegen.
    if (fl & F.Road) {
      const road: RGB = [176, 150, 108];
      this.put(ox + 1, oy + 1, road);
      this.put(ox + 2, oy + 1, road);
      this.put(ox + 1, oy + 2, road);
      this.put(ox + 2, oy + 2, road);
      const nb = (dx: number, dy: number) => m.inBounds(x + dx, y + dy) && (m.flags[m.idx(x + dx, y + dy)] & (F.Road | F.Bridge)) !== 0;
      if (nb(-1, 0)) this.put(ox, oy + 1, road), this.put(ox, oy + 2, road);
      if (nb(1, 0)) this.put(ox + 3, oy + 1, road), this.put(ox + 3, oy + 2, road);
      if (nb(0, -1)) this.put(ox + 1, oy, road), this.put(ox + 2, oy, road);
      if (nb(0, 1)) this.put(ox + 1, oy + 3, road), this.put(ox + 2, oy + 3, road);
    }
    if (fl & F.Bridge) {
      for (let py = 0; py < TP; py++)
        for (let px = 0; px < TP; px++) this.put(ox + px, oy + py, (px + py) % 2 ? [120, 84, 48] : [146, 104, 62]);
    }
  }

  /** Hertekent gewijzigde tegels (wegen/bruggen) en hun buren. */
  update(list: number[]): void {
    if (!list.length) return;
    const m = this.s.map;
    let x0 = Infinity;
    let y0 = Infinity;
    let x1 = -1;
    let y1 = -1;
    for (const i of list) {
      const x = i % m.w;
      const y = (i - x) / m.w;
      for (const [dx, dy] of [[0, 0], [1, 0], [-1, 0], [0, 1], [0, -1]]) {
        if (!m.inBounds(x + dx, y + dy)) continue;
        this.paintTile(m.idx(x + dx, y + dy));
      }
      x0 = Math.min(x0, x - 1);
      y0 = Math.min(y0, y - 1);
      x1 = Math.max(x1, x + 1);
      y1 = Math.max(y1, y + 1);
    }
    list.length = 0;
    x0 = Math.max(0, x0);
    y0 = Math.max(0, y0);
    this.ctx.putImageData(this.img, 0, 0, x0 * TP, y0 * TP, (x1 - x0 + 1) * TP, (y1 - y0 + 1) * TP);
  }
}

const CHUNK = 32;

export class TerritoryLayer {
  canvas: HTMLCanvasElement;
  private ctx: CanvasRenderingContext2D;
  private img: ImageData;
  private chunksX: number;
  private dirtyChunks: Uint8Array;
  constructor(private s: GameState) {
    const m = s.map;
    this.canvas = makeCanvas(m.w * TP, m.h * TP);
    this.ctx = this.canvas.getContext('2d')!;
    this.img = this.ctx.createImageData(this.canvas.width, this.canvas.height);
    this.chunksX = Math.ceil(m.w / CHUNK);
    this.dirtyChunks = new Uint8Array(this.chunksX * Math.ceil(m.h / CHUNK));
    for (let i = 0; i < m.size; i++) this.paintTile(i);
    this.ctx.putImageData(this.img, 0, 0);
    s.dirtyList.length = 0;
    s.dirty.fill(0);
  }

  paintTile(i: number): void {
    const s = this.s;
    const m = s.map;
    const x = i % m.w;
    const y = (i - x) / m.w;
    const o = m.owner[i];
    const d = this.img.data;
    const W = this.canvas.width;
    const ox = x * TP;
    const oy = y * TP;
    if (!o) {
      for (let py = 0; py < TP; py++)
        for (let px = 0; px < TP; px++) {
          const k = ((oy + py) * W + ox + px) * 4;
          d[k + 3] = 0;
        }
      return;
    }
    const col = s.factions[o].color;
    const ctrl = m.control[i] / 100;
    const fillA = 70 + ctrl * 40;
    const left = x > 0 ? m.owner[i - 1] !== o : true;
    const right = x < m.w - 1 ? m.owner[i + 1] !== o : true;
    const up = y > 0 ? m.owner[i - m.w] !== o : true;
    const down = y < m.h - 1 ? m.owner[i + m.w] !== o : true;
    const contested = s.contested[i] > 0;
    for (let py = 0; py < TP; py++)
      for (let px = 0; px < TP; px++) {
        const k = ((oy + py) * W + ox + px) * 4;
        let r = col[0];
        let g = col[1];
        let b = col[2];
        let a = fillA;
        const edge = (left && px === 0) || (right && px === TP - 1) || (up && py === 0) || (down && py === TP - 1);
        if (edge) {
          r *= 0.75;
          g *= 0.75;
          b *= 0.75;
          a = 235;
        }
        if (contested && (ox + px + oy + py) % 4 === 0) {
          r = 40;
          g = 20;
          b = 16;
          a = 200;
        }
        d[k] = r;
        d[k + 1] = g;
        d[k + 2] = b;
        d[k + 3] = a;
      }
  }

  /** Verwerk de dirty-lijst van de simulatie en upload alleen gewijzigde blokken. */
  update(): void {
    const s = this.s;
    const m = s.map;
    if (!s.dirtyList.length) return;
    for (const i of s.dirtyList) {
      s.dirty[i] = 0;
      this.paintTile(i);
      const x = i % m.w;
      const y = (i - x) / m.w;
      this.dirtyChunks[Math.floor(y / CHUNK) * this.chunksX + Math.floor(x / CHUNK)] = 1;
    }
    s.dirtyList.length = 0;
    for (let c = 0; c < this.dirtyChunks.length; c++) {
      if (!this.dirtyChunks[c]) continue;
      this.dirtyChunks[c] = 0;
      const cx = (c % this.chunksX) * CHUNK;
      const cy = Math.floor(c / this.chunksX) * CHUNK;
      const w = Math.min(CHUNK, m.w - cx);
      const h = Math.min(CHUNK, m.h - cy);
      this.ctx.putImageData(this.img, 0, 0, cx * TP, cy * TP, w * TP, h * TP);
    }
  }

  /** Volledig hertekenen (bv. na laden). */
  repaintAll(): void {
    for (let i = 0; i < this.s.map.size; i++) this.paintTile(i);
    this.ctx.putImageData(this.img, 0, 0);
  }
}

