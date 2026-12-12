/** HTML-interface: bovenbalk, selectiepaneel, bouwbalk, logboek, ranglijst. */
import {
  TRADE,
  BUILDINGS,
  BuildingType,
  CASTLE,
  COMBAT,
  COMPANY_SIZE,
  DIPLOMACY,
  EXPANSION,
  LAND,
  LEVY,
  RES_KEYS,
  RES_NAMES,
  EXCHANGE,
  RESOURCE_NAMES,
  SETTLEMENT_TIERS,
  SUPPLY,
  T,
  TERRAIN,
  TICK_RATE,
  UNITS,
  UNIT_COUNT,
  UNIT_IDS,
  U,
  VARIANTS,
  WALLS,
} from '../config/balance';
import { canRetrain, cultureDesc, cultureName, retrainCost } from '../sim/doctrine';
import { armyName, armySize, canHire, canRecruit, garrisonOfSettlement, mercCost } from '../sim/armies';
import { settlementHas } from '../sim/buildings';
import { alliesOf, annexCost, canAlly, canAnnex, canDeclareWar, canDemandVassal, fairTribute, opinion, power, truceLeft, warScore, warsOf } from '../sim/diplomacy';
import { canSendConvoy, canStartRoute, convoyCost, convoyFor, marketCount, routeGoldPerMin, routesFrom } from '../sim/convoys';
import { frontArmies, getFront } from '../sim/fronts';
import { canDisband, canRaiseLevy } from '../sim/levy';
import { BRIDGE_COST, ROAD_COST, canBuildWalls, canGrow, canUpgrade, costText, settlementFor, slotsUsed, upgradeCost } from '../sim/buildings';
import { buildingOutput, canResearch, isActive, smithyResearchCost } from '../sim/economy';
import { Army, Comp, Convoy, GameState, REL, allied, atWar, castleName, emptyComp, isSimple, isWarMode, relation, vassalOf } from '../sim/state';
import { SIMPLE_UNITS, SimpleBuild, canDisbandToPool, canLand, canSimpleRecruit, recruitCost, recruitCount, simpleCost, tileCost, troopCap, troops, armyValue } from '../sim/waves';
import { TERR } from '../config/balance';
import { isSupplied, pocketTiles, templateCost, templateMen } from '../sim/encircle';
import { totalSoldiers } from '../sim/sim';
import { blockaded, canBuildShip, fleetsOf } from '../sim/naval';
import { NAVAL } from '../config/balance';
import { canStartExpansion } from '../sim/territory';
import { F } from '../world/map';
import { UIState } from '../render/renderer';
import { tr } from '../i18n';
import { buildingImg, costHtml, ic, resIcon, unitImg } from './uiIcons';
import { EX_RES, canExchange, exchangePrice } from '../sim/economy';


function fmt(n: number): string {
  if (Math.abs(n) >= 10000) return `${(n / 1000).toFixed(1)}k`;
  return `${Math.floor(n)}`;
}
function rate(n: number): string {
  const v = Math.abs(n) < 0.05 ? '0' : n.toFixed(1);
  return n > 0.05 ? `+${v}` : v;
}
export function esc(t: string): string {
  return t.replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]!);
}
function pct(n: number): string {
  return `${Math.round(n * 100)}%`;
}

export const BUILD_GROUPS: { name: [string, string]; items: (BuildingType | 'road' | 'bridge')[] }[] = [
  { name: ['Economie', 'Economy'], items: ['farm', 'lumber', 'quarry', 'ironmine', 'goldmine', 'market'] },
  { name: ['Leger', 'Military'], items: ['barracks', 'range', 'stable', 'smithy', 'siegeworks', 'granary', 'harbour'] },
  { name: ['Verdediging & invloed', 'Defence & influence'], items: ['tower', 'castle'] },
  { name: ['Wegen', 'Roads'], items: ['road', 'bridge'] },
];

/** Korte samenvatting van wat dit terrein doet met legers. */
function terrainStats(m: GameState['map'], i: number): string {
  const t = m.terrain[i];
  if (t === T.Water) return '';
  if (t === T.River && !(m.flags[i] & (F.Ford | F.Bridge))) return tr('Onbegaanbaar','Impassable');
  if (t === T.Mountain && !(m.flags[i] & F.Pass)) return tr('Onbegaanbaar','Impassable');
  const d = TERRAIN[t];
  const pct = (v: number) => `${v >= 1 ? '+' : '−'}${Math.round(Math.abs(v - 1) * 100)}%`;
  const out: string[] = [];
  const mc = m.moveCost(i);
  if (isFinite(mc) && Math.abs(mc - 1) > 0.01) out.push(`${tr('beweging','movement')} ${mc < 1 ? tr('sneller','faster') : tr('trager','slower')} ×${(1 / mc).toFixed(2)}`);
  if (Math.abs(d.speed.cavalry - 1) > 0.01 && !(m.flags[i] & F.Road)) out.push(`${tr('ruiters','cavalry')} ${pct(d.speed.cavalry)} ${tr('snelheid', 'speed')}`);
  if (Math.abs(d.speed.siege - 1) > 0.01 && !(m.flags[i] & F.Road)) out.push(`${tr('belegering','siege')} ${pct(d.speed.siege)} ${tr('snelheid','speed')}`);
  if (Math.abs(m.defenseBonus(i) - 1) > 0.01) out.push(`${tr('verdediging','defence')} ${pct(m.defenseBonus(i))}`);
  if (Math.abs(d.cavalry - 1) > 0.01) out.push(`${tr('ruiters vechten','cavalry fights')} ${pct(d.cavalry)}`);
  if (Math.abs(d.infantry - 1) > 0.01) out.push(`${tr('voetvolk','infantry')} ${pct(d.infantry)}`);
  if (Math.abs(d.ranged - 1) > 0.01) out.push(`${tr('schutters','archers')} ${pct(d.ranged)}`);
  if (d.vision) out.push(`${tr('zicht','vision')} ${d.vision > 0 ? '+' : '−'}${Math.abs(d.vision)}`);
  if (t === T.Forest) out.push(tr('verbergt legers', 'hides armies'));
  if (d.attrition > 0) out.push(`<span class="warn">${tr('ziekte/uitputting', 'disease/attrition')}</span>`);
  if (d.farm > 0 && d.farm < 1) out.push(`${tr('boerderij','farm')} ${pct(d.farm)}`);
  return out.join(' · ');
}

export interface HudHost {
  s: GameState;
  ui: UIState;
  speed: number;
  paused: boolean;
  diploOpen: boolean;
}

/** Laatst gezien-gegevens van een vijandelijk leger. */
export interface GhostInfo {
  x: number;
  y: number;
  owner: number;
  size: number;
  unit: number;
  tick: number;
}

const relName = (r: number): string => [tr('Vrede', 'Peace'), tr('Oorlog', 'War'), tr('Bondgenoot', 'Ally')][r];
const REL_CLASS = ['peace', 'war', 'ally'];

type Tab = [id: string, icon: string, label: string, badge?: string | number];

/** Gekleurde balk (0..1). */
function bar(v: number, low = 0.3): string {
  const c = v < low ? 'bad' : v < 0.6 ? 'mid' : 'good';
  return `<span class="bar"><span class="${c}" style="width:${Math.round(Math.max(0, Math.min(1, v)) * 100)}%"></span></span>`;
}

/** Knop met icoon. */
function btn(action: string, icon: string, label: string, opts: { on?: boolean; disabled?: boolean; title?: string; cls?: string; small?: string } = {}): string {
  const cls = [opts.on ? 'on' : '', opts.cls ?? ''].filter(Boolean).join(' ');
  return `<button data-action="${action}"${cls ? ` class="${cls}"` : ''}${opts.disabled ? ' disabled' : ''}${opts.title ? ` title="${esc(opts.title)}"` : ''}>${ic(icon)}<span>${label}</span>${opts.small ? `<small>${opts.small}</small>` : ''}</button>`;
}

export class Hud {
  private top = document.getElementById('topbar')!;
  private panel = document.getElementById('panel')!;
  private toolbar = document.getElementById('toolbar')!;
  private log = document.getElementById('log')!;
  private ranking = document.getElementById('ranking')!;
  private tooltip = document.getElementById('tooltip')!;
  private diplo = document.getElementById('diplo')!;
  private toasts = document.getElementById('toasts');
  private lastDiplo = '';
  private lastPanel = '';
  private lastToolbar = '';
  private lastLogLen = -1;
  private lastLogTop = '';
  /** Paneel-sleutel: bij een andere selectie of tab speelt de openingsanimatie. */
  private panelKey = '';
  private toolKey = '';
  /** Actief tabblad per paneelsoort. */
  private tabs: Record<string, string> = { s: 'info', o: 'realm' };
  /** Actief tabblad van de bouwbalk. */
  toolTab = 0;

  constructor(private g: HudHost) {}

  setTab(arg: string): void {
    const [group, id] = arg.split('-');
    this.tabs[group] = id;
  }

  update(): void {
    this.renderTop();
    this.renderPanel();
    this.renderToolbar();
    this.renderLog();
    this.renderRanking();
    this.renderDiplo();
  }

  /** Korte melding die even in beeld schuift. */
  toast(text: string): void {
    if (!this.toasts) return;
    const el = document.createElement('div');
    el.className = 'toast';
    el.textContent = text;
    this.toasts.appendChild(el);
    while (this.toasts.children.length > 3) this.toasts.firstChild!.remove();
    setTimeout(() => el.classList.add('out'), 3200);
    setTimeout(() => el.remove(), 3700);
  }

  private tabBar(group: string, tabs: Tab[]): string {
    const cur = this.tabs[group] ?? tabs[0][0];
    return `<div class="tabs">${tabs
      .map(([id, icon, label, badge]) => `<button data-action="ptab:${group}-${id}" class="tab ${cur === id ? 'on' : ''}">${ic(icon)}<span>${label}</span>${badge ? `<b class="badge">${badge}</b>` : ''}</button>`)
      .join('')}</div>`;
  }

