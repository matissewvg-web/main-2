/**
 * Besturing van een geleide veldslag: invoer, knoppen, info en uitslag.
 * Ook het keuzevenster "leiden of automatisch" en het uitslagvenster.
 */
import { BATTLE, CULTURES, UNITS, UNIT_COUNT, UNIT_IDS } from '../config/balance';
import { TEMPLATES, Template, allAttack, battleThink, deploy } from '../battle/ai';
import { Battle, Block, C, Formation, LINE_ROLES, LineRole, alive, battleTick, canFormation, cellAt, isRanged, nearestPassable, orderAttack, orderMove, orderRetreat, orderWithdraw, passableCell, setFormation, sideMen, sideMorale, supported, visibleTo } from '../battle/core';
import { BattleSummary, applyResult, pendingArmies, placeName } from '../battle/resolve';
import { tr } from '../i18n';
import { BattleView } from '../render/battle';
import { debriefLines, timelineSvg } from './debrief';
import { cultureDesc, cultureName, variantName } from '../sim/doctrine';
import { Army, GameState, PendingBattle } from '../sim/state';
import { ic, unitImg } from './uiIcons';

function esc(t: string): string {
  return t.replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]!);
}

const $ = (id: string) => document.getElementById(id)!;

function compOf(armies: Army[]): number[] {
  const c = new Array(UNIT_COUNT).fill(0);
  for (const a of armies) for (let u = 0; u < UNIT_COUNT; u++) c[u] += a.comp[u];
  return c;
}

function compChips(c: number[], hidden = false, variants?: number[]): string {
  if (hidden) return `<span class="muted">${tr('Samenstelling onbekend: geen verkenners', 'Composition unknown: no scouts')}</span>`;
  return c
    .map((n, u) => {
      if (n < 1) return '';
      const v = variants?.[u] ?? 0;
      return `<span class="bchip">${unitImg(u)}<b>${Math.round(n)}</b> ${esc(UNITS[UNIT_IDS[u]].name)}${v ? ` <small class="muted">· ${esc(variantName(u, v))}</small>` : ''}</span>`;
    })
    .join('');
}

const TPL_NAME: Record<Template, [string, string, string]> = {
  line: ['Linie', 'Line', 'line'],
  defend: ['Verdediging', 'Defence', 'shield'],
  hook: ['Haak', 'Hook', 'arrowL'],
  wedge: ['Wig', 'Wedge', 'up'],
};
const TPL_DESC: Record<Template, [string, string]> = {
  line: ['Voetvolk voor, schutters erachter, ruiters op beide flanken.', 'Infantry in front, archers behind, cavalry on both flanks.'],
  defend: ['Speren vooraan, alles dicht op elkaar, ruiters als reserve.', 'Spears in front, everything close together, cavalry in reserve.'],
  hook: ['Alle ruiters op één flank om de vijand te omtrekken.', 'All cavalry on one flank to go around the enemy.'],
  wedge: ['Voetvolk in een punt die het midden doorbreekt.', 'Infantry in a point that breaks the centre.'],
};
const FORM: [Formation, string, string, string, string, string][] = [
  ['line', 'Linie', 'Line', 'line', 'Breed front: veel mannen vechten mee.', 'Wide front: many men fight.'],
  ['column', 'Kolom', 'Column', 'up', 'Smal en 35% sneller, maar zwak in een gevecht.', 'Narrow and 35% faster, but weak in a fight.'],
  ['square', 'Kring', 'Square', 'shield', 'Alleen voetvolk: geen flanken, stopt ruiters, kan niet bewegen.', 'Infantry only: no flanks, stops cavalry, cannot move.'],
  ['loose', 'Los', 'Loose', 'split', 'Verspreid: pijlen doen 45% minder, zwakker in de melee.', 'Spread out: arrows deal 45% less, weaker in melee.'],
  ['wall', 'Schildmuur', 'Shield wall', 'wall', 'Alleen met schild of piek: stopt charges en pijlen van voren, traag en zwak in de flank.', 'Shield or pike only: stops charges and arrows from the front, slow and weak in the flank.'],
  ['wedge', 'Wig', 'Wedge', 'up', 'Diep en snel: harde charge en doorbraak van voren, kwetsbaar opzij.', 'Deep and fast: hard charge and breakthrough from the front, vulnerable at the sides.'],
];
const ROLE_NAME: Record<LineRole, [string, string, string]> = {
  front: ['I', 'Voorste linie', 'Front line'],
  second: ['II', 'Tweede linie', 'Second line'],
  reserve: ['R', 'Reserve', 'Reserve'],
  flank: ['F', 'Flank', 'Flank'],
  skirm: ['S', 'Schutters', 'Skirmishers'],
};
const ROLE_DESC: Record<LineRole, [string, string]> = {
  front: ['Rukt samen op en houdt de linie.', 'Advances together and holds the line.'],
  second: ['Volgt de voorste linie, lost vermoeide blokken af en dicht gaten.', 'Follows the front line, relieves tired blocks and plugs gaps.'],
  reserve: ['Blijft achter en grijpt in als de vijand doorbreekt of omtrekt.', 'Stays back and steps in when the enemy breaks through or flanks.'],
  flank: ['Ruiters: wachten tot de linies vechten en vallen dan flank of schutters aan.', 'Cavalry: wait until the lines fight, then hit flanks or archers.'],
  skirm: ['Schutters: schieten achter de linie en wijken voor gevaar.', 'Shooters: fire from behind the line and fall back from danger.'],
};

