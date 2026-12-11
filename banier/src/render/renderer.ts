import { BuildingType, CAPTURE_SETTLEMENT_LAND, SETTLEMENT_TIERS, TOWER, CASTLE } from '../config/balance';
import { armySize, dominantUnit } from '../sim/armies';
import { canBridge, canPlace } from '../sim/buildings';
import { isActive } from '../sim/economy';
import { Army, GameState, armyPos } from '../sim/state';
import { drawBuilding, drawSettlement, drawShield, drawUnitGlyph, rgb } from './icons';
import { TP, TerrainLayer, TerritoryLayer } from './layers';

export class Camera {
  cx = 0;
  cy = 0;
  zoom = 4;
  w = 800;
  h = 600;
  toScreen(wx: number, wy: number): [number, number] {
    return [(wx - this.cx) * this.zoom + this.w / 2, (wy - this.cy) * this.zoom + this.h / 2];
  }
  toWorld(sx: number, sy: number): [number, number] {
    return [(sx - this.w / 2) / this.zoom + this.cx, (sy - this.h / 2) / this.zoom + this.cy];
  }
}

export type Mode =
  | { kind: 'select' }
  | { kind: 'build'; type: BuildingType }
  | { kind: 'road'; start: number }
  | { kind: 'bridge' }
  | { kind: 'expand'; pkg: number };

export interface UIState {
  selArmies: number[];
  selSettlement: number;
  selBuilding: number;
  mode: Mode;
  hoverX: number;
  hoverY: number;
  box: { x0: number; y0: number; x1: number; y1: number } | null;
  roadPreview: number[];
}

interface Particle {
  x: number;
  y: number;
  vx: number;
  vy: number;
  life: number;
  max: number;
  r: number;
}

export class Renderer {
  terrain: TerrainLayer;
  territory: TerritoryLayer;
  private particles: Particle[] = [];
  /** Vloeiende weergavepositie van legers (de simulatie loopt maar op 10 Hz). */
  private disp = new Map<number, { x: number; y: number }>();
  constructor(
    private s: GameState,
    private ctx: CanvasRenderingContext2D,
    public cam: Camera,
  ) {
    this.terrain = new TerrainLayer(s);
    this.territory = new TerritoryLayer(s);
  }

  draw(ui: UIState, dt: number, time: number): void {
    const { ctx, cam, s } = this;
    this.terrain.update(s.terrainDirty);
    this.territory.update();
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.fillStyle = '#1d3354';
    ctx.fillRect(0, 0, cam.w, cam.h);

    // Zichtbaar deel van de offscreen lagen.
    const [wx0, wy0] = cam.toWorld(0, 0);
    const [wx1, wy1] = cam.toWorld(cam.w, cam.h);
    const sx0 = Math.max(0, Math.floor(wx0));
    const sy0 = Math.max(0, Math.floor(wy0));
    const sx1 = Math.min(s.map.w, Math.ceil(wx1));
    const sy1 = Math.min(s.map.h, Math.ceil(wy1));
    if (sx1 > sx0 && sy1 > sy0) {
      const [dx, dy] = cam.toScreen(sx0, sy0);
      const dw = (sx1 - sx0) * cam.zoom;
      const dh = (sy1 - sy0) * cam.zoom;
      ctx.imageSmoothingEnabled = cam.zoom < TP;
      ctx.drawImage(this.terrain.canvas, sx0 * TP, sy0 * TP, (sx1 - sx0) * TP, (sy1 - sy0) * TP, dx, dy, dw, dh);
      ctx.drawImage(this.territory.canvas, sx0 * TP, sy0 * TP, (sx1 - sx0) * TP, (sy1 - sy0) * TP, dx, dy, dw, dh);
    }
    const inView = (x: number, y: number, pad = 2) => x >= wx0 - pad && x <= wx1 + pad && y >= wy0 - pad && y <= wy1 + pad;

    this.drawExpansions(inView);
    this.drawInfluencePreview(ui);
    this.drawBuildings(inView);
    this.drawSettlements(ui, inView);
    this.drawPaths(ui);
    this.smoothArmies(dt);
    this.drawArmies(ui, inView, time);
    this.updateParticles(dt, inView);
    this.drawCursor(ui);
    if (ui.box) {
      ctx.strokeStyle = '#f3ead2';
      ctx.setLineDash([4, 3]);
      ctx.strokeRect(ui.box.x0, ui.box.y0, ui.box.x1 - ui.box.x0, ui.box.y1 - ui.box.y0);
      ctx.setLineDash([]);
    }
  }

