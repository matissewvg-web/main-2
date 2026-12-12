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
  [T.Plains]: [124, 154, 80],
  [T.Forest]: [50, 92, 48],
  [T.Hills]: [146, 136, 90],
  [T.Mountain]: [128, 120, 112],
  [T.Swamp]: [82, 100, 70],
  [T.River]: [66, 124, 186],
  [T.Water]: [40, 80, 136],
  [T.Heath]: [156, 140, 96],
};

/** Landterreinen waartussen de grens zacht wordt getekend. */
const SOFT = new Set<number>([T.Plains, T.Forest, T.Hills, T.Swamp, T.Heath]);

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

/** Zachte waarderuis (bilineair) voor grote kleurvlekken. */
function vnoise(x: number, y: number, scale: number, k: number): number {
  const fx = x / scale;
  const fy = y / scale;
  const x0 = Math.floor(fx);
  const y0 = Math.floor(fy);
  const tx = fx - x0;
  const ty = fy - y0;
  const sx = tx * tx * (3 - 2 * tx);
  const sy = ty * ty * (3 - 2 * ty);
  const a = hash2(x0, y0, k);
  const b = hash2(x0 + 1, y0, k);
  const c = hash2(x0, y0 + 1, k);
  const d = hash2(x0 + 1, y0 + 1, k);
  return a + (b - a) * sx + (c - a) * sy + (a - b - c + d) * sx * sy;
}

const mix = (a: RGB, b: RGB, t: number): RGB => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t];
const mul = (a: RGB, k: number): RGB => [a[0] * k, a[1] * k, a[2] * k];

export class TerrainLayer {
  canvas: HTMLCanvasElement;
  private ctx: CanvasRenderingContext2D;
  private img: ImageData;
  /** Afstand tot land (water) of tot water (land), in tegels, max 12. */
  private shoreDist: Uint8Array;
  /** Hoogtepercentiel binnen bergen, voor sneeuw. */
  private snowLine: number;
  private climate: string;
  constructor(private s: GameState) {
    const m = s.map;
    this.canvas = makeCanvas(m.w * TP, m.h * TP);
    this.ctx = this.canvas.getContext('2d')!;
    this.img = this.ctx.createImageData(this.canvas.width, this.canvas.height);
    this.shoreDist = TerrainLayer.computeShore(m);
    const mh: number[] = [];
    for (let i = 0; i < m.size; i += 3) if (m.terrain[i] === T.Mountain) mh.push(m.height[i]);
    mh.sort((a, b) => a - b);
    this.climate = s.climate ?? 'gematigd';
    this.snowLine = mh.length ? mh[Math.floor(mh.length * (this.climate === 'noord' ? 0.35 : this.climate === 'zuid' ? 0.97 : 0.9))] : 2;
    for (let i = 0; i < m.size; i++) this.paintTile(i);
    this.ctx.putImageData(this.img, 0, 0);
  }