/** Keuzevenster: leiden of automatisch. */
export function battlePromptHtml(s: GameState, p: PendingBattle): string {
  const { own, enemy } = pendingArmies(s, p);
  const fe = s.factions[p.enemyOwner];
  const fo = s.factions[s.playerId];
  const co = compOf(own);
  const ce = compOf(enemy);
  const n = (c: number[]) => Math.round(c.reduce((a, b) => a + b, 0));
  const scouts = co[5] >= 1;
  const ratio = n(co) / Math.max(1, n(ce));
  return `<div class="box battleprompt">
    <h2>${ic('swords')} ${tr(`Veldslag bij ${esc(placeName(s, p.x, p.y))}!`, `Battle of ${esc(placeName(s, p.x, p.y))}!`)}</h2>
    <p class="muted">${tr('Je leger botst op een groot vijandelijk leger. De kaart staat stil tot je kiest.', 'Your army runs into a large enemy army. The map waits until you choose.')}</p>
    <div class="vs">
      <div class="vside"><h3><span class="sw" style="background:rgb(${fo.color.join(',')})"></span>${esc(fo.name)}</h3>
        <div class="vnum">${n(co)} <small>${tr('man', 'men')}</small></div>
        <div class="muted small">${esc(cultureName(fo.culture))}</div>
        <div class="bchips">${compChips(co, false, fo.variants)}</div></div>
      <div class="vmid">VS<small>${ratio >= 1 ? '×' + ratio.toFixed(1) : '×' + (1 / ratio).toFixed(1) + ' ' + tr('tegen jou', 'against you')}</small></div>
      <div class="vside"><h3><span class="sw" style="background:rgb(${fe.color.join(',')})"></span>${esc(fe.name)}</h3>
        <div class="vnum">${scouts ? n(ce) : '~' + Math.round(n(ce) / 25) * 25} <small>${tr('man', 'men')}</small></div>
        <div class="muted small">${esc(cultureName(fe.culture))}: ${esc(cultureDesc(fe.culture))}</div>
        <div class="bchips">${compChips(ce, !scouts, fe?.variants)}</div></div>
    </div>
    <div class="row center">
      <button class="big good" data-action="battle-lead">${ic('flag')} ${tr('Zelf leiden', 'Lead it yourself')}</button>
      <button class="big" data-action="battle-auto">${ic('play')} ${tr('Automatisch', 'Auto-resolve')}</button>
    </div>
    <p class="hint">${tr('Automatisch gebruikt dezelfde regels met de slag-AI aan beide kanten. Zelf leiden geeft je opstelling, flanken en reserves in handen.', 'Auto-resolve uses the same rules with the battle AI on both sides. Leading gives you deployment, flanks and reserves.')}</p>
  </div>`;
}

function debriefHtml(sum: BattleSummary, me: 0 | 1): string {
  const lines = debriefLines(sum, me);
  if (!lines.length) return '';
  const col = (c?: [number, number, number]) => (c ? `rgb(${c.join(',')})` : '#999');
  return `<div class="debrief"><h3>${tr('Nabespreking', 'Debrief')}</h3><ul>${lines.map((l) => `<li>${esc(l)}</li>`).join('')}</ul>${timelineSvg(sum, [col(sum.colors?.[0]), col(sum.colors?.[1])])}</div>`;
}

