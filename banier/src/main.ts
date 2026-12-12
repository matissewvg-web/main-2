import './style.css';
import { AI, BuildingType, CULTURES, EMBLEM_COUNT, FACTION_STYLES, MAP_DEFAULTS, MAP_TYPES, PERKS, Perk, TICK_RATE, U, UNIT_COUNT, UnitId } from './config/balance';
import { drawShield } from './render/icons';
import { hashSeed } from './core/rng';
import { Camera, Mode, Renderer, UIState } from './render/renderer';
import { buildShip, fleetsOf, mergeFleets, orderFleet, splitFleet } from './sim/naval';
import {
  createArmy,
  armyName,
  mergeArmies,
  armySize,
  orderMove,
  recruit,
  hire,
  sortie,
  splitArmy,
  stationArmy,
} from './sim/armies';
import { ArmyTemplate, Preset, canDeploy, canPlaceArmy, defaultTemplates, deployArmy, placeArmy, templateStep } from './sim/encircle';
import { DesignerDraft, blankDraft, designerHtml } from './ui/designer';
import { annex, answerOffer, breakAlliance, canDeclareWar, declareWar, fairTribute, propose, releaseVassal } from './sim/diplomacy';
import { SimpleBuild, disbandToPool, simpleRecruit, canLand, canLaunch, cancelWave, launchLanding, launchWave, reachableByLand, simpleBuild, troops, canSimpleBuild } from './sim/waves';
import { TERR } from './config/balance';
import { canCreateRoute, canSendConvoy, createRoute, interceptPoint, removeRoute, sendConvoy } from './sim/convoys';
import { assignToFront, createFront, deleteFront, executePlan, getFront, setPlan, unassign } from './sim/fronts';
import { disbandLevies, raiseAllLevies, raiseLevy } from './sim/levy';
import { buildBridge, buildRoadTile, buildWalls, canRoad, demolish, growSettlement, placeBuilding, upgradeBuilding } from './sim/buildings';
import { ExRes, exchange, research } from './sim/economy';
import { NewGameOptions, newGame, startSpotProblem, step } from './sim/sim';
import { deserializeGame, saveMeta, serializeGame } from './sim/save';
import { listSaves, readSave, writeSave } from './ui/saveStore';
import { Army, Convoy, GameState, REL, allied, armyPos, atWar, convoyPos, log, setRelation } from './sim/state';
import { canStartExpansion, cancelExpansion, startExpansion } from './sim/territory';
import { Hud, esc } from './ui/hud';
import { BattleController, battlePromptHtml, battleResultHtml } from './ui/battleUi';
import { autoResolve, createBattle } from './battle/resolve';
import { cultureDesc, cultureName, retrain } from './sim/doctrine';
import { F } from './world/map';
import { Lang, setLang, tr } from './i18n';
import { HELP_EN } from './ui/helpEn';

const $ = <T extends HTMLElement>(id: string) => document.getElementById(id) as T;

class Game {
  s: GameState;
  cam = new Camera();
  ui: UIState = {
    selArmies: [],
    selSettlement: -1,
    selBuilding: -1,
    mode: { kind: 'select' },
    hoverX: -1,
    hoverY: -1,
    box: null,
    roadPreview: [],
    selFront: -1,
    showSupply: false,
    drawArrow: null,
    selFleet: -1,
    ratio: 0.5,
    templates: loadTemplates(),
  };
  diploOpen = false;
  /** Legersamensteller (null = dicht). */
  draft: DesignerDraft | null = null;
  renderer: Renderer;
  hud: Hud;
  speed = 1;
  paused = false;
  /** Startplek kiezen: wordt aangeroepen met de aangeklikte tegel. */
  pickStart: ((x: number, y: number) => void) | null = null;
  private acc = 0;
  private last = performance.now();
  private lastHud = 0;
  private lastMini = 0;
  private keys = new Set<string>();
  canvas = $<HTMLCanvasElement>('view');
  ctx = this.canvas.getContext('2d')!;
  /** Geleide veldslag (null = de kaart). */
  battle: BattleController | null = null;
  private promptOpen = false;
  private mini = $<HTMLCanvasElement>('minimap');
  private drag: { sx: number; sy: number; cx: number; cy: number; moved: boolean; box: boolean; button: number; moveArmy?: number } | null = null;
  /** Units plaatsen door te slepen: laatst geplaatste tegel. */
  private raf = 0;
  stopped = false;

  private lastAutoSave = 0;
  private saving = false;

  constructor(s: GameState) {
    this.s = s;
    this.lastAutoSave = s.tick;
    this.renderer = new Renderer(s, this.ctx, this.cam);
    this.hud = new Hud(this);
    this.resize();
    const cap = s.settlements[s.factions[s.playerId]?.capitalId ?? 0];
    this.cam.cx = cap ? cap.x + 0.5 : s.map.w / 2;
    this.cam.cy = cap ? cap.y + 0.5 : s.map.h / 2;
    this.cam.zoom = 7;
    this.hud.forceRefresh();
    this.raf = requestAnimationFrame((t) => this.frame(t));
  }

  /** Slaat het spel op (IndexedDB). Niet tijdens een geleide veldslag. */
  async save(slot: 'auto' | 'manual'): Promise<void> {
    if (this.saving || this.battle) {
      if (slot === 'manual') this.hud.toast(tr('Opslaan kan niet tijdens een veldslag.', 'Cannot save during a battle.'));
      return;
    }
    this.saving = true;
    try {
      await writeSave(slot, saveMeta(this.s), serializeGame(this.s));
      if (slot === 'manual') this.hud.toast(tr('Spel opgeslagen.', 'Game saved.'));
    } catch (err) {
      this.hud.toast(tr('Opslaan mislukt: ', 'Saving failed: ') + String(err));
    } finally {
      this.saving = false;
    }
  }

  destroy(): void {
    this.stopped = true;
    cancelAnimationFrame(this.raf);
  }

  /** Muispositie in canvas-pixels (klopt ook als de pagina verschaald of verschoven is). */
  pt(e: { clientX: number; clientY: number }): [number, number] {
    const r = this.canvas.getBoundingClientRect();
    const kx = r.width ? this.cam.w / r.width : 1;
    const ky = r.height ? this.cam.h / r.height : 1;
    return [(e.clientX - r.left) * kx, (e.clientY - r.top) * ky];
  }

  resize(): void {
    const dpr = window.devicePixelRatio || 1;
    const w = window.innerWidth;
    const h = window.innerHeight;
    this.canvas.width = Math.floor(w * dpr);
    this.canvas.height = Math.floor(h * dpr);
    this.canvas.style.width = `${w}px`;
    this.canvas.style.height = `${h}px`;
    this.cam.w = w;
    this.cam.h = h;
    this.dpr = dpr;
  }
  dpr = 1;

  frame(now: number): void {
    if (this.stopped) return;
    const dt = Math.min(0.25, (now - this.last) / 1000);
    this.last = now;
    if (this.battle) {
      this.battle.frame(dt, now);
      this.raf = requestAnimationFrame((t) => this.frame(t));
      return;
    }
    if (this.s.pendingBattle && !this.promptOpen) this.openBattlePrompt();
    if (!this.s.pendingBattle && !this.s.ended && this.s.tick - this.lastAutoSave >= AUTOSAVE_SEC * TICK_RATE) {
      this.lastAutoSave = this.s.tick;
      void this.save('auto');
    }
    if (!this.paused && !this.s.ended && !this.pickStart) this.acc += dt * this.speed;
    let steps = 0;
    const tickLen = 1 / TICK_RATE;
    while (this.acc >= tickLen && steps < 16) {
      step(this.s);
      this.acc -= tickLen;
      steps++;
    }
    if (steps >= 16) this.acc = 0;
    this.panKeys(dt);
    this.updateHover();
    this.ctx.setTransform(this.dpr, 0, 0, this.dpr, 0, 0);
    this.renderer.draw(this.ui, dt, now / 1000);
    if (now - this.lastHud > 250) {
      this.lastHud = now;
      this.hud.update();
      if (this.s.ended) this.showEnd();
    }
    if (now - this.lastMini > 500) {
      this.lastMini = now;
      this.renderer.drawMinimap(this.mini);
    }
    this.raf = requestAnimationFrame((t) => this.frame(t));
  }

  private panKeys(dt: number): void {
    const v = (600 / this.cam.zoom) * dt;
    if (this.keys.has('w') || this.keys.has('arrowup')) this.cam.cy -= v;
    if (this.keys.has('s') || this.keys.has('arrowdown')) this.cam.cy += v;
    if (this.keys.has('a') || this.keys.has('arrowleft')) this.cam.cx -= v;
    if (this.keys.has('d') || this.keys.has('arrowright')) this.cam.cx += v;
    this.clampCam();
  }

  clampCam(): void {
    this.cam.cx = Math.max(0, Math.min(this.s.map.w, this.cam.cx));
    this.cam.cy = Math.max(0, Math.min(this.s.map.h, this.cam.cy));
  }

  beginPickStart(cb: (x: number, y: number) => void): void {
    this.pickStart = cb;
    this.setMode({ kind: 'pickstart' });
    $('pickbanner').classList.remove('hidden');
  }

  endPickStart(): void {
    this.pickStart = null;
    $('pickbanner').classList.add('hidden');
    this.setMode({ kind: 'select' });
  }

  setMode(mode: Mode): void {
    this.ui.mode = mode;
    this.ui.roadPreview = [];
    this.canvas.style.cursor = mode.kind === 'select' ? 'default' : 'crosshair';
    this.hud.forceRefresh();
  }

  clearSelection(): void {
    this.ui.selFleet = -1;
    this.ui.selFront = -1;
    this.ui.selArmies = [];
    this.ui.selSettlement = -1;
    this.ui.selBuilding = -1;
  }

  // -------------------------------------------------------------------------
  // Muis

  armyAt(sx: number, sy: number): Army | null {
    if (this.renderer.miniUnits()) {
      // Mini-tegels: de dichtstbijzijnde unit binnen een halve tegel (min. 6 px).
      const r = Math.max(6, this.renderer.miniSize() * 0.75);
      let best: Army | null = null;
      let bestD = Infinity;
      for (const a of this.s.armies.values()) {
        if (!a.visible || a.garrisonOf >= 0) continue;
        const [x, y] = this.renderer.armyScreenPos(a);
        const d = Math.max(Math.abs(sx - x), Math.abs(sy - y));
        if (d < r && d < bestD) {
          bestD = d;
          best = a;
        }
      }
      return best;
    }
    const w = this.renderer.armyTokenSize();
    let best: Army | null = null;
    let bestD = Infinity;
    for (const a of this.s.armies.values()) {
      if (!a.visible || a.garrisonOf >= 0) continue;
      const [x, y] = this.renderer.armyScreenPos(a);
      const cy = y - w * 0.4;
      const d = Math.hypot(sx - x, sy - cy);
      if (d < w * 0.75 && d < bestD) {
        bestD = d;
        best = a;
      }
    }
    return best;
  }