  private renderTop(): void {
    const { s } = this.g;
    const f = s.factions[s.playerId];
    if (!f) return;
    let pop = 0;
    let maxPop = 0;
    for (const st of s.settlements)
      if (st.owner === f.id) {
        pop += st.pop;
        maxPop += SETTLEMENT_TIERS[st.tier].maxPop;
      }
    const res = RES_KEYS.map(
      (k) =>
        `<span class="res" title="${RES_NAMES[k]}: ${rate(f.rates[k])}/s">${resIcon(k)}<span class="v">${fmt(f.res[k])}</span><small class="${f.rates[k] < -0.05 ? 'neg' : f.rates[k] > 0.05 ? 'pos' : ''}">${rate(f.rates[k])}</small></span>`,
    ).join('');
    const secs = Math.floor(s.tick / TICK_RATE);
    const time = `${Math.floor(secs / 60)}:${String(secs % 60).padStart(2, '0')}`;
    const land = (f.landTiles / s.totalLand) * 100;
    const warn = [
      f.starving ? `<b class="pillw">${tr('Honger!', 'Starving!')}</b>` : '',
      f.unpaid ? `<b class="pillw">${tr('Geen soldij!', 'No pay!')}</b>` : '',
      f.unrest > 0.15 ? `<b class="pillw">${tr('Onrust', 'Unrest')} ${pct(f.unrest)}</b>` : '',
    ].join('');
    const offers = s.diplo.offers.filter((o) => o.to === f.id).length;
    const wars = warsOf(s, f.id).length;
    const speeds = [0, 1, 2, 4]
      .map((sp) => `<button data-action="speed:${sp}" class="${(sp === 0 ? this.g.paused : !this.g.paused && this.g.speed === sp) ? 'on' : ''}" title="${sp === 0 ? tr('Pauze (spatie)', 'Pause (space)') : `${sp}×`}">${sp === 0 ? '❚❚' : `${sp}×`}</button>`)
      .join('');
    const simple = isSimple(s);
    const cap = f.troopCap ?? troopCap(s, f);
    const resHtml = simple
      ? `<span class="res big" title="${tr('Troepen / maximum. Groeit vanzelf, het snelst rond de helft van het maximum.', 'Troops / maximum. Grows by itself, fastest around half the maximum.')}">${resIcon('soldiers')}<span class="v">${fmt(troops(f))}</span><small>/${fmt(cap)}</small><small class="${(f.troopGrowth ?? 0) < 0 ? 'neg' : 'pos'}">${rate(f.troopGrowth ?? 0)}</small></span>
         <span class="res" title="${tr('Aanvallen bezig', 'Attacks running')}">${ic('swords')}<span class="v">${f.waves?.length ?? 0}</span><small>/${TERR.maxWaves}</small></span>
         <span class="res" title="${tr('Jouw deel van het land (55% = overwinning)', 'Your share of the land (55% = victory)')}">${resIcon('land')}<span class="v">${land.toFixed(1)}%</span></span>`
      : '';
    this.top.innerHTML = simple
      ? `
      <span class="brand" style="--c: rgb(${f.color.join(',')})">BANIER</span>
      <span class="resgroup">${resHtml}</span>
      <span class="spacer"></span>
      <button data-action="diplo" class="dbtn ${this.g.diploOpen ? 'on' : ''} ${offers ? 'alert' : ''}" title="${tr('Diplomatie', 'Diplomacy')} (P)">${ic('flag')}<span>${tr('Diplomatie', 'Diplomacy')}</span>${offers ? `<b class="badge">${offers}</b>` : ''}${wars ? `<span class="warc" title="${tr('Oorlogen', 'Wars')}">${ic('swords')}${wars}</span>` : ''}</button>
      <span class="time">${time}</span>
      <span class="speeds">${speeds}</span>
      <button data-action="save" class="iconbtn" title="${tr('Opslaan (Ctrl+S). Elke 2 minuten ook automatisch.', 'Save (Ctrl+S). Also automatic every 2 minutes.')}">${ic('check')}</button>
      <button data-action="help" class="iconbtn" title="${tr('Uitleg en toetsen (F1)', 'Help and keys (F1)')}">${ic('help')}</button>`
      : `
      <span class="brand" style="--c: rgb(${f.color.join(',')})">BANIER</span>
      <span class="resgroup">${res}</span>
      <span class="resgroup">
        <span class="res" title="${tr('Bevolking / maximum', 'Population / maximum')}">${resIcon('pop')}<span class="v">${fmt(pop)}</span><small>/${fmt(maxPop)}</small></span>
        <span class="res" title="${tr('Soldaten', 'Soldiers')}">${resIcon('soldiers')}<span class="v">${fmt(totalSoldiers(s, f.id))}</span></span>
        <span class="res" title="${tr('Jouw deel van het land (55% = overwinning)', 'Your share of the land (55% = victory)')}">${resIcon('land')}<span class="v">${land.toFixed(1)}%</span></span>
      </span>
      ${warn}
      <span class="spacer"></span>
      <button data-action="diplo" class="dbtn ${this.g.diploOpen ? 'on' : ''} ${offers ? 'alert' : ''}" title="${tr('Diplomatie', 'Diplomacy')} (P)">${ic('flag')}<span>${tr('Diplomatie', 'Diplomacy')}</span>${offers ? `<b class="badge">${offers}</b>` : ''}${wars ? `<span class="warc" title="${tr('Oorlogen', 'Wars')}">${ic('swords')}${wars}</span>` : ''}</button>
      <span class="time">${time}</span>
      <span class="speeds">${speeds}</span>
      <button data-action="save" class="iconbtn" title="${tr('Opslaan (Ctrl+S). Elke 2 minuten ook automatisch.', 'Save (Ctrl+S). Also automatic every 2 minutes.')}">${ic('check')}</button>
      <button data-action="help" class="iconbtn" title="${tr('Uitleg en toetsen (F1)', 'Help and keys (F1)')}">${ic('help')}</button>`;
  }

  // -------------------------------------------------------------------------

  private renderPanel(): void {
    const { s, ui } = this.g;
    let html = '';
    let key = '';
    const armies = ui.selArmies.map((id) => s.armies.get(id)).filter((a): a is Army => !!a);
    ui.selArmies = armies.map((a) => a.id);
    const fleet = ui.selFleet >= 0 ? fleetsOf(s).get(ui.selFleet) : undefined;
    if (ui.selFleet >= 0 && !fleet) ui.selFleet = -1;
    if (armies.length) {
      html = this.armyPanel(armies);
      key = `a${armies.map((a) => a.id).join(',')}`;
    } else if (fleet) {
      html = this.fleetPanel(fleet.id);
      key = `f${fleet.id}`;
    } else if (ui.selSettlement >= 0) {
      html = this.settlementPanel(ui.selSettlement);
      key = `s${ui.selSettlement}:${this.tabs.s}`;
    } else if (ui.selBuilding >= 0 && s.buildings.has(ui.selBuilding)) {
      html = this.buildingPanel(ui.selBuilding);
      key = `b${ui.selBuilding}`;
    } else {
      html = this.overviewPanel();
      key = `o:${this.tabs.o}`;
    }
    const enter = key !== this.panelKey;
    this.panelKey = key;
    html = `<div class="pc${enter ? ' enter' : ''}">${html}</div>`;
    if (html !== this.lastPanel) {
      this.panel.innerHTML = html;
      this.lastPanel = html;
    }
  }

  private compTable(comp: Comp): string {
    const rows: string[] = [];
    let max = 1;
    for (let u = 0; u < UNIT_COUNT; u++) max = Math.max(max, comp[u]);
    for (let u = 0; u < UNIT_COUNT; u++) {
      if (comp[u] < 0.5) continue;
      const d = UNITS[UNIT_IDS[u]];
      rows.push(
        `<tr title="${esc(`${d.name}: ${d.role}`)}"><td class="uc">${unitImg(u)}</td><td>${d.name}</td><td class="cbar"><span style="width:${Math.round((comp[u] / max) * 100)}%"></span></td><td class="num">${Math.round(comp[u])}</td></tr>`,
      );
    }
    return rows.length ? `<table class="comp">${rows.join('')}</table>` : `<p class="muted">${tr('Geen soldaten', 'No soldiers')}</p>`;
  }

  private header(color: [number, number, number], title: string, sub: string, img = ''): string {
    return `<h2 style="--c: rgb(${color.join(',')})">${img}<span>${title}<small>${sub}</small></span></h2>`;
  }

  private armyPanel(armies: Army[]): string {
    const { s } = this.g;
    const comp = emptyComp();
    let morale = 0;
    let supply = 0;
    let n = 0;
    for (const a of armies) {
      const k = armySize(a);
      for (let u = 0; u < UNIT_COUNT; u++) comp[u] += a.comp[u];
      morale += a.morale * k;
      supply += a.supply * k;
      n += k;
    }
    const a0 = armies[0];
    const own = a0.owner === s.playerId;
    const f = s.factions[a0.owner];
    const title = armies.length > 1 ? `${armies.length} ${tr('legers', 'armies')}` : esc(armyName(s, a0));
    const chips: string[] = [];
    if (a0.routTicks > 0) chips.push(`<span class="chip bad">${tr('Op de vlucht', 'Routing')}</span>`);
    else if (a0.inCombat) chips.push(`<span class="chip bad">${ic('swords')}${tr('In gevecht', 'In battle')}</span>`);
    else if (a0.followId >= 0 && s.armies.get(a0.followId)) chips.push(`<span class="chip bad">${tr('Achtervolgt', 'Chasing')} ${esc(armyName(s, s.armies.get(a0.followId)!))}</span>`);
    else if (a0.joinId >= 0 && s.armies.get(a0.joinId)) chips.push(`<span class="chip">${tr('Versterkt', 'Reinforcing')} ${esc(armyName(s, s.armies.get(a0.joinId)!))}</span>`);
    else if (a0.pathIdx < a0.path.length) chips.push(`<span class="chip">${ic('sortie')}${tr('Onderweg', 'Marching')}${a0.waypoints.length ? ` +${a0.waypoints.length}` : ''}</span>`);
    else chips.push(`<span class="chip">${tr('Staat stil', 'Idle')}</span>`);
    if (a0.flanked) chips.push(`<span class="chip bad">${tr('Geflankeerd!', 'Flanked!')}</span>`);
    if (s.style === 'strijd' && a0.garrisonOf < 0 && s.map.owner[s.map.idx(a0.x, a0.y)] === a0.owner && !isSupplied(s, s.map.idx(a0.x, a0.y))) chips.push(`<span class="chip bad">${tr('Omsingeld', 'Encircled')}</span>`);
    if ((a0.dig ?? 0) > 0.05 && a0.garrisonOf < 0) chips.push(`<span class="chip" title="${tr('Stilstaan graaft in: tot +30% verdediging', 'Standing still digs in: up to +30% defence')}">${ic('shield')}${tr('Ingegraven', 'Dug in')} ${Math.round((a0.dig ?? 0) * 100)}%</span>`);
    const fr = a0.frontId >= 0 ? getFront(s, a0.frontId) : undefined;
    if (fr) chips.push(`<span class="chip link" data-action="front-select:${fr.id}">${ic('line')}${esc(fr.name)}${fr.attacking ? ` · ${tr('offensief', 'attacking')}` : ''}</span>`);
    const sup = n ? supply / n : 1;
    const mor = n ? morale / n : 1;
    const help = tr(
      `Rechtsklik: bewegen (in formatie). Shift+rechtsklik: tussenpunt. Rechtsklik op een vijandelijk leger: achtervolgen; op een eigen leger: versterken; op een vijandelijke karavaan: onderscheppen. Op vijandelijk land of een nederzetting: aanvallen (alleen in oorlog). Buiten bevoorradingsbereik (${SUPPLY.range} tegels van een eigen nederzetting of burcht, door eigen land) verliest een leger kracht en soldaten.`,
      `Right-click: move (in formation). Shift+right-click: waypoint. Right-click an enemy army: chase; an own army: reinforce; an enemy caravan: intercept. On enemy land or a settlement: attack (only at war). Outside supply range (${SUPPLY.range} tiles from an own settlement or castle, through own land) an army loses strength and soldiers.`,
    );
    let html = `${this.header(f.color, title, `${esc(f.name)} · ${Math.round(n)} ${tr('man', 'men')}`)}
      ${own ? `<span class="qhelp" title="${esc(help)}">${ic('help')}</span>` : ''}
      <div class="chips">${chips.join('')}</div>
      <div class="stat"><span>${ic('flag')}${tr('Moraal', 'Morale')}</span>${bar(mor)}<b>${pct(mor)}</b></div>
      <div class="stat"><span>${ic('cart')}${tr('Bevoorrading', 'Supply')}</span>${bar(sup, SUPPLY.lowThreshold)}<b>${pct(sup)}</b></div>
      ${comp[U.levy] >= 0.5 ? `<p class="muted small">${tr('Heerban: zwak, wankele moraal; ze werken het land niet zolang ze dienen.', 'Levy: weak, shaky morale; they do not work the land while serving.')}</p>` : ''}
      ${this.compTable(comp)}`;
    if (!own) return html;
    const st = a0.stance;
    html += `<h3>${tr('Houding', 'Stance')}</h3>
      <div class="seg">
        ${btn('stance:hold', 'shield', tr('Verdedigen', 'Defend'), { on: st === 'hold', title: tr('Blijf staan, +15% verdediging, neemt geen land in (G)', 'Hold position, +15% defence, takes no land (G)') })}
        ${btn('stance:attack', 'swords', tr('Aanvallen', 'Attack'), { on: st === 'attack', title: tr('Frontdruk: neemt vijandelijk land in (H)', 'Front pressure: takes enemy land (H)') })}
        ${btn('stance:plunder', 'fire', tr('Plunderen', 'Plunder'), { on: st === 'plunder', title: tr('Als aanvallen, maar vernietigt veroverde gebouwen voor buit', 'Like attack, but destroys captured buildings for loot') })}
      </div>
      <h3>${tr('Bevelen', 'Orders')}</h3>
      <div class="grid4">
        ${btn('split', 'split', tr('Splitsen', 'Split'), { title: tr('Splits het leger in twee', 'Split the army in two') })}
        ${btn('merge', 'merge', tr('Samen', 'Merge'), { title: tr('Voeg geselecteerde legers samen (moeten dicht bij elkaar staan)', 'Merge selected armies (must be close together)') })}
        ${btn('station', 'castle', tr('Garnizoen', 'Garrison'), { title: tr('In garnizoen in een nabije eigen nederzetting of burcht', 'Garrison in a nearby own settlement or castle') })}
        ${btn('stop', 'stop', 'Stop', { title: tr('Stoppen', 'Stop') })}
      </div>`;
    if (a0.garrisonOf < 0 && isSimple(s)) {
      const v = armies.reduce((t, a) => t + armyValue(a), 0);
      html += `<div class="row">${btn('sdisband', 'levy', tr('Terug in de pool', 'Back to the pool'), { disabled: !armies.some((a) => canDisbandToPool(s, a)), title: tr(`Ontbinden: ${Math.round(v * TERR.disbandRefund)} troepen terug (alleen op eigen land)`, `Disband: ${Math.round(v * TERR.disbandRefund)} troops back (only on own land)`) })}</div>`;
      return html;
    }
    if (a0.garrisonOf < 0) {
      html += `<div class="row">
        ${btn('rally', 'star', tr('Rekruten hierheen', 'Recruits here'), { on: s.factions[s.playerId].rallyArmy === a0.id, title: tr('Nieuwe rekruten en opgeroepen heerban marcheren naar dit leger (R)', 'New recruits and raised levies march to this army (R)') })}
        ${comp[U.levy] >= 0.5 ? btn('disband', 'levy', tr('Heerban ontbinden', 'Disband levy'), { disabled: !armies.some((a) => canDisband(s, a).ok), title: tr('Boeren terug naar hun akkers (alleen op eigen land)', 'Peasants back to their fields (only on own land)') }) : ''}
      </div>`;
      html += `<h3>${tr('Bevoorrading', 'Supply')}</h3>${this.convoyRow(armies)}`;
    } else {
      html += `<div class="row">${btn('sortie', 'sortie', tr('Uitval (alles)', 'Sortie (all)'))}${btn('sortie-half', 'sortie', tr('Uitval (helft)', 'Sortie (half)'))}</div>`;
    }
    return html;
  }