export function battleResultHtml(sum: BattleSummary, playerSide = 0): string {
  const won = sum.winner === playerSide;
  const draw = sum.winner === 2;
  const title = draw ? tr('Onbeslist', 'Undecided') : won ? tr('Overwinning!', 'Victory!') : sum.retreated === playerSide ? tr('Teruggetrokken', 'Retreated') : tr('Nederlaag', 'Defeat');
  const rows = [0, 1]
    .map((side) => {
      const lost = sum.lostBy[side]
        .map((n, u) => (n >= 0.5 ? `<span class="bchip">${unitImg(u)}<b>-${Math.round(n)}</b></span>` : ''))
        .join('');
      return `<tr><td><b>${esc(sum.names[side])}</b></td><td>${Math.round(sum.start[side])}</td><td class="${side === playerSide ? 'warn' : ''}">-${Math.round(sum.lost[side])}</td><td><div class="bchips">${lost || '–'}</div></td></tr>`;
    })
    .join('');
  return `<div class="box battleresult ${won ? 'won' : draw ? '' : 'lost'}">
    <h2>${ic(won ? 'star' : draw ? 'flag' : 'fire')} ${title}</h2>
    <p class="muted">${tr(`Veldslag bij ${esc(sum.place)}`, `Battle of ${esc(sum.place)}`)}</p>
    <table class="comp"><thead><tr><th></th><th>${tr('Begin', 'Start')}</th><th>${tr('Verlies', 'Lost')}</th><th></th></tr></thead><tbody>${rows}</tbody></table>
    ${debriefHtml(sum, playerSide as 0 | 1)}
    ${sum.pursuit >= 1 ? `<p class="hint">${tr(`Achtervolging: ${Math.round(sum.pursuit)} vluchters gedood door ruiters.`, `Pursuit: ${Math.round(sum.pursuit)} fleeing men cut down by cavalry.`)}</p>` : ''}
    <p class="hint">${won ? tr('De vijand slaat op de vlucht. Je legers krijgen even rust voor de volgende slag.', 'The enemy flees. Your armies get a short rest before the next battle.') : draw ? tr('Niemand houdt het veld. Het gevecht gaat gewoon verder op de kaart.', 'Nobody holds the field. The fight continues on the map.') : tr('Je leger slaat op de vlucht naar de dichtstbijzijnde nederzetting.', 'Your army flees to the nearest settlement.')}</p>
    <div class="row center"><button class="big" data-action="battle-close">${ic('map')} ${tr('Terug naar de kaart', 'Back to the map')}</button></div>
  </div>`;
}

interface Host {
  s: GameState;
  canvas: HTMLCanvasElement;
  ctx: CanvasRenderingContext2D;
  dpr: number;
  flash(t: string): void;
}

export class BattleController {
  bt: Battle;
  view = new BattleView();
  sel = new Set<number>();
  speed = 1;
  paused = false;
  deployLeft = BATTLE.deploySec;
  done = false;
  summary: BattleSummary | null = null;
  private acc = 0;
  private hover: Block | null = null;
  private drag: { sx: number; sy: number; button: number; moved: boolean; blocks: { b: Block; dx: number; dy: number }[] | null; cx: number; cy: number } | null = null;
  private box: { x0: number; y0: number; x1: number; y1: number } | null = null;
  private dragTarget: { x: number; y: number; face?: number } | null = null;
  private root = $('battle');
  private lastHud = 0;
  private lastKey = '';

  constructor(
    private host: Host,
    bt: Battle,
  ) {
    this.bt = bt;
    this.root.classList.remove('hidden');
    $('hud').classList.add('hidden');
    this.root.innerHTML = `<div id="btop"></div><div id="binfo"></div><div id="bbar"></div><div id="bresult" class="overlay hidden"></div><div id="bhelp"></div>`;
    $('bhelp').innerHTML = tr(
      '<b>Klik</b> selecteren · <b>sleep</b> kader · <b>rechtsklik</b> bewegen / aanvallen · <b>rechtsklik + slepen</b> richting · <b>spatie</b> pauze · <b>1-6</b> formatie · <b>W</b> terugvallen · <b>A</b> alle blokken vrij',
      '<b>Click</b> select · <b>drag</b> box · <b>right-click</b> move / attack · <b>right-click + drag</b> facing · <b>space</b> pause · <b>1-6</b> formation · <b>W</b> fall back · <b>A</b> all blocks free',
    );
    this.renderHud(true);
  }

  destroy(): void {
    this.root.classList.add('hidden');
    this.root.innerHTML = '';
    $('hud').classList.remove('hidden');
  }

  get side(): number {
    return 0;
  }