  convoyAt(sx: number, sy: number): Convoy | null {
    const r = Math.max(8, this.cam.zoom * 0.9);
    let best: Convoy | null = null;
    let bestD = Infinity;
    for (const c of this.s.convoys.values()) {
      if (!c.visible) continue;
      const p = convoyPos(c);
      const [x, y] = this.cam.toScreen(p.x, p.y);
      const d = Math.hypot(sx - x, sy - y);
      if (d < r && d < bestD) {
        bestD = d;
        best = c;
      }
    }
    return best;
  }

  settlementAtScreen(sx: number, sy: number): number {
    const r = Math.max(12, this.cam.zoom * 1.8);
    for (const st of this.s.settlements) {
      const [x, y] = this.cam.toScreen(st.x + 0.5, st.y + 0.5);
      if (Math.hypot(sx - x, sy - y) < r) return st.id;
    }
    return -1;
  }

  isDragging(): boolean {
    return this.drag !== null || !!this.battle;
  }

  private openBattlePrompt(): void {
    const p = this.s.pendingBattle;
    if (!p) return;
    this.promptOpen = true;
    this.hud.hideTooltip();
    const el = $('bprompt');
    el.innerHTML = battlePromptHtml(this.s, p);
    el.classList.remove('hidden');
  }

  private closeBattle(): void {
    this.battle?.destroy();
    this.battle = null;
    this.s.pendingBattle = null;
    this.promptOpen = false;
    $('bprompt').classList.add('hidden');
    this.acc = 0;
    this.last = performance.now();
    this.hud.forceRefresh();
  }

  onMouseDown(e: MouseEvent): void {
    if (this.battle) return this.battle.onMouseDown(e);
    const [px, py] = this.pt(e);
    this.mouse = [px, py];
    this.updateHover();
    this.drag = { sx: px, sy: py, cx: this.cam.cx, cy: this.cam.cy, moved: false, box: e.shiftKey && e.button === 0 && this.ui.mode.kind === 'select', button: e.button };
    // Eigen unit vastpakken en slepen: verplaatsen.
    if (e.button === 0 && !e.shiftKey && this.ui.mode.kind === 'select') {
      const a = this.armyAt(px, py);
      if (a && a.owner === this.s.playerId && a.garrisonOf < 0) this.drag.moveArmy = a.id;
    }
  }

  /** Geselecteerde units samen verplaatsen; onderlinge posities blijven behouden. */
  formationMove(own: Army[], tx: number, ty: number, spread = true): void {
    const s = this.s;
    let cx = 0;
    let cy = 0;
    for (const a of own) {
      const p = armyPos(a);
      cx += p.x / own.length;
      cy += p.y / own.length;
    }
    for (const a of own) {
      this.manual(a);
      let ox = 0;
      let oy = 0;
      if (own.length > 1 && spread) {
        const p = armyPos(a);
        ox = p.x - cx;
        oy = p.y - cy;
        const d = Math.hypot(ox, oy);
        const max = Math.min(24, 3 + own.length);
        if (d > max) {
          ox *= max / d;
          oy *= max / d;
        }
      }
      orderMove(s, a, Math.round(tx + ox), Math.round(ty + oy));
    }
  }

  /** Laatste muispositie (canvas-pixels): de hover blijft kloppen na zoomen of schuiven met toetsen. */
  private mouse: [number, number] | null = null;

  updateHover(): void {
    if (!this.mouse) return;
    const [wx, wy] = this.cam.toWorld(this.mouse[0], this.mouse[1]);
    this.ui.hoverX = Math.floor(wx);
    this.ui.hoverY = Math.floor(wy);
  }

  onMouseMove(e: MouseEvent): void {
    if (this.battle) return this.battle.onMouseMove(e);
    this.mouse = this.pt(e);
    const [wx, wy] = this.cam.toWorld(...this.pt(e));
    this.ui.hoverX = Math.floor(wx);
    this.ui.hoverY = Math.floor(wy);
    if (this.ui.mode.kind === 'road' && this.ui.mode.start >= 0) this.ui.roadPreview = this.roadLine(this.ui.mode.start, this.ui.hoverX, this.ui.hoverY);
    const d = this.drag;
    if (d) {
      const [px, py] = this.pt(e);
      const dx = px - d.sx;
      const dy = py - d.sy;
      if (Math.abs(dx) + Math.abs(dy) > 5) d.moved = true;
      if (d.moved && d.button === 2 && this.ui.mode.kind === 'select' && this.selectedOwn().some((a) => a.garrisonOf < 0)) {
        // Rechts slepen: marsroute tekenen.
        const pts = (this.ui.drawArrow ??= [{ x: Math.floor(this.cam.toWorld(d.sx, d.sy)[0]), y: Math.floor(this.cam.toWorld(d.sx, d.sy)[1]) }]);
        const last = pts[pts.length - 1];
        if (Math.hypot(last.x - wx, last.y - wy) >= 1.5) pts.push({ x: Math.floor(wx), y: Math.floor(wy) });
      } else if (d.moved && d.moveArmy !== undefined) {
        this.ui.dragMove = { id: d.moveArmy, x: Math.floor(wx), y: Math.floor(wy) };
      } else if (d.moved) {
        if (d.box) this.ui.box = { x0: Math.min(d.sx, px), y0: Math.min(d.sy, py), x1: Math.max(d.sx, px), y1: Math.max(d.sy, py) };
        else if (d.button === 0 || d.button === 1) {
          this.cam.cx = d.cx - dx / this.cam.zoom;
          this.cam.cy = d.cy - dy / this.cam.zoom;
          this.clampCam();
        }
      }
      this.hud.hideTooltip();
    } else {
      const a = this.armyAt(...this.pt(e));
      const g = a ? null : this.renderer.ghostAt(...this.pt(e));
      const cv = a || g ? null : this.convoyAt(...this.pt(e));
      if (a) this.hud.showArmy(a, e.clientX, e.clientY);
      else if (cv) this.hud.showConvoy(cv, e.clientX, e.clientY);
      else if (g) this.hud.showGhost(g, e.clientX, e.clientY);
      else this.hud.showTile(this.ui.hoverX, this.ui.hoverY, e.clientX, e.clientY);
    }
  }

  onMouseUp(e: MouseEvent): void {
    if (this.battle) return this.battle.onMouseUp(e);
    const d = this.drag;
    this.drag = null;
    if (!d) return;
    // Klik altijd op de tegel onder de muis op dit moment.
    if (e.target === this.canvas) {
      this.mouse = this.pt(e);
      this.updateHover();
    }
    if (d.moveArmy !== undefined && d.moved) {
      this.ui.dragMove = null;
      const s = this.s;
      if (!this.ui.selArmies.includes(d.moveArmy)) {
        this.clearSelection();
        this.ui.selArmies = [d.moveArmy];
      }
      const own = this.selectedOwn().filter((a) => a.garrisonOf < 0);
      if (own.length && s.map.inBounds(this.ui.hoverX, this.ui.hoverY)) this.formationMove(own, this.ui.hoverX, this.ui.hoverY);
      this.hud.forceRefresh();
      return;
    }
    if (d.box && this.ui.box) {
      const b = this.ui.box;
      this.ui.box = null;
      this.clearSelection();
      for (const a of this.s.armies.values()) {
        if (a.owner !== this.s.playerId || a.garrisonOf >= 0) continue;
        const [x, y] = this.renderer.armyScreenPos(a);
        if (x >= b.x0 && x <= b.x1 && y >= b.y0 && y <= b.y1) this.ui.selArmies.push(a.id);
      }
      this.hud.forceRefresh();
      return;
    }
    if (d.button === 2 && this.ui.drawArrow) {
      const pts = this.ui.drawArrow;
      this.ui.drawArrow = null;
      if (d.moved && pts.length >= 2) return this.followArrow(pts);
    }
    if (d.moved) return;
    if (e.button === 2) this.rightClick(e);
    else if (e.button === 0) this.leftClick(e);
  }

  openDesigner(index: number): void {
    const tps = this.ui.templates ?? [];
    this.draft = blankDraft(index, index >= 0 ? tps[index] : undefined);
    if (index >= 0 && !tps[index]) this.draft.index = -1;
    this.renderDesigner();
    $('designer').classList.remove('hidden');
  }

  private readDraftName(): void {
    const el = document.getElementById('dz-name') as HTMLInputElement | null;
    if (el && this.draft) this.draft.name = el.value;
  }

  renderDesigner(): void {
    if (!this.draft) return;
    $('designer').innerHTML = designerHtml(this.draft, troops(this.s.factions[this.s.playerId]));
  }

  closeDesigner(): void {
    this.draft = null;
    $('designer').classList.add('hidden');
    this.hud.forceRefresh();
  }