  private settlementPanel(id: number): string {
    const { s } = this.g;
    const st = s.settlements[id];
    if (!st) return '';
    const f = s.factions[st.owner];
    const tier = SETTLEMENT_TIERS[st.tier];
    const own = st.owner === s.playerId && s.playerId !== 0;
    if (isSimple(s)) {
      let h = this.header(st.owner ? f.color : [140, 140, 140], esc(st.name), `${tier.name} · ${st.owner ? esc(f.name) : tr('neutraal', 'neutral')}`);
      h += `<div class="kv"><span>${ic('shield')}${tr('Extra troepen voor het troepenmaximum', 'Extra troop maximum')}</span><b>+${TERR.capPerTier[st.tier] ?? 0}</b></div>`;
      if (st.owner && !own) h += `<div class="kv"><span>${resIcon('soldiers')}${tr('Troepen van dit land', 'Troops of this realm')}</span><b>${fmt(troops(f))}</b></div>`;
      if (own) {
        h += `<h3>${tr('Leger rekruteren', 'Recruit army')}</h3>${this.recruitGrid(st, st.id)}`;
        h += `<p class="hint">${tr('Rekruteren gaat meteen en kost troepen uit je pool. Rechtsklik met een leger geselecteerd om te marcheren of aan te vallen; botst het op een vijandelijk leger, dan volgt een veldslag. Een leger op vijandelijk land neemt dat land in, en rond een leger betalen vijandelijke golven 3× zoveel per tegel.', 'Recruiting is instant and costs troops from your pool. Right-click with an army selected to march or attack; meeting an enemy army starts a battle. An army on enemy land takes it, and around an army enemy waves pay 3× per tile.')}</p>`;
      } else h += `<p class="hint">${tr('Klik op land eromheen om aan te vallen. Een nederzetting innemen kost extra troepen; met een leger met stormram kun je haar ook belegeren.', 'Click the land around it to attack. Taking a settlement costs extra troops; an army with a ram can also besiege it.')}</p>`;
      return h;
    }
    const g = garrisonOfSettlement(s, st);
    const capital = st.owner && f.capitalId === st.id;
    let html = this.header(f.color, esc(st.name), `${tier.name}${capital ? tr(' · hoofdstad', ' · capital') : ''} · ${st.owner ? esc(f.name) : tr('neutraal', 'neutral')}`);
    const visible = own || (g?.visible ?? false) || !st.owner;
    const garrison = `<h3>${tr('Garnizoen', 'Garrison')}</h3>${g && visible ? this.compTable(g.comp) : visible ? `<p class="muted">${tr('Geen', 'None')}</p>` : `<p class="muted">${tr('Onbekend (buiten zicht)', 'Unknown (out of sight)')}</p>`}`;
    const info = () => {
      let h = `<div class="kv"><span>${ic('pop')}${tr('Bevolking', 'Population')}</span><b>${Math.floor(st.pop)} / ${tier.maxPop}</b></div>${bar(st.pop / tier.maxPop, 0)}
        <div class="kv"><span>${ic('land')}${tr('Invloed', 'Influence')}</span><b>${tier.radius} ${tr('tegels', 'tiles')}</b></div>`;
      if (st.owner) h += `<div class="kv"><span>${ic('hammer')}${tr('Bouwplekken', 'Building slots')}</span><b>${slotsUsed(s, st)} / ${tier.slots}</b></div>`;
      if (own) {
        const ly = RES_KEYS.filter((k) => st.landYield[k] > 0.05).map((k) => `<span class="yi">${rate(st.landYield[k])}<i class="ci r-${k}">${ic(k)}</i></span>`);
        h += `<div class="kv" title="${tr('Eigen land binnen de invloed wordt bewerkt', 'Own land within influence is worked')}: ${LAND.popPerTile} ${tr('inwoners per tegel', 'people per tile')}"><span>${ic('econ')}${tr('Land bewerkt', 'Land worked')}</span><b>${st.landWorked} / ${st.landTiles}</b></div>`;
        if (ly.length) h += `<div class="kv"><span>${ic('food')}${tr('Landopbrengst', 'Land yield')} /s</span><b>${ly.join(' ')}</b></div>`;
        if (st.levied >= 1) h += `<div class="kv"><span>${ic('levy')}${tr('Heerban onder de wapens', 'Levy under arms')}</span><b>${Math.round(st.levied)}</b></div>`;
      }
      h += `<div class="kv"><span>${ic('wall')}${tr('Muur', 'Wall')}</span><b>${WALLS[st.walls].name}${st.walls ? ` (${Math.ceil(st.wallHp)}/${WALLS[st.walls].hp})` : ''}</b></div>`;
      if (!own) return h + garrison;
      const next = SETTLEMENT_TIERS[st.tier + 1];
      const gc = canGrow(s, st);
      const wc = canBuildWalls(s, st);
      h += `<div class="row">
        ${next ? btn('grow', 'grow', `${tr('Groei', 'Grow')} → ${next.name}`, { disabled: !gc.ok, title: gc.reason || `${tr('Groei tot', 'Grow to')} ${next.name.toLowerCase()}`, small: costHtml(next.upgradeCost) }) : ''}
        ${st.walls < 2 ? btn('walls', 'wall', WALLS[st.walls + 1].name, { disabled: !wc.ok, title: wc.reason || '', small: costHtml(WALLS[st.walls + 1].cost) }) : ''}
      </div>`;
      return h;
    };
    if (!own) return html + info();
    const routes = routesFrom(s, st).length;
    html += this.tabBar('s', [
      ['info', 'info', tr('Overzicht', 'Overview')],
      ['army', 'army', tr('Leger', 'Military'), st.queue.length || undefined],
      ['trade', 'trade', tr('Handel', 'Trade'), routes || undefined],
    ]);
    const tab = this.tabs.s;
    if (tab === 'trade') return html + `<div class="tabc">${this.tradeHtml(st)}</div>`;
    if (tab !== 'army') return html + `<div class="tabc">${info()}</div>`;
    let h = garrison;
    if (g && armySize(g) >= 1) h += `<div class="row">${btn('sortie', 'sortie', tr('Uitval (alles)', 'Sortie (all)'))}${btn('sortie-half', 'sortie', tr('Uitval (helft)', 'Sortie (half)'))}</div>`;
    const lc = canRaiseLevy(s, st);
    h += `<h3>${tr('Heerban', 'Levy')}</h3><div class="row">${btn('levy', 'levy', `${tr('Heerban oproepen', 'Raise levy')}${lc.n ? ` (${lc.n})` : ''}`, {
      disabled: !lc.ok,
      title: lc.ok ? tr(`Roep ${lc.n} boeren op: gratis en meteen, maar zwak. Zolang ze dienen, werken ze het land niet. (R)`, `Call up ${lc.n} peasants: free and instant, but weak. While they serve, they do not work the land. (R)`) : lc.reason,
    })}</div>
      <p class="hint">${tr(`Hoogstens ${Math.round(LEVY.raiseFraction * 100)}% van de bevolking (max. ${LEVY.maxPerTier[st.tier]}). Voor beroepssoldaten heb je een kazerne, schietbaan of stal nodig.`, `At most ${Math.round(LEVY.raiseFraction * 100)}% of the population (max. ${LEVY.maxPerTier[st.tier]}). Professional soldiers need barracks, a range or a stable.`)}</p>`;
    h += `<h3>${tr('Rekruteren', 'Recruit')}</h3><div class="recruit">`;
    for (const uid of UNIT_IDS) {
      const d = UNITS[uid];
      if (!d.requires) continue;
      const c = canRecruit(s, st, uid);
      h += `<button class="ucard" data-action="recruit:${uid}" ${c.ok ? '' : 'disabled'} title="${esc(`${d.name}: ${d.role}. ${tr('Aanval', 'Attack')} ${d.attack}, ${tr('verdediging', 'defence')} ${d.defense}, ${tr('pantser', 'armour')} ${d.armor}.${c.ok ? '' : ' — ' + c.reason}`)}">
        ${unitImg(UNIT_IDS.indexOf(uid))}<span class="un">${d.name} <em>×${COMPANY_SIZE[uid]}</em></span>
        <span class="us">${ic('sword')}${d.attack} ${ic('shield')}${d.defense} ${ic('armor')}${d.armor}</span>
        ${costHtml(d.cost, COMPANY_SIZE[uid])}</button>`;
    }
    h += '</div>';
    const hires = UNIT_IDS.filter((u) => UNITS[u].requires && UNITS[u].cls !== 'siege' && settlementHas(s, st, UNITS[u].requires!));
    if (hires.length && st.tier >= 1) {
      h += `<h3>${tr('Huurlingen', 'Mercenaries')}</h3><div class="mercs">`;
      for (const uid of hires) {
        const c = canHire(s, st, uid);
        const cost = mercCost(s, st.owner, uid);
        h += `<button data-action="hire:${uid}" ${c.ok ? '' : 'disabled'} title="${esc(c.ok ? tr(`${UNITS[uid].name} ×${COMPANY_SIZE[uid]} voor ${cost} goud. Kost geen bevolking en staat twee keer zo snel klaar. Elke huur maakt de volgende duurder.`, `${UNITS[uid].name} ×${COMPANY_SIZE[uid]} for ${cost} gold. Costs no population and is ready twice as fast. Every hire makes the next one dearer.`) : c.reason)}">${unitImg(UNIT_IDS.indexOf(uid))}${cost}${resIcon('gold')}</button>`;
      }
      h += '</div>';
    }
    if (st.queue.length) {
      h += `<h3>${tr('Wachtrij', 'Queue')}</h3>`;
      h += st.queue
        .map((q, k) => `<div class="queue">${unitImg(UNIT_IDS.indexOf(q.unit))} ${UNITS[q.unit].name} ×${q.count}${k === 0 ? bar((q.ticksTotal - q.ticksLeft) / q.ticksTotal, 0) : ''}</div>`)
        .join('');
    }
    return html + `<div class="tabc">${h}</div>`;
  }