  frame(dt: number, now: number): void {
    const bt = this.bt;
    if (bt.phase === 'deploy') {
      this.deployLeft -= dt;
      if (this.deployLeft <= 0) this.start();
    } else if (bt.phase === 'fight' && !this.paused) {
      this.acc += dt * this.speed;
      let n = 0;
      while (this.acc >= 0.1 && n < 40) {
        battleThink(bt);
        battleTick(bt);
        this.acc -= 0.1;
        n++;
      }
      if (n >= 40) this.acc = 0;
    }
    if (bt.phase === 'done' && !this.done) this.finish();
    const c = this.host.canvas;
    const w = c.width / this.host.dpr;
    const h = c.height / this.host.dpr;
    this.view.layout(bt, w, h, 64, 116);
    this.host.ctx.setTransform(this.host.dpr, 0, 0, this.host.dpr, 0, 0);
    for (const id of [...this.sel]) {
      const b = bt.blocks.find((x) => x.id === id);
      if (!b || b.state !== 'ok') this.sel.delete(id);
    }
    this.view.draw(this.host.ctx, bt, this.side, this.sel, { box: this.box, hover: this.hover, time: now / 1000, dragTarget: this.dragTarget });
    if (now - this.lastHud > 200) {
      this.lastHud = now;
      this.renderHud();
    }
  }

  start(): void {
    if (this.bt.phase !== 'deploy') return;
    this.bt.phase = 'fight';
    this.renderHud(true);
  }

  private finish(): void {
    this.done = true;
    this.summary = applyResult(this.host.s, this.bt);
    const r = $('bresult');
    r.innerHTML = battleResultHtml(this.summary, this.side);
    r.classList.remove('hidden');
  }

  // -------------------------------------------------------------------------
  // HUD

  private selected(): Block[] {
    return this.bt.blocks.filter((b) => this.sel.has(b.id) && b.state === 'ok');
  }