  leftClick(e: MouseEvent): void {
    const s = this.s;
    const x = this.ui.hoverX;
    const y = this.ui.hoverY;
    const pid = s.playerId;
    const mode = this.ui.mode;
    if (mode.kind === 'pickstart') {
      const why = startSpotProblem(s, x, y);
      if (why) return this.flash(why);
      const cb = this.pickStart;
      this.endPickStart();
      cb?.(x, y);
      return;
    }
    if (mode.kind === 'place') {
      const tp = this.ui.templates?.[mode.tpl];
      if (!tp) return this.setMode({ kind: 'select' });
      const c = canPlaceArmy(s, pid, x, y, tp.comp);
      if (!c.ok) return this.flash(c.reason);
      const na = placeArmy(s, pid, x, y, tp.comp, tp.name);
      if (!e.shiftKey) {
        this.setMode({ kind: 'select' });
        if (na) {
          this.clearSelection();
          this.ui.selArmies = [na.id];
        }
      }
      this.hud.forceRefresh();
      return;
    }
    if (mode.kind === 'deploy') {
      const amt = Math.floor(troops(s.factions[pid]) * (this.ui.ratio ?? 0.5));
      const c = canDeploy(s, pid, x, y, amt);
      if (!c.ok) return this.flash(c.reason);
      const na = deployArmy(s, pid, x, y, mode.preset, amt);
      if (na) {
        this.clearSelection();
        this.ui.selArmies = [na.id];
      }
      if (!e.shiftKey) this.setMode({ kind: 'select' });
      this.hud.forceRefresh();
      return;
    }
    if (mode.kind === 'sbuild') {
      const c = canSimpleBuild(s, pid, mode.type, x, y);
      if (!c.ok) return this.flash(c.reason);
      simpleBuild(s, pid, mode.type, x, y);
      if (!e.shiftKey) this.setMode({ kind: 'select' });
      this.hud.forceRefresh();
      return;
    }
    if (mode.kind === 'build') {
      const b = placeBuilding(s, pid, mode.type, x, y);
      if (!b) this.flash(tr('Hier kan dat niet', 'You cannot do that here'));
      if (!e.shiftKey && b) this.setMode({ kind: 'select' });
      this.hud.forceRefresh();
      return;
    }
    if (mode.kind === 'bridge') {
      if (!buildBridge(s, pid, s.map.idx(x, y))) this.flash(tr('Hier kan geen brug', 'No bridge possible here'));
      else this.setMode({ kind: 'select' });
      return;
    }
    if (mode.kind === 'road') {
      if (!s.map.inBounds(x, y)) return;
      if (mode.start < 0) {
        if (s.map.owner[s.map.idx(x, y)] !== pid) return this.flash(tr('Begin in je eigen gebied', 'Start in your own territory'));
        this.ui.mode = { kind: 'road', start: s.map.idx(x, y) };
        return;
      }
      const line = this.roadLine(mode.start, x, y);
      let built = 0;
      for (const i of line) if (buildRoadTile(s, pid, i)) built++;
      if (!built) this.flash(tr('Geen weg gebouwd (eigen gebied, geen berg, genoeg hout/steen)', 'No road built (own territory, no mountain, enough wood/stone)'));
      this.ui.mode = { kind: 'road', start: s.map.idx(x, y) };
      this.ui.roadPreview = [];
      return;
    }
    if (mode.kind === 'line' || mode.kind === 'plan') {
      if (!s.map.inBounds(x, y)) return;
      mode.pts.push({ x, y });
      if (mode.kind === 'plan' && mode.pts.length >= 2 && !e.shiftKey) this.finishDrawing();
      return;
    }
    if (mode.kind === 'trade') {
      const from = s.settlements[mode.from];
      const toId = this.settlementAtScreen(...this.pt(e));
      if (toId < 0) return this.flash(tr('Klik op een dorp of stad om mee te handelen', 'Click a village or town to trade with'));
      const to = s.settlements[toId];
      const c = canCreateRoute(s, pid, from, to);
      if (!c.ok) return this.flash(c.reason);
      createRoute(s, pid, from, to);
      this.flash(tr(`Handelsroute ${from.name} → ${to.name} geopend.`, `Trade route ${from.name} → ${to.name} opened.`));
      this.setMode({ kind: 'select' });
      return;
    }
    if (mode.kind === 'expand') {
      if (!startExpansion(s, pid, mode.pkg, x, y)) this.flash(tr('Uitbreiden lukt niet (budget, kolonisten of geen grens met neutraal land)', 'Cannot expand (budget, colonists or no border with neutral land)'));
      this.setMode({ kind: 'select' });
      return;
    }
    // Selecteren
    const a = this.armyAt(...this.pt(e));
    if (!a) {
      const fid = this.renderer.fleetAt(...this.pt(e));
      if (fid >= 0) {
        this.clearSelection();
        this.ui.selFleet = fid;
        this.hud.forceRefresh();
        return;
      }
    }
    // Eigen leger(s) geselecteerd: klikken op de kaart stuurt ze erheen.
    if (!a && !e.shiftKey && (s.style === 'strijd' || s.style === 'territoriaal') && s.map.inBounds(x, y)) {
      const own = this.selectedOwn().filter((q) => q.garrisonOf < 0);
      const stC = this.settlementAtScreen(...this.pt(e));
      const ownCity = stC >= 0 && s.settlements[stC].owner === pid;
      if (own.length && !ownCity) {
        const o = s.map.owner[s.map.idx(x, y)];
        if (o !== 0 && o !== pid && !atWar(s, pid, o)) {
          const c = canDeclareWar(s, pid, o);
          if (!c.ok) return this.flash(c.reason);
          if (!confirm(tr(`Oorlog verklaren aan ${s.factions[o].name}?`, `Declare war on ${s.factions[o].name}?`))) return;
          if (!declareWar(s, pid, o)) return this.flash(tr('Oorlog verklaren lukt niet', 'Cannot declare war'));
        }
        this.formationMove(own, x, y);
        this.hud.forceRefresh();
        return;
      }
    }
    if (!a && s.style === 'strijd' && s.map.inBounds(x, y) && s.map.owner[s.map.idx(x, y)] !== pid && !this.ui.selArmies.length) {
      this.flash(tr('In Strijd nemen alleen legers land in: zet een leger in (onderaan) en stuur het met rechtsklik.', 'In Battle only armies take land: deploy an army (bottom) and send it with right-click.'));
      return;
    }
    if (!a && s.style === 'territoriaal' && s.map.inBounds(x, y) && s.map.owner[s.map.idx(x, y)] !== pid) {
      this.simpleAttack(x, y);
      return;
    }
    if (!a && !e.shiftKey) {
      // Linksklik op een neutraal of vijandelijk gehucht/dorp: heerban valt aan.
      const stQ = this.settlementAtScreen(...this.pt(e));
      const tq = stQ >= 0 ? s.settlements[stQ] : null;
      if (tq && (tq.owner === 0 || atWar(s, pid, tq.owner))) {
        this.quickOrder(e);
        return;
      }
      // Niets geselecteerd en neutraal land: uitbreiden.
      const nothing = !this.ui.selArmies.length && this.ui.selSettlement < 0 && this.ui.selBuilding < 0 && this.ui.selFront < 0;
      if (nothing && stQ < 0 && s.map.inBounds(x, y) && s.map.owner[s.map.idx(x, y)] === 0 && s.map.isLand(s.map.idx(x, y))) {
        this.quickOrder(e);
        return;
      }
    }
    if (a) {
      if (e.shiftKey && a.owner === pid) {
        if (!this.ui.selArmies.includes(a.id)) this.ui.selArmies.push(a.id);
      } else {
        this.clearSelection();
        this.ui.selArmies = [a.id];
      }
      this.hud.forceRefresh();
      return;
    }
    this.clearSelection();
    const st = this.settlementAtScreen(...this.pt(e));
    if (st >= 0) this.ui.selSettlement = st;
    else if (s.map.inBounds(x, y)) {
      const bid = s.map.building[s.map.idx(x, y)];
      if (bid) this.ui.selBuilding = bid - 1;
    }
    this.hud.forceRefresh();
  }

  /** Territoriaal: stuur het gekozen deel van de troepen naar (x, y). */
  simpleAttack(x: number, y: number): void {
    const s = this.s;
    const pid = s.playerId;
    const m = s.map;
    const i = m.idx(x, y);
    if (!m.isLand(i)) return this.flash(tr('Klik op land om aan te vallen', 'Click land to attack'));
    const o = m.owner[i];
    if (o !== 0 && !atWar(s, pid, o)) {
      const of = s.factions[o];
      const c = canDeclareWar(s, pid, o);
      if (!c.ok) return this.flash(c.reason);
      if (!confirm(tr(`Oorlog verklaren aan ${of.name}?`, `Declare war on ${of.name}?`))) return;
      if (!declareWar(s, pid, o)) return this.flash(tr('Oorlog verklaren lukt niet', 'Cannot declare war'));
    }
    const f = s.factions[pid];
    const amt = Math.floor(troops(f) * (this.ui.ratio ?? 0.5));
    const c = canLaunch(s, pid, amt);
    if (!c.ok) return this.flash(c.reason);
    if (reachableByLand(s, pid, x, y)) {
      if (launchWave(s, pid, amt, x, y)) {
        this.hud.forceRefresh();
        return;
      }
    }
    if (canLand(s, pid)) {
      if (launchLanding(s, pid, amt, x, y)) {
        this.flash(tr(`Landingsleger van ${amt} vaart uit.`, `Landing force of ${amt} sets sail.`));
        this.hud.forceRefresh();
        return;
      }
      return this.flash(tr('Geen vaarroute naar daar', 'No sea route to there'));
    }
    this.flash(tr('Geen grens met dat land. Over zee? Bouw eerst een haven.', 'No border with that land. Across the sea? Build a harbour first.'));
  }

  /** Linie of plan afwerken (Enter of rechtsklik). */
  finishDrawing(): void {
    const s = this.s;
    const mode = this.ui.mode;
    if (mode.kind === 'line') {
      if (mode.pts.length >= 2) {
        const fr = createFront(s, s.playerId, mode.pts);
        const own = this.selectedOwn().filter((a) => a.garrisonOf < 0);
        if (own.length) assignToFront(s, fr, own);
        this.clearSelection();
        this.ui.selFront = fr.id;
        this.flash(`${fr.name} ${tr('getekend', 'drawn')}${own.length ? tr(` met ${own.length} leger(s)`, ` with ${own.length} army(s)`) : tr(': selecteer legers en klik "Toewijzen"', ': select armies and click "Assign"')}.`);
      } else this.flash(tr('Een linie heeft minstens 2 punten nodig', 'A line needs at least 2 points'));
    } else if (mode.kind === 'plan') {
      const fr = getFront(s, mode.frontId);
      if (fr && mode.pts.length >= 2) {
        setPlan(fr, mode.pts);
        this.ui.selFront = fr.id;
        this.flash(tr(`Offensiefplan voor ${fr.name} klaar. Klik "Uitvoeren" om aan te vallen.`, `Offensive plan for ${fr.name} ready. Click "Execute" to attack.`));
      }
    }
    this.setMode({ kind: 'select' });
  }

  selectedOwn(): Army[] {
    const s = this.s;
    return this.ui.selArmies.map((id) => s.armies.get(id)).filter((a): a is Army => !!a && a.owner === s.playerId);
  }