  private buildingPanel(id: number): string {
    const { s } = this.g;
    const b = s.buildings.get(id)!;
    const def = BUILDINGS[b.type];
    const f = s.factions[b.owner];
    const own = b.owner === s.playerId;
    const name = b.type === 'castle' ? castleName(b) : def.name;
    let html = `${this.header(f.color, name, `${tr('niveau', 'level')} ${b.level} · ${esc(f.name)}`, buildingImg(b.type, f.color))}<p class="muted">${esc(def.description)}</p>`;
    if (b.buildLeft > 0) html += `<div class="stat"><span>${ic('hammer')}${b.upgrading ? tr('Opwaarderen', 'Upgrading') : tr('In aanbouw', 'Under construction')}</span>${bar((b.buildTotal - b.buildLeft) / b.buildTotal, 0)}</div>`;
    if (b.penalty > 0) html += `<p class="warn">${tr('Net ingenomen: halve productie', 'Just captured: half production')} (${Math.ceil(b.penalty / TICK_RATE)}s)</p>`;
    const out = buildingOutput(s, b, [...s.buildings.values()].filter((x) => x.type === 'market' && x.owner === b.owner && isActive(x)).length);
    const prod = RES_KEYS.filter((k) => out[k] > 0.001).map((k) => `<span class="yi">${rate(out[k])}<i class="ci r-${k}">${ic(k)}</i></span>`);
    if (prod.length) html += `<div class="kv"><span>${ic('econ')}${tr('Productie', 'Production')} /s</span><b>${prod.join(' ')}</b></div>`;
    if (b.type === 'castle') html += `<div class="kv"><span>${ic('wall')}${tr('Muren', 'Walls')}</span><b>${Math.ceil(b.wallHp)} / ${CASTLE.wallHp[b.level]}</b></div>`;
    if (b.type === 'castle' && b.garrisonId >= 0) {
      const g = s.armies.get(b.garrisonId);
      if (g) html += `<h3>${tr('Garnizoen', 'Garrison')}</h3>${this.compTable(g.comp)}`;
    }
    if (!own) return html;
    const st = settlementFor(s, b.owner, b.x, b.y);
    if (st) html += `<div class="kv"><span>${ic('castle')}${tr('Hoort bij', 'Belongs to')}</span><b class="link" data-goto="${st.x},${st.y}" data-select-settlement="${st.id}">${esc(st.name)}</b></div>`;
    const uc = canUpgrade(s, b);
    html += `<div class="row">${b.level < 3 ? btn('upgrade', 'up', `${tr('Opwaarderen', 'Upgrade')} → ${b.level + 1}`, { disabled: !uc.ok, title: uc.reason, small: costHtml(upgradeCost(b)) }) : ''}
      ${btn('demolish', 'hammer', tr('Afbreken', 'Demolish'), { title: tr('Afbreken (25% van de kosten terug)', 'Demolish (25% of the cost back)'), cls: 'danger' })}</div>`;
    if (b.type === 'smithy') {
      html += `<h3>${tr('Onderzoek', 'Research')}</h3>`;
      for (const kind of ['weapon', 'armor'] as const) {
        const cur = kind === 'weapon' ? f.weaponLvl : f.armorLvl;
        const c = canResearch(s, f.id, kind);
        const label = kind === 'weapon' ? `${tr('Wapens', 'Weapons')} ${cur} → ${cur + 1} (+${COMBAT.weaponLevelBonus * 100}% ${tr('aanval', 'attack')})` : `${tr('Harnassen', 'Armour')} ${cur} → ${cur + 1} (+${COMBAT.armorLevelBonus} ${tr('pantser', 'armour')})`;
        html += `<div class="row">${btn(`research:${kind}`, kind === 'weapon' ? 'sword' : 'armor', label, { disabled: !c.ok, title: c.reason, small: cur < 3 ? costHtml(smithyResearchCost(cur + 1)) : '' })}</div>`;
      }
    }
    if (b.type === 'harbour') {
      if (blockaded(s, b)) html += `<p class="warn">${tr('Geblokkeerd door een vijandelijke vloot: geen goud.', 'Blockaded by an enemy fleet: no gold.')}</p>`;
      const c = canBuildShip(s, b);
      html += `<h3>${tr('Scheepswerf', 'Shipyard')}</h3>`;
      if (b.shipQueue) html += `<div class="stat"><span>${ic('ship')}${tr('In aanbouw', 'Building')}: ${b.shipQueue}</span>${bar(1 - (b.shipLeft ?? 0) / (NAVAL.ship.buildTime * TICK_RATE), 0)}</div>`;
      html += `<div class="row">${btn('ship', 'ship', tr('Oorlogsschip bouwen', 'Build warship'), { disabled: !c.ok, title: c.reason || tr('Vecht tegen vijandelijke vloten en ingescheepte legers', 'Fights enemy fleets and embarked armies'), small: costHtml(NAVAL.ship.cost) })}</div>`;
      html += `<p class="hint">${tr('Met een haven kunnen al je legers inschepen: geef gewoon een bevel over zee. Op zee zijn ze kwetsbaar voor vijandelijke vloten, en een landing is zwakker.', 'With a harbour all your armies can embark: just order them across the sea. At sea they are vulnerable to enemy fleets, and a landing is weaker.')}</p>`;
    }
    if (b.type === 'castle' && b.buildLeft === 0) html += `<p class="hint">${tr('Zet een leger in garnizoen: selecteer het naast de burcht en klik op Garnizoen.', 'To garrison an army: select it next to the castle and click Garrison.')}</p>`;
    return html;
  }

  private fleetPanel(id: number): string {
    const { s } = this.g;
    const fl = fleetsOf(s).get(id)!;
    const f = s.factions[fl.owner];
    const own = fl.owner === s.playerId;
    let html = this.header(f.color, esc(fl.name), `${tr('vloot', 'fleet')} · ${esc(f.name)}`);
    html += `<div class="kv"><span>${ic('ship')}${tr('Oorlogsschepen', 'Warships')}</span><b>${fl.ships}</b></div>`;
    html += `<div class="stat"><span>${ic('shield')}${tr('Staat', 'Condition')}</span>${bar(fl.hp / Math.max(1, fl.ships * NAVAL.ship.hp), 0)}</div>`;
    if (fl.inCombat) html += `<p class="warn">${tr('In gevecht!', 'In combat!')}</p>`;
    if (!own) return html;
    html += `<p class="muted">${tr('Rechtsklik op het water om te varen. Een vloot valt vijandelijke vloten en ingescheepte legers in de buurt vanzelf aan, en blokkeert vijandelijke havens (geen goud). Bij een eigen haven herstelt ze.', 'Right-click on the water to sail. A fleet attacks nearby enemy fleets and embarked armies by itself and blockades enemy harbours (no gold). It repairs next to an own harbour.')}</p>`;
    html += `<div class="row">${btn('fleet-split', 'split', tr('Splitsen', 'Split'), { disabled: fl.ships < 2 })}${btn('fleet-merge', 'merge', tr('Samenvoegen', 'Merge'), { title: tr('Met eigen vloten binnen 5 tegels', 'With own fleets within 5 tiles') })}${btn('fleet-home', 'castle', tr('Naar haven', 'To harbour'))}</div>`;
    return html;
  }

  private overviewPanel(): string {
    const { s, ui } = this.g;
    const f = s.factions[s.playerId];
    if (!f) return '';
    const fronts = s.fronts.filter((x) => x.owner === s.playerId).length;
    let html = this.header(f.color, esc(f.name), tr('jouw huis', 'your house'));
    if (isSimple(s)) return html + this.simpleOverview();
    html += this.tabBar('o', [
      ['realm', 'castle', tr('Rijk', 'Realm')],
      ['war', 'swords', tr('Oorlog', 'War'), fronts || undefined],
      ['gear', 'armor', tr('Uitrusting', 'Equipment')],
    ]);
    if (this.tabs.o === 'gear') return html + `<div class="tabc">${this.gearHtml()}</div>`;
    if (this.tabs.o === 'war') {
      return (
        html +
        `<div class="tabc"><div class="grid2">
        ${btn('levy-all', 'levy', tr('Alle heerban', 'All levies'), { title: tr('Roep in elke nederzetting de heerban op', 'Raise the levy in every settlement') })}
        ${btn('line', 'line', tr('Linie tekenen', 'Draw line'), { on: ui.mode.kind === 'line', title: tr('Teken een linie: klik punten, Enter of rechtsklik om af te ronden (L). Geselecteerde legers worden toegewezen.', 'Draw a line: click points, Enter or right-click to finish (L). Selected armies are assigned.') })}
        ${btn('supply-map', 'map', tr('Bevoorrading', 'Supply map'), { on: ui.showSupply, title: tr('Bevoorradingskaart. Groen: goed bevoorraad · geel: rand van het bereik · rood: geen bevoorrading (B)', 'Supply map. Green: well supplied · yellow: edge of range · red: no supply (B)') })}
        </div>${this.frontsHtml() || `<p class="hint">${tr('Nog geen linies. Selecteer legers en teken een linie (L) om ze een front te laten houden.', 'No lines yet. Select armies and draw a line (L) to make them hold a front.')}</p>`}</div>`
      );
    }
    const exp = f.expansions
      .map((e) => `<div class="queue">${ic('expand')} ${tr('Uitbreiding: nog', 'Expansion: still')} ${Math.round(e.points)} ${tr('punten', 'points')} <button class="x" data-action="cancel-expansion:${e.id}" title="${tr('Stoppen: deel van het budget terug', 'Stop: part of the budget back')}">${ic('close')}</button></div>`)
      .join('');
    const sts = s.settlements.filter((st) => st.owner === f.id);
    const armies = [...s.armies.values()].filter((a) => a.owner === f.id).length;
    const pop = sts.reduce((n, st) => n + st.pop, 0);
    html += `<div class="tabc">
      <div class="kv"><span>${ic('castle')}${tr('Nederzettingen', 'Settlements')}</span><b>${sts.length}</b></div>
      <div class="kv"><span>${ic('pop')}${tr('Bevolking', 'Population')}</span><b>${fmt(pop)}</b></div>
      <div class="kv"><span>${ic('soldiers')}${tr('Legers / soldaten', 'Armies / soldiers')}</span><b>${armies} / ${fmt(totalSoldiers(s, f.id))}</b></div>
      <div class="kv"><span>${ic('sword')}${tr('Wapens / harnassen', 'Weapons / armour')}</span><b>${f.weaponLvl} / ${f.armorLvl}</b></div>
      <div class="kv"><span>${ic('fire')}${tr('Onrust', 'Unrest')}</span><b class="${f.unrest > 0.15 ? 'warn' : ''}">${pct(f.unrest)}</b></div>
      ${this.routesSummary()}
      ${exp}
      <h3>${tr('Nederzettingen', 'Settlements')}</h3>
      <div class="slist">${sts
        .map((st) => `<div class="sitem link" data-goto="${st.x},${st.y}" data-select-settlement="${st.id}">${ic(st.id === f.capitalId ? 'star' : 'castle')}<span>${esc(st.name)}</span><small>${SETTLEMENT_TIERS[st.tier].name} · ${Math.floor(st.pop)}</small></div>`)
        .join('')}</div>
      <p class="hint">${tr('Klik op een nederzetting, gebouw of leger. Sleep om te schuiven, scroll om te zoomen. Shift+slepen selecteert legers.', 'Click a settlement, building or army. Drag to pan, scroll to zoom. Shift+drag selects armies.')}</p></div>`;
    return html;
  }