  renderHud(force = false): void {
    const bt = this.bt;
    const sel = this.selected();
    const key = `${bt.phase}|${[...this.sel].join(',')}|${sel.map((b) => b.formation + b.stance).join()}|${this.paused}|${this.speed}|${bt.sides[0].template}`;
    // Bovenbalk: elke keer (kracht verandert).
    const men0 = sideMen(bt, 0, true);
    const men1 = sideMen(bt, 1, true);
    const vis1 = bt.blocks.filter((b) => b.side === 1 && b.state === 'ok' && visibleTo(bt, 0, b)).reduce((n, b) => n + b.men, 0);
    const known1 = bt.phase === 'deploy' ? (bt.sides[0].scouts ? men1 : NaN) : vis1;
    const s0 = bt.sides[0];
    const s1 = bt.sides[1];
    const bar = (men: number, start: number, mor: number, color: [number, number, number], right = false) => `
      <div class="bside ${right ? 'right' : ''}">
        <div class="bname"><span class="sw" style="background:rgb(${color.join(',')})"></span>${esc(right ? s1.name : s0.name)}</div>
        <div class="bstr"><span style="width:${Math.max(0, Math.min(100, (men / Math.max(1, start)) * 100))}%;background:rgb(${color.join(',')})"></span></div>
        <div class="bnum">${isNaN(men) ? '?' : Math.round(men)} <small>/ ${Math.round(start)}</small> · ${ic('flag')}${isNaN(men) ? '?' : Math.round(mor * 100) + '%'}</div>
      </div>`;
    const phase =
      bt.phase === 'deploy'
        ? `<b>${tr('Opstelling', 'Deployment')}</b> <span class="muted">${Math.ceil(this.deployLeft)}s</span>`
        : bt.phase === 'fight'
          ? `<b>${Math.floor(bt.tick / 600)}:${String(Math.floor((bt.tick / 10) % 60)).padStart(2, '0')}</b>`
          : `<b>${tr('Afgelopen', 'Over')}</b>`;
    $('btop').innerHTML = `${bar(men0, s0.startMen, sideMorale(bt, 0), s0.color)}
      <div class="bmid"><div class="btitle">${ic('swords')} ${tr(`Veldslag bij ${esc(bt.place)}`, `Battle of ${esc(bt.place)}`)}</div><div>${phase}</div></div>
      ${bar(known1, s1.startMen, sideMorale(bt, 1), s1.color, true)}`;
    this.renderInfo();
    if (!force && key === this.lastKey) return;
    this.lastKey = key;
    let html = '';
    if (bt.phase === 'deploy') {
      html += `<div class="bgroup"><span class="blabel">${tr('Opstelling', 'Formation')}</span>${TEMPLATES.map(
        (t) => `<button class="bcard ${bt.sides[0].template === t ? 'on' : ''}" data-action="b-tpl:${t}" title="${esc(tr(TPL_DESC[t][0], TPL_DESC[t][1]))}"><span class="bi">${ic(TPL_NAME[t][2])}</span><span class="bn">${tr(TPL_NAME[t][0], TPL_NAME[t][1])}</span></button>`,
      ).join('')}</div>
      <div class="bgroup"><span class="blabel">${tr('Sleep blokken in je zone (goud). Rechtsklik: verplaatsen.', 'Drag blocks inside your zone (gold). Right-click: move.')}</span>
      <button class="big good" data-action="b-start">${ic('swords')} ${tr('Ten strijde!', 'To battle!')}</button></div>`;
    } else if (bt.phase === 'fight') {
      html += `<div class="bgroup"><span class="blabel">${tr('Tempo', 'Speed')}</span><div class="seg">
        <button class="${this.paused ? 'on' : ''}" data-action="b-speed:0" title="${tr('Pauze (spatie)', 'Pause (space)')}">${ic('stop')}</button>
        ${[1, 2, 4].map((v) => `<button class="${!this.paused && this.speed === v ? 'on' : ''}" data-action="b-speed:${v}">${v}×</button>`).join('')}</div></div>`;
      if (sel.length) {
        const f0 = sel[0].formation;
        const st0 = sel[0].stance;
        html += `<div class="bgroup"><span class="blabel">${tr('Formatie', 'Formation')} (1-6)</span><div class="seg">${FORM.map(
          ([f, nl, en, icon, dnl, den], k) => {
            const ok = sel.some((b) => canFormation(b, f));
            return `<button class="${sel.every((b) => b.formation === f) || (sel.length === 1 && f0 === f) ? 'on' : ''}" data-action="b-form:${f}" ${ok ? '' : 'disabled'} title="${esc(`${k + 1}: ${tr(dnl, den)}`)}">${ic(icon)} ${tr(nl, en)}</button>`;
          },
        ).join('')}</div></div>
        <div class="bgroup"><span class="blabel">${tr('Houding', 'Stance')}</span><div class="seg">
          <button class="${sel.every((b) => b.stance === 'hold') || st0 === 'hold' ? 'on' : ''}" data-action="b-stance:hold" title="${tr('Blijft staan en vecht alleen wat het raakt. Jij geeft de bevelen. (H)', 'Stays put and fights only what touches it. You give the orders. (H)')}">${ic('shield')} ${tr('Houden', 'Hold')}</button>
          <button class="${sel.every((b) => b.stance === 'free') || st0 === 'free' ? 'on' : ''}" data-action="b-stance:free" title="${tr('De slag-AI kiest zelf doelen voor dit blok. (F)', 'The battle AI picks targets for this block. (F)')}">${ic('swords')} ${tr('Vrij', 'Free')}</button>
        </div></div>
        <div class="bgroup"><span class="blabel">${tr('Positie', 'Position')}</span><div class="seg">${LINE_ROLES.map(
          (r) => `<button class="${sel.every((b) => b.line === r) ? 'on' : ''}" data-action="b-role:${r}" title="${esc(`${tr(ROLE_NAME[r][1], ROLE_NAME[r][2])}: ${tr(ROLE_DESC[r][0], ROLE_DESC[r][1])}`)}">${ROLE_NAME[r][0]}</button>`,
        ).join('')}</div>
          <button data-action="b-withdraw" title="${tr('Zes stappen achteruit met het gezicht naar de vijand. Vecht slechter tijdens het terugvallen. (W)', 'Six steps back while facing the enemy. Fights worse while falling back. (W)')}">${ic('arrowL')} ${tr('Terugvallen', 'Fall back')}</button></div>`;
      } else html += `<div class="bgroup"><span class="blabel muted">${tr('Selecteer blokken voor formatie en houding.', 'Select blocks for formation and stance.')}</span></div>`;
      html += `<div class="bgroup"><span class="blabel">${tr('Linies', 'Lines')}</span><div class="seg">${LINE_ROLES.map(
        (r) => `<button data-action="b-line:${r}" title="${esc(`${tr('Selecteer', 'Select')}: ${tr(ROLE_NAME[r][1], ROLE_NAME[r][2])}`)}">${ROLE_NAME[r][0]}</button>`,
      ).join('')}</div></div>`;
      html += `<div class="bgroup"><span class="blabel">${tr('Leger', 'Army')}</span>
        <button data-action="b-all" title="${tr('Alle blokken op vrij: de slag-AI valt aan (A)', 'All blocks free: the battle AI attacks (A)')}">${ic('swords')} ${tr('Alle blokken: aanval', 'All blocks: attack')}</button>
        <button class="danger" data-action="b-retreat" title="${tr('Het hele leger verlaat het veld. Minder verliezen dan een vlucht, maar de vijand wint.', 'The whole army leaves the field. Fewer losses than a rout, but the enemy wins.')}">${ic('arrowL')} ${tr('Terugtrekken', 'Retreat')}</button></div>`;
    }
    $('bbar').innerHTML = html;
  }

