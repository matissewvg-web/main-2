import { fleetPos, fleetsOf } from '../sim/naval';
import { BuildingType, CAPTURE_SETTLEMENT_LAND, GRANARY, SETTLEMENT_TIERS, SUPPLY, TOWER, CASTLE, T } from '../config/balance';
import { armySize, dominantUnit } from '../sim/armies';
import { canBridge, canPlace } from '../sim/buildings';
import { isActive } from '../sim/economy';
import { canSimpleBuild } from '../sim/waves';
import { ArmyTemplate, canDeploy, canPlaceArmy, suppliedMap, templateMen } from '../sim/encircle';
import { Army, GameState, armyPos, atWar, allied, convoyPos } from '../sim/state';
import { Pt, frontArmies, lineSlots } from '../sim/fronts';
import { drawBuilding, drawLevelPips, drawSettlement, drawShield, drawUnitGlyph, rgb } from './icons';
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
  | { kind: 'expand'; pkg: number }
  | { kind: 'line'; pts: Pt[] }
  | { kind: 'plan'; frontId: number; pts: Pt[] }
  | { kind: 'trade'; from: number }
  | { kind: 'pickstart' }
  | { kind: 'sbuild'; type: 'city' | 'fort' | 'harbour' }
  | { kind: 'deploy'; preset: 'infanterie' | 'schutters' | 'ruiters' | 'gemengd' }
  | { kind: 'place'; tpl: number };

export interface UIState {
  selArmies: number[];
  selSettlement: number;
  selBuilding: number;
  mode: Mode;
  hoverX: number;
  hoverY: number;
  box: { x0: number; y0: number; x1: number; y1: number } | null;
  roadPreview: number[];
  /** Geselecteerde linie (-1 = geen). */
  selFront: number;
  /** Bevoorradingskaart tonen (B). */
  showSupply: boolean;
  /** Geselecteerde vloot (-1 = geen). */
  selFleet: number;
  /** Pijl die de speler nu met rechts-slepen tekent. */
  drawArrow?: Pt[] | null;
  /** Unit die nu gesleept wordt naar (x, y). */
  dragMove?: { id: number; x: number; y: number } | null;
  /** Territoriaal: deel van de troepen per aanval. */
  ratio?: number;
  /** Zelfgemaakte legersamenstellingen. */
  templates?: ArmyTemplate[];
}