  /** Rekruteerknoppen voor een eigen nederzetting. */
  private recruitGrid(st: GameState['settlements'][number], sid: number): string {
    const { s } = this.g;
    let h = '<div class="recruit">';
    for (const u of SIMPLE_UNITS) {
      const d = UNITS[u];
      const c = canSimpleRecruit(s, st, u);
      h += `<button class="ucard" data-action="srecruit:${u}:${sid}" ${c.ok ? '' : 'disabled'} title="${esc(`${d.name}: ${d.role}. ${tr('Aanval', 'Attack')} ${d.attack}, ${tr('verdediging', 'defence')} ${d.defense}, ${tr('pantser', 'armour')} ${d.armor}.${c.ok ? '' : ' — ' + c.reason}`)}">${unitImg(U[u])}<span class="un">${d.name}</span><small>+${recruitCount(u)} · ${resIcon('soldiers')}${recruitCost(u)}</small></button>`;
    }
    return h + '</div>';
  }

  private simpleOverview(): string {
    const { s } = this.g;
    const f = s.factions[s.playerId];
    const sts = s.settlements.filter((st) => st.owner === f.id);
    const cap = f.troopCap ?? troopCap(s, f);
    const waves = (f.waves ?? [])
      .map((w) => `<div class="queue link" data-goto="${Math.round(w.tx)},${Math.round(w.ty)}">${ic('swords')} ${tr('Golf', 'Wave')}: ${fmt(w.troops)} / ${fmt(w.sent)} <button class="x" data-action="cancel-wave:${w.id}" title="${tr('Terugroepen: de overgebleven troepen komen terug', 'Recall: the remaining troops return')}">${ic('close')}</button></div>`)
      .join('');
    const landings = [...s.armies.values()].filter((a) => a.owner === f.id && a.landing).length;
    const wars = warsOf(s, f.id);
    return `<div class="tabc">
      <div class="stat"><span>${resIcon('soldiers')}${tr('Troepen', 'Troops')} ${fmt(troops(f))}/${fmt(cap)}</span>${bar(troops(f) / Math.max(1, cap), 0.2)}</div>
      <div class="kv"><span>${ic('expand')}${tr('Groei', 'Growth')}</span><b>${rate(f.troopGrowth ?? 0)}/s</b></div>
      <div class="kv"><span>${ic('army')}${tr('In legers', 'In armies')}</span><b>${fmt(f.armyTroops ?? 0)}</b></div>
      ${s.style === 'strijd' && (pocketTiles[f.id] ?? 0) > 0 ? `<div class="kv"><span>${ic('fire')}${tr('Afgesneden land', 'Cut-off land')}</span><b class="warn">${pocketTiles[f.id]} ${tr('tegels', 'tiles')}</b></div>` : ''}
      <div class="kv"><span>${ic('castle')}${tr('Steden', 'Cities')}</span><b>${sts.length}</b></div>
      <div class="kv"><span>${resIcon('land')}${tr('Land', 'Land')}</span><b>${((f.landTiles / s.totalLand) * 100).toFixed(1)}%</b></div>
      ${landings ? `<div class="kv"><span>${ic('ship')}${tr('Landingen onderweg', 'Landings under way')}</span><b>${landings}</b></div>` : ''}
      ${waves ? `<h3>${tr('Aanvallen', 'Attacks')}</h3>${waves}` : ''}
      ${s.style === 'territoriaal' && s.settlements[f.capitalId] ? `<h3>${tr('Leger rekruteren (hoofdstad)', 'Recruit army (capital)')}</h3>${this.recruitGrid(s.settlements[f.capitalId], f.capitalId)}<p class="hint">${tr('Of klik op een andere eigen stad om daar te rekruteren. Selecteer het leger en rechtsklik om te marcheren.', 'Or click another own city to recruit there. Select the army and right-click to march.')}</p>` : ''}
      ${wars.length ? `<h3>${tr('Oorlogen', 'Wars')}</h3>${wars.map((o) => `<div class="kv"><span style="color: rgb(${s.factions[o].color.join(',')})">${esc(s.factions[o].name)}</span><b>${tr('score', 'score')} ${Math.round(warScore(s, f.id, o))}</b></div>`).join('')}` : ''}
      <h3>${tr('Steden', 'Cities')}</h3>
      <div class="slist">${sts.map((st) => `<div class="sitem link" data-goto="${st.x},${st.y}" data-select-settlement="${st.id}">${ic(st.id === f.capitalId ? 'star' : 'castle')}<span>${esc(st.name)}</span></div>`).join('')}</div>
      ${s.style === 'strijd' ? `<p class="hint">${tr('Alleen legers nemen land in. Land moet via eigen grond verbonden zijn met een stad of fort, anders is het afgesneden: het brokkelt na 12 s af en legers erin verliezen moraal en bevoorrading. Stilstaan graaft in (+30% verdediging), een leger dat uit twee kanten wordt aangevallen is geflankeerd (+35% verliezen). Sluit vijandelijke legers in en snij hun land af.', 'Only armies take land. Land must be connected through own ground to a city or fort, otherwise it is cut off: it crumbles after 12 s and armies inside lose morale and supply. Standing still digs in (+30% defence), an army attacked from two sides is flanked (+35% losses). Encircle enemy armies and cut off their land.')}</p>` : ''}
      <p class="hint"${s.style === 'strijd' ? ' style="display:none"' : ''}>${tr('Troepen groeien het snelst als je pool rond de helft van het maximum zit: wie altijd vol zit, verspilt groei. Neutraal land is goedkoop; vijandelijk land kost veel meer, zeker in heuvels, bergen, bossen en bij forten. Hoe meer troepen de vijand heeft, hoe duurder elke tegel.', 'Troops grow fastest when your pool sits around half the maximum: sitting full wastes growth. Neutral land is cheap; enemy land costs much more, especially in hills, mountains, forests and near forts. The more troops the enemy has, the dearer each tile.')}</p></div>`;
  }

  /** Cultuur en uitrusting per eenheidstype. */
  private gearHtml(): string {
    const { s } = this.g;
    const f = s.factions[s.playerId];
    let html = `<div class="culture"><div class="ch">${ic('flag')}<b>${esc(cultureName(f.culture))}</b></div><p class="small">${esc(cultureDesc(f.culture))}</p></div>
      <p class="hint">${tr('Kies per eenheidstype een uitrusting. Ze verandert stats en counters, op het slagveld én in automatische gevechten, voor al je soldaten van dat type.', 'Pick equipment per unit type. It changes stats and counters, on the battlefield and in automatic fights, for all your soldiers of that type.')}</p>`;
    for (let u = 0; u < UNIT_COUNT; u++) {
      const list = VARIANTS[UNIT_IDS[u]];
      if (!list) continue;
      const cur = f.variants[u] ?? 0;
      const cost = retrainCost(s, f.id, u);
      html += `<div class="gear"><div class="gh">${unitImg(u)}<b>${esc(UNITS[UNIT_IDS[u]].name)}</b><small class="muted">${tr('omscholen', 'retrain')}: ${costHtml({ gold: cost.gold, iron: cost.iron })}</small></div><div class="gopts">${list
        .map((v, k) => {
          const c = canRetrain(s, f.id, u, k);
          return `<button class="gopt ${k === cur ? 'on' : ''}" data-action="retrain:${u}-${k}" ${k === cur || !c.ok ? 'disabled' : ''} title="${esc(tr(v.desc, v.descEn) + (k !== cur && !c.ok ? ' · ' + c.reason : ''))}"><b>${esc(tr(v.name, v.nameEn))}</b><small>${esc(tr(v.desc, v.descEn))}</small></button>`;
        })
        .join('')}</div></div>`;
    }
    return html;
  }

  private convoyRow(armies: Army[]): string {
    const { s } = this.g;
    const a0 = armies[0];
    const cv = convoyFor(s, a0);
    const c = canSendConvoy(s, a0);
    const cost = convoyCost(a0);
    const auto = armies.every((a) => a.autoConvoy);
    let html = `<div class="row">
      ${btn('convoy', 'cart', tr('Konvooi sturen', 'Send convoy'), {
        disabled: !c.ok,
        title: c.ok ? tr('Stuur wagens van de dichtstbijzijnde eigen nederzetting, burcht of voorraadschuur. Bij aankomst is het leger volledig bevoorraad. Vijanden kunnen het konvooi onderweg plunderen.', 'Send wagons from the nearest own settlement, castle or granary. On arrival the army is fully supplied. Enemies can plunder the convoy on the way.') : c.reason,
        small: costHtml(cost),
      })}
      ${btn('auto-convoy', 'auto', 'Auto', { on: auto, title: tr('Automatisch een konvooi sturen zodra de bevoorrading laag is', 'Automatically send a convoy when supply runs low') })}
    </div>`;
    if (cv) {
      const left = cv.path.length - cv.pathIdx;
      html += `<p class="chip">${ic('cart')}${tr(`Konvooi onderweg: nog ~${left} tegels`, `Convoy on its way: ~${left} tiles to go`)}</p>`;
    }
    return html;
  }

  private tradeHtml(st: GameState['settlements'][number]): string {
    const { s, ui } = this.g;
    const markets = marketCount(s, st);
    const routes = routesFrom(s, st);
    let html = '';
    for (const r of routes) {
      const to = s.settlements[r.to];
      const foreign = to.owner !== st.owner;
      const stat =
        r.status === 'raided'
          ? `<span class="chip bad">${tr('geplunderd', 'raided')}</span>`
          : r.status === 'blocked'
            ? `<span class="chip bad">${tr('geblokkeerd', 'blocked')}</span>`
            : r.convoyId >= 0
              ? `<span class="chip good">${ic('cart')}${tr('onderweg', 'on the road')}</span>`
              : `<span class="chip">${tr('laden', 'loading')}</span>`;
      html += `<div class="route"><div><span class="link" data-goto="${to.x},${to.y}">${ic('sortie')} ${esc(to.name)}</span>${foreign ? ` <small class="muted">${esc(s.factions[to.owner].name)}</small>` : ''} ${stat}
        <button class="x" data-action="trade-del:${r.id}" title="${tr('Route opheffen', 'Cancel route')}">${ic('close')}</button></div>
        <small class="muted">${r.path.length} ${tr('tegels', 'tiles')} · ~${Math.round(routeGoldPerMin(s, r))} ${tr('goud/min', 'gold/min')} · ${tr('totaal', 'total')} ${Math.round(r.earned)}</small></div>`;
    }
    const c = canStartRoute(s, s.playerId, st);
    const on = ui.mode.kind === 'trade' && ui.mode.from === st.id;
    if (markets || routes.length)
      html += `<div class="row">${btn('trade-new', 'trade', tr('Nieuwe handelsroute', 'New trade route'), {
        on,
        disabled: !(c.ok || on),
        title: c.ok ? tr(`Karavaan: ${TRADE.cargoFood} voedsel per rit wordt goud. Meer goud voor langere routes en voor handel met een ander huis (zij krijgen ook een deel). Vijanden in oorlog plunderen karavanen.`, `Caravan: ${TRADE.cargoFood} food per trip becomes gold. More gold for longer routes and for trade with another house (they get a share too). Enemies at war plunder caravans.`) : c.reason,
      })}</div>`;
    else html += `<p class="hint">${tr('Bouw een markt om handelsroutes te openen: voedsel wordt goud.', 'Build a market to open trade routes: food becomes gold.')}</p>`;
    if (markets) html += this.exchangeHtml();
    return html;
  }