  private drawExpansions(inView: (x: number, y: number) => boolean): void {
    const { ctx, cam, s } = this;
    const f = s.factions[s.playerId];
    if (!f) return;
    for (const e of f.expansions) {
      if (!inView(e.tx, e.ty)) continue;
      const [x, y] = cam.toScreen(e.tx + 0.5, e.ty + 0.5);
      ctx.strokeStyle = rgb(f.color, 1.2, 0.9);
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.arc(x, y, 6 + Math.sin(s.tick / 3) * 2, 0, Math.PI * 2);
      ctx.stroke();
      ctx.fillStyle = '#f3ead2';
      ctx.font = '11px Georgia, serif';
      ctx.textAlign = 'center';
      ctx.fillText(`${Math.round(e.points)}`, x, y - 10);
    }
  }

  private drawInfluencePreview(ui: UIState): void {
    const { ctx, cam } = this;
    if (ui.mode.kind !== 'build' || (ui.mode.type !== 'tower' && ui.mode.type !== 'castle')) return;
    const r = ui.mode.type === 'tower' ? TOWER.radius[1] : CASTLE.radius[1];
    const [x, y] = cam.toScreen(ui.hoverX + 0.5, ui.hoverY + 0.5);
    ctx.strokeStyle = 'rgba(243,234,210,0.7)';
    ctx.setLineDash([5, 4]);
    ctx.beginPath();
    ctx.arc(x, y, r * cam.zoom, 0, Math.PI * 2);
    ctx.stroke();
    ctx.setLineDash([]);
  }

  private drawBuildings(inView: (x: number, y: number) => boolean): void {
    const { ctx, cam, s } = this;
    if (cam.zoom < 3) return;
    const size = Math.max(7, Math.min(22, cam.zoom * 0.95));
    for (const b of s.buildings.values()) {
      if (!inView(b.x, b.y)) continue;
      const [x, y] = cam.toScreen(b.x + 0.5, b.y + 0.5);
      const done = isActive(b);
      drawBuilding(ctx, b.type, x, y, size, s.factions[b.owner].color, done);
      if (b.buildLeft > 0) {
        const p = 1 - b.buildLeft / b.buildTotal;
        ctx.fillStyle = '#1b1612';
        ctx.fillRect(x - size / 2, y + size * 0.62, size, 3);
        ctx.fillStyle = '#f2c94c';
        ctx.fillRect(x - size / 2, y + size * 0.62, size * p, 3);
      }
      if (b.level > 1 && cam.zoom >= 6) {
        ctx.fillStyle = '#f3ead2';
        ctx.font = `bold ${Math.round(size * 0.45)}px Georgia, serif`;
        ctx.textAlign = 'left';
        ctx.fillText('I'.repeat(b.level), x + size * 0.45, y - size * 0.35);
      }
      if (b.type === 'castle' && b.wallHp < CASTLE.wallHp[b.level] && done) this.hpBar(x, y - size * 1.25, size * 1.3, b.wallHp / CASTLE.wallHp[b.level]);
      if (b.penalty > 0 && cam.zoom >= 5) {
        ctx.fillStyle = 'rgba(200,40,30,0.9)';
        ctx.beginPath();
        ctx.arc(x + size * 0.5, y - size * 0.5, 2.5, 0, Math.PI * 2);
        ctx.fill();
      }
    }
  }

  private hpBar(x: number, y: number, w: number, frac: number): void {
    const ctx = this.ctx;
    ctx.fillStyle = '#1b1612';
    ctx.fillRect(x - w / 2, y, w, 4);
    ctx.fillStyle = frac > 0.5 ? '#8fbf5a' : frac > 0.2 ? '#e0a63a' : '#c8402f';
    ctx.fillRect(x - w / 2, y, w * Math.max(0, frac), 4);
  }