  private renderInfo(): void {
    const bt = this.bt;
    const sel = this.selected();
    const b = this.hover && !this.sel.has(this.hover.id) ? this.hover : sel.length === 1 ? sel[0] : null;
    let html = '';
    if (b) {
      const fac = this.host.s.factions[b.owner];
      const terrain = [tr('Open veld', 'Open field'), tr('Bos', 'Forest'), tr('Heuvel', 'Hill'), tr('Moeras', 'Swamp'), tr('Doorwaadbare plaats', 'Ford'), tr('Weg', 'Road')][cellAt(bt.field, b.x, b.y)] ?? '';
      const v = fac?.variants[b.unit] ?? 0;
      const st = b.state === 'rout' ? tr('vlucht!', 'routing!') : b.contacts.length ? tr('in gevecht', 'fighting') : b.moving ? tr('marcheert', 'marching') : tr('staat', 'standing');
      const fm = FORM.find((f) => f[0] === b.formation)!;
      const barH = (v: number, cls: string) => `<span class="bar"><span class="${cls}" style="width:${Math.round(Math.max(0, Math.min(1, v)) * 100)}%"></span></span>`;
      html = `<div class="bicard ${b.side === 0 ? '' : 'enemy'}">
        <div class="bih">${unitImg(b.unit)}<div><b>${esc(UNITS[UNIT_IDS[b.unit]].name)}</b>${v ? ` <small class="muted">· ${esc(variantName(b.unit, v))}</small>` : ''}<br><small class="muted">${esc(bt.sides[b.side].name)} · ${st}</small></div></div>
        <div class="stat"><span>${ic('soldiers')}${tr('Mannen', 'Men')}</span>${barH(b.men / b.startMen, 'good')}<b>${Math.ceil(b.men)}</b></div>
        <div class="stat"><span>${ic('flag')}${tr('Moraal', 'Morale')}</span>${barH(b.morale, b.morale > 0.6 ? 'good' : b.morale > 0.35 ? 'mid' : 'bad')}<b>${Math.round(b.morale * 100)}%</b></div>
        <div class="stat"><span>${ic('fire')}${tr('Vermoeid', 'Fatigue')}</span>${barH(b.fatigue, b.fatigue > 0.6 ? 'bad' : b.fatigue > 0.3 ? 'mid' : 'good')}<b>${Math.round(b.fatigue * 100)}%</b></div>
        ${isRanged(b) ? `<div class="stat"><span>${ic('sortie')}${tr('Munitie', 'Ammo')}</span>${barH(b.ammo / BATTLE.ammo, b.ammo > 10 ? 'good' : 'bad')}<b>${b.ammo}</b></div>` : ''}
        <div class="kv"><span>${ic(fm[3])}${tr('Formatie', 'Formation')}</span><b>${tr(fm[1], fm[2])}</b></div>
        <div class="kv"><span>${ic('flag')}${tr('Positie', 'Position')}</span><b>${tr(ROLE_NAME[b.line][1], ROLE_NAME[b.line][2])}</b></div>
        <div class="kv"><span>${ic('map')}${tr('Terrein', 'Terrain')}</span><b>${terrain}</b></div>
        ${b.reform > 0 ? `<p class="chip">${ic('auto')}${tr('Formatie wisselen…', 'Changing formation…')}</p>` : ''}
        ${b.withdraw ? `<p class="chip">${ic('arrowL')}${tr('Valt terug', 'Falling back')}</p>` : ''}
        ${b.state === 'ok' && bt.phase === 'fight' && supported(bt, b) ? `<p class="chip good">${ic('shield')}${tr('Gesteund van achteren', 'Supported from behind')}</p>` : ''}
        ${b.flanked > 0 ? `<p class="chip bad">${ic('fire')}${tr('In de flank aangevallen!', 'Attacked in the flank!')}</p>` : ''}
        ${b.charge > 0 ? `<p class="chip good">${ic('swords')}Charge!</p>` : ''}
      </div>`;
    } else if (sel.length > 1) {
      const men = sel.reduce((n, x) => n + x.men, 0);
      html = `<div class="bicard"><b>${sel.length} ${tr('blokken', 'blocks')}</b> · ${Math.round(men)} ${tr('man', 'men')}<div class="bchips">${sel.map((x) => `<span class="bchip">${unitImg(x.unit)}<b>${Math.ceil(x.men)}</b></span>`).join('')}</div></div>`;
    } else {
      const c = CULTURES[bt.sides[0].culture];
      const ce = CULTURES[bt.sides[1].culture];
      html = `<div class="bicard"><b>${tr('Culturen', 'Cultures')}</b>
        <p class="small"><span class="sw" style="background:rgb(${bt.sides[0].color.join(',')})"></span>${c ? `<b>${esc(cultureName(bt.sides[0].culture))}</b>: ${esc(cultureDesc(bt.sides[0].culture))}` : '–'}</p>
        <p class="small"><span class="sw" style="background:rgb(${bt.sides[1].color.join(',')})"></span>${ce ? `<b>${esc(cultureName(bt.sides[1].culture))}</b>: ${esc(cultureDesc(bt.sides[1].culture))}` : '–'}</p>
        <p class="hint">${tr('Flank ×1.5 en rug ×2 schade. Ruiters chargen na een aanloop, maar breken op speren van voren. Bos verbergt en remt ruiters, heuvels geven bereik en verdediging.', 'Flank ×1.5 and rear ×2 damage. Cavalry charges after a run-up but breaks on spears from the front. Forest hides and slows cavalry, hills give range and defence.')}</p></div>`;
    }
    const el = $('binfo');
    if (el.innerHTML !== html) el.innerHTML = html;
  }