  rightClick(e: MouseEvent): void {
    const mode = this.ui.mode;
    if (mode.kind === 'pickstart') {
      this.endPickStart();
      return;
    }
    if (mode.kind === 'line' || mode.kind === 'plan') {
      this.finishDrawing();
      return;
    }
    if (mode.kind !== 'select') {
      this.setMode({ kind: 'select' });
      return;
    }
    const s = this.s;
    const pid = s.playerId;
    const fl = this.ui.selFleet >= 0 ? fleetsOf(s).get(this.ui.selFleet) : undefined;
    if (fl && fl.owner === pid) {
      if (!orderFleet(s, fl, this.ui.hoverX, this.ui.hoverY)) this.flash(tr('Daar kan de vloot niet komen (geen verbinding over water).', 'The fleet cannot get there (no connection by water).'));
      return;
    }
    const own = this.selectedOwn().filter((a) => a.garrisonOf < 0);
    if (!own.length) {
      if (s.style === 'territoriaal' || s.style === 'strijd') {
        this.clearSelection();
        this.hud.forceRefresh();
        return;
      }
      this.quickOrder(e);
      return;
    }
    const x = this.ui.hoverX;
    const y = this.ui.hoverY;
    if (!s.map.inBounds(x, y)) return;
    // Rechtsklik op een leger: vijand achtervolgen of eigen leger versterken.
    const t = this.armyAt(...this.pt(e));
    if (t && !own.includes(t)) {
      if (t.owner === pid) {
        for (const a of own) {
          this.manual(a);
          a.joinId = t.id;
          a.stance = 'hold';
          const p = armyPos(t);
          orderMove(s, a, Math.floor(p.x), Math.floor(p.y));
        }
        this.flash(tr(`Op weg om ${armyName(s, t)} te versterken.`, `Marching to reinforce ${armyName(s, t)}.`));
        return;
      }
      if (atWar(s, pid, t.owner)) {
        for (const a of own) {
          this.manual(a);
          a.stance = 'attack';
          const p = armyPos(t);
          orderMove(s, a, Math.floor(p.x), Math.floor(p.y));
          a.followId = t.id;
        }
        this.flash(tr(`Achtervolging ingezet op ${armyName(s, t)} van ${s.factions[t.owner].name}.`, `Chasing ${armyName(s, t)} of ${s.factions[t.owner].name}.`));
        return;
      }
    }
    // Rechtsklik op een vijandelijke karavaan of konvooi: onderscheppen.
    const cv = this.convoyAt(...this.pt(e));
    if (cv && cv.owner !== pid && atWar(s, pid, cv.owner)) {
      for (const a of own) {
        this.manual(a);
        a.stance = 'attack';
        const p = interceptPoint(s, cv, a);
        orderMove(s, a, p.x, p.y);
      }
      this.flash(tr(`Onderscheppen: ${cv.kind === 'trade' ? 'karavaan' : 'konvooi'} van ${s.factions[cv.owner].name}.`, `Intercepting: ${cv.kind === 'trade' ? 'caravan' : 'convoy'} of ${s.factions[cv.owner].name}.`));
      return;
    }
    // Doel op een nederzetting? Gebruik het midden ervan.
    const stId = this.settlementAtScreen(...this.cam.toScreen(x + 0.5, y + 0.5));
    const tx = stId >= 0 ? s.settlements[stId].x : x;
    const ty = stId >= 0 ? s.settlements[stId].y : y;
    const o = s.map.owner[s.map.idx(tx, ty)];
    if (o && o !== pid && !atWar(s, pid, o) && !allied(s, pid, o)) {
      this.flash(tr(`Geen doortocht: je bent in vrede met ${s.factions[o].name}. Verklaar eerst de oorlog (P) of sluit een bondgenootschap.`, `No passage: you are at peace with ${s.factions[o].name}. Declare war first (P) or form an alliance.`));
      return;
    }
    // Shift: tussenpunt toevoegen.
    if (e.shiftKey) {
      for (const a of own) {
        unassign(s, a);
        if (a.pathIdx >= a.path.length) orderMove(s, a, tx, ty);
        else a.waypoints.push({ x: tx, y: ty });
      }
      return;
    }
    // Formatie: onderlinge posities behouden (rond het zwaartepunt).
    this.formationMove(own, tx, ty, stId < 0);
  }

  /**
   * Getekende pijl: de geselecteerde legers volgen de route punt voor punt
   * (tussenpunten om de ~4 tegels) en vallen aan als de pijl in vijandig land eindigt.
   */
  followArrow(raw: { x: number; y: number }[]): void {
    const s = this.s;
    const own = this.selectedOwn().filter((a) => a.garrisonOf < 0);
    if (!own.length) return;
    const pts: { x: number; y: number }[] = [];
    for (const p of raw) {
      const x = Math.max(0, Math.min(s.map.w - 1, p.x));
      const y = Math.max(0, Math.min(s.map.h - 1, p.y));
      const last = pts[pts.length - 1];
      if (!last || Math.hypot(last.x - x, last.y - y) >= 4) pts.push({ x, y });
    }
    const end = raw[raw.length - 1];
    const last = pts[pts.length - 1];
    if (last.x !== end.x || last.y !== end.y) pts.push({ x: end.x, y: end.y });
    // Het eerste punt ligt bij het leger zelf: overslaan.
    if (pts.length > 1) pts.shift();
    const o = s.map.owner[s.map.idx(end.x, end.y)];
    const hostileEnd = o !== 0 && o !== s.playerId && atWar(s, s.playerId, o);
    for (const a of own) {
      this.manual(a);
      if (hostileEnd) a.stance = 'attack';
      a.path = [];
      a.pathIdx = 0;
      orderMove(s, a, pts[0].x, pts[0].y);
      a.waypoints = pts.slice(1).map((p) => ({ x: p.x, y: p.y }));
    }
    this.flash(tr(`Marsroute getekend (${pts.length} punten). Het leger volgt de pijl.`, `March route drawn (${pts.length} points). The army follows the arrow.`));
  }

  /** Een handmatig bevel heft linie, achtervolging, versterking en tussenpunten op. */
  /**
   * Rechtsklik zonder selectie: op een neutraal gehucht valt de heerban van de
   * dichtstbijzijnde nederzettingen aan, op neutraal land breid je uit.
   */
  quickOrder(e: MouseEvent): void {
    if (this.s.style === 'territoriaal' || this.s.style === 'strijd') return;
    const s = this.s;
    const pid = s.playerId;
    const x = this.ui.hoverX;
    const y = this.ui.hoverY;
    if (!s.map.inBounds(x, y)) return;
    const stId = this.settlementAtScreen(...this.pt(e));
    const target = stId >= 0 ? s.settlements[stId] : null;
    if (target && (!target.owner || (target.owner !== pid && atWar(s, pid, target.owner)))) {
      const g = target.garrisonId >= 0 ? s.armies.get(target.garrisonId) : undefined;
      const defenders = g ? armySize(g) : 0;
      const homes = s.settlements
        .filter((o) => o.owner === pid)
        .map((o) => ({ o, d: Math.hypot(o.x - target.x, o.y - target.y) }))
        .filter((c) => c.d <= 45)
        .sort((a, b) => a.d - b.d);
      let men = 0;
      for (const { o } of homes) {
        if (men >= defenders * 1.8 + 10) break;
        const a = raiseLevy(s, o);
        if (!a) continue;
        a.joinId = -1;
        a.followId = -1;
        a.stance = 'attack';
        this.manual(a);
        orderMove(s, a, target.x, target.y);
        men += armySize(a);
      }
      if (!men) return this.flash(tr('Geen heerban beschikbaar in de buurt (binnen 45 tegels).', 'No levy available nearby (within 45 tiles).'));
      const weak = men < defenders * 1.3;
      this.flash(
        tr(
          `${men} man heerban valt ${target.name} aan (${defenders} verdedigers).${weak ? ' Krap: stuur er beroepssoldaten bij.' : ''}`,
          `${men} levy men attack ${target.name} (${defenders} defenders).${weak ? ' Close call: send professional troops too.' : ''}`,
        ),
      );
      return;
    }
    if (s.map.owner[s.map.idx(x, y)] === 0) {
      const c = canStartExpansion(s, pid, 0);
      if (!c.ok) return this.flash(c.reason);
      if (startExpansion(s, pid, 0, x, y)) this.flash(tr('Uitbreiding gestart.', 'Expansion started.'));
      else this.flash(tr('Uitbreiden lukt niet: geen grens met neutraal land in die richting.', 'Cannot expand: no border with neutral land in that direction.'));
    }
  }

  private manual(a: Army): void {
    unassign(this.s, a);
    a.followId = -1;
    a.joinId = -1;
    a.waypoints = [];
  }

  roadLine(start: number, x1: number, y1: number): number[] {
    const m = this.s.map;
    let x0 = start % m.w;
    let y0 = Math.floor(start / m.w);
    const out: number[] = [];
    const dx = Math.abs(x1 - x0);
    const dy = -Math.abs(y1 - y0);
    const sx = x0 < x1 ? 1 : -1;
    const sy = y0 < y1 ? 1 : -1;
    let err = dx + dy;
    for (let guard = 0; guard < 400; guard++) {
      if (!m.inBounds(x0, y0)) break;
      const i = m.idx(x0, y0);
      if (canRoad(this.s, this.s.playerId, i) || m.flags[i] & F.Road) out.push(i);
      if (x0 === x1 && y0 === y1) break;
      const e2 = 2 * err;
      // Alleen orthogonale stappen, zodat de weg aaneengesloten is.
      if (e2 >= dy && (e2 <= dx ? Math.abs(dx) >= Math.abs(dy) : true)) {
        err += dy;
        x0 += sx;
      } else if (e2 <= dx) {
        err += dx;
        y0 += sy;
      } else {
        err += dy;
        x0 += sx;
      }
    }
    return out;
  }

  onWheel(e: WheelEvent): void {
    e.preventDefault();
    if (this.battle) return;
    const [wx, wy] = this.cam.toWorld(...this.pt(e));
    const f = e.deltaY < 0 ? 1.15 : 1 / 1.15;
    this.cam.zoom = Math.max(1.5, Math.min(28, this.cam.zoom * f));
    const [nx, ny] = this.cam.toWorld(...this.pt(e));
    this.cam.cx += wx - nx;
    this.cam.cy += wy - ny;
    this.clampCam();
  }

  flash(text: string): void {
    if (!text) return;
    log(this.s, this.s.playerId, text);
    this.hud.toast(text);
    this.hud.forceRefresh();
  }

  // -------------------------------------------------------------------------
  // Knoppen