  private drawSettlements(ui: UIState, inView: (x: number, y: number, pad?: number) => boolean): void {
    const { ctx, cam, s } = this;
    const size = Math.max(11, Math.min(34, cam.zoom * 2.1));
    for (const st of s.settlements) {
      if (!inView(st.x, st.y, 6)) continue;
      const [x, y] = cam.toScreen(st.x + 0.5, st.y + 0.5);
      const f = s.factions[st.owner];
      const capital = st.owner !== 0 && f.capitalId === st.id;
      if (ui.selSettlement === st.id) {
        ctx.strokeStyle = '#f2c94c';
        ctx.lineWidth = 2;
        ctx.beginPath();
        ctx.arc(x, y, SETTLEMENT_TIERS[st.tier].radius * cam.zoom, 0, Math.PI * 2);
        ctx.setLineDash([6, 5]);
        ctx.stroke();
        ctx.setLineDash([]);
        ctx.beginPath();
        ctx.arc(x, y, CAPTURE_SETTLEMENT_LAND * cam.zoom, 0, Math.PI * 2);
        ctx.strokeStyle = 'rgba(242,201,76,0.5)';
        ctx.stroke();
      }
      drawSettlement(ctx, x, y, size, st.tier, f.color, st.walls, st.wallHp, capital);
      if (st.walls > 0 && st.wallHp < 1e9) {
        const max = st.walls === 1 ? 400 : 1400;
        if (st.wallHp < max) this.hpBar(x, y + size * 0.9, size * 1.4, st.wallHp / max);
      }
      if (cam.zoom >= 2.2) {
        ctx.font = `${cam.zoom >= 5 ? 13 : 11}px Georgia, serif`;
        ctx.textAlign = 'center';
        const label = st.name;
        const ty = y - size * 1.25 - (capital ? 6 : 0);
        ctx.lineWidth = 3;
        ctx.strokeStyle = 'rgba(20,16,12,0.85)';
        ctx.strokeText(label, x, ty);
        ctx.fillStyle = st.owner ? '#f3ead2' : '#cfc6b0';
        ctx.fillText(label, x, ty);
      }
    }
  }

  private drawPaths(ui: UIState): void {
    const { ctx, cam, s } = this;
    for (const id of ui.selArmies) {
      const a = s.armies.get(id);
      if (!a || a.pathIdx >= a.path.length) continue;
      ctx.strokeStyle = a.stance === 'hold' ? 'rgba(243,234,210,0.75)' : 'rgba(230,90,60,0.85)';
      ctx.lineWidth = 2;
      ctx.setLineDash([6, 4]);
      ctx.beginPath();
      const p = armyPos(a);
      let [x, y] = cam.toScreen(p.x, p.y);
      ctx.moveTo(x, y);
      for (let k = a.pathIdx; k < a.path.length; k++) {
        const i = a.path[k];
        [x, y] = cam.toScreen((i % s.map.w) + 0.5, Math.floor(i / s.map.w) + 0.5);
        ctx.lineTo(x, y);
      }
      ctx.stroke();
      ctx.setLineDash([]);
    }
  }

  private smoothArmies(dt: number): void {
    const k = Math.min(1, dt * 12);
    for (const a of this.s.armies.values()) {
      const p = armyPos(a);
      const d = this.disp.get(a.id);
      if (!d || Math.abs(d.x - p.x) + Math.abs(d.y - p.y) > 4) this.disp.set(a.id, { x: p.x, y: p.y });
      else {
        d.x += (p.x - d.x) * k;
        d.y += (p.y - d.y) * k;
      }
    }
    if (this.disp.size > this.s.armies.size * 2 + 50) for (const id of this.disp.keys()) if (!this.s.armies.has(id)) this.disp.delete(id);
  }

  /** Schermpositie van een leger (zoals getekend), voor selectie met de muis. */
  armyScreenPos(a: Army): [number, number] {
    const d = this.disp.get(a.id) ?? armyPos(a);
    return this.cam.toScreen(d.x, d.y);
  }

  armyTokenSize(): number {
    return Math.max(16, Math.min(34, 12 + this.cam.zoom * 2));
  }