  // -------------------------------------------------------------------------
  // Knoppen

  action(cmd: string, arg: string): boolean {
    const bt = this.bt;
    switch (cmd) {
      case 'b-tpl':
        deploy(bt, 0, arg as Template);
        for (const b of bt.blocks) if (b.side === 0) b.stance = 'hold';
        break;
      case 'b-start':
        this.start();
        break;
      case 'b-speed':
        if (arg === '0') this.paused = !this.paused;
        else {
          this.speed = Number(arg);
          this.paused = false;
        }
        break;
      case 'b-form':
        for (const b of this.selected()) setFormation(b, arg as Formation);
        break;
      case 'b-role':
        for (const b of this.selected()) b.line = arg as LineRole;
        break;
      case 'b-line':
        this.sel.clear();
        for (const b of bt.blocks) if (b.side === 0 && b.state === 'ok' && b.line === arg) this.sel.add(b.id);
        break;
      case 'b-withdraw':
        for (const b of this.selected()) {
          const f = bt.field;
          const tx = Math.max(0.5, Math.min(f.w - 0.5, b.x - Math.cos(b.face) * 6));
          const ty = Math.max(0.5, Math.min(f.h - 0.5, b.y - Math.sin(b.face) * 6));
          const i = nearestPassable(f, Math.floor(ty) * f.w + Math.floor(tx));
          const ok = passableCell(f.cells[Math.floor(ty) * f.w + Math.floor(tx)]);
          orderWithdraw(bt, b, ok ? tx : (i % f.w) + 0.5, ok ? ty : Math.floor(i / f.w) + 0.5);
          b.auto = false;
          b.stance = 'hold';
        }
        break;
      case 'b-stance':
        for (const b of this.selected()) {
          b.stance = arg as 'hold' | 'free';
          if (arg === 'free') b.auto = true;
        }
        break;
      case 'b-all':
        allAttack(bt, 0);
        for (const b of bt.blocks) if (b.side === 0) b.auto = true;
        break;
      case 'b-retreat':
        orderRetreat(bt, 0);
        if (bt.phase === 'deploy') bt.phase = 'fight';
        break;
      default:
        return false;
    }
    this.renderHud(true);
    return true;
  }

  // -------------------------------------------------------------------------
  // Invoer

  onMouseDown(e: MouseEvent): void {
    const bt = this.bt;
    const [cx, cy] = this.view.toCell(e.clientX, e.clientY);
    let blocks: { b: Block; dx: number; dy: number }[] | null = null;
    if (e.button === 0 && bt.phase === 'deploy') {
      const b = this.view.pick(bt, 0, e.clientX, e.clientY);
      if (b && b.side === 0) {
        if (!this.sel.has(b.id)) {
          if (!e.shiftKey) this.sel.clear();
          this.sel.add(b.id);
        }
        blocks = this.selected().map((x) => ({ b: x, dx: x.x - cx, dy: x.y - cy }));
      }
    }
    this.drag = { sx: e.clientX, sy: e.clientY, button: e.button, moved: false, blocks, cx, cy };
  }

  onMouseMove(e: MouseEvent): void {
    const bt = this.bt;
    const d = this.drag;
    const [cx, cy] = this.view.toCell(e.clientX, e.clientY);
    if (!d) {
      this.hover = this.view.pick(bt, 0, e.clientX, e.clientY);
      return;
    }
    if (Math.abs(e.clientX - d.sx) + Math.abs(e.clientY - d.sy) > 5) d.moved = true;
    if (!d.moved) return;
    if (d.button === 0 && d.blocks) {
      for (const { b, dx, dy } of d.blocks) this.placeInZone(b, cx + dx, cy + dy);
    } else if (d.button === 0) {
      this.box = { x0: d.sx, y0: d.sy, x1: e.clientX, y1: e.clientY };
    } else if (d.button === 2) {
      const dist = Math.hypot(cx - d.cx, cy - d.cy);
      this.dragTarget = { x: d.cx, y: d.cy, face: dist > 1 ? Math.atan2(cy - d.cy, cx - d.cx) : undefined };
    }
  }