  action(act: string): void {
    const s = this.s;
    const pid = s.playerId;
    const [cmd, ...restArg] = act.split(':');
    const arg = restArg.join(':');
    const armies = this.ui.selArmies.map((id) => s.armies.get(id)).filter((a): a is Army => !!a && a.owner === pid);
    if (this.battle && cmd.startsWith('b-')) {
      this.battle.action(cmd, arg);
      return;
    }
    switch (cmd) {
      case 'battle-lead': {
        const p = s.pendingBattle;
        if (!p) return;
        $('bprompt').classList.add('hidden');
        this.battle = new BattleController(this, createBattle(s, p, true));
        return;
      }
      case 'battle-auto': {
        const p = s.pendingBattle;
        if (!p) return;
        const sum = autoResolve(s, p);
        s.pendingBattle = null;
        $('bprompt').innerHTML = battleResultHtml(sum, 0);
        this.hud.forceRefresh();
        return;
      }
      case 'battle-close':
        this.closeBattle();
        return;
      case 'retrain': {
        const [u, v] = arg.split('-').map(Number);
        if (retrain(s, pid, u, v)) this.flash(tr('Omgeschoold: de nieuwe uitrusting geldt meteen voor al je soldaten van dit type.', 'Retrained: the new equipment applies at once to all your soldiers of this type.'));
        break;
      }
      case 'speed': {
        const sp = Number(arg);
        if (sp === 0) this.paused = !this.paused;
        else {
          this.speed = sp;
          this.paused = false;
        }
        break;
      }
      case 'build':
        this.setMode(this.ui.mode.kind === 'build' && this.ui.mode.type === arg ? { kind: 'select' } : { kind: 'build', type: arg as BuildingType });
        break;
      case 'road':
        this.setMode(this.ui.mode.kind === 'road' ? { kind: 'select' } : { kind: 'road', start: -1 });
        break;
      case 'bridge':
        this.setMode(this.ui.mode.kind === 'bridge' ? { kind: 'select' } : { kind: 'bridge' });
        break;
      case 'expand':
        this.setMode({ kind: 'expand', pkg: Number(arg) });
        break;
      case 'cancel-expansion':
        cancelExpansion(s, pid, Number(arg));
        break;
      case 'srecruit': {
        const [unit, sidArg] = arg.split(':');
        const st = s.settlements[sidArg !== undefined ? Number(sidArg) : this.ui.selSettlement];
        if (!st || st.owner !== pid) break;
        const a = simpleRecruit(s, st, unit as UnitId);
        if (!a) this.flash(tr('Te weinig troepen', 'Not enough troops'));
        break;
      }
      case 'sdisband': {
        let n = 0;
        for (const a of armies) if (disbandToPool(s, a)) n++;
        if (!n) this.flash(tr('Alleen op eigen land en niet tijdens een gevecht', 'Only on own land and not in battle'));
        else this.clearSelection();
        break;
      }
      case 'cancel-wave':
        cancelWave(s, pid, Number(arg));
        break;
      case 'ratio':
        this.ui.ratio = Number(arg);
        break;
      case 'place': {
        const i = Number(arg);
        this.setMode(this.ui.mode.kind === 'place' && this.ui.mode.tpl === i ? { kind: 'select' } : { kind: 'place', tpl: i });
        break;
      }
      case 'tpl-new':
        this.openDesigner(-1);
        break;
      case 'tpl-edit':
        this.openDesigner(Number(arg));
        break;
      case 'tpl-add':
      case 'tpl-sub': {
        const d = this.draft;
        if (!d) break;
        this.readDraftName();
        const u = U[arg as UnitId];
        const st = templateStep(arg as UnitId);
        d.comp[u] = Math.max(0, Math.min(500, d.comp[u] + (cmd === 'tpl-add' ? st : -st)));
        this.renderDesigner();
        break;
      }
      case 'tpl-save': {
        const d = this.draft;
        if (!d) break;
        this.readDraftName();
        const tps = (this.ui.templates ??= []);
        const tp: ArmyTemplate = { name: d.name.trim() || tr('Leger', 'Army'), comp: d.comp.slice() };
        let i = d.index;
        if (i >= 0 && i < tps.length) tps[i] = tp;
        else {
          tps.push(tp);
          i = tps.length - 1;
        }
        saveTemplates(tps);
        this.closeDesigner();
        this.setMode({ kind: 'place', tpl: i });
        break;
      }
      case 'tpl-del': {
        const d = this.draft;
        const tps = this.ui.templates ?? [];
        if (d && d.index >= 0 && d.index < tps.length) {
          tps.splice(d.index, 1);
          saveTemplates(tps);
        }
        if (this.ui.mode.kind === 'place') this.setMode({ kind: 'select' });
        this.closeDesigner();
        break;
      }
      case 'tpl-close':
        this.closeDesigner();
        break;
      case 'select-all': {
        // Alle eigen units in beeld selecteren.
        this.clearSelection();
        for (const a of s.armies.values()) {
          if (a.owner !== pid || a.garrisonOf >= 0) continue;
          const [x, y] = this.renderer.armyScreenPos(a);
          if (x >= 0 && y >= 0 && x <= this.cam.w && y <= this.cam.h) this.ui.selArmies.push(a.id);
        }
        break;
      }
      case 'deploy':
        this.setMode(this.ui.mode.kind === 'deploy' && this.ui.mode.preset === arg ? { kind: 'select' } : { kind: 'deploy', preset: arg as Preset });
        break;
      case 'sbuild':
        this.setMode(this.ui.mode.kind === 'sbuild' && this.ui.mode.type === arg ? { kind: 'select' } : { kind: 'sbuild', type: arg as SimpleBuild });
        break;
      case 'stance':
        for (const a of armies) a.stance = arg as Army['stance'];
        break;
      case 'split':
        for (const a of armies) {
          const b = splitArmy(s, a, 0.5);
          if (b) orderMove(s, b, a.x + 1, a.y);
        }
        break;
      case 'merge':
        mergeArmies(s, armies);
        break;
      case 'station':
        for (const a of armies) if (!stationArmy(s, a)) this.flash(tr('Geen eigen nederzetting of burcht binnen 2 tegels', 'No own settlement or castle within 2 tiles'));
        this.ui.selArmies = [];
        break;
      case 'stop':
        for (const a of armies) {
          a.path = [];
          a.pathIdx = 0;
          a.target = null;
          a.targetSettlement = -1;
        }
        break;
      case 'sortie':
      case 'sortie-half': {
        const frac = cmd === 'sortie' ? 1 : 0.5;
        let g: Army | undefined;
        if (armies[0]?.garrisonOf >= 0) g = armies[0];
        else if (this.ui.selSettlement >= 0) {
          const st = s.settlements[this.ui.selSettlement];
          g = st.garrisonId >= 0 ? s.armies.get(st.garrisonId) : undefined;
        }
        if (g) {
          const out = sortie(s, g, frac);
          if (out) {
            orderMove(s, out, out.x + 1, out.y + 1);
            this.clearSelection();
            this.ui.selArmies = [out.id];
          }
        }
        break;
      }
      case 'grow':
        growSettlement(s, s.settlements[this.ui.selSettlement]);
        break;
      case 'walls':
        buildWalls(s, s.settlements[this.ui.selSettlement]);
        break;
      case 'recruit':
        recruit(s, s.settlements[this.ui.selSettlement], arg as UnitId);
        break;
      case 'hire':
        hire(s, s.settlements[this.ui.selSettlement], arg as UnitId);
        break;
      case 'upgrade': {
        const b = s.buildings.get(this.ui.selBuilding);
        if (b) upgradeBuilding(s, b);
        break;
      }
      case 'demolish': {
        const b = s.buildings.get(this.ui.selBuilding);
        if (b && confirm(tr('Dit gebouw afbreken?', 'Demolish this building?'))) {
          demolish(s, b);
          this.ui.selBuilding = -1;
        }
        break;
      }
      case 'research':
        research(s, pid, arg as 'weapon' | 'armor');
        break;
      case 'ship': {
        const b = s.buildings.get(this.ui.selBuilding);
        if (b) buildShip(s, b);
        break;
      }
      case 'fleet-split': {
        const fl = fleetsOf(s).get(this.ui.selFleet);
        if (fl && fl.owner === pid) splitFleet(s, fl);
        break;
      }
      case 'fleet-merge': {
        const fl = fleetsOf(s).get(this.ui.selFleet);
        if (fl && fl.owner === pid) {
          const m = mergeFleets(s, [fl, ...[...fleetsOf(s).values()].filter((o) => o !== fl && o.owner === pid && Math.hypot(o.x - fl.x, o.y - fl.y) < 5)]);
          if (m) this.ui.selFleet = m.id;
        }
        break;
      }
      case 'fleet-home': {
        const fl = fleetsOf(s).get(this.ui.selFleet);
        if (!fl || fl.owner !== pid) break;
        let best: { x: number; y: number } | null = null;
        let bd = Infinity;
        for (const b of s.buildings.values())
          if (b.owner === pid && b.type === 'harbour') {
            const d = Math.hypot(b.x - fl.x, b.y - fl.y);
            if (d < bd) {
              bd = d;
              best = b;
              fl.home = b.id;
            }
          }
        if (best) orderFleet(s, fl, best.x, best.y);
        break;
      }
      case 'help':
        $('help').classList.toggle('hidden');
        break;
      case 'ex-buy':
      case 'ex-sell':
        exchange(s, pid, arg as ExRes, cmd === 'ex-buy');
        this.hud.forceRefresh();
        break;
      case 'save':
        void this.save('manual');
        break;
      case 'rally': {
        const f = s.factions[pid];
        const a = armies.find((x) => x.garrisonOf < 0);
        f.rallyArmy = a && f.rallyArmy !== a.id ? a.id : -1;
        this.flash(f.rallyArmy >= 0 ? tr(`Nieuwe rekruten en heerban marcheren naar ${armyName(s, a!)}.`, `New recruits and levies march to ${armyName(s, a!)}.`) : tr('Rekruten blijven voortaan bij hun nederzetting.', 'Recruits now stay at their settlement.'));
        break;
      }
      case 'levy': {
        const st = s.settlements[this.ui.selSettlement];
        const a = st && raiseLevy(s, st);
        if (a) this.flash(`${a.name}: ${Math.round(a.comp[U.levy])} ${tr('boeren onder de wapens.', 'peasants under arms.')}`);
        break;
      }
      case 'levy-all':
        if (!raiseAllLevies(s, pid)) this.flash(tr('Nergens heerban beschikbaar.', 'No levy available anywhere.'));
        break;
      case 'disband': {
        let n = 0;
        for (const a of armies) n += disbandLevies(s, a);
        this.flash(n ? `${Math.round(n)} ${tr('boeren keren terug naar hun akkers.', 'peasants return to their fields.')}` : tr('Ontbinden kan alleen op eigen land en niet tijdens een gevecht.', 'Disbanding is only possible on own land and not during battle.'));
        break;
      }
      case 'trade-new': {
        if (this.ui.selSettlement < 0) break;
        this.setMode(this.ui.mode.kind === 'trade' ? { kind: 'select' } : { kind: 'trade', from: this.ui.selSettlement });
        if (this.ui.mode.kind === 'trade') this.flash(tr('Klik op een dorp of stad (eigen of van een huis in vrede). Langer = meer goud, maar meer kans op plundering.', 'Click a village or town (own or of a house at peace). Longer = more gold, but more risk of raids.'));
        break;
      }
      case 'trade-del': {
        const r = s.routes.find((x) => x.id === Number(arg) && x.owner === pid);
        if (r) removeRoute(s, r);
        break;
      }
      case 'convoy': {
        let sent = 0;
        let reason = '';
        for (const a of armies.filter((x) => x.garrisonOf < 0)) {
          const c = canSendConvoy(s, a);
          if (c.ok && sendConvoy(s, a)) sent++;
          else reason = c.reason || tr('Geen weg van een eigen nederzetting naar dit leger', 'No route from an own settlement to this army');
        }
        this.flash(sent ? tr(`${sent} konvooi(en) vertrokken. Bescherm de weg!`, `${sent} convoy(s) departed. Guard the road!`) : reason);
        break;
      }
      case 'auto-convoy': {
        const on = !armies.every((a) => a.autoConvoy);
        for (const a of armies) a.autoConvoy = on;
        break;
      }
      case 'ptab':
        this.hud.setTab(arg);
        break;
      case 'tooltab':
        this.hud.toolTab = Number(arg);
        break;
      case 'supply-map':
        this.ui.showSupply = !this.ui.showSupply;
        break;
      case 'line':
        this.setMode(this.ui.mode.kind === 'line' ? { kind: 'select' } : { kind: 'line', pts: [] });
        break;
      case 'front-select': {
        const fr = getFront(s, Number(arg));
        if (fr) {
          this.clearSelection();
          this.ui.selFront = fr.id;
          if (fr.points[0]) this.goto(fr.points[0].x, fr.points[0].y);
        }
        break;
      }
      case 'front-armies': {
        const fr = getFront(s, Number(arg));
        if (fr) {
          this.ui.selArmies = fr.armies.slice();
        }
        break;
      }
      case 'front-assign': {
        const fr = getFront(s, Number(arg));
        const own = armies.filter((a) => a.garrisonOf < 0);
        if (fr && own.length) this.flash(`${assignToFront(s, fr, own)} ${tr('leger(s) toegewezen aan', 'army(s) assigned to')} ${fr.name}.`);
        break;
      }
      case 'front-plan': {
        const fr = getFront(s, Number(arg));
        if (fr) this.setMode({ kind: 'plan', frontId: fr.id, pts: [] });
        break;
      }
      case 'front-exec': {
        const fr = getFront(s, Number(arg));
        if (fr && !executePlan(s, fr)) this.flash(tr('Teken eerst een offensiefplan en wijs legers toe.', 'Draw an offensive plan and assign armies first.'));
        break;
      }
      case 'front-noplan': {
        const fr = getFront(s, Number(arg));
        if (fr) setPlan(fr, null);
        break;
      }
      case 'front-delete': {
        const fr = getFront(s, Number(arg));
        if (fr) deleteFront(s, fr);
        this.ui.selFront = -1;
        break;
      }
      case 'diplo':
        this.diploOpen = !this.diploOpen;
        break;
      case 'war':
        if (confirm(tr(`${s.factions[Number(arg)].name} de oorlog verklaren?`, `Declare war on ${s.factions[Number(arg)].name}?`))) declareWar(s, pid, Number(arg));
        break;
      case 'peace': {
        // Eerlijke vrede: wie verliest, betaalt volgens de oorlogsscore.
        const id = Number(arg);
        const fair = fairTribute(s, pid, id);
        const gold = fair > 0 ? -fair : Math.min(-fair, Math.floor(s.factions[pid].res.gold));
        const r = propose(s, pid, id, 'peace', gold);
        if (r === 'invalid') this.flash(tr('Dat voorstel kan nu niet (genoeg goud?).', 'That proposal is not possible now (enough gold?).'));
        break;
      }
      case 'ally': {
        const r = propose(s, pid, Number(arg), 'alliance');
        if (r === 'invalid') this.flash(tr('Een bondgenootschap kan nu niet.', 'An alliance is not possible now.'));
        break;
      }
      case 'break':
        breakAlliance(s, pid, Number(arg));
        break;
      case 'vassal': {
        const r = propose(s, pid, Number(arg), 'vassal');
        if (r === 'accepted') this.flash(tr(`${s.factions[Number(arg)].name} is nu je vazal.`, `${s.factions[Number(arg)].name} is now your vassal.`));
        else if (r === 'invalid') this.flash(tr('Dat kan nu niet.', 'That is not possible now.'));
        break;
      }
      case 'annex':
        if (!annex(s, pid, Number(arg))) this.flash(tr('Inlijven lukt niet.', 'Cannot annex.'));
        break;
      case 'release':
        if (confirm(tr(`${s.factions[Number(arg)].name} vrijlaten?`, `Release ${s.factions[Number(arg)].name}?`))) releaseVassal(s, pid, Number(arg));
        break;
      case 'offer-yes':
        answerOffer(s, Number(arg), true);
        break;
      case 'offer-no':
        answerOffer(s, Number(arg), false);
        break;
    }
    this.hud.forceRefresh();
  }