  private drawArmies(ui: UIState, inView: (x: number, y: number) => boolean, time: number): void {
    const { ctx, s } = this;
    const w = this.armyTokenSize();
    const h = w * 1.18;
    const list: Army[] = [];
    for (const a of s.armies.values()) {
      if (!a.visible || a.garrisonOf >= 0) continue;
      const p = armyPos(a);
      if (!inView(p.x, p.y)) continue;
      list.push(a);
    }
    list.sort((a, b) => armyPos(a).y - armyPos(b).y);
    for (const a of list) {
      const [x, y0] = this.armyScreenPos(a);
      const y = y0 - h * 0.35;
      const f = s.factions[a.owner];
      const sel = ui.selArmies.includes(a.id);
      const routing = a.routTicks > 0;
      // Schaduw
      ctx.fillStyle = 'rgba(0,0,0,0.35)';
      ctx.beginPath();
      ctx.ellipse(x, y0 + 2, w * 0.45, w * 0.16, 0, 0, Math.PI * 2);
      ctx.fill();
      if (sel) {
        ctx.strokeStyle = '#f2c94c';
        ctx.lineWidth = 3;
        ctx.beginPath();
        ctx.ellipse(x, y0 + 2, w * 0.6, w * 0.24, 0, 0, Math.PI * 2);
        ctx.stroke();
      }
      const bob = a.pathIdx < a.path.length ? Math.sin(time * 10 + a.id) * 1.2 : 0;
      drawShield(ctx, x, y + bob, w, h, f.color, f.emblem, routing ? 0.55 : 1);
      // Eenheidsplaatje
      const pw = w * 0.62;
      ctx.fillStyle = 'rgba(243,234,210,0.95)';
      ctx.beginPath();
      ctx.roundRect(x - pw / 2, y + bob - pw * 0.42, pw, pw * 0.72, 3);
      ctx.fill();
      ctx.strokeStyle = '#1b1612';
      ctx.lineWidth = 1;
      ctx.stroke();
      drawUnitGlyph(ctx, dominantUnit(a), x, y + bob - pw * 0.06, pw * 0.62);
      // Aantal
      const n = Math.round(armySize(a));
      const label = n >= 1000 ? `${(n / 1000).toFixed(1)}k` : `${n}`;
      ctx.font = `bold ${Math.round(w * 0.38)}px Georgia, serif`;
      ctx.textAlign = 'center';
      const tw = ctx.measureText(label).width + 6;
      ctx.fillStyle = '#1b1612';
      ctx.fillRect(x - tw / 2, y + h * 0.42 + bob, tw, w * 0.44);
      ctx.fillStyle = '#f3ead2';
      ctx.fillText(label, x, y + h * 0.42 + w * 0.36 + bob);
      // Status: moraal/bevoorrading
      if (a.owner === s.playerId || sel) {
        const bw = w * 0.9;
        const by = y - h * 0.62 + bob;
        ctx.fillStyle = '#1b1612';
        ctx.fillRect(x - bw / 2, by, bw, 5);
        ctx.fillStyle = '#d8c27a';
        ctx.fillRect(x - bw / 2, by, bw * a.morale, 2);
        ctx.fillStyle = a.supply < 0.3 ? '#c8402f' : '#7fb0d8';
        ctx.fillRect(x - bw / 2, by + 3, bw * a.supply, 2);
      }
      if (a.stance !== 'hold' && !routing) {
        ctx.fillStyle = a.stance === 'plunder' ? '#e0a63a' : '#c8402f';
        ctx.beginPath();
        ctx.moveTo(x + w * 0.42, y - h * 0.5 + bob);
        ctx.lineTo(x + w * 0.7, y - h * 0.38 + bob);
        ctx.lineTo(x + w * 0.42, y - h * 0.26 + bob);
        ctx.fill();
      }
      if (routing) {
        ctx.fillStyle = '#f3ead2';
        ctx.fillRect(x + w * 0.4, y - h * 0.55, w * 0.3, w * 0.2);
      }
    }
  }