/** Laatst geziene positie van een vijandelijk leger. */
interface Ghost {
  x: number;
  y: number;
  owner: number;
  size: number;
  unit: number;
  tick: number;
}
const GHOST_TICKS = 900;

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
  /** Inlichtingen: laatst geziene vijandelijke legers. */
  ghosts = new Map<number, Ghost>();
  /** Bevoorradingskaart: 1 pixel per tegel, af en toe herberekend. */
  private supplyCanvas: HTMLCanvasElement | null = null;
  private supplyTick = -1e9;
  private convoyDisp = new Map<number, { x: number; y: number }>();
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
    // Geen setTransform hier: de aanroeper zet de schaal voor scherpe schermen (devicePixelRatio).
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

    this.drawSupplyOverlay(ui, sx0, sy0, sx1, sy1);
    if (s.style === 'territoriaal') this.drawWaves();
    else if (s.style === 'strijd') this.drawPockets(sx0, sy0, sx1, sy1);
    else this.drawExpansions(inView);
    this.drawInfluencePreview(ui);
    this.drawRoutes(ui);
    this.drawBuildings(inView);
    this.drawSettlements(ui, inView);
    this.drawFronts(ui);
    this.drawPaths(ui);
    this.smoothArmies(dt);
    this.updateGhosts();
    this.drawGhosts(inView);
    this.drawConvoys(inView, dt);
    this.drawFleets(ui, inView, time);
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

  /** Strijd: afgesneden land (eigen = rood gearceerd, vijand = geel). */
  private drawPockets(sx0: number, sy0: number, sx1: number, sy1: number): void {
    const { ctx, cam, s } = this;
    const m = s.map;
    const sm = suppliedMap(s);
    const pid = s.playerId;
    const z = cam.zoom;
    const blink = 0.25 + 0.12 * Math.sin(performance.now() / 300);
    for (let y = sy0; y < sy1; y++)
      for (let x = sx0; x < sx1; x++) {
        const i = y * m.w + x;
        const o = m.owner[i];
        if (!o || sm[i]) continue;
        const mine = o === pid;
        if (!mine && !atWar(s, pid, o)) continue;
        const [px, py] = cam.toScreen(x, y);
        ctx.fillStyle = mine ? `rgba(220,50,40,${blink})` : 'rgba(242,201,76,0.28)';
        ctx.fillRect(px, py, z, z);
      }
  }

  /** Territoriaal: pijl per golf met het aantal troepen aan de kop. */
  private drawWaves(): void {
    const { ctx, cam, s } = this;
    const pid = s.playerId;
    const m = s.map;
    for (const f of s.factions) {
      if (!f.waves?.length || !f.alive) continue;
      const mine = f.id === pid;
      if (!mine && !atWar(s, pid, f.id)) continue;
      for (const w of f.waves) {
        let hx = 0;
        let hy = 0;
        let n = 0;
        const step = Math.max(1, Math.floor(w.frontier.length / 24));
        for (let k = 0; k < w.frontier.length; k += step) {
          const i = w.frontier[k];
          hx += i % m.w;
          hy += Math.floor(i / m.w);
          n++;
        }
        if (!n) continue;
        hx = hx / n + 0.5;
        hy = hy / n + 0.5;
        // Vijandelijke golven alleen als ze bij eigen land zijn.
        if (!mine && m.owner[m.idx(Math.floor(hx), Math.floor(hy))] !== pid && !w.frontier.some((i) => m.owner[i] === pid)) continue;
        const [x0, y0] = cam.toScreen(w.ox + 0.5, w.oy + 0.5);
        const [x1, y1] = cam.toScreen(hx, hy);
        const [x2, y2] = cam.toScreen(w.tx + 0.5, w.ty + 0.5);
        ctx.lineCap = 'round';
        ctx.strokeStyle = mine ? 'rgba(243,234,210,0.35)' : 'rgba(226,85,58,0.35)';
        ctx.lineWidth = 2;
        ctx.setLineDash([4, 5]);
        ctx.beginPath();
        ctx.moveTo(x1, y1);
        ctx.lineTo(x2, y2);
        ctx.stroke();
        ctx.setLineDash([]);
        ctx.strokeStyle = mine ? rgb(f.color, 1.3, 0.95) : 'rgba(226,85,58,0.9)';
        ctx.lineWidth = 3;
        ctx.beginPath();
        ctx.moveTo(x0, y0);
        ctx.lineTo(x1, y1);
        ctx.stroke();
        const a = Math.atan2(y1 - y0, x1 - x0);
        ctx.fillStyle = ctx.strokeStyle;
        ctx.beginPath();
        ctx.moveTo(x1 + Math.cos(a) * 8, y1 + Math.sin(a) * 8);
        ctx.lineTo(x1 + Math.cos(a + 2.4) * 8, y1 + Math.sin(a + 2.4) * 8);
        ctx.lineTo(x1 + Math.cos(a - 2.4) * 8, y1 + Math.sin(a - 2.4) * 8);
        ctx.closePath();
        ctx.fill();
        ctx.font = 'bold 12px Georgia, serif';
        ctx.textAlign = 'center';
        const label = String(Math.round(w.troops));
        ctx.lineWidth = 3;
        ctx.strokeStyle = 'rgba(20,16,10,0.85)';
        ctx.strokeText(label, x1, y1 - 10);
        ctx.fillStyle = mine ? '#f3ead2' : '#ffb4a0';
        ctx.fillText(label, x1, y1 - 10);
      }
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

  /** Toon de bevoorradingskaart (B, of automatisch bij een geselecteerd eigen leger). */
  supplyVisible(ui: UIState): boolean {
    if (ui.showSupply) return true;
    return ui.selArmies.some((id) => {
      const a = this.s.armies.get(id);
      return !!a && a.owner === this.s.playerId && a.garrisonOf < 0;
    });
  }

  private drawSupplyOverlay(ui: UIState, sx0: number, sy0: number, sx1: number, sy1: number): void {
    const { ctx, cam, s } = this;
    if (!this.supplyVisible(ui) || sx1 <= sx0 || sy1 <= sy0) return;
    const m = s.map;
    if (!this.supplyCanvas) {
      this.supplyCanvas = document.createElement('canvas');
      this.supplyCanvas.width = m.w;
      this.supplyCanvas.height = m.h;
    }
    if (s.tick - this.supplyTick >= 10 || this.supplyTick > s.tick) {
      this.supplyTick = s.tick;
      const c = this.supplyCanvas.getContext('2d')!;
      const img = c.createImageData(m.w, m.h);
      const d = img.data;
      const pid = s.playerId;
      for (let i = 0; i < m.size; i++) {
        if (!m.passable(i)) continue;
        const o = m.owner[i];
        let r = 0;
        let g = 0;
        let b = 0;
        let a = 0;
        if (o === pid) {
          const k = s.supplyCost[i] / SUPPLY.range;
          if (k <= 0.6) [r, g, b, a] = [70, 210, 70, 105];
          else if (k <= 1) [r, g, b, a] = [245, 205, 40, 125];
          else [r, g, b, a] = [235, 50, 35, 140];
        } else if (o && allied(s, pid, o)) [r, g, b, a] = [60, 40, 30, 70];
        else [r, g, b, a] = [90, 10, 10, 125];
        d[i * 4] = r;
        d[i * 4 + 1] = g;
        d[i * 4 + 2] = b;
        d[i * 4 + 3] = a;
      }
      c.putImageData(img, 0, 0);
    }
    const [dx, dy] = cam.toScreen(sx0, sy0);
    ctx.imageSmoothingEnabled = false;
    ctx.drawImage(this.supplyCanvas, sx0, sy0, sx1 - sx0, sy1 - sy0, dx, dy, (sx1 - sx0) * cam.zoom, (sy1 - sy0) * cam.zoom);
    // Voorraadschuren: herstelzone.
    ctx.strokeStyle = 'rgba(243,234,210,0.75)';
    ctx.setLineDash([4, 4]);
    for (const b of s.buildings.values()) {
      if (b.type !== 'granary' || b.owner !== s.playerId || !isActive(b)) continue;
      const [x, y] = cam.toScreen(b.x + 0.5, b.y + 0.5);
      ctx.beginPath();
      ctx.arc(x, y, (GRANARY.radius + b.level) * cam.zoom, 0, Math.PI * 2);
      ctx.stroke();
    }
    ctx.setLineDash([]);
  }

  /** Eigen handelsroutes als stippellijn; de geselecteerde nederzetting licht op. */
  private drawRoutes(ui: UIState): void {
    const { ctx, cam, s } = this;
    const m = s.map;
    for (const r of s.routes) {
      if (r.owner !== s.playerId || r.path.length < 2) continue;
      const sel = ui.selSettlement === r.from || ui.selSettlement === r.to;
      ctx.strokeStyle = r.status === 'ok' ? (sel ? 'rgba(242,201,76,0.95)' : 'rgba(242,201,76,0.5)') : 'rgba(220,70,50,0.8)';
      ctx.lineWidth = sel ? 2.5 : 1.5;
      ctx.setLineDash([6, 5]);
      ctx.beginPath();
      const st = s.settlements[r.from];
      let [x, y] = cam.toScreen(st.x + 0.5, st.y + 0.5);
      ctx.moveTo(x, y);
      for (const i of r.path) {
        [x, y] = cam.toScreen((i % m.w) + 0.5, Math.floor(i / m.w) + 0.5);
        ctx.lineTo(x, y);
      }
      ctx.stroke();
      ctx.setLineDash([]);
    }
    // Handelsmodus: lijn van de nederzetting naar de muis.
    if (ui.mode.kind === 'trade') {
      const st = s.settlements[ui.mode.from];
      const [x0, y0] = cam.toScreen(st.x + 0.5, st.y + 0.5);
      const [x1, y1] = cam.toScreen(ui.hoverX + 0.5, ui.hoverY + 0.5);
      ctx.strokeStyle = '#f2c94c';
      ctx.lineWidth = 2;
      ctx.setLineDash([8, 6]);
      ctx.beginPath();
      ctx.moveTo(x0, y0);
      ctx.lineTo(x1, y1);
      ctx.stroke();
      ctx.setLineDash([]);
    }
  }

  /** Karavanen (goud) en bevoorradingskonvooien (zakken) als kleine wagens. */
  /** Vloten: romp met zeil in de huiskleur, aantal schepen erbij. */
  private drawFleets(ui: UIState, inView: (x: number, y: number) => boolean, time: number): void {
    const { ctx, cam, s } = this;
    const z = this.armyTokenSize() * 1.15;
    for (const fl of fleetsOf(s).values()) {
      if (!fl.visible) continue;
      const p = fleetPos(fl);
      if (!inView(p.x, p.y)) continue;
      const [x, y0] = cam.toScreen(p.x, p.y);
      const y = y0 + Math.sin(time * 2 + fl.id) * 1.2;
      const f = s.factions[fl.owner];
      const sel = ui.selFleet === fl.id;
      if (sel && fl.pathIdx < fl.path.length) {
        ctx.strokeStyle = 'rgba(200,230,255,0.8)';
        ctx.lineWidth = 2;
        ctx.setLineDash([5, 4]);
        ctx.beginPath();
        ctx.moveTo(x, y0);
        for (let k = fl.pathIdx; k < fl.path.length; k += 2) {
          const i = fl.path[k];
          const [px, py] = cam.toScreen((i % s.map.w) + 0.5, Math.floor(i / s.map.w) + 0.5);
          ctx.lineTo(px, py);
        }
        ctx.stroke();
        ctx.setLineDash([]);
      }
      // Kielzog
      ctx.fillStyle = 'rgba(230,240,250,0.35)';
      ctx.beginPath();
      ctx.ellipse(x, y + z * 0.35, z * 0.75, z * 0.18, 0, 0, Math.PI * 2);
      ctx.fill();
      if (sel) {
        ctx.strokeStyle = '#f2c94c';
        ctx.lineWidth = 3;
        ctx.beginPath();
        ctx.ellipse(x, y + z * 0.35, z * 0.95, z * 0.32, 0, 0, Math.PI * 2);
        ctx.stroke();
      }
      // Romp
      ctx.fillStyle = '#1b1612';
      ctx.beginPath();
      ctx.moveTo(x - z * 0.7, y + z * 0.05);
      ctx.lineTo(x + z * 0.7, y + z * 0.05);
      ctx.lineTo(x + z * 0.45, y + z * 0.38);
      ctx.lineTo(x - z * 0.45, y + z * 0.38);
      ctx.closePath();
      ctx.fill();
      ctx.fillStyle = '#7a5232';
      ctx.fillRect(x - z * 0.55, y + z * 0.08, z * 1.1, z * 0.18);
      // Mast en zeil
      ctx.fillStyle = '#3a2a1c';
      ctx.fillRect(x - 1, y - z * 0.75, 2, z * 0.8);
      ctx.fillStyle = rgb(f.color);
      ctx.strokeStyle = '#1b1612';
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.moveTo(x - z * 0.4, y - z * 0.65);
      ctx.quadraticCurveTo(x, y - z * 0.5, x + z * 0.4, y - z * 0.65);
      ctx.lineTo(x + z * 0.4, y - z * 0.05);
      ctx.quadraticCurveTo(x, y + z * 0.05, x - z * 0.4, y - z * 0.05);
      ctx.closePath();
      ctx.fill();
      ctx.stroke();
      // Aantal schepen
      ctx.font = `bold ${Math.round(z * 0.55)}px sans-serif`;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.lineWidth = 3;
      ctx.strokeStyle = '#1b1612';
      ctx.strokeText(String(fl.ships), x + z * 0.75, y - z * 0.6);
      ctx.fillStyle = fl.inCombat ? '#ff8a6a' : '#f3ead2';
      ctx.fillText(String(fl.ships), x + z * 0.75, y - z * 0.6);
      if (fl.owner !== s.playerId && s.playerId && atWar(s, fl.owner, s.playerId)) {
        ctx.strokeStyle = '#e2553a';
        ctx.lineWidth = 1.5;
        ctx.strokeRect(x - z * 0.8, y - z * 0.85, z * 1.6, z * 1.3);
      }
    }
  }

  fleetAt(sx: number, sy: number): number {
    const { cam, s } = this;
    const z = this.armyTokenSize() * 1.15;
    let best = -1;
    let bd = z * z;
    for (const fl of fleetsOf(s).values()) {
      if (!fl.visible) continue;
      const p = fleetPos(fl);
      const [x, y] = cam.toScreen(p.x, p.y);
      const d = (x - sx) ** 2 + (y - sy + z * 0.2) ** 2;
      if (d < bd) {
        bd = d;
        best = fl.id;
      }
    }
    return best;
  }

  private drawConvoys(inView: (x: number, y: number) => boolean, dt: number): void {
    const { ctx, cam, s } = this;
    const z = Math.max(7, Math.min(16, cam.zoom * 1.1));
    const k = Math.min(1, dt * 12);
    for (const id of this.convoyDisp.keys()) if (!s.convoys.has(id)) this.convoyDisp.delete(id);
    for (const c of s.convoys.values()) {
      const p = convoyPos(c);
      let d = this.convoyDisp.get(c.id);
      if (!d || Math.abs(d.x - p.x) + Math.abs(d.y - p.y) > 3) this.convoyDisp.set(c.id, (d = { ...p }));
      d.x += (p.x - d.x) * k;
      d.y += (p.y - d.y) * k;
      if (!c.visible || !inView(d.x, d.y)) continue;
      const [x, y] = cam.toScreen(d.x, d.y);
      const f = s.factions[c.owner];
      // Bevoorradingskonvooi: dunne lijn naar het doel-leger.
      if (c.kind === 'supply' && c.owner === s.playerId) {
        const a = s.armies.get(c.armyId);
        if (a) {
          const ap = armyPos(a);
          const [ax, ay] = cam.toScreen(ap.x, ap.y);
          ctx.strokeStyle = 'rgba(200,170,110,0.6)';
          ctx.lineWidth = 1;
          ctx.setLineDash([3, 4]);
          ctx.beginPath();
          ctx.moveTo(x, y);
          ctx.lineTo(ax, ay);
          ctx.stroke();
          ctx.setLineDash([]);
        }
      }
      const enemy = c.owner !== s.playerId && atWar(s, s.playerId, c.owner);
      ctx.fillStyle = '#1b1612';
      ctx.fillRect(x - z * 0.7 - 1, y - z * 0.45 - 1, z * 1.4 + 2, z * 0.7 + 2);
      ctx.fillStyle = rgb(f.color);
      ctx.fillRect(x - z * 0.7, y - z * 0.45, z * 1.4, z * 0.7);
      ctx.fillStyle = c.kind === 'trade' ? '#f2c94c' : '#c8a66e';
      ctx.fillRect(x - z * 0.45, y - z * 0.75, z * 0.9, z * 0.4);
      ctx.fillStyle = '#1b1612';
      ctx.beginPath();
      ctx.arc(x - z * 0.4, y + z * 0.3, z * 0.2, 0, Math.PI * 2);
      ctx.arc(x + z * 0.4, y + z * 0.3, z * 0.2, 0, Math.PI * 2);
      ctx.fill();
      if (enemy) {
        ctx.strokeStyle = '#e2553a';
        ctx.lineWidth = 1.5;
        ctx.beginPath();
        ctx.arc(x, y, z * 1.1, 0, Math.PI * 2);
        ctx.stroke();
      }
    }
  }

  private drawInfluencePreview(ui: UIState): void {
    const { ctx, cam } = this;
    if (ui.mode.kind !== 'build') return;
    const t = ui.mode.type;
    const r = t === 'tower' ? TOWER.radius[1] : t === 'castle' ? CASTLE.radius[1] : t === 'granary' ? GRANARY.radius + 1 : 0;
    if (!r) return;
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
    const size = Math.max(7, Math.min(30, cam.zoom * 1.35));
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
      if (b.level > 1 && cam.zoom >= 5 && b.buildLeft === 0) drawLevelPips(ctx, x, y, size, b.level);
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
      for (const w of a.waypoints) {
        [x, y] = cam.toScreen(w.x + 0.5, w.y + 0.5);
        ctx.lineTo(x, y);
      }
      ctx.stroke();
      ctx.setLineDash([]);
      for (const w of a.waypoints) {
        [x, y] = cam.toScreen(w.x + 0.5, w.y + 0.5);
        ctx.fillStyle = 'rgba(243,234,210,0.9)';
        ctx.beginPath();
        ctx.arc(x, y, 3, 0, Math.PI * 2);
        ctx.fill();
      }
    }
    // Getekende marsroute (rechts-slepen): pijl langs de resterende tussenpunten.
    for (const id of ui.selArmies) {
      const a = s.armies.get(id);
      if (!a || !a.waypoints.length || a.frontId >= 0) continue;
      const p = armyPos(a);
      const pts: Pt[] = [{ x: p.x - 0.5, y: p.y - 0.5 }];
      if (a.target) pts.push(a.target);
      for (const w of a.waypoints) pts.push(w);
      this.arrow(pts, 'rgba(242,201,76,0.85)');
    }
    if (ui.drawArrow && ui.drawArrow.length >= 2) this.arrow(ui.drawArrow, '#f2c94c');
    // Achtervolgen / versterken: lijn naar het doelleger.
    for (const id of ui.selArmies) {
      const a = s.armies.get(id);
      if (!a) continue;
      const t = a.followId >= 0 ? s.armies.get(a.followId) : a.joinId >= 0 ? s.armies.get(a.joinId) : undefined;
      if (!t || !t.visible) continue;
      const [x0, y0] = this.armyScreenPos(a);
      const [x1, y1] = this.armyScreenPos(t);
      ctx.strokeStyle = a.followId >= 0 ? 'rgba(230,70,50,0.9)' : 'rgba(120,200,120,0.9)';
      ctx.lineWidth = 2;
      ctx.setLineDash([2, 4]);
      ctx.beginPath();
      ctx.moveTo(x0, y0);
      ctx.lineTo(x1, y1);
      ctx.stroke();
      ctx.setLineDash([]);
    }
  }

  // -------------------------------------------------------------------------
  // Linies en plannen

  private polyline(pts: Pt[], color: string, width: number, dash: number[] = []): void {
    const { ctx, cam } = this;
    if (pts.length < 1) return;
    ctx.beginPath();
    pts.forEach((p, k) => {
      const [x, y] = cam.toScreen(p.x + 0.5, p.y + 0.5);
      if (k) ctx.lineTo(x, y);
      else ctx.moveTo(x, y);
    });
    ctx.setLineDash(dash);
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    ctx.strokeStyle = 'rgba(20,16,12,0.7)';
    ctx.lineWidth = width + 3;
    ctx.stroke();
    ctx.strokeStyle = color;
    ctx.lineWidth = width;
    ctx.stroke();
    ctx.setLineDash([]);
  }

  private arrow(pts: Pt[], color: string): void {
    const { ctx, cam } = this;
    if (pts.length < 2) return;
    this.polyline(pts, color, 4);
    const a = pts[pts.length - 2];
    const b = pts[pts.length - 1];
    const [x0, y0] = cam.toScreen(a.x + 0.5, a.y + 0.5);
    const [x1, y1] = cam.toScreen(b.x + 0.5, b.y + 0.5);
    const ang = Math.atan2(y1 - y0, x1 - x0);
    const L = 16;
    ctx.fillStyle = color;
    ctx.strokeStyle = 'rgba(20,16,12,0.8)';
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    ctx.moveTo(x1 + Math.cos(ang) * 4, y1 + Math.sin(ang) * 4);
    ctx.lineTo(x1 - Math.cos(ang - 0.45) * L, y1 - Math.sin(ang - 0.45) * L);
    ctx.lineTo(x1 - Math.cos(ang + 0.45) * L, y1 - Math.sin(ang + 0.45) * L);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();
  }

  private drawFronts(ui: UIState): void {
    const { ctx, cam, s } = this;
    const pid = s.playerId;
    const f = s.factions[pid];
    if (!f) return;
    const col = `rgb(${f.color.join(',')})`;
    for (const fr of s.fronts) {
      if (fr.owner !== pid) continue;
      const sel = ui.selFront === fr.id;
      this.polyline(fr.points, sel ? '#f2c94c' : col, sel ? 5 : 4, fr.attacking ? [8, 6] : []);
      const list = frontArmies(s, fr);
      for (const p of lineSlots(fr.points, list.length)) {
        const [x, y] = cam.toScreen(p.x + 0.5, p.y + 0.5);
        ctx.fillStyle = '#f3ead2';
        ctx.strokeStyle = '#1b1612';
        ctx.lineWidth = 1.5;
        ctx.beginPath();
        ctx.arc(x, y, 4, 0, Math.PI * 2);
        ctx.fill();
        ctx.stroke();
      }
      const [lx, ly] = cam.toScreen(fr.points[0].x + 0.5, fr.points[0].y + 0.5);
      ctx.font = 'bold 12px Georgia, serif';
      ctx.textAlign = 'left';
      const label = `${fr.name} (${list.length})`;
      const tw = ctx.measureText(label).width;
      ctx.fillStyle = 'rgba(27,22,18,0.8)';
      ctx.fillRect(lx + 6, ly - 20, tw + 8, 16);
      ctx.fillStyle = sel ? '#f2c94c' : '#f3ead2';
      ctx.fillText(label, lx + 10, ly - 8);
      if (fr.plan) this.arrow(fr.plan, fr.attacking ? '#e2553a' : 'rgba(226,85,58,0.75)');
    }
    // Tekenen: voorvertoning met het muispunt erbij.
    const mode = ui.mode;
    if (mode.kind === 'line' || mode.kind === 'plan') {
      const pts = [...mode.pts];
      if (s.map.inBounds(ui.hoverX, ui.hoverY)) pts.push({ x: ui.hoverX, y: ui.hoverY });
      if (mode.kind === 'line') this.polyline(pts, '#f2c94c', 3, [6, 4]);
      else this.arrow(pts, '#e2553a');
      for (const p of mode.pts) {
        const [x, y] = cam.toScreen(p.x + 0.5, p.y + 0.5);
        ctx.fillStyle = '#f2c94c';
        ctx.beginPath();
        ctx.arc(x, y, 4, 0, Math.PI * 2);
        ctx.fill();
      }
    }
  }

  // -------------------------------------------------------------------------
  // Inlichtingen

  private updateGhosts(): void {
    const s = this.s;
    const pid = s.playerId;
    if (!pid) return;
    for (const a of s.armies.values()) {
      if (a.owner === pid || !a.owner || a.garrisonOf >= 0) continue;
      if (a.visible) {
        const p = armyPos(a);
        this.ghosts.set(a.id, { x: p.x, y: p.y, owner: a.owner, size: armySize(a), unit: dominantUnit(a), tick: s.tick });
      }
    }
    for (const [id, g] of this.ghosts) if (s.tick - g.tick > GHOST_TICKS) this.ghosts.delete(id);
  }

  private drawGhosts(inView: (x: number, y: number) => boolean): void {
    const { ctx, s } = this;
    const w = this.armyTokenSize() * 0.8;
    for (const [id, g] of this.ghosts) {
      const a = s.armies.get(id);
      if (a && a.visible) continue;
      if (!inView(g.x, g.y)) continue;
      const age = (s.tick - g.tick) / GHOST_TICKS;
      const [x, y] = this.cam.toScreen(g.x, g.y);
      ctx.globalAlpha = 0.55 * (1 - age) + 0.15;
      drawShield(ctx, x, y - w * 0.4, w, w * 1.18, s.factions[g.owner].color, s.factions[g.owner].emblem, 0.6);
      ctx.font = `bold ${Math.round(w * 0.36)}px Georgia, serif`;
      ctx.textAlign = 'center';
      ctx.fillStyle = '#1b1612';
      ctx.fillText(`~${Math.round(g.size)}?`, x, y + w * 0.55);
      ctx.globalAlpha = 1;
    }
  }

  /** Laatst gezien-info voor de tooltip. */
  ghostAt(sx: number, sy: number): Ghost | null {
    const w = this.armyTokenSize();
    for (const [id, g] of this.ghosts) {
      const a = this.s.armies.get(id);
      if (a && a.visible) continue;
      const [x, y] = this.cam.toScreen(g.x, g.y);
      if (Math.hypot(sx - x, sy - (y - w * 0.3)) < w * 0.6) return g;
    }
    return null;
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

  /** Mini-tegels: units als kleine vierkantjes van één tegel (Territoriaal en Strijd). */
  /** Kleine tegels i.p.v. gewone legertokens (uitgeschakeld: legers zijn gewone tokens). */
  miniUnits(): boolean {
    return false;
  }

  miniSize(): number {
    return Math.max(8, this.cam.zoom * 0.92);
  }

  armyTokenSize(): number {
    return Math.max(16, Math.min(34, 12 + this.cam.zoom * 2));
  }

  private drawMiniUnits(ui: UIState, inView: (x: number, y: number) => boolean): void {
    const { ctx, s } = this;
    const z = this.miniSize();
    const pid = s.playerId;
    for (const a of s.armies.values()) {
      if (!a.visible || a.garrisonOf >= 0) continue;
      const p = armyPos(a);
      if (!inView(p.x, p.y)) continue;
      const [x, y] = this.armyScreenPos(a);
      const f = s.factions[a.owner];
      const sel = ui.selArmies.includes(a.id);
      const n = armySize(a);
      // Grotere units een tikje groter (tot 1,5 tegel).
      const w = z * Math.min(1.5, 0.8 + Math.sqrt(n) / 25);
      const hostile = a.owner !== pid && pid && (!a.owner || atWar(s, a.owner, pid));
      ctx.fillStyle = 'rgba(0,0,0,0.4)';
      ctx.fillRect(x - w / 2 + 1.5, y - w / 2 + 2, w, w);
      ctx.fillStyle = rgb(f.color, a.routTicks > 0 ? 0.55 : 1);
      ctx.fillRect(x - w / 2, y - w / 2, w, w);
      ctx.lineWidth = sel ? 2.5 : 1.2;
      ctx.strokeStyle = sel ? '#f2c94c' : hostile ? '#e2553a' : '#1b1612';
      ctx.strokeRect(x - w / 2, y - w / 2, w, w);
      if (w >= 12) {
        ctx.fillStyle = 'rgba(243,234,210,0.92)';
        ctx.fillRect(x - w * 0.36, y - w * 0.36, w * 0.72, w * 0.72);
        drawUnitGlyph(ctx, dominantUnit(a), x, y, w * 0.6);
      }
      if (w >= 16 || sel) {
        const label = n >= 1000 ? `${(n / 1000).toFixed(1)}k` : `${Math.round(n)}`;
        ctx.font = `bold ${Math.max(9, Math.round(w * 0.36))}px Georgia, serif`;
        ctx.textAlign = 'center';
        ctx.lineWidth = 3;
        ctx.strokeStyle = 'rgba(20,16,10,0.9)';
        ctx.strokeText(label, x, y + w / 2 + Math.max(9, w * 0.36));
        ctx.fillStyle = '#f3ead2';
        ctx.fillText(label, x, y + w / 2 + Math.max(9, w * 0.36));
      }
      // Moraal-streepje voor eigen units.
      if (a.owner === pid && w >= 10) {
        ctx.fillStyle = '#1b1612';
        ctx.fillRect(x - w / 2, y - w / 2 - 4, w, 3);
        ctx.fillStyle = a.supply < 0.3 ? '#c8402f' : '#d8c27a';
        ctx.fillRect(x - w / 2, y - w / 2 - 4, w * a.morale, 3);
      }
      if (a.inCombat && w >= 10) {
        ctx.fillStyle = '#e2553a';
        ctx.beginPath();
        ctx.arc(x + w / 2, y - w / 2, Math.max(2.5, w * 0.14), 0, Math.PI * 2);
        ctx.fill();
      }
    }
    // Sleepvoorbeeld: lijn van de geselecteerde units naar het doel.
    const dm = ui.dragMove;
    if (dm) {
      const [tx, ty] = this.cam.toScreen(dm.x + 0.5, dm.y + 0.5);
      ctx.strokeStyle = 'rgba(242,201,76,0.85)';
      ctx.lineWidth = 2;
      ctx.setLineDash([5, 4]);
      for (const id of ui.selArmies.includes(dm.id) ? ui.selArmies : [dm.id]) {
        const a = s.armies.get(id);
        if (!a) continue;
        const [x, y] = this.armyScreenPos(a);
        ctx.beginPath();
        ctx.moveTo(x, y);
        ctx.lineTo(tx, ty);
        ctx.stroke();
      }
      ctx.setLineDash([]);
      ctx.strokeRect(tx - z / 2, ty - z / 2, z, z);
    }
  }

  private drawArmies(ui: UIState, inView: (x: number, y: number) => boolean, time: number): void {
    if (this.miniUnits()) return this.drawMiniUnits(ui, inView);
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
      // Ingescheept: transportschip onder het leger.
      if (s.map.terrain[s.map.idx(a.x, a.y)] === T.Water) {
        ctx.fillStyle = '#1b1612';
        ctx.beginPath();
        ctx.moveTo(x - w * 0.75, y0 - w * 0.12);
        ctx.lineTo(x + w * 0.75, y0 - w * 0.12);
        ctx.lineTo(x + w * 0.5, y0 + w * 0.22);
        ctx.lineTo(x - w * 0.5, y0 + w * 0.22);
        ctx.closePath();
        ctx.fill();
        ctx.fillStyle = '#8a6040';
        ctx.fillRect(x - w * 0.6, y0 - w * 0.09, w * 1.2, w * 0.12);
      }
      if (sel) {
        ctx.strokeStyle = '#f2c94c';
        ctx.lineWidth = 3;
        ctx.beginPath();
        ctx.ellipse(x, y0 + 2, w * 0.6, w * 0.24, 0, 0, Math.PI * 2);
        ctx.stroke();
      } else if (a.owner !== s.playerId && s.playerId) {
        const war = !a.owner || atWar(s, a.owner, s.playerId);
        const ally = allied(s, a.owner, s.playerId);
        if (war || ally) {
          ctx.strokeStyle = ally ? 'rgba(110,200,110,0.9)' : 'rgba(220,60,45,0.9)';
          ctx.lineWidth = 2;
          ctx.beginPath();
          ctx.ellipse(x, y0 + 2, w * 0.55, w * 0.21, 0, 0, Math.PI * 2);
          ctx.stroke();
        }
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
      if (a.owner === s.playerId && s.factions[a.owner].rallyArmy === a.id) {
        // Verzamelleger: ster.
        const sx = x - w * 0.55;
        const sy = y - h * 0.42 + bob;
        const r = w * 0.18;
        ctx.fillStyle = '#f2c94c';
        ctx.strokeStyle = '#1b1612';
        ctx.lineWidth = 1;
        ctx.beginPath();
        for (let k = 0; k < 10; k++) {
          const rr = k % 2 ? r * 0.45 : r;
          const an = -Math.PI / 2 + (k * Math.PI) / 5;
          if (k) ctx.lineTo(sx + Math.cos(an) * rr, sy + Math.sin(an) * rr);
          else ctx.moveTo(sx + Math.cos(an) * rr, sy + Math.sin(an) * rr);
        }
        ctx.closePath();
        ctx.fill();
        ctx.stroke();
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
    } else if (ui.mode.kind === 'place') {
      const tp = ui.templates?.[ui.mode.tpl];
      if (!tp) return;
      const ok = canPlaceArmy(s, s.playerId, ui.hoverX, ui.hoverY, tp.comp).ok;
      ctx.fillStyle = ok ? 'rgba(120,220,120,0.5)' : 'rgba(220,70,60,0.45)';
      ctx.fillRect(x, y, z, z);
      ctx.strokeStyle = '#f3ead2';
      ctx.lineWidth = 1;
      ctx.strokeRect(x, y, z, z);
      ctx.fillStyle = '#f3ead2';
      ctx.font = 'bold 12px Georgia, serif';
      ctx.textAlign = 'center';
      ctx.fillText(`${tp.name} · ${templateMen(tp.comp)}`, x + z / 2, y - 6);
    } else if (ui.mode.kind === 'deploy') {
      const amt = Math.floor((s.factions[s.playerId].troops ?? 0) * (ui.ratio ?? 0.5));
      const ok = canDeploy(s, s.playerId, ui.hoverX, ui.hoverY, amt).ok;
      ctx.strokeStyle = ok ? 'rgba(120,220,120,0.9)' : 'rgba(220,70,60,0.9)';
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.arc(x + z / 2, y + z / 2, Math.max(8, z * 1.2), 0, Math.PI * 2);
      ctx.stroke();
      ctx.fillStyle = '#f3ead2';
      ctx.font = 'bold 12px Georgia, serif';
      ctx.textAlign = 'center';
      ctx.fillText(String(amt), x + z / 2, y - 8);
    } else if (ui.mode.kind === 'sbuild') {
      const ok = canSimpleBuild(s, s.playerId, ui.mode.type, ui.hoverX, ui.hoverY).ok;
      ctx.fillStyle = ok ? 'rgba(120,220,120,0.45)' : 'rgba(220,70,60,0.45)';
      const r = ui.mode.type === 'fort' ? 3 : 1;
      ctx.fillRect(x - (r - 1) * z, y - (r - 1) * z, z * (2 * r - 1), z * (2 * r - 1));
      ctx.strokeStyle = '#f3ead2';
      ctx.strokeRect(x, y, z, z);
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
    } else if (ui.mode.kind === 'line' || ui.mode.kind === 'plan') {
      ctx.strokeStyle = ui.mode.kind === 'plan' ? '#e2553a' : '#f2c94c';
      ctx.lineWidth = 2;
      ctx.strokeRect(x, y, z, z);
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