  /** Markthandel: koop/verkoop per partij van EXCHANGE.lot. */
  private exchangeHtml(): string {
    const { s } = this.g;
    const pid = s.playerId;
    let html = `<div class="exch"><span class="blabel">${tr(`Markt: per ${EXCHANGE.lot}`, `Market: per ${EXCHANGE.lot}`)}</span>`;
    for (const r of EX_RES) {
      const pb = exchangePrice(s, pid, r, true);
      const ps = exchangePrice(s, pid, r, false);
      const cb = canExchange(s, pid, r, true);
      const cs = canExchange(s, pid, r, false);
      html += `<div class="exrow">${resIcon(r)}
        <button data-action="ex-buy:${r}" ${cb.ok ? '' : 'disabled'} title="${esc(cb.ok ? tr(`Koop ${EXCHANGE.lot} voor ${pb} goud. Elke aankoop maakt de volgende duurder.`, `Buy ${EXCHANGE.lot} for ${pb} gold. Every purchase makes the next one dearer.`) : cb.reason)}">${tr('Koop', 'Buy')} ${pb}${resIcon('gold')}</button>
        <button data-action="ex-sell:${r}" ${cs.ok ? '' : 'disabled'} title="${esc(cs.ok ? tr(`Verkoop ${EXCHANGE.lot} voor ${ps} goud.`, `Sell ${EXCHANGE.lot} for ${ps} gold.`) : cs.reason)}">${tr('Verkoop', 'Sell')} ${ps}${resIcon('gold')}</button></div>`;
    }
    return html + '</div>';
  }

  private routesSummary(): string {
    const { s } = this.g;
    const rs = s.routes.filter((r) => r.owner === s.playerId);
    if (!rs.length) return '';
    const gpm = rs.reduce((n, r) => n + (r.status === 'ok' ? routeGoldPerMin(s, r) : 0), 0);
    const bad = rs.filter((r) => r.status !== 'ok').length;
    return `<div class="kv"><span>${ic('trade')}${tr('Handelsroutes', 'Trade routes')}</span><b>${rs.length} · ~${Math.round(gpm)} ${tr('goud/min', 'gold/min')}${bad ? ` · <span class="warn">${bad} ${tr('verstoord', 'disrupted')}</span>` : ''}</b></div>`;
  }

  private frontsHtml(): string {
    const { s, ui } = this.g;
    const list = s.fronts.filter((f) => f.owner === s.playerId);
    if (!list.length) return '';
    let html = `<h3>${tr('Linies', 'Lines')}</h3>`;
    for (const fr of list) {
      const n = frontArmies(s, fr).length;
      const sel = ui.selFront === fr.id;
      html += `<div class="front ${sel ? 'sel' : ''}"><div class="fh"><span class="link" data-action="front-select:${fr.id}">${ic('line')} ${esc(fr.name)}</span> <small>${n} ${n === 1 ? tr('leger', 'army') : tr('legers', 'armies')}</small>${fr.attacking ? `<span class="chip bad">${tr('offensief', 'attacking')}</span>` : fr.plan ? `<span class="chip good">${tr('plan klaar', 'plan ready')}</span>` : ''}</div>
        <div class="row">
          ${btn(`front-armies:${fr.id}`, 'select', tr('Selecteer', 'Select'), { title: tr('Selecteer de legers van deze linie', 'Select the armies of this line') })}
          ${btn(`front-assign:${fr.id}`, 'merge', tr('Toewijzen', 'Assign'), { disabled: !ui.selArmies.length, title: tr('Geselecteerde legers op deze linie zetten', 'Put selected armies on this line') })}
          ${btn(`front-plan:${fr.id}`, 'plan', 'Plan', { title: tr('Teken een offensiefpijl (klik begin en eind, shift voor tussenpunten)', 'Draw an offensive arrow (click start and end, shift for waypoints)') })}
          ${fr.plan && !fr.attacking ? btn(`front-exec:${fr.id}`, 'play', tr('Uitvoeren', 'Execute'), { cls: 'danger', title: tr('Alle legers van de linie vallen aan langs de pijl', 'All armies of the line attack along the arrow') }) + btn(`front-noplan:${fr.id}`, 'close', 'plan', { title: tr('Plan wissen', 'Clear plan') }) : ''}
          ${btn(`front-delete:${fr.id}`, 'close', tr('Opheffen', 'Dissolve'), { title: tr('Linie opheffen (legers blijven staan)', 'Dissolve line (armies stay)') })}
        </div></div>`;
    }
    return html;
  }

  // -------------------------------------------------------------------------
  // Diplomatie

  private renderDiplo(): void {
    const { s } = this.g;
    if (!this.g.diploOpen) {
      if (!this.diplo.classList.contains('hidden')) this.diplo.classList.add('hidden');
      this.lastDiplo = '';
      return;
    }
    const pid = s.playerId;
    let html = `<h2>${ic('flag')}<span>${tr('Diplomatie', 'Diplomacy')}</span><button data-action="diplo" class="close iconbtn" title="${tr('Sluiten (P)', 'Close (P)')}">${ic('close')}</button></h2>`;
    const offers = s.diplo.offers.filter((o) => o.to === pid);
    if (offers.length) {
      html += `<h3>${tr('Voorstellen', 'Proposals')}</h3>`;
      for (const o of offers) {
        const f = s.factions[o.from];
        const left = Math.ceil((o.expires - s.tick) / TICK_RATE);
        const what =
          o.kind === 'peace'
            ? `${ic('peace')} ${tr('vrede', 'peace')}${o.gold > 0 ? tr(` — zij betalen ${o.gold} goud`, ` — they pay ${o.gold} gold`) : o.gold < 0 ? tr(` — jij betaalt ${-o.gold} goud`, ` — you pay ${-o.gold} gold`) : ''}`
            : o.kind === 'alliance'
              ? `${ic('ally')} ${tr('bondgenootschap', 'alliance')}`
              : o.kind === 'vassal'
                ? tr('eist dat je vazal wordt: je betaalt schatting en volgt zijn oorlogen (weigeren = oorlog)', 'demands you become its vassal: you pay tribute and follow its wars (refuse = war)')
                : tr(`eist ${o.gold} goud schatting (weigeren = oorlog)`, `demands ${o.gold} gold tribute (refuse = war)`);
        html += `<div class="offer"><i class="sw" style="background: rgb(${f.color.join(',')})"></i><b>${esc(f.name)}</b><span>${what}</span><small class="muted">${left}s</small>
          <span class="row">${btn(`offer-yes:${o.id}`, 'check', tr('Aanvaarden', 'Accept'), { cls: 'good' })}${btn(`offer-no:${o.id}`, 'close', tr('Weigeren', 'Refuse'))}</span></div>`;
      }
    }
    html += `<table class="diplo"><thead><tr><th>${tr('Huis', 'House')}</th><th>${tr('Relatie', 'Relation')}</th><th title="${tr('Wat zij van jou vinden (−100 tot 100)', 'What they think of you (−100 to 100)')}">${tr('Mening', 'Opinion')}</th><th title="${tr('Leger + land, vergeleken met jou', 'Army + land, compared to you')}">${tr('Kracht', 'Power')}</th><th title="${tr('Oorlogsscore (positief = jij wint)', 'War score (positive = you win)')}">Score</th><th></th></tr></thead><tbody>`;
    const myPow = Math.max(1, power(s, pid));
    const RI = ['peace', 'swords', 'ally'];
    for (const f of s.factions) {
      if (!f.id || f.id === pid) continue;
      if (!f.alive) {
        html += `<tr class="dead"><td><i class="sw" style="background: rgb(${f.color.join(',')})"></i>${esc(f.name)}</td><td colspan="5">${tr('verslagen', 'defeated')}</td></tr>`;
        continue;
      }
      const r = relation(s, pid, f.id);
      const op = Math.round(opinion(s, f.id, pid));
      const pw = power(s, f.id) / myPow;
      const truce = truceLeft(s, pid, f.id);
      const war = r === REL.War;
      const sc = war ? Math.round(warScore(s, pid, f.id)) : 0;
      const fair = fairTribute(s, pid, f.id);
      const btns: string[] = [];
      const myVassal = vassalOf(s, f.id, pid);
      const myLord = vassalOf(s, pid, f.id);
      if (myVassal) {
        const ca = canAnnex(s, pid, f.id);
        btns.push(btn(`annex:${f.id}`, 'check', tr('Inlijven', 'Annex'), { cls: 'good', disabled: !ca.ok, title: ca.reason || tr('Al hun land, steden en legers worden van jou', 'All their land, towns and armies become yours'), small: `${annexCost(s, f.id)} ${tr('goud', 'gold')}` }));
        btns.push(btn(`release:${f.id}`, 'close', tr('Vrijlaten', 'Release')));
      } else if (myLord) {
        btns.push(btn(`war:${f.id}`, 'swords', tr('Onafhankelijk', 'Independence'), { cls: 'danger', title: tr('Verklaar je onafhankelijkheid: dat is oorlog met je leenheer', 'Declare independence: that means war with your overlord') }));
      } else if (war) {
        const t = fair > 0 ? `+${fair}` : fair < 0 ? `−${-fair}` : '';
        if (!isWarMode(s)) btns.push(btn(`peace:${f.id}`, 'peace', tr('Vrede', 'Peace'), { cls: 'good', title: tr('Vrede: wie verliest, betaalt volgens de oorlogsscore', 'Peace: the loser pays according to the war score'), small: t ? `${t} ${tr('goud', 'gold')}` : '' }));
      } else {
        const dw = canDeclareWar(s, pid, f.id);
        btns.push(btn(`war:${f.id}`, 'swords', tr('Oorlog', 'War'), { cls: 'danger', disabled: !dw.ok, title: dw.reason || tr('Oorlog verklaren: hun bondgenoten kunnen meedoen', 'Declare war: their allies may join') }));
        if (r === REL.Alliance) btns.push(btn(`break:${f.id}`, 'close', tr('Opzeggen', 'Break')));
        else {
          const ca = canAlly(s, pid, f.id);
          btns.push(btn(`ally:${f.id}`, 'ally', tr('Bondgenoot', 'Ally'), { disabled: !ca.ok, title: ca.reason || tr(`Bondgenootschap: zij aanvaarden bij mening ≥ ${DIPLOMACY.allianceMinOpinion} of een gemeenschappelijke vijand`, `Alliance: they accept at opinion ≥ ${DIPLOMACY.allianceMinOpinion} or a common enemy`) }));
        }
      }
      if (!myVassal && !myLord) {
        const cv = canDemandVassal(s, pid, f.id);
        if (cv.ok) btns.push(btn(`vassal:${f.id}`, 'flag', tr('Vazal eisen', 'Demand vassalage'), { title: tr('Ze aanvaarden als jij veel sterker bent of de oorlog wint. Een vazal betaalt schatting en vecht mee; later kun je hem inlijven. Weigeren betekent vaak oorlog.', 'They accept if you are much stronger or winning the war. A vassal pays tribute and fights alongside you; later you can annex it. Refusal often means war.') }));
      }
      const allies = alliesOf(s, f.id).map((id) => `<i class="dot" title="${esc(s.factions[id].name)}" style="background: rgb(${s.factions[id].color.join(',')})"></i>`).join('');
      const theirWars = isWarMode(s) ? '' : warsOf(s, f.id).filter((id) => id !== pid).map((id) => `<i class="dot" title="${tr('In oorlog met', 'At war with')} ${esc(s.factions[id].name)}" style="background: rgb(${s.factions[id].color.join(',')})"></i>`).join('');
      const opL = op < 0 ? 50 + op / 2 : 50;
      const opW = Math.abs(op) / 2;
      html += `<tr><td><i class="sw" style="background: rgb(${f.color.join(',')})"></i><b>${esc(f.name)}</b><div class="small muted" title="${esc(cultureDesc(f.culture))}">${esc(cultureName(f.culture))}</div><div class="small muted">${allies ? `${ic('ally')}${allies}` : ''} ${theirWars ? `${ic('swords')}${theirWars}` : ''}</div></td>
        <td><span class="pill ${REL_CLASS[r]}">${ic(RI[r])}${myVassal ? tr('Jouw vazal', 'Your vassal') : myLord ? tr('Leenheer', 'Overlord') : f.overlord ? tr(`Vazal van ${s.factions[f.overlord].name}`, `Vassal of ${s.factions[f.overlord].name}`) : relName(r)}</span>${truce > 0 ? `<div class="small muted">${tr('bestand', 'truce')} ${Math.ceil(truce)}s</div>` : ''}</td>
        <td><span class="obar" title="${op}"><span class="${op < 0 ? 'neg' : 'pos'}" style="left:${opL}%;width:${opW}%"></span></span><small class="${op < -20 ? 'neg' : op > 20 ? 'pos' : 'muted'}">${op > 0 ? '+' : ''}${op}</small></td>
        <td><span class="pbar ${pw > 1.4 ? 'neg' : pw < 0.7 ? 'pos' : ''}"><span style="width:${Math.round(Math.min(1, pw / 4) * 100)}%"></span></span><small>×${pw.toFixed(1)}</small></td>
        <td class="num ${sc < 0 ? 'neg' : sc > 0 ? 'pos' : ''}">${war ? (sc > 0 ? '+' : '') + sc : '–'}</td>
        <td class="btns">${btns.join('')}</td></tr>`;
    }
    html += '</tbody></table>';
    html += `<p class="hint">${tr(`Iedereen begint in vrede: in vredesland mag je niet binnentrekken. Neutrale gehuchten mag je altijd innemen. Oorlogsscore komt van veroverd land, nederzettingen en gesneuvelde vijanden; de verliezer betaalt bij vrede. Na vrede volgt ${DIPLOMACY.truceSec}s wapenstilstand.`, `Everyone starts at peace: you may not enter land of a house you are at peace with. Neutral hamlets can always be taken. War score comes from captured land, settlements and slain enemies; the loser pays at peace. Peace is followed by a ${DIPLOMACY.truceSec}s truce.`)}</p>`;
    if (html !== this.lastDiplo) {
      this.diplo.innerHTML = html;
      this.diplo.classList.remove('hidden');
      this.lastDiplo = html;
    }
  }