  private updateParticles(dt: number, inView: (x: number, y: number) => boolean): void {
    const { ctx, cam, s } = this;
    // Rook boven gevechten en belegeringen.
    for (const a of s.armies.values()) {
      if (!a.inCombat || !a.visible) continue;
      const p = armyPos(a);
      if (!inView(p.x, p.y) || Math.random() > 0.25) continue;
      this.particles.push({
        x: p.x + (Math.random() - 0.5) * 3,
        y: p.y + (Math.random() - 0.5) * 3,
        vx: (Math.random() - 0.5) * 0.3,
        vy: -0.6 - Math.random() * 0.5,
        life: 0,
        max: 1.6 + Math.random(),
        r: 0.4 + Math.random() * 0.5,
      });
    }
    if (this.particles.length > 600) this.particles.splice(0, this.particles.length - 600);
    for (let k = this.particles.length - 1; k >= 0; k--) {
      const q = this.particles[k];
      q.life += dt;
      if (q.life > q.max) {
        this.particles.splice(k, 1);
        continue;
      }
      q.x += q.vx * dt;
      q.y += q.vy * dt;
      const t = q.life / q.max;
      const [x, y] = cam.toScreen(q.x, q.y);
      ctx.fillStyle = `rgba(70,64,58,${0.45 * (1 - t)})`;
      ctx.beginPath();
      ctx.arc(x, y, (q.r + t * 1.2) * Math.max(3, cam.zoom), 0, Math.PI * 2);
      ctx.fill();
    }
  }

  private drawCursor(ui: UIState): void {
    const { ctx, cam, s } = this;
    const m = s.map;
    if (!m.inBounds(ui.hoverX, ui.hoverY)) return;
    const [x, y] = cam.toScreen(ui.hoverX, ui.hoverY);
    const z = cam.zoom;
    if (ui.mode.kind === 'build') {
      const ok = canPlace(s, s.playerId, ui.mode.type, ui.hoverX, ui.hoverY).ok;
      ctx.fillStyle = ok ? 'rgba(120,220,120,0.45)' : 'rgba(220,70,60,0.45)';
      ctx.fillRect(x, y, z, z);
      if (z >= 3) drawBuilding(ctx, ui.mode.type, x + z / 2, y + z / 2, Math.max(8, z), s.factions[s.playerId].color, false);
    } else if (ui.mode.kind === 'bridge') {
      const ok = canBridge(s, s.playerId, m.idx(ui.hoverX, ui.hoverY)).ok;
      ctx.fillStyle = ok ? 'rgba(120,220,120,0.5)' : 'rgba(220,70,60,0.45)';
      ctx.fillRect(x, y, z, z);
    } else if (ui.mode.kind === 'road') {
      ctx.fillStyle = 'rgba(176,150,108,0.8)';
      for (const i of ui.roadPreview) {
        const [rx, ry] = cam.toScreen(i % m.w, Math.floor(i / m.w));
        ctx.fillRect(rx + z * 0.25, ry + z * 0.25, z * 0.5, z * 0.5);
      }
      ctx.strokeStyle = '#f3ead2';
      ctx.strokeRect(x, y, z, z);
    } else if (ui.mode.kind === 'expand') {
      ctx.strokeStyle = '#f2c94c';
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.arc(x + z / 2, y + z / 2, 10, 0, Math.PI * 2);
      ctx.moveTo(x + z / 2 - 14, y + z / 2);
      ctx.lineTo(x + z / 2 + 14, y + z / 2);
      ctx.moveTo(x + z / 2, y + z / 2 - 14);
      ctx.lineTo(x + z / 2, y + z / 2 + 14);
      ctx.stroke();
    } else if (z >= 6) {
      ctx.strokeStyle = 'rgba(243,234,210,0.5)';
      ctx.lineWidth = 1;
      ctx.strokeRect(x + 0.5, y + 0.5, z - 1, z - 1);
    }
  }

  /** Minikaart: terrein + territorium verkleind, met kader van het beeld. */
  drawMinimap(mini: HTMLCanvasElement): void {
    const c = mini.getContext('2d')!;
    c.imageSmoothingEnabled = true;
    c.drawImage(this.terrain.canvas, 0, 0, mini.width, mini.height);
    c.drawImage(this.territory.canvas, 0, 0, mini.width, mini.height);
    const sx = mini.width / this.s.map.w;
    const sy = mini.height / this.s.map.h;
    for (const st of this.s.settlements) {
      if (!st.owner) continue;
      c.fillStyle = '#f3ead2';
      c.fillRect(st.x * sx - 1, st.y * sy - 1, 3, 3);
    }
    const [x0, y0] = this.cam.toWorld(0, 0);
    const [x1, y1] = this.cam.toWorld(this.cam.w, this.cam.h);
    c.strokeStyle = '#f2c94c';
    c.lineWidth = 1.5;
    c.strokeRect(x0 * sx, y0 * sy, (x1 - x0) * sx, (y1 - y0) * sy);
  }
}