  goto(x: number, y: number): void {
    this.cam.cx = x + 0.5;
    this.cam.cy = y + 0.5;
    this.cam.zoom = Math.max(this.cam.zoom, 6);
  }

  onKey(e: KeyboardEvent, down: boolean): void {
    if ((e.target as HTMLElement)?.tagName === 'INPUT') return;
    if (this.battle) {
      if (down) this.battle.onKey(e);
      return;
    }
    if (this.promptOpen) return;
    if (this.draft) {
      if (down && e.key === 'Escape') this.closeDesigner();
      return;
    }
    const k = e.key.toLowerCase();
    if (down) this.keys.add(k);
    else this.keys.delete(k);
    if (!down) return;
    const s = this.s;
    if (this.pickStart && k === 'escape') {
      this.endPickStart();
      return;
    }
    if (k === ' ') {
      this.paused = !this.paused;
      e.preventDefault();
    } else if (k === 's' && (e.ctrlKey || e.metaKey)) {
      e.preventDefault();
      void this.save('manual');
    } else if (k === 'escape') {
      if (this.ui.mode.kind !== 'select') this.setMode({ kind: 'select' });
      else if (this.diploOpen) this.diploOpen = false;
      else this.clearSelection();
      $('help').classList.add('hidden');
    } else if (k === 'enter') {
      if (this.ui.mode.kind === 'line' || this.ui.mode.kind === 'plan') this.finishDrawing();
    } else if ((k === 'z' || k === 'x') && (s.style === 'territoriaal' || s.style === 'strijd')) {
      const rs = TERR.ratios;
      let j = rs.findIndex((q) => Math.abs(q - (this.ui.ratio ?? 0.5)) < 0.001);
      if (j < 0) j = 2;
      j = Math.max(0, Math.min(rs.length - 1, j + (k === 'x' ? 1 : -1)));
      this.ui.ratio = rs[j];
    } else if (k === 'q' && (s.style === 'territoriaal' || s.style === 'strijd')) this.action('select-all');
    else if (k === 'p') this.action('diplo');
    else if ((s.style === 'territoriaal' || s.style === 'strijd') && (k === 'l' || k === 'b' || k === 'r')) return;
    else if (k === 'l') this.action('line');
    else if (k === 'b') this.action('supply-map');
    else if (k === 'r') {
      if (this.ui.selSettlement >= 0) this.action('levy');
      else this.action('rally');
    } else if (k === '1' || k === '2' || k === '3') {
      this.speed = [1, 2, 4][Number(k) - 1];
      this.paused = false;
    } else if (k === 'h') this.action('stance:attack');
    else if (k === 'g') this.action('stance:hold');
    else if (k === 'f1') {
      e.preventDefault();
      $('help').classList.toggle('hidden');
    } else if (k === 'c' || k === 'home') {
      const cap = s.settlements[s.factions[s.playerId].capitalId];
      if (cap) this.goto(cap.x, cap.y);
    } else if (k === 'tab') {
      // Volgend eigen leger.
      e.preventDefault();
      const own = [...s.armies.values()].filter((a) => a.owner === s.playerId && a.garrisonOf < 0);
      if (!own.length) return;
      const cur = own.findIndex((a) => a.id === this.ui.selArmies[0]);
      const a = own[(cur + 1) % own.length];
      this.clearSelection();
      this.ui.selArmies = [a.id];
      const p = armyPos(a);
      this.goto(p.x, p.y);
    } else if (k === '+' || k === '=') this.cam.zoom = Math.min(28, this.cam.zoom * 1.2);
    else if (k === '-') this.cam.zoom = Math.max(1.5, this.cam.zoom / 1.2);
    this.hud.forceRefresh();
  }

  showEnd(): void {
    const el = $('endscreen');
    if (!el.classList.contains('hidden')) return;
    const s = this.s;
    const won = s.winner === s.playerId;
    const w = s.factions[s.winner];
    el.querySelector('.box')!.innerHTML = `<h1>${won ? tr('Overwinning!', 'Victory!') : tr('Nederlaag', 'Defeat')}</h1>
      <p>${won ? tr('Je banier wappert over het land.', 'Your banner flies over the land.') : w ? tr(`${w.name} heeft gewonnen.`, `${w.name} has won.`) : tr('Je rijk is gevallen.', 'Your realm has fallen.')}</p>
      <p class="muted">${tr('Speeltijd', 'Play time')} ${Math.floor(s.tick / TICK_RATE / 60)} ${tr('minuten', 'minutes')} · seed ${s.seed}</p>
      <div class="row"><button data-menu="continue">${tr('Kaart bekijken', 'View map')}</button><button data-menu="restart">${tr('Nieuw spel', 'New game')}</button></div>`;
    el.classList.remove('hidden');
  }
}

// ---------------------------------------------------------------------------
// Opstart en menu

/**
 * Vaste teksten in index.html: elk element met data-en krijgt de Engelse tekst;
 * de Nederlandse wordt de eerste keer bewaard in data-nl. De uitleg (F1) heeft
 * een eigen Engelse versie.
 */