  onMouseUp(e: MouseEvent): void {
    const d = this.drag;
    this.drag = null;
    if (!d) return;
    const bt = this.bt;
    if (d.button === 0) {
      if (this.box) {
        const b = this.box;
        this.box = null;
        if (!e.shiftKey) this.sel.clear();
        for (const x of bt.blocks) {
          if (x.side !== 0 || x.state !== 'ok') continue;
          const [sx, sy] = this.view.toScreen(x.x, x.y);
          if (sx >= Math.min(b.x0, b.x1) && sx <= Math.max(b.x0, b.x1) && sy >= Math.min(b.y0, b.y1) && sy <= Math.max(b.y0, b.y1)) this.sel.add(x.id);
        }
      } else if (!d.moved) {
        const b = this.view.pick(bt, 0, e.clientX, e.clientY);
        if (b && b.side === 0) {
          if (e.shiftKey) {
            if (this.sel.has(b.id)) this.sel.delete(b.id);
            else this.sel.add(b.id);
          } else {
            this.sel.clear();
            this.sel.add(b.id);
          }
        } else if (!e.shiftKey) this.sel.clear();
      }
      this.renderHud(true);
      return;
    }
    if (d.button === 2) {
      const face = this.dragTarget?.face;
      this.dragTarget = null;
      const sel = this.selected();
      if (!sel.length) return;
      const target = !d.moved ? this.view.pick(bt, 0, e.clientX, e.clientY) : null;
      if (target && target.side !== 0 && bt.phase === 'fight') {
        for (const b of sel) {
          orderAttack(bt, b, target);
          b.auto = false;
        }
        return;
      }
      this.moveGroup(sel, d.cx, d.cy, face);
    }
  }

  private placeInZone(b: Block, x: number, y: number): void {
    const f = this.bt.field;
    const zone = f.w * BATTLE.deployFrac;
    x = Math.max(1, Math.min(zone - 1, x));
    y = Math.max(1, Math.min(f.h - 1, y));
    if (!passableCell(cellAt(f, x, y))) {
      const i = nearestPassable(f, Math.floor(y) * f.w + Math.floor(x));
      x = (i % f.w) + 0.5;
      y = Math.floor(i / f.w) + 0.5;
    }
    b.x = x;
    b.y = y;
  }

  /** Verplaatst een groep met behoud van de onderlinge opstelling. */
  private moveGroup(sel: Block[], x: number, y: number, face?: number): void {
    const bt = this.bt;
    let mx = 0;
    let my = 0;
    let fx = 0;
    let fy = 0;
    for (const b of sel) {
      mx += b.x;
      my += b.y;
      fx += Math.cos(b.face);
      fy += Math.sin(b.face);
    }
    mx /= sel.length;
    my /= sel.length;
    const cur = Math.atan2(fy, fx);
    const rot = face === undefined ? 0 : face - cur;
    for (const b of sel) {
      const dx = b.x - mx;
      const dy = b.y - my;
      const tx = x + dx * Math.cos(rot) - dy * Math.sin(rot);
      const ty = y + dx * Math.sin(rot) + dy * Math.cos(rot);
      if (bt.phase === 'deploy') {
        this.placeInZone(b, tx, ty);
        if (face !== undefined) b.face = face;
      } else {
        orderMove(bt, b, Math.max(0.5, Math.min(bt.field.w - 0.5, tx)), Math.max(0.5, Math.min(bt.field.h - 0.5, ty)), face);
        b.auto = false;
      }
    }
  }

  onKey(e: KeyboardEvent): void {
    const k = e.key.toLowerCase();
    const bt = this.bt;
    if (k === ' ') {
      e.preventDefault();
      if (bt.phase === 'deploy') this.start();
      else this.action('b-speed', '0');
    } else if (k >= '1' && k <= '6') this.action('b-form', FORM[Number(k) - 1][0]);
    else if (k === 'w' && bt.phase === 'fight') this.action('b-withdraw', '');
    else if (k === 'a') this.action('b-all', '');
    else if (k === 'h') this.action('b-stance', 'hold');
    else if (k === 'f') this.action('b-stance', 'free');
    else if (k === 'q') {
      for (const b of bt.blocks) if (b.side === 0 && b.state === 'ok') this.sel.add(b.id);
      this.renderHud(true);
    } else if (k === 'escape') {
      this.sel.clear();
      this.renderHud(true);
    }
  }

  get forest(): number {
    return C.Forest;
  }
}

export function aliveCount(bt: Battle, side: number): number {
  return bt.blocks.filter((b) => b.side === side && alive(b)).length;
}