  // -------------------------------------------------------------------------

  private renderToolbar(): void {
    const { s, ui } = this.g;
    const f = s.factions[s.playerId];
    if (!f) return;
    if (isSimple(s)) return this.renderSimpleToolbar();
    const TAB_ICONS = ['econ', 'army', 'tower', 'road', 'expand'];
    const groups = [...BUILD_GROUPS.map((g) => tr(g.name[0], g.name[1])), tr('Uitbreiden', 'Expand')];
    const tab = Math.min(this.toolTab, groups.length - 1);
    let html = `<div class="ttabs">${groups.map((name, k) => `<button data-action="tooltab:${k}" class="tab ${k === tab ? 'on' : ''}">${ic(TAB_ICONS[k])}<span>${name}</span></button>`).join('')}</div><div class="titems${this.toolKey !== String(tab) ? ' enter' : ''}">`;
    this.toolKey = String(tab);
    if (tab < BUILD_GROUPS.length) {
      for (const it of BUILD_GROUPS[tab].items) {
        if (it === 'road') {
          html += `<button data-action="road" class="bcard ${ui.mode.kind === 'road' ? 'on' : ''}" title="${tr('Weg: klik begin- en eindpunt in eigen gebied. Sneller bewegen en verder bevoorraden. Per tegel', 'Road: click start and end point in own territory. Faster movement and longer supply. Per tile')} ${costText(ROAD_COST)}"><span class="bi">${ic('road')}</span><span class="bn">${tr('Weg', 'Road')}</span>${costHtml(ROAD_COST)}<small>/${tr('tegel', 'tile')}</small></button>`;
          continue;
        }
        if (it === 'bridge') {
          html += `<button data-action="bridge" class="bcard ${ui.mode.kind === 'bridge' ? 'on' : ''}" title="${tr('Brug over een rivier, grenzend aan eigen gebied', 'Bridge across a river, next to own territory')}"><span class="bi">${ic('bridge')}</span><span class="bn">${tr('Brug', 'Bridge')}</span>${costHtml(BRIDGE_COST)}</button>`;
          continue;
        }
        const d = BUILDINGS[it];
        const on = ui.mode.kind === 'build' && ui.mode.type === it;
        const afford = RES_KEYS.every((k) => (d.cost[k] ?? 0) <= f.res[k]);
        html += `<button data-action="build:${it}" class="bcard ${on ? 'on' : ''} ${afford ? '' : 'poor'}" title="${esc(`${d.name}: ${d.description} ${tr('Bouwtijd', 'Build time')} ${d.buildTime}s.`)}"><span class="bi">${buildingImg(it, f.color)}</span><span class="bn">${d.name}</span>${costHtml(d.cost)}</button>`;
      }
    } else {
      EXPANSION.packages.forEach((p, k) => {
        const c = canStartExpansion(s, s.playerId, k);
        const on = ui.mode.kind === 'expand' && ui.mode.pkg === k;
        html += `<button data-action="expand:${k}" class="bcard wide ${on ? 'on' : ''} ${c.ok ? '' : 'poor'}" title="${esc(`${p.name}: ±${p.points} ${tr('vlaktetegels', 'plains tiles')}, ${p.colonists} ${tr('kolonisten. Klik daarna op de kaart in de gewenste richting.', 'colonists. Then click the map in the direction you want.')} ${c.reason}`)}"><span class="bi">${ic('expand')}</span><span class="bn">${tr('Uitbreiden naar neutraal land', 'Expand into neutral land')}</span>${costHtml(p.cost)}<small>+${p.colonists} ${tr('kolonisten', 'colonists')}</small></button>`;
      });
    }
    html += '</div>';
    if (html !== this.lastToolbar) {
      this.toolbar.innerHTML = html;
      this.lastToolbar = html;
    }
  }

  /** Bouwbalk in Territoriaal: aanvalsgrootte en bouwen met troepen. */
  private renderSimpleToolbar(): void {
    const { s, ui } = this.g;
    const f = s.factions[s.playerId];
    const t = troops(f);
    const r = ui.ratio ?? 0.5;
    const ratios = TERR.ratios
      .map((q, k) => `<button data-action="ratio:${q}" class="bcard ratio ${Math.abs(q - r) < 0.001 ? 'on' : ''}" title="${tr('Stuur dit deel van je troepen per klik', 'Send this share of your troops per click')} (Z/X)"><span class="bn">${Math.round(q * 100)}%</span><small>${fmt(Math.floor(t * q))}</small>${k === 0 ? '' : ''}</button>`)
      .join('');
    const cards: [SimpleBuild, string, string, string][] = [
      ['city', 'castle', tr('Stad', 'City'), tr('Nieuwe stad: hoger troepenmaximum en snellere groei. Elke stad kost meer. Minstens 11 tegels van een andere nederzetting.', 'New city: higher troop maximum and faster growth. Each city costs more. At least 11 tiles from another settlement.')],
      ['fort', 'tower', tr('Fort', 'Fort'), tr('Fort: vijandelijke golven betalen in de buurt veel meer per tegel. Bouw ze aan je grens.', 'Fort: enemy waves pay much more per tile nearby. Build them on your border.')],
      ['harbour', 'ship', tr('Haven', 'Harbour'), tr('Haven aan de kust: klik dan op land over zee om een landing te sturen, en bouw oorlogsschepen.', 'Harbour on the coast: then click land across the sea to send a landing, and build warships.')],
    ];
    const combat = s.style === 'strijd';
    const deployCards: [string, string, string, string][] = [
      ['gemengd', 'army', tr('Gemengd', 'Mixed'), tr('Speren, zwaarden, bogen, ridders en militie', 'Spears, swords, bows, knights and militia')],
      ['infanterie', 'shield', tr('Infanterie', 'Infantry'), tr('Speren en zwaarden: houdt een front, sterk tegen ruiters', 'Spears and swords: holds a front, strong against cavalry')],
      ['schutters', unitImg(U.archer), tr('Schutters', 'Archers'), tr('Bogen en kruisbogen achter speren: sterk ingegraven en tegen infanterie', 'Bows and crossbows behind spears: strong dug in and against infantry')],
      ['ruiters', unitImg(U.knight), tr('Ruiters', 'Cavalry'), tr('Ridders en verkenners: snel, voor flanken en om zakken te sluiten', 'Knights and scouts: fast, for flanks and closing pockets')],
    ];
    const deploys = combat
      ? deployCards
          .map(([k, icon, name, tip]) => {
            const on = ui.mode.kind === 'deploy' && ui.mode.preset === k;
            return `<button data-action="deploy:${k}" class="bcard ${on ? 'on' : ''}" title="${esc(tip + tr('. Klik daarna op bevoorrade eigen grond (niet vlak bij de vijand). Shift: meerdere.', '. Then click supplied own ground (not right next to the enemy). Shift: several.'))}"><span class="bi">${icon.startsWith('<') ? icon : ic(icon)}</span><span class="bn">${name}</span><small>${resIcon('soldiers')}${fmt(Math.floor(t * r))}</small></button>`;
          })
          .join('')
      : '';
    const builds = (combat ? cards.filter((c) => c[0] === 'fort') : cards)
      .map(([k, icon, name, tip]) => {
        const c = simpleCost(s, s.playerId, k);
        const on = ui.mode.kind === 'sbuild' && ui.mode.type === k;
        return `<button data-action="sbuild:${k}" class="bcard ${on ? 'on' : ''} ${t >= c ? '' : 'poor'}" title="${esc(tip)}"><span class="bi">${ic(icon)}</span><span class="bn">${name}</span><small>${resIcon('soldiers')}${fmt(c)}</small></button>`;
      })
      .join('');
    const land = canLand(s, s.playerId);
    const hint = combat
      ? tr('Kies een legertype en klik op bevoorrade eigen grond om in te zetten. Rechtsklik om te marcheren. Rood gearceerd = afgesneden eigen land, geel = vijandelijke zak.', 'Pick an army type and click supplied own ground to deploy. Right-click to march. Red hatched = your cut-off land, yellow = enemy pocket.')
      : tr('Linksklik op neutraal of vijandelijk land: golf sturen. Klik op een eigen stad om een leger te rekruteren.', 'Left-click neutral or enemy land: send a wave. Click an own city to recruit an army.') + (land ? tr(' Over zee: landing vanuit je haven.', ' Across the sea: landing from your harbour.') : '');
    const tpls = ui.templates ?? [];
    const units =
      `<button data-action="tpl-new" class="bcard unit plus" title="${esc(tr('Nieuw leger samenstellen', 'Design a new army'))}"><span class="bi">+</span><span class="bn">${tr('Nieuw', 'New')}</span><small>${tr('leger', 'army')}</small></button>` +
      tpls
        .map((tp, i) => {
          const c = templateCost(tp.comp);
          const on = ui.mode.kind === 'place' && ui.mode.tpl === i;
          let best = 0;
          for (let u = 1; u < tp.comp.length; u++) if (tp.comp[u] > tp.comp[best]) best = u;
          return `<button data-action="place:${i}" data-edit="${i}" class="bcard unit tpl ${on ? 'on' : ''} ${t >= c ? '' : 'poor'}" title="${esc(`${tp.name}: ${templateMen(tp.comp)} ${tr('man', 'men')}, ${c} ${tr('troepen', 'troops')}. ${tr('Klik en daarna op eigen land om dit leger neer te zetten. Rechtsklik: aanpassen.', 'Click, then click own land to put this army down. Right-click: edit.')}`)}"><span class="bi">${unitImg(best)}</span><span class="bn">${esc(tp.name)}</span><small>${templateMen(tp.comp)} · ${fmt(c)}</small></button>`;
        })
        .join('');
    const unitHint = tr('Legers: + om een leger samen te stellen, klik een leger en dan eigen land om het neer te zetten. Klik een eigen leger om het te selecteren, klik daarna op de kaart om het te sturen. Esc = deselecteren.', 'Armies: + to design an army, click an army then own land to put it down. Click one of your armies to select it, then click the map to send it. Esc = deselect.');
    const html = combat
      ? `<div class="ttabs"><span class="tlabel">${tr('Legers', 'Armies')}</span></div><div class="titems">${units}<span class="tsep"></span>${builds}</div><p class="thint">${unitHint} ${tr('Alleen op bevoorrade grond. Rood gearceerd = afgesneden eigen land, geel = vijandelijke zak.', 'Only on supplied ground. Red hatched = your cut-off land, yellow = enemy pocket.')}</p>`
      : `<div class="ttabs"><span class="tlabel">${tr('Aanvalsgrootte', 'Attack size')}</span></div><div class="titems">${ratios}<span class="tsep"></span>${builds}</div><div class="titems trow2"><span class="tlabel">${tr('Legers', 'Armies')}</span>${units}</div><p class="thint">${hint} ${unitHint}</p>`;
    void deploys;
    if (html !== this.lastToolbar) {
      this.toolbar.innerHTML = html;
      this.lastToolbar = html;
    }
  }