function applyStaticText(l: Lang): void {
  document.documentElement.lang = l;
  document.querySelectorAll<HTMLElement>('[data-en]').forEach((el) => {
    if (el.dataset.nl === undefined) el.dataset.nl = el.innerHTML;
    el.innerHTML = l === 'en' ? el.dataset.en! : el.dataset.nl;
  });
  document.querySelectorAll<HTMLElement>('[data-en-title]').forEach((el) => {
    if (el.dataset.nlTitle === undefined) el.dataset.nlTitle = el.title;
    el.title = l === 'en' ? el.dataset.enTitle! : el.dataset.nlTitle;
  });
  const help = $('help').querySelector<HTMLElement>('.box')!;
  if (help.dataset.nl === undefined) help.dataset.nl = help.innerHTML;
  help.innerHTML = l === 'en' ? HELP_EN : help.dataset.nl;
  document.title = tr('Banier — middeleeuwse territoriumstrategie', 'Banier — medieval territory strategy');
}

let game: Game | null = null;
/** Autosave: om de zoveel seconden speltijd. */
const AUTOSAVE_SEC = 120;

function fmtTime(tick: number): string {
  const sec = Math.floor(tick / TICK_RATE);
  return `${Math.floor(sec / 60)}:${String(sec % 60).padStart(2, '0')}`;
}

async function refreshSaves(): Promise<void> {
  const el = $('saves');
  const saves = await listSaves();
  el.innerHTML = saves.length
    ? `<span class="blabel">${tr('Opgeslagen spellen', 'Saved games')}</span>` +
      saves
        .map(
          ({ slot, meta }) =>
            `<button class="saverow" data-menu="load-${slot}"><b>${slot === 'auto' ? tr('Autosave', 'Autosave') : tr('Handmatig', 'Manual')}</b> · ${esc(meta.player)} · ${fmtTime(meta.tick)} · ${meta.land.toFixed(1)}% ${tr('land', 'land')}<small class="muted"> ${new Date(meta.savedAt).toLocaleString()}</small></button>`,
        )
        .join('')
    : '';
}

async function loadGame(slot: string): Promise<void> {
  $('menu').classList.add('hidden');
  $('loading').classList.remove('hidden');
  try {
    const text = await readSave(slot);
    if (!text) throw new Error('leeg');
    const s = deserializeGame(text);
    s.tacticalBattles = true;
    game?.destroy();
    game = new Game(s);
    $('hud').classList.remove('hidden');
  } catch (err) {
    $('menu').classList.remove('hidden');
    alert(tr('Laden mislukt: ', 'Loading failed: ') + String(err));
  } finally {
    $('loading').classList.add('hidden');
  }
}

/** Keuzes voor het eigen land (onthouden tussen spellen). */
const realm: { color: [number, number, number]; emblem: number } = { color: FACTION_STYLES[0].color, emblem: FACTION_STYLES[0].emblem };

function saveRealm(c: object): void {
  try {
    localStorage.setItem('banier-realm', JSON.stringify(c));
  } catch {
    /* geen opslag */
  }
}

function loadRealm(): { name?: string; capital?: string; color?: [number, number, number]; emblem?: number; perk?: string } {
  try {
    return JSON.parse(localStorage.getItem('banier-realm') || '{}');
  } catch {
    return {};
  }
}

const PERK_TEXT: Record<Perk, [string, string, string, string]> = {
  evenwicht: ['Evenwicht', 'Balanced', 'Geen bonus.', 'No bonus.'],
  handel: ['Handelaars', 'Merchants', '+400 goud en +200 voedsel.', '+400 gold and +200 food.'],
  krijg: ['Krijgers', 'Warriors', 'Een lijfwacht van 55 man en +60 ijzer.', 'A household guard of 55 men and +60 iron.'],
  groei: ['Kolonisten', 'Settlers', 'Groter startland en +60 inwoners.', 'Larger starting land and +60 people.'],
  bouw: ['Bouwers', 'Builders', '+250 hout en +200 steen.', '+250 wood and +200 stone.'],
};

function hex(c: [number, number, number]): string {
  return '#' + c.map((v) => v.toString(16).padStart(2, '0')).join('');
}

function drawRealmPreview(): void {
  const cv = $<HTMLCanvasElement>('cpreview');
  const ctx = cv.getContext('2d')!;
  ctx.clearRect(0, 0, cv.width, cv.height);
  drawShield(ctx, cv.width / 2, cv.height / 2, cv.width * 0.8, cv.height * 0.82, realm.color, realm.emblem);
  document.querySelectorAll<HTMLElement>('#ccolors .sw').forEach((el) => el.classList.toggle('on', el.dataset.c === hex(realm.color)));
  document.querySelectorAll<HTMLCanvasElement>('#cemblems canvas').forEach((el, k) => {
    el.classList.toggle('on', k === realm.emblem);
    const c2 = el.getContext('2d')!;
    c2.clearRect(0, 0, el.width, el.height);
    drawShield(c2, el.width / 2, el.height / 2, el.width * 0.78, el.height * 0.8, realm.color, k);
  });
}

function setupRealm(): void {
  const saved = loadRealm();
  if (saved.color && saved.color.length === 3) realm.color = saved.color;
  if (typeof saved.emblem === 'number') realm.emblem = saved.emblem % EMBLEM_COUNT;
  $<HTMLInputElement>('cname').value = saved.name ?? FACTION_STYLES[0].name;
  $<HTMLInputElement>('ccap').value = saved.capital ?? '';
  const sw = $('ccolors');
  sw.innerHTML =
    FACTION_STYLES.map((f) => `<button type="button" class="sw" data-c="${hex(f.color)}" style="background:${hex(f.color)}" title="${hex(f.color)}"></button>`).join('') +
    `<label class="sw custom" title="${tr('Eigen kleur', 'Custom colour')}"><input type="color" id="ccustom" /></label>`;
  sw.addEventListener('click', (e) => {
    const b = (e.target as HTMLElement).closest<HTMLElement>('.sw[data-c]');
    if (!b) return;
    const h = b.dataset.c!;
    realm.color = [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16)) as [number, number, number];
    drawRealmPreview();
  });
  const cc = $<HTMLInputElement>('ccustom');
  cc.value = hex(realm.color);
  cc.addEventListener('input', () => {
    realm.color = [1, 3, 5].map((i) => parseInt(cc.value.slice(i, i + 2), 16)) as [number, number, number];
    drawRealmPreview();
  });
  const em = $('cemblems');
  em.innerHTML = Array.from({ length: EMBLEM_COUNT }, (_, k) => `<canvas width="34" height="40" data-k="${k}"></canvas>`).join('');
  em.addEventListener('click', (e) => {
    const c = (e.target as HTMLElement).closest<HTMLCanvasElement>('canvas');
    if (!c) return;
    realm.emblem = Number(c.dataset.k);
    drawRealmPreview();
  });
  if (saved.perk) $<HTMLSelectElement>('perk').dataset.v = saved.perk;
  drawRealmPreview();
}

function startGame(): void {
  const seedText = ($<HTMLInputElement>('seed').value || '').trim() || String(Math.floor(Math.random() * 1e9));
  const factions = Number($<HTMLInputElement>('factions').value);
  const difficulty = $<HTMLSelectElement>('difficulty').value;
  const mapType = $<HTMLSelectElement>('maptype').value;
  const culture = Number($<HTMLSelectElement>('culture').value);
  const pick = $<HTMLInputElement>('pickstart').checked;
  // Meer landen = grotere kaart (tot dubbele oppervlakte).
  const k = Math.sqrt(Math.max(1, Math.min(2, factions / 10)));
  const custom = {
    name: $<HTMLInputElement>('cname').value,
    capital: $<HTMLInputElement>('ccap').value,
    color: realm.color,
    emblem: realm.emblem,
    perk: $<HTMLSelectElement>('perk').value as Perk,
  };
  saveRealm(custom);
  const opts: NewGameOptions = {
    seed: hashSeed(seedText),
    factions,
    difficulty,
    mapType,
    width: Math.round(MAP_DEFAULTS.width * k),
    height: Math.round(MAP_DEFAULTS.height * k),
    playerId: 1,
    culture,
    custom,
    pace: $<HTMLSelectElement>('pace').value as 'snel' | 'normaal',
    mode: $<HTMLSelectElement>('mode').value as 'normaal' | 'oorlog',
    style: $<HTMLSelectElement>('style').value as 'territoriaal' | 'klassiek' | 'strijd',
  };
  const launch = (o: NewGameOptions, choose: boolean) => {
    $('loading').classList.remove('hidden');
    setTimeout(() => {
      game?.destroy();
      const s = newGame(o);
      s.tacticalBattles = true;
      game = new Game(s);
      $('loading').classList.add('hidden');
      $('hud').classList.remove('hidden');
      // Dezelfde seed geeft dezelfde kaart: na de keuze opnieuw opbouwen met de nieuwe hoofdstad.
      if (choose) game.beginPickStart((x, y) => launch({ ...o, playerStart: { x, y } }, false));
      else if (s.style === 'strijd') {
        // Inzetfase: het spel staat stil tot de speler op spatie drukt.
        game.paused = true;
        game.setMode({ kind: 'place', tpl: 0 });
      }
    }, 30);
  };
  $('menu').classList.add('hidden');
  launch(opts, pick);
}

