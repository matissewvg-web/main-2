import './style.css';
import { AI, BuildingType, MAP_DEFAULTS, MAP_TYPES, ResKey, TICK_RATE, UnitId } from './config/balance';
import { hashSeed } from './core/rng';
import { Camera, Mode, Renderer, UIState } from './render/renderer';
import {
  mergeArmies,
  orderMove,
  recruit,
  sortie,
  splitArmy,
  stationArmy,
} from './sim/armies';
import { buildBridge, buildRoadTile, buildWalls, canRoad, demolish, growSettlement, placeBuilding, upgradeBuilding } from './sim/buildings';
import { research, sell } from './sim/economy';
import { newGame, step } from './sim/sim';
import { Army, GameState, armyPos, log } from './sim/state';
import { cancelExpansion, startExpansion } from './sim/territory';
import { Hud } from './ui/hud';
import { F } from './world/map';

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
  };
  renderer: Renderer;
  hud: Hud;
  speed = 1;
  paused = false;
  private acc = 0;
  private last = performance.now();
  private lastHud = 0;
  private lastMini = 0;
  private keys = new Set<string>();
  private canvas = $<HTMLCanvasElement>('view');
  private ctx = this.canvas.getContext('2d')!;
  private mini = $<HTMLCanvasElement>('minimap');
  private drag: { sx: number; sy: number; cx: number; cy: number; moved: boolean; box: boolean; button: number } | null = null;
  private raf = 0;
  stopped = false;

  constructor(s: GameState) {
    this.s = s;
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

  destroy(): void {
    this.stopped = true;
    cancelAnimationFrame(this.raf);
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
    if (!this.paused && !this.s.ended) this.acc += dt * this.speed;
    let steps = 0;
    const tickLen = 1 / TICK_RATE;
    while (this.acc >= tickLen && steps < 16) {
      step(this.s);
      this.acc -= tickLen;
      steps++;
    }
    if (steps >= 16) this.acc = 0;
    this.panKeys(dt);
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

  setMode(mode: Mode): void {
    this.ui.mode = mode;
    this.ui.roadPreview = [];
    this.canvas.style.cursor = mode.kind === 'select' ? 'default' : 'crosshair';
    this.hud.forceRefresh();
  }

  clearSelection(): void {
    this.ui.selArmies = [];
    this.ui.selSettlement = -1;
    this.ui.selBuilding = -1;
  }

  // -------------------------------------------------------------------------
  // Muis

  armyAt(sx: number, sy: number): Army | null {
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

  settlementAtScreen(sx: number, sy: number): number {
    const r = Math.max(12, this.cam.zoom * 1.8);
    for (const st of this.s.settlements) {
      const [x, y] = this.cam.toScreen(st.x + 0.5, st.y + 0.5);
      if (Math.hypot(sx - x, sy - y) < r) return st.id;
    }
    return -1;
  }

  isDragging(): boolean {
    return this.drag !== null;
  }

  onMouseDown(e: MouseEvent): void {
    this.drag = { sx: e.clientX, sy: e.clientY, cx: this.cam.cx, cy: this.cam.cy, moved: false, box: e.shiftKey && e.button === 0 && this.ui.mode.kind === 'select', button: e.button };
  }

  onMouseMove(e: MouseEvent): void {
    const [wx, wy] = this.cam.toWorld(e.clientX, e.clientY);
    this.ui.hoverX = Math.floor(wx);
    this.ui.hoverY = Math.floor(wy);
    if (this.ui.mode.kind === 'road' && this.ui.mode.start >= 0) this.ui.roadPreview = this.roadLine(this.ui.mode.start, this.ui.hoverX, this.ui.hoverY);
    const d = this.drag;
    if (d) {
      const dx = e.clientX - d.sx;
      const dy = e.clientY - d.sy;
      if (Math.abs(dx) + Math.abs(dy) > 5) d.moved = true;
      if (d.moved) {
        if (d.box) this.ui.box = { x0: Math.min(d.sx, e.clientX), y0: Math.min(d.sy, e.clientY), x1: Math.max(d.sx, e.clientX), y1: Math.max(d.sy, e.clientY) };
        else if (d.button === 0 || d.button === 1) {
          this.cam.cx = d.cx - dx / this.cam.zoom;
          this.cam.cy = d.cy - dy / this.cam.zoom;
          this.clampCam();
        }
      }
      this.hud.hideTooltip();
    } else this.hud.showTile(this.ui.hoverX, this.ui.hoverY, e.clientX, e.clientY);
  }

  onMouseUp(e: MouseEvent): void {
    const d = this.drag;
    this.drag = null;
    if (!d) return;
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
    if (d.moved) return;
    if (e.button === 2) this.rightClick(e);
    else if (e.button === 0) this.leftClick(e);
  }

  leftClick(e: MouseEvent): void {
    const s = this.s;
    const x = this.ui.hoverX;
    const y = this.ui.hoverY;
    const pid = s.playerId;
    const mode = this.ui.mode;
    if (mode.kind === 'build') {
      const b = placeBuilding(s, pid, mode.type, x, y);
      if (!b) this.flash('Hier kan dat niet');
      if (!e.shiftKey && b) this.setMode({ kind: 'select' });
      this.hud.forceRefresh();
      return;
    }
    if (mode.kind === 'bridge') {
      if (!buildBridge(s, pid, s.map.idx(x, y))) this.flash('Hier kan geen brug');
      else this.setMode({ kind: 'select' });
      return;
    }
    if (mode.kind === 'road') {
      if (!s.map.inBounds(x, y)) return;
      if (mode.start < 0) {
        if (s.map.owner[s.map.idx(x, y)] !== pid) return this.flash('Begin in je eigen gebied');
        this.ui.mode = { kind: 'road', start: s.map.idx(x, y) };
        return;
      }
      const line = this.roadLine(mode.start, x, y);
      let built = 0;
      for (const i of line) if (buildRoadTile(s, pid, i)) built++;
      if (!built) this.flash('Geen weg gebouwd (eigen gebied, geen berg, genoeg hout/steen)');
      this.ui.mode = { kind: 'road', start: s.map.idx(x, y) };
      this.ui.roadPreview = [];
      return;
    }
    if (mode.kind === 'expand') {
      if (!startExpansion(s, pid, mode.pkg, x, y)) this.flash('Uitbreiden lukt niet (budget, kolonisten of geen grens met neutraal land)');
      this.setMode({ kind: 'select' });
      return;
    }
    // Selecteren
    const a = this.armyAt(e.clientX, e.clientY);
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
    const st = this.settlementAtScreen(e.clientX, e.clientY);
    if (st >= 0) this.ui.selSettlement = st;
    else if (s.map.inBounds(x, y)) {
      const bid = s.map.building[s.map.idx(x, y)];
      if (bid) this.ui.selBuilding = bid - 1;
    }
    this.hud.forceRefresh();
  }

  rightClick(_e: MouseEvent): void {
    if (this.ui.mode.kind !== 'select') {
      this.setMode({ kind: 'select' });
      return;
    }
    const s = this.s;
    const own = this.ui.selArmies.map((id) => s.armies.get(id)).filter((a): a is Army => !!a && a.owner === s.playerId);
    if (!own.length) return;
    const x = this.ui.hoverX;
    const y = this.ui.hoverY;
    if (!s.map.inBounds(x, y)) return;
    // Doel op een nederzetting? Gebruik het midden ervan.
    const stId = this.settlementAtScreen(...this.cam.toScreen(x + 0.5, y + 0.5));
    const tx = stId >= 0 ? s.settlements[stId].x : x;
    const ty = stId >= 0 ? s.settlements[stId].y : y;
    own.forEach((a, k) => {
      if (a.garrisonOf >= 0) return;
      const off = own.length > 1 && stId < 0 ? [[0, 0], [1, 0], [0, 1], [-1, 0], [0, -1], [1, 1], [-1, -1], [1, -1], [-1, 1]][k % 9] : [0, 0];
      orderMove(s, a, tx + off[0], ty + off[1]);
    });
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
    const [wx, wy] = this.cam.toWorld(e.clientX, e.clientY);
    const f = e.deltaY < 0 ? 1.15 : 1 / 1.15;
    this.cam.zoom = Math.max(1.5, Math.min(28, this.cam.zoom * f));
    const [nx, ny] = this.cam.toWorld(e.clientX, e.clientY);
    this.cam.cx += wx - nx;
    this.cam.cy += wy - ny;
    this.clampCam();
  }

  flash(text: string): void {
    log(this.s, this.s.playerId, text);
    this.hud.forceRefresh();
  }

  // -------------------------------------------------------------------------
  // Knoppen

  action(act: string): void {
    const s = this.s;
    const pid = s.playerId;
    const [cmd, arg] = act.split(':');
    const armies = this.ui.selArmies.map((id) => s.armies.get(id)).filter((a): a is Army => !!a && a.owner === pid);
    switch (cmd) {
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
        for (const a of armies) if (!stationArmy(s, a)) this.flash('Geen eigen nederzetting of burcht binnen 2 tegels');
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
      case 'upgrade': {
        const b = s.buildings.get(this.ui.selBuilding);
        if (b) upgradeBuilding(s, b);
        break;
      }
      case 'demolish': {
        const b = s.buildings.get(this.ui.selBuilding);
        if (b && confirm('Dit gebouw afbreken?')) {
          demolish(s, b);
          this.ui.selBuilding = -1;
        }
        break;
      }
      case 'research':
        research(s, pid, arg as 'weapon' | 'armor');
        break;
      case 'sell':
        sell(s, pid, arg as ResKey);
        break;
      case 'help':
        $('help').classList.toggle('hidden');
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
    const k = e.key.toLowerCase();
    if (down) this.keys.add(k);
    else this.keys.delete(k);
    if (!down) return;
    const s = this.s;
    if (k === ' ') {
      this.paused = !this.paused;
      e.preventDefault();
    } else if (k === 'escape') {
      if (this.ui.mode.kind !== 'select') this.setMode({ kind: 'select' });
      else this.clearSelection();
      $('help').classList.add('hidden');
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
    el.querySelector('.box')!.innerHTML = `<h1>${won ? 'Overwinning!' : 'Nederlaag'}</h1>
      <p>${won ? 'Je banier wappert over het land.' : w ? `${w.name} heeft gewonnen.` : 'Je rijk is gevallen.'}</p>
      <p class="muted">Speeltijd ${Math.floor(s.tick / TICK_RATE / 60)} minuten · seed ${s.seed}</p>
      <div class="row"><button data-menu="continue">Kaart bekijken</button><button data-menu="restart">Nieuw spel</button></div>`;
    el.classList.remove('hidden');
  }
}

// ---------------------------------------------------------------------------
// Opstart en menu

let game: Game | null = null;

function startGame(): void {
  const seedText = ($<HTMLInputElement>('seed').value || '').trim() || String(Math.floor(Math.random() * 1e9));
  const factions = Number($<HTMLInputElement>('factions').value);
  const difficulty = $<HTMLSelectElement>('difficulty').value;
  const mapType = $<HTMLSelectElement>('maptype').value;
  const color = Number($<HTMLSelectElement>('color').value);
  $('menu').classList.add('hidden');
  $('loading').classList.remove('hidden');
  setTimeout(() => {
    game?.destroy();
    const s = newGame({ seed: hashSeed(seedText), factions, difficulty, mapType, width: MAP_DEFAULTS.width, height: MAP_DEFAULTS.height, playerId: Math.min(color, factions) });
    game = new Game(s);
    $('loading').classList.add('hidden');
    $('hud').classList.remove('hidden');
  }, 30);
}

function init(): void {
  $<HTMLInputElement>('seed').value = String(Math.floor(Math.random() * 1e9));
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
  diff.innerHTML = Object.keys(AI.difficulty)
    .map((d) => `<option value="${d}" ${d === 'normaal' ? 'selected' : ''}>${d[0].toUpperCase() + d.slice(1)}</option>`)
    .join('');

  document.addEventListener('click', (e) => {
    const t = e.target as HTMLElement;
    const menuBtn = t.closest<HTMLElement>('[data-menu]');
    if (menuBtn) {
      const m = menuBtn.dataset.menu;
      if (m === 'start') startGame();
      if (m === 'random') $<HTMLInputElement>('seed').value = String(Math.floor(Math.random() * 1e9));
      if (m === 'restart') {
        $('endscreen').classList.add('hidden');
        $('hud').classList.add('hidden');
        $('menu').classList.remove('hidden');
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
  if (q.get('start')) startGame();
  (window as unknown as { banier: () => Game | null }).banier = () => game;
}

init();