  private renderLog(): void {
    const { s } = this.g;
    if (s.events.length === this.lastLogLen && s.tick % 50 !== 0) return;
    this.lastLogLen = s.events.length;
    const pid = s.playerId;
    const items = s.events
      .filter((e) => e.faction === pid || /verslagen|defeated/.test(e.text))
      .slice(-12)
      .reverse();
    const topKey = items[0] ? `${items[0].tick}:${items[0].text}` : '';
    const fresh = topKey !== this.lastLogTop;
    this.lastLogTop = topKey;
    this.log.innerHTML = items
      .map((e, k) => {
        const t = Math.floor(e.tick / TICK_RATE);
        const at = e.x !== undefined ? ` data-goto="${e.x},${e.y}"` : '';
        const bad = /!|geplunderd|plundered|verloren|lost|valt|falls|Vijand|Enemy|Honger|Famine/.test(e.text);
        return `<div class="ev${at ? ' link' : ''}${bad ? ' bad' : ''}${k === 0 && fresh ? ' new' : ''}"${at}><small>${Math.floor(t / 60)}:${String(t % 60).padStart(2, '0')}</small> ${esc(e.text)}</div>`;
      })
      .join('');
  }

  private renderRanking(): void {
    const { s } = this.g;
    const max = Math.max(1, ...s.factions.map((f) => f.landTiles));
    const sorted = s.factions.filter((f) => f.id !== 0 && (f.alive || s.factions.length <= 9)).sort((a, b) => b.landTiles - a.landTiles);
    const top = sorted.slice(0, 10);
    const me = s.factions[s.playerId];
    if (me && !top.includes(me)) top.push(me);
    const rows = top
      .map(
        (f) =>
          `<div class="rank ${f.alive ? '' : 'dead'} ${f.id === s.playerId ? 'me' : ''}"><i style="background: rgb(${f.color.join(',')})"></i><span class="rn">${esc(f.name)}${f.overlord ? ` <small class="muted" title="${tr('Vazal van', 'Vassal of')} ${esc(s.factions[f.overlord].name)}">⚑</small>` : ''}</span>${f.id !== s.playerId && atWar(s, s.playerId, f.id) ? `<span class="tag war" title="${tr('In oorlog', 'At war')}">${ic('swords')}</span>` : ''}${f.id !== s.playerId && allied(s, s.playerId, f.id) ? `<span class="tag ally" title="${tr('Bondgenoot', 'Ally')}">${ic('ally')}</span>` : ''}<span class="rbar"><span style="width:${Math.round((f.landTiles / max) * 100)}%;background: rgb(${f.color.join(',')})"></span></span><b title="${isSimple(s) ? `${tr('Troepen', 'Troops')}: ${fmt(troops(f))}` : ''}">${((f.landTiles / s.totalLand) * 100).toFixed(1)}%</b></div>`,
      )
      .join('');
    this.ranking.innerHTML = rows;
  }

  /** Tooltip met tegelinformatie bij de muis. */
  showTile(x: number, y: number, sx: number, sy: number): void {
    const { s } = this.g;
    const m = s.map;
    if (!m.inBounds(x, y)) {
      this.tooltip.style.display = 'none';
      return;
    }
    const i = m.idx(x, y);
    const t = m.terrain[i];
    const fl = m.flags[i];
    let name = TERRAIN[t].name;
    if (t === T.Mountain && fl & F.Pass) name = tr('Bergpas', 'Mountain pass');
    if (t === T.River && fl & F.Ford) name = tr('Doorwaadbare plaats', 'Ford');
    if (fl & F.Bridge) name = tr('Brug', 'Bridge');
    if (t === T.Water && fl & F.Lake) name = tr('Meer', 'Lake');
    const parts = [`<b>${name}</b>${fl & F.Road ? tr(' · weg', ' · road') : ''}`];
    if (isSimple(s)) {
      const o = m.owner[i];
      const pid = s.playerId;
      const def = TERRAIN[t]?.defense ?? 1;
      if (t !== T.Water) parts.push(`<span class="muted">${tr('verdediging', 'defence')} ×${def.toFixed(2)}${s.fortZone[i] && s.fortZone[i] === o ? tr(' · fort ×', ' · fort ×') + TERR.fortMult : ''}</span>`);
      if (o) parts.push(esc(s.factions[o].name));
      else parts.push(tr('Neutraal', 'Neutral'));
      if (o !== pid && t !== T.Water) {
        const c = tileCost(s, pid, i);
        if (isFinite(c)) parts.push(`${tr('Kost per tegel', 'Cost per tile')} ≈ <b>${Math.round(c)}</b> ${tr('troepen', 'troops')}`);
        else if (o && !atWar(s, pid, o)) parts.push(`<span class="muted">${allied(s, pid, o) ? tr('Bondgenoot', 'Ally') : tr('In vrede: klikken = oorlog verklaren', 'At peace: click = declare war')}</span>`);
      }
      this.placeTip(parts.join('<br>'), sx, sy);
      return;
    }
    const stats = terrainStats(m, i);
    if (stats) parts.push(`<span class="muted">${stats}</span>`);
    if (m.resource[i]) parts.push(RESOURCE_NAMES[m.resource[i]]);
    const o = m.owner[i];
    if (o) {
      parts.push(`${esc(s.factions[o].name)} · ${tr('controle', 'control')} ${Math.round(m.control[i])}%`);
      if (o === s.playerId) {
        const sc = s.supplyCost[i];
        parts.push(sc <= SUPPLY.range ? tr('Bevoorraad', 'Supplied') : `<span class="warn">${tr('Buiten bevoorrading', 'Out of supply')}</span>`);
        if (s.supportDist[i] > 0 && s.supportDist[i] < 65535) parts.push(`${s.supportDist[i]} ${tr('tegels buiten invloed', 'tiles outside influence')}`);
      }
    } else parts.push(tr('Neutraal', 'Neutral'));
    const b = m.building[i] ? s.buildings.get(m.building[i] - 1) : undefined;
    if (b) parts.push(`${b.type === 'castle' ? castleName(b) : BUILDINGS[b.type].name} (${tr('niv.', 'lvl')} ${b.level})`);
    if (s.contested[i]) parts.push(`<span class="warn">${tr('Betwist', 'Contested')}</span>`);
    this.placeTip(parts.join('<br>'), sx, sy);
  }

  private placeTip(html: string, sx: number, sy: number): void {
    if (this.tooltip.innerHTML !== html) this.tooltip.innerHTML = html;
    const show = this.tooltip.style.display !== 'block';
    this.tooltip.style.display = 'block';
    // Binnen het scherm houden.
    const w = this.tooltip.offsetWidth;
    const h = this.tooltip.offsetHeight;
    const x = sx + 16 + w > innerWidth ? sx - w - 12 : sx + 16;
    const y = sy + 16 + h > innerHeight ? sy - h - 12 : sy + 16;
    this.tooltip.style.left = `${x}px`;
    this.tooltip.style.top = `${y}px`;
    if (show) {
      this.tooltip.classList.remove('pop');
      void this.tooltip.offsetWidth;
      this.tooltip.classList.add('pop');
    }
  }

  /** Tooltip bij een leger: naam, eigenaar, relatie, grootte, eenheden, toestand. */
  showArmy(a: Army, sx: number, sy: number): void {
    const { s } = this.g;
    const f = s.factions[a.owner];
    const pid = s.playerId;
    const rel = a.owner === pid ? '' : !a.owner ? tr(' · neutraal', ' · neutral') : ` · ${relName(relation(s, pid, a.owner)).toLowerCase()}`;
    const units: string[] = [];
    const idx = [...Array(UNIT_COUNT).keys()].filter((u) => a.comp[u] >= 0.5).sort((x, y) => a.comp[y] - a.comp[x]);
    for (const u of idx.slice(0, 4)) units.push(`${Math.round(a.comp[u])} ${UNITS[UNIT_IDS[u]].name.toLowerCase()}`);
    const st = a.routTicks > 0 ? tr('op de vlucht', 'routing') : a.inCombat ? tr('in gevecht', 'in battle') : a.pathIdx < a.path.length ? tr('onderweg', 'marching') : tr('staat stil', 'idle');
    const parts = [
      `<b>${esc(armyName(s, a))}</b> <span class="muted">${esc(f.name)}${rel}</span>`,
      `${Math.round(armySize(a))} ${tr('man', 'men')}: ${units.join(', ')}`,
      `${tr('moraal', 'morale')} ${pct(a.morale)} · ${st}${a.stance === 'attack' ? tr(' · valt aan', ' · attacking') : a.stance === 'plunder' ? tr(' · plundert', ' · plundering') : ''}`,
    ];
    this.placeTip(parts.join('<br>'), sx, sy);
  }

  showGhost(g: GhostInfo, sx: number, sy: number): void {
    const { s } = this.g;
    const ago = Math.round((s.tick - g.tick) / TICK_RATE);
    this.placeTip(`<b>${tr('Laatst gezien', 'Last seen')}</b> ${tr(`${ago}s geleden`, `${ago}s ago`)}<br>${esc(s.factions[g.owner].name)}: ~${Math.round(g.size)} ${tr('man, vooral', 'men, mostly')} ${UNITS[UNIT_IDS[g.unit]].name.toLowerCase()}`, sx, sy);
  }

  showConvoy(c: Convoy, sx: number, sy: number): void {
    const { s } = this.g;
    const f = s.factions[c.owner];
    const what = c.kind === 'trade' ? tr('Karavaan', 'Caravan') : tr('Bevoorradingskonvooi', 'Supply convoy');
    const enemy = c.owner !== s.playerId && atWar(s, s.playerId, c.owner);
    const lines = [`<b>${what}</b> <span class="muted">${esc(f.name)}</span>`, `${tr('Waarde', 'Value')} ~${c.value} ${tr('goud', 'gold')}`];
    if (enemy) lines.push(`<span class="warn">${tr('Rechtsklik met een leger: onderscheppen', 'Right-click with an army: intercept')}</span>`);
    this.placeTip(lines.join('<br>'), sx, sy);
  }

  hideTooltip(): void {
    this.tooltip.style.display = 'none';
  }

  forceRefresh(): void {
    this.lastPanel = '';
    this.lastToolbar = '';
    this.lastLogLen = -1;
    this.lastDiplo = '';
    this.update();
  }
}