function init(): void {
  $<HTMLInputElement>('seed').value = String(Math.floor(Math.random() * 1e9));
  setupRealm();
  const fac = $<HTMLInputElement>('factions');
  const facLabel = $('factions-label');
  fac.value = String(MAP_DEFAULTS.factions);
  facLabel.textContent = fac.value;
  fac.addEventListener('input', () => (facLabel.textContent = fac.value));
  const mt = $<HTMLSelectElement>('maptype');
  mt.innerHTML = Object.entries(MAP_TYPES)
    .map(([k, v]) => `<option value="${k}">${v.name}</option>`)
    .join('');
  const mtDesc = () => ($('maptype-desc').textContent = MAP_TYPES[mt.value]?.description ?? '');
  mt.addEventListener('change', mtDesc);
  mtDesc();
  const diff = $<HTMLSelectElement>('difficulty');
  const DIFF_EN: Record<string, string> = { makkelijk: 'Easy', normaal: 'Normal', moeilijk: 'Hard' };
  const fillMenu = () => {
    const mtv = mt.value;
    mt.innerHTML = Object.entries(MAP_TYPES)
      .map(([k, v]) => `<option value="${k}">${v.name}</option>`)
      .join('');
    if (mtv) mt.value = mtv;
    mtDesc();
    const dv = diff.value || 'normaal';
    diff.innerHTML = Object.keys(AI.difficulty)
      .map((d) => `<option value="${d}">${tr(d[0].toUpperCase() + d.slice(1), DIFF_EN[d] ?? d)}</option>`)
      .join('');
    diff.value = dv;
    const cu = $<HTMLSelectElement>('culture');
    const cv = cu.value || '-1';
    cu.innerHTML = `<option value="-1">${tr('Standaard voor dit huis', 'Default for this house')}</option>` + CULTURES.map((c, k) => `<option value="${k}">${esc(cultureName(k))}</option>`).join('');
    cu.value = cv;
    const cd = () => ($('culture-desc').textContent = Number(cu.value) >= 0 ? cultureDesc(Number(cu.value)) : '');
    cu.onchange = cd;
    cd();
    const pk = $<HTMLSelectElement>('perk');
    const pv = pk.value || pk.dataset.v || 'evenwicht';
    pk.innerHTML = PERKS.map((p) => `<option value="${p}">${tr(PERK_TEXT[p][0], PERK_TEXT[p][1])} — ${tr(PERK_TEXT[p][2], PERK_TEXT[p][3])}</option>`).join('');
    pk.value = pv;
    const md = $<HTMLSelectElement>('mode');
    const mv = md.value || 'normaal';
    md.innerHTML = `<option value="normaal">${tr('Veroveren (normaal)', 'Conquest (normal)')}</option><option value="oorlog">${tr('Alleen oorlog', 'Total war')}</option>`;
    md.value = mv;
    const mdesc = () =>
      ($('mode-desc').textContent =
        md.value === 'oorlog'
          ? tr('Iedereen is meteen in oorlog met iedereen. Elk land begint met een leger en krijgt elke 30 s gratis versterkingen. Geen vrede, wel vazallen.', 'Everyone is at war with everyone from the start. Every realm begins with an army and gets free reinforcements every 30 s. No peace, but vassals.')
          : tr('Bouw je land op, breid uit, sluit vrede of verklaar oorlog. Maak zwakkere landen tot vazal.', 'Build your realm, expand, make peace or declare war. Turn weaker realms into vassals.'));
    md.onchange = mdesc;
    mdesc();
    const st = $<HTMLSelectElement>('style');
    const stv = st.value || 'territoriaal';
    st.innerHTML = `<option value="territoriaal">${tr('Territoriaal (eenvoudig)', 'Territorial (simple)')}</option><option value="strijd">${tr('Strijd (alleen legers)', 'Battle (armies only)')}</option><option value="klassiek">${tr('Klassiek (legers en economie)', 'Classic (armies and economy)')}</option>`;
    st.value = stv;
    const sdesc = () =>
      ($('style-desc').textContent =
        st.value === 'strijd'
          ? tr('Pure oorlog: de kaart is verdeeld en iedereen vecht. Alleen legers nemen land in. Land dat niet via eigen grond met een stad of fort verbonden is, is afgesneden: het brokkelt af en legers erin verhongeren. Zet legers in op bevoorrade grond, flankeer, graaf in en omsingel.', 'Pure war: the map is divided and everyone fights. Only armies take land. Land not connected through own ground to a city or fort is cut off: it crumbles and armies inside starve. Deploy on supplied ground, flank, dig in and encircle.')
          : st.value === 'territoriaal'
          ? tr('Eén troepenpool die vanzelf groeit. Klik op land om een golf te sturen met het gekozen percentage. Steden, forten en havens koop je met troepen. Heuvels, bergen, forten en dichte verdediging maken oorlogen zwaar.', 'One troop pool that grows by itself. Click land to send a wave with the chosen share. Cities, forts and harbours are bought with troops. Hills, mountains, forts and dense defence make wars hard.')
          : tr('Goud, voedsel, gebouwen, legers, bevoorrading en tactische veldslagen.', 'Gold, food, buildings, armies, supply and tactical battles.'));
    st.onchange = sdesc;
    sdesc();
    const pc = $<HTMLSelectElement>('pace');
    const pcv = pc.value || 'snel';
    pc.innerHTML = `<option value="snel">${tr('Snel en eenvoudig', 'Fast and simple')}</option><option value="normaal">${tr('Normaal', 'Normal')}</option>`;
    pc.title = tr('Snel: dubbele startmiddelen, half zo lang bouwen, sneller rekruteren en uitbreiden, minder bevoorradingszorgen. Normaal: trager, bevoorrading telt volledig.', 'Fast: double starting resources, half the build time, faster recruiting and expansion, fewer supply worries. Normal: slower, supply fully counts.');
    pc.value = pcv;
  };
  const langSel = $<HTMLSelectElement>('lang');
  const applyLang = (l: Lang) => {
    setLang(l);
    langSel.value = l;
    try {
      localStorage.setItem('banier-lang', l);
    } catch {
      /* geen opslag */
    }
    applyStaticText(l);
    fillMenu();
  };
  langSel.addEventListener('change', () => applyLang(langSel.value as Lang));
  const q0 = new URLSearchParams(location.search).get('lang');
  let saved: string | null = null;
  try {
    saved = localStorage.getItem('banier-lang');
  } catch {
    /* geen opslag */
  }
  const startLang = (q0 === 'en' || q0 === 'nl' ? q0 : saved === 'en' ? 'en' : 'nl') as Lang;
  applyLang(startLang);
  void refreshSaves();

  document.addEventListener('click', (e) => {
    const t = e.target as HTMLElement;
    const menuBtn = t.closest<HTMLElement>('[data-menu]');
    if (menuBtn) {
      const m = menuBtn.dataset.menu;
      if (m === 'start') startGame();
      if (m?.startsWith('load-')) void loadGame(m.slice(5));
      if (m === 'random') $<HTMLInputElement>('seed').value = String(Math.floor(Math.random() * 1e9));
      if (m === 'restart') {
        game?.battle?.destroy();
        $('bprompt').classList.add('hidden');
        $('endscreen').classList.add('hidden');
        $('hud').classList.add('hidden');
        $('menu').classList.remove('hidden');
        void refreshSaves();
      }
      if (m === 'continue') $('endscreen').classList.add('hidden');
      if (m === 'close-help') $('help').classList.add('hidden');
      return;
    }
    if (!game) return;
    const btn = t.closest<HTMLElement>('[data-action]');
    if (btn && !(btn as HTMLButtonElement).disabled) {
      game.action(btn.dataset.action!);
      return;
    }
    const sel = t.closest<HTMLElement>('[data-select-settlement]');
    if (sel) {
      game.clearSelection();
      game.ui.selSettlement = Number(sel.dataset.selectSettlement);
    }
    const go = t.closest<HTMLElement>('[data-goto]');
    if (go) {
      const [x, y] = go.dataset.goto!.split(',').map(Number);
      game.goto(x, y);
    }
  });

  const canvas = $<HTMLCanvasElement>('view');
  canvas.addEventListener('mousedown', (e) => game?.onMouseDown(e));
  window.addEventListener('mousemove', (e) => {
    if (e.target === canvas || game?.isDragging()) game?.onMouseMove(e);
  });
  window.addEventListener('mouseup', (e) => game?.onMouseUp(e));
  canvas.addEventListener('wheel', (e) => game?.onWheel(e), { passive: false });
  canvas.addEventListener('contextmenu', (e) => e.preventDefault());
  document.addEventListener('contextmenu', (e) => {
    const el = (e.target as HTMLElement).closest<HTMLElement>('[data-edit]');
    if (!el || !game) return;
    e.preventDefault();
    game.openDesigner(Number(el.dataset.edit));
  });
  canvas.addEventListener('mouseleave', () => game?.hud.hideTooltip());
  window.addEventListener('keydown', (e) => game?.onKey(e, true));
  window.addEventListener('keyup', (e) => game?.onKey(e, false));
  window.addEventListener('resize', () => game?.resize());
  const mini = $<HTMLCanvasElement>('minimap');
  const miniGo = (e: MouseEvent) => {
    if (!game) return;
    const r = mini.getBoundingClientRect();
    game.cam.cx = ((e.clientX - r.left) / r.width) * game.s.map.w;
    game.cam.cy = ((e.clientY - r.top) / r.height) * game.s.map.h;
  };
  let miniDrag = false;
  mini.addEventListener('mousedown', (e) => {
    miniDrag = true;
    miniGo(e);
  });
  window.addEventListener('mouseup', () => (miniDrag = false));
  mini.addEventListener('mousemove', (e) => miniDrag && miniGo(e));

  // Snelstart via URL: ?seed=123&start=1
  const q = new URLSearchParams(location.search);
  if (q.get('seed')) $<HTMLInputElement>('seed').value = q.get('seed')!;
  if (q.get('factions')) {
    fac.value = q.get('factions')!;
    facLabel.textContent = fac.value;
  }
  if (q.get('map') && MAP_TYPES[q.get('map')!]) {
    mt.value = q.get('map')!;
    mtDesc();
  }
  if (q.get('start')) {
    // Snelstart via de URL: startplek alleen kiezen met &pick=1.
    $<HTMLInputElement>('pickstart').checked = q.get('pick') === '1';
    startGame();
  }
  (window as unknown as { banier: () => Game | null }).banier = () => game;
  // Testhulp: n ticks vooruitspoelen.
  // Testhulp: twee legers naast elkaar zetten zodat een veldslag start.
  (window as unknown as { banierBattle: (own: number[], foe: number[]) => void }).banierBattle = (own: number[], foe: number[]) => {
    if (!game) return;
    const s = game.s;
    const cap = s.settlements[s.factions[s.playerId].capitalId];
    const enemy = s.factions.find((f) => f.alive && f.id && f.id !== s.playerId)!;
    setRelation(s, s.playerId, enemy.id, REL.War);
    const c1 = new Array(UNIT_COUNT).fill(0);
    const c2 = new Array(UNIT_COUNT).fill(0);
    own.forEach((n, u) => (c1[u] = n));
    foe.forEach((n, u) => (c2[u] = n));
    createArmy(s, s.playerId, cap.x + 3, cap.y, c1);
    createArmy(s, enemy.id, cap.x + 5, cap.y, c2);
  };
  (window as unknown as { banierStep: (n: number) => void }).banierStep = (n: number) => {
    if (game) for (let k = 0; k < n; k++) step(game.s);
  };
}

init();

function loadTemplates(): ArmyTemplate[] {
  try {
    const raw = JSON.parse(localStorage.getItem('banier-armies') || 'null');
    if (Array.isArray(raw) && raw.every((t) => typeof t?.name === 'string' && Array.isArray(t.comp))) {
      return raw.map((t: ArmyTemplate) => ({ name: t.name, comp: Array.from({ length: UNIT_COUNT }, (_, i) => Math.max(0, Number(t.comp[i]) || 0)) }));
    }
  } catch {
    /* kapotte opslag: standaard gebruiken */
  }
  return defaultTemplates();
}

function saveTemplates(t: ArmyTemplate[]): void {
  try {
    localStorage.setItem('banier-armies', JSON.stringify(t));
  } catch {
    /* geen opslag beschikbaar */
  }
}