  private static computeShore(m: GameMap): Uint8Array {
    const d = new Uint8Array(m.size).fill(255);
    const q = new Int32Array(m.size);
    let qh = 0;
    let qt = 0;
    const isW = (i: number) => m.terrain[i] === T.Water;
    for (let i = 0; i < m.size; i++) {
      const x = i % m.w;
      const y = (i - x) / m.w;
      const w = isW(i);
      if ((x > 0 && isW(i - 1) !== w) || (x < m.w - 1 && isW(i + 1) !== w) || (y > 0 && isW(i - m.w) !== w) || (y < m.h - 1 && isW(i + m.w) !== w)) {
        d[i] = 1;
        q[qt++] = i;
      }
    }
    while (qh < qt) {
      const c = q[qh++];
      if (d[c] >= 12) continue;
      const x = c % m.w;
      const y = (c - x) / m.w;
      const w = isW(c);
      const nb = [x > 0 ? c - 1 : -1, x < m.w - 1 ? c + 1 : -1, y > 0 ? c - m.w : -1, y < m.h - 1 ? c + m.w : -1];
      for (const j of nb) {
        if (j < 0 || d[j] !== 255 || isW(j) !== w) continue;
        d[j] = d[c] + 1;
        q[qt++] = j;
      }
    }
    for (let i = 0; i < m.size; i++) if (d[i] === 255) d[i] = 12;
    return d;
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

  /** Belichting uit het noordwesten op basis van de hoogtegradiënt. */
  private light(x: number, y: number): number {
    const m = this.s.map;
    const H = (xx: number, yy: number) => m.height[Math.max(0, Math.min(m.h - 1, yy)) * m.w + Math.max(0, Math.min(m.w - 1, xx))];
    const gx = H(x + 1, y) - H(x - 1, y);
    const gy = H(x, y + 1) - H(x, y - 1);
    return -(gx + gy) * 0.5;
  }

  /** Basiskleur per terrein, met grote kleurvlekken en het klimaat van de kaart. */
  private baseColor(t: number, x: number, y: number): RGB {
    const patch = vnoise(x, y, 7, 1);
    const patch2 = vnoise(x, y, 3, 2);
    const cl = this.climate;
    switch (t) {
      case T.Plains:
        if (cl === 'noord') return mix(mix([100, 132, 84], [126, 142, 92], patch), [90, 120, 86], patch2 * 0.35);
        if (cl === 'zuid') return mix(mix([150, 158, 82], [182, 170, 98], patch), [130, 150, 76], patch2 * 0.35);
        if (cl === 'herfst') return mix(mix([132, 150, 74], [168, 160, 84], patch), [116, 142, 70], patch2 * 0.35);
        return mix(mix([112, 150, 74], [150, 164, 88], patch), [96, 140, 70], patch2 * 0.35);
      case T.Forest:
        if (cl === 'noord') return mix([30, 64, 50], [40, 76, 56], patch);
        if (cl === 'zuid') return mix([74, 96, 48], [92, 108, 54], patch);
        if (cl === 'herfst') return patch2 > 0.62 ? mix([158, 84, 34], [176, 120, 40], patch) : patch2 < 0.22 ? [128, 56, 36] : mix([60, 90, 44], [92, 98, 42], patch);
        return mix([44, 86, 44], [62, 98, 46], patch);
      case T.Heath:
        if (cl === 'noord') return mix([130, 128, 108], [112, 118, 100], patch);
        if (cl === 'zuid') return mix([204, 178, 118], [184, 158, 104], patch);
        return mix([158, 146, 100], [136, 128, 96], patch);
      case T.Hills:
        if (cl === 'noord') return mix([128, 132, 112], [110, 122, 100], patch);
        if (cl === 'zuid') return mix([182, 150, 96], [160, 140, 88], patch);
        return mix([150, 140, 92], [128, 134, 84], patch);
      case T.Swamp:
        if (cl === 'zuid') return mix([98, 112, 70], [112, 118, 76], patch);
        return mix([78, 98, 68], [92, 104, 72], patch);
      case T.Mountain:
        return cl === 'zuid' ? [146, 126, 104] : cl === 'noord' ? [118, 118, 120] : BASE[t];
    }
    return BASE[t];
  }

  paintTile(i: number): void {
    const m: GameMap = this.s.map;
    const x = i % m.w;
    const y = (i - x) / m.w;
    const t = m.terrain[i];
    const fl = m.flags[i];
    const h = m.height[i];
    const ox = x * TP;
    const oy = y * TP;
    const sd = this.shoreDist[i];
    const relief = t === T.Mountain ? 9 : t === T.Hills ? 6 : 3.5;
    let lit = 1 + this.light(x, y) * relief;
    // Bergkammen en heuvelruggen: extra reliëf uit fijne ruis (de hoogtekaart is daar vrij vlak).
    if (t === T.Mountain) lit += (vnoise(x, y, 2.2, 21) - vnoise(x + 1, y + 1, 2.2, 21)) * 1.4;
    else if (t === T.Hills) lit += (vnoise(x, y, 3, 22) - vnoise(x + 1, y + 1, 3, 22)) * 0.7;
    const base = this.baseColor(t, x, y);
    // Overgangen: randpixels nemen soms de kleur van het buurterrein over (zachtere grenzen).
    const soft = SOFT.has(t);
    const nbT = (dx: number, dy: number) => {
      if (!m.inBounds(x + dx, y + dy)) return t;
      const nt = m.terrain[(y + dy) * m.w + x + dx];
      return SOFT.has(nt) ? nt : t;
    };
    const tl = soft ? nbT(-1, 0) : t;
    const tr = soft ? nbT(1, 0) : t;
    const tu = soft ? nbT(0, -1) : t;
    const td = soft ? nbT(0, 1) : t;
    // Schaduw van bos of bergen ten noordwesten van deze tegel.
    let shade = 1;
    if (t !== T.Water && t !== T.Forest && t !== T.Mountain && x > 0 && y > 0) {
      const nw = m.terrain[i - m.w - 1];
      const n = m.terrain[i - m.w];
      const wv = m.terrain[i - 1];
      const tall = (q: number) => q === T.Forest || q === T.Mountain;
      shade = (tall(nw) ? 0.93 : 1) * (tall(n) ? 0.95 : 1) * (tall(wv) ? 0.96 : 1);
    }
    lit *= shade;
    for (let py = 0; py < TP; py++)
      for (let px = 0; px < TP; px++) {
        const gx = ox + px;
        const gy = oy + py;
        const n = hash2(gx, gy) * 0.1 - 0.05;
        const k = Math.max(0.45, Math.min(1.45, lit + n));
        let c: RGB = mul(base, k);
        if (soft) {
          const nt = px === 0 ? tl : px === TP - 1 ? tr : py === 0 ? tu : py === TP - 1 ? td : t;
          if (nt !== t && hash2(gx, gy, 31) < 0.55) {
            this.put(gx, gy, mul(this.baseColor(nt, x, y), k));
            continue;
          }
        }
        switch (t) {
          case T.Water: {
            // Diepte: van ondiep turkoois aan de kust naar donkerblauw.
            const depth = Math.min(1, (sd - 1 + hash2(gx, gy, 4) * 0.8) / 9);
            const lake = fl & F.Lake;
            const cl = this.climate;
            const shallow: RGB = lake ? [78, 140, 160] : cl === 'zuid' ? [64, 168, 184] : cl === 'noord' ? [70, 118, 146] : [72, 136, 176];
            const deep: RGB = lake ? [44, 96, 128] : cl === 'zuid' ? [24, 72, 126] : cl === 'noord' ? [22, 46, 80] : [28, 60, 112];
            c = mix(shallow, deep, depth);
            // Dieptelijn en lichte golfjes.
            if (!lake && sd === 4 && hash2(gx, gy, 14) < 0.6) c = mix(c, deep, 0.35);
            if (sd > 3 && vnoise(gx, gy * 3, 5, 15) > 0.82) c = mix(c, [120, 170, 206], 0.25);
            const wave = hash2(gx >> 1, gy, 6);
            if (sd > 2 && wave < 0.04) c = mix(c, [150, 186, 214], 0.45);
            if (sd === 1 && hash2(gx, gy, 8) < 0.5) c = mix(c, [210, 226, 230], 0.55);
            break;
          }
          case T.Forest: {
            // Boomkruinen: lichte bovenkant, donkere schaduw rechtsonder.
            const tx = (px + (y & 1) * 2) % 4;
            const crown = tx === 1 || tx === 2 ? (py === 0 ? 1.18 : py === 3 ? 0.62 : 0.95) : py === 3 || tx === 3 ? 0.55 : 0.8;
            c = mul(base, k * crown);
            if (hash2(gx, gy, 3) < 0.12) c = mul([30, 60, 32], k);
            break;
          }
          case T.Hills: {
            if (this.climate === 'noord' && h > this.snowLine - 0.04 && vnoise(gx, gy, 4, 24) > 0.55) {
              c = mul([226, 230, 236], Math.max(0.75, Math.min(1.05, k)));
              break;
            }
            const ridge = (px + py * 2 + x * 3 + y) % 6;
            if (ridge === 0) c = mul(base, k * 0.82);
            else if (ridge === 1) c = mul(base, k * 1.1);
            if (hash2(gx, gy, 12) < 0.08) c = mul([170, 162, 120], k);
            break;
          }
          case T.Mountain: {
            const rock = hash2(gx, gy, 7);
            c = mul(rock < 0.2 ? [96, 90, 86] : rock > 0.85 ? [150, 144, 136] : base, k);
            if (h > this.snowLine) {
              const snow = this.climate === 'noord' ? vnoise(gx, gy, 5, 23) * 0.85 + hash2(gx, gy, 11) * 0.15 + (h - this.snowLine) * 3 : vnoise(gx, gy, 3, 23) * 0.6 + hash2(gx, gy, 11) * 0.4;
              if (snow > 0.42) c = mul([232, 236, 240], Math.max(0.72, Math.min(1.08, k)));
            }
            break;
          }
          case T.Swamp: {
            const pool = vnoise(gx, gy, 3, 5);
            if (pool > 0.7) c = mix([70, 96, 88], [84, 110, 100], hash2(gx, gy, 2));
            else if (hash2(gx, gy, 5) < 0.12) c = [128, 132, 76];
            break;
          }
          case T.Heath: {
            const r = hash2(gx, gy, 9);
            if (r < 0.07) c = mul([128, 96, 118], k);
            else if (r > 0.93) c = mul([184, 172, 124], k);
            break;
          }
          case T.Plains: {
            if (hash2(gx, gy, 13) < 0.05) c = mul([168, 176, 98], k);
            break;
          }
          case T.River: {
            const center = px === 1 || px === 2 || py === 1 || py === 2;
            c = center ? [78, 140, 200] : [62, 118, 172];
            break;
          }
        }
        // Strand langs zee en meren.
        if (t !== T.Water && t !== T.River && sd === 1 && t !== T.Mountain && hash2(gx, gy, 9) < 0.55) c = mix(c, [206, 192, 142], 0.85);
        this.put(gx, gy, c);
      }
    // Bergpas: pad over de berg.
    if (t === T.Mountain && fl & F.Pass) {
      for (let p = 0; p < TP; p++) this.put(ox + p, oy + ((p + y) % TP), [150, 120, 84]);
      this.put(ox + 1, oy + 1, [168, 140, 100]);
    }
    // Doorwaadbare plaats: lichter water met stenen.
    if (t === T.River && fl & F.Ford) {
      for (let py = 0; py < TP; py++) for (let px = 0; px < TP; px++) this.put(ox + px, oy + py, [116, 168, 204]);
      this.put(ox + 1, oy + 1, [168, 158, 132]);
      this.put(ox + 3, oy + 2, [168, 158, 132]);
      this.put(ox + 0, oy + 3, [168, 158, 132]);
      this.put(ox + 2, oy + 0, [150, 140, 116]);
    }
    // Grondstoffen.
    const r = m.resource[i];
    if (r === RESOURCE.Fertile) {
      for (let px = 0; px < TP; px += 2) this.put(ox + px, oy + ((x + px) % 2) + 1, [218, 194, 98]);
      this.put(ox + 1, oy + 3, [200, 176, 84], 160);
    } else if (r === RESOURCE.Stone) {
      this.put(ox + 1, oy + 1, [214, 212, 204]);
      this.put(ox + 2, oy + 1, [194, 192, 184]);
      this.put(ox + 2, oy + 2, [160, 158, 150]);
      this.put(ox + 1, oy + 2, [120, 118, 112]);
    } else if (r === RESOURCE.Iron) {
      this.put(ox + 1, oy + 2, [150, 72, 44]);
      this.put(ox + 2, oy + 1, [176, 88, 50]);
      this.put(ox + 2, oy + 2, [110, 54, 36]);
    } else if (r === RESOURCE.Gold) {
      this.put(ox + 1, oy + 1, [255, 222, 70]);
      this.put(ox + 2, oy + 2, [255, 236, 120]);
      this.put(ox + 2, oy + 1, [232, 190, 40]);
      this.put(ox + 1, oy + 2, [196, 150, 30]);
    }
    // Wegen: pixels naar buur-wegen.
    if (fl & F.Road) {
      const road: RGB = [184, 156, 112];
      const edge: RGB = [150, 124, 86];
      this.put(ox + 1, oy + 1, road);
      this.put(ox + 2, oy + 1, road);
      this.put(ox + 1, oy + 2, edge);
      this.put(ox + 2, oy + 2, road);
      const nb = (dx: number, dy: number) => m.inBounds(x + dx, y + dy) && (m.flags[m.idx(x + dx, y + dy)] & (F.Road | F.Bridge)) !== 0;
      if (nb(-1, 0)) this.put(ox, oy + 1, road), this.put(ox, oy + 2, edge);
      if (nb(1, 0)) this.put(ox + 3, oy + 1, road), this.put(ox + 3, oy + 2, edge);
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
    const fillA = 58 + ctrl * 42;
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
        const inner = (left && px === 1) || (right && px === TP - 2) || (up && py === 1) || (down && py === TP - 2);
        if (edge) {
          r *= 0.62;
          g *= 0.62;
          b *= 0.62;
          a = 240;
        } else if (inner) {
          r = r + (255 - r) * 0.25;
          g = g + (255 - g) * 0.25;
          b = b + (255 - b) * 0.25;
          a = 150 + ctrl * 30;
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

