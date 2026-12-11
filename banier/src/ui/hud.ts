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
  RESOURCE_NAMES,
  ResKey,
  SETTLEMENT_TIERS,
  SUPPLY,
  T,
  TERRAIN,
  TICK_RATE,
  UNITS,
  UNIT_COUNT,
  UNIT_IDS,
  U,
  WALLS,
} from '../config/balance';
import { armyName, armySize, canRecruit, garrisonOfSettlement } from '../sim/armies';
import { alliesOf, canAlly, canDeclareWar, fairTribute, opinion, power, truceLeft, warScore, warsOf } from '../sim/diplomacy';
import { canSendConvoy, canStartRoute, convoyCost, convoyFor, marketCount, routeGoldPerMin, routesFrom } from '../sim/convoys';
import { frontArmies, getFront } from '../sim/fronts';
import { canDisband, canRaiseLevy } from '../sim/levy';
import { BRIDGE_COST, ROAD_COST, canBuildWalls, canGrow, canUpgrade, costText, settlementFor, slotsUsed, upgradeCost } from '../sim/buildings';
import { buildingOutput, canResearch, isActive, smithyResearchCost } from '../sim/economy';
import { Army, Comp, Convoy, GameState, REL, allied, atWar, castleName, emptyComp, relation } from '../sim/state';
import { totalSoldiers } from '../sim/sim';
import { canStartExpansion } from '../sim/territory';
import { F } from '../world/map';
import { UIState } from '../render/renderer';
import { tr } from '../i18n';

const ICON_NL: Record<ResKey, string> = { food: 'V', wood: 'H', stone: 'S', iron: 'IJ', gold: 'G' };
const ICON_EN: Record<ResKey, string> = { food: 'F', wood: 'W', stone: 'S', iron: 'I', gold: 'G' };
const icon = (k: ResKey): string => tr(ICON_NL[k], ICON_EN[k]);

function fmt(n: number): string {
  if (Math.abs(n) >= 10000) return `${(n / 1000).toFixed(1)}k`;
  return `${Math.floor(n)}`;
}
function rate(n: number): string {
  const v = Math.abs(n) < 0.05 ? '0' : n.toFixed(1);
  return n > 0.05 ? `+${v}` : v;
}
function esc(t: string): string {
  return t.replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]!);
}
function pct(n: number): string {
  return `${Math.round(n * 100)}%`;
}

export const BUILD_GROUPS: { name: [string, string]; items: (BuildingType | 'road' | 'bridge')[] }[] = [
  { name: ['Economie', 'Economy'], items: ['farm', 'lumber', 'quarry', 'ironmine', 'goldmine', 'market'] },
  { name: ['Leger', 'Military'], items: ['barracks', 'range', 'stable', 'smithy', 'siegeworks', 'granary'] },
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

export class Hud {
  private top = document.getElementById('topbar')!;
  private panel = document.getElementById('panel')!;
  private toolbar = document.getElementById('toolbar')!;
  private log = document.getElementById('log')!;
  private ranking = document.getElementById('ranking')!;
  private tooltip = document.getElementById('tooltip')!;
  private diplo = document.getElementById('diplo')!;
  private lastDiplo = '';
  private lastPanel = '';
  private lastToolbar = '';
  private lastLogLen = -1;

  constructor(private g: HudHost) {}

  update(): void {
    this.renderTop();
    this.renderPanel();
    this.renderToolbar();
    this.renderLog();
    this.renderRanking();
    this.renderDiplo();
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
        `<span class="res" title="${RES_NAMES[k]}: ${rate(f.rates[k])}/s"><i class="r-${k}">${icon(k)}</i>${fmt(f.res[k])}<small class="${f.rates[k] < 0 ? 'neg' : 'pos'}">${rate(f.rates[k])}</small></span>`,
    ).join('');
    const secs = Math.floor(s.tick / TICK_RATE);
    const time = `${Math.floor(secs / 60)}:${String(secs % 60).padStart(2, '0')}`;
    const land = (f.landTiles / s.totalLand) * 100;
    const warn = [f.starving ? `<b class="warn">${tr('Honger!','Starving!')}</b>` : '', f.unpaid ? `<b class="warn">${tr('Geen soldij!','No pay!')}</b>` : '', f.unrest > 0.15 ? `<b class="warn">${tr('Onrust','Unrest')} ${pct(f.unrest)}</b>` : ''].join('');
    const offers = s.diplo.offers.filter((o) => o.to === f.id).length;
    const wars = warsOf(s, f.id).length;
    const speeds = [0, 1, 2, 4]
      .map((sp) => `<button data-action="speed:${sp}" class="${(sp === 0 ? this.g.paused : !this.g.paused && this.g.speed === sp) ? 'on' : ''}">${sp === 0 ? '❚❚' : `${sp}×`}</button>`)
      .join('');
    this.top.innerHTML = `
      <span class="brand" style="--c: rgb(${f.color.join(',')})">BANIER</span>
      ${res}
      <span class="res" title="${tr('Bevolking / maximum','Population / maximum')}"><i class="r-pop">${tr('B','P')}</i>${fmt(pop)}<small>/${fmt(maxPop)}</small></span>
      <span class="res" title="${tr('Soldaten','Soldiers')}"><i class="r-sol">${tr('L','A')}</i>${fmt(totalSoldiers(s, f.id))}</span>
      <span class="res" title="${tr('Jouw deel van het land (55% = overwinning)','Your share of the land (55% = victory)')}"><i class="r-land">%</i>${land.toFixed(1)}%</span>
      ${warn}
      <span class="spacer"></span>
      <button data-action="diplo" class="${this.g.diploOpen ? 'on' : ''} ${offers ? 'alert' : ''}" title="${tr('Diplomatie','Diplomacy')} (P)">⚑ ${tr('Diplomatie','Diplomacy')}${offers ? ` <b>${offers}</b>` : ''}${wars ? ` <span class="neg">· ${wars} ${wars > 1 ? tr('oorlogen', 'wars') : tr('oorlog', 'war')}</span>` : ''}</button>
      <span class="time">${time}</span>
      <span class="speeds">${speeds}</span>
      <button data-action="help" title="${tr('Uitleg en toetsen (F1)','Help and keys (F1)')}">?</button>`;
  }

  // -------------------------------------------------------------------------

  private renderPanel(): void {
    const { s, ui } = this.g;
    let html = '';
    const armies = ui.selArmies.map((id) => s.armies.get(id)).filter((a): a is Army => !!a);
    ui.selArmies = armies.map((a) => a.id);
    if (armies.length) html = this.armyPanel(armies);
    else if (ui.selSettlement >= 0) html = this.settlementPanel(ui.selSettlement);
    else if (ui.selBuilding >= 0 && s.buildings.has(ui.selBuilding)) html = this.buildingPanel(ui.selBuilding);
    else html = this.overviewPanel();
    if (html !== this.lastPanel) {
      this.panel.innerHTML = html;
      this.lastPanel = html;
    }
  }

  private compTable(comp: Comp): string {
    const rows: string[] = [];
    for (let u = 0; u < UNIT_COUNT; u++) {
      if (comp[u] < 0.5) continue;
      const d = UNITS[UNIT_IDS[u]];
      rows.push(`<tr><td><span class="ut">${d.short}</span> ${d.name}</td><td class="num">${Math.round(comp[u])}</td></tr>`);
    }
    return rows.length ? `<table class="comp">${rows.join('')}</table>` : `<p class="muted">${tr('Geen soldaten','No soldiers')}</p>`;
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
    let status = '';
    if (a0.routTicks > 0) status = `<p class="warn">${tr('Op de vlucht', 'Routing')}</p>`;
    else if (a0.inCombat) status = `<p class="warn">${tr('In gevecht', 'In battle')}</p>`;
    else if (a0.followId >= 0 && s.armies.get(a0.followId)) status = `<p class="warn">${tr('Achtervolgt','Chasing')} ${esc(armyName(s, s.armies.get(a0.followId)!))}</p>`;
    else if (a0.joinId >= 0 && s.armies.get(a0.joinId)) status = `<p class="muted">${tr('Versterkt','Reinforcing')} ${esc(armyName(s, s.armies.get(a0.joinId)!))}</p>`;
    else if (a0.pathIdx < a0.path.length) status = `<p class="muted">${tr('Onderweg', 'Marching')}${a0.waypoints.length ? ` (+${a0.waypoints.length} ${tr('tussenpunten', 'waypoints')})` : ''}</p>`;
    const fr = a0.frontId >= 0 ? getFront(s, a0.frontId) : undefined;
    if (fr) status += `<p class="muted">${tr('Op','On')} <span class="link" data-action="front-select:${fr.id}">${esc(fr.name)}</span>${fr.attacking ? tr(' — offensief', ' — attacking') : ''}</p>`;
    if (comp[U.levy] >= 0.5) status += `<p class="muted small">${tr('Heerban', 'Levy')}: ${Math.round(comp[U.levy])} ${tr('boeren (zwak, wankele moraal; ze werken het land niet).', 'peasants (weak, shaky morale; they do not work the land).')}</p>`;
    const sup = n ? supply / n : 1;
    let html = `<h2 style="--c: rgb(${f.color.join(',')})">${title} <small>${esc(f.name)}</small></h2>
      ${status}
      <div class="bars">
        <label>${tr('Moraal','Morale')} <meter min="0" max="1" value="${(n ? morale / n : 1).toFixed(2)}"></meter> ${pct(n ? morale / n : 1)}</label>
        <label>${tr('Bevoorrading','Supply')} <meter min="0" max="1" low="${SUPPLY.lowThreshold}" optimum="1" value="${sup.toFixed(2)}"></meter> ${pct(sup)}</label>
      </div>
      ${this.compTable(comp)}`;
    if (own) {
      const st = a0.stance;
      html += `<div class="row">
        <button data-action="stance:hold" class="${st === 'hold' ? 'on' : ''}" title="${tr('Blijf staan, +15% verdediging, neemt geen land in','Hold position, +15% defence, takes no land')}">${tr('Verdedigen','Defend')}</button>
        <button data-action="stance:attack" class="${st === 'attack' ? 'on' : ''}" title="${tr('Frontdruk: neemt vijandelijk land in (H)','Front pressure: takes enemy land (H)')}">${tr('Aanvallen','Attack')}</button>
        <button data-action="stance:plunder" class="${st === 'plunder' ? 'on' : ''}" title="${tr('Als aanvallen, maar vernietigt veroverde gebouwen voor buit','Like attack, but destroys captured buildings for loot')}">${tr('Plunderen','Plunder')}</button>
      </div>
      <div class="row">
        <button data-action="split" title="${tr('Splits het leger in twee','Split the army in two')}">${tr('Splitsen','Split')}</button>
        <button data-action="merge" title="${tr('Voeg geselecteerde legers samen (moeten dicht bij elkaar staan)','Merge selected armies (must be close together)')}">${tr('Samenvoegen','Merge')}</button>
        <button data-action="station" title="${tr('In garnizoen in een nabije eigen nederzetting of burcht','Garrison in a nearby own settlement or castle')}">${tr('Garnizoen','Garrison')}</button>
        <button data-action="stop">Stop</button>
      </div>
      ${
        a0.garrisonOf < 0
          ? `<div class="row">
        <button data-action="rally" class="${s.factions[s.playerId].rallyArmy === a0.id ? 'on' : ''}" title="${tr('Nieuwe rekruten en opgeroepen heerban marcheren naar dit leger (R)','New recruits and raised levies march to this army (R)')}">${tr('★ Rekruten hierheen','★ Recruits here')}</button>
        ${comp[U.levy] >= 0.5 ? `<button data-action="disband" ${armies.some((a) => canDisband(s, a).ok) ? '' : 'disabled'} title="${tr('Boeren terug naar hun akkers (alleen op eigen land)','Peasants back to their fields (only on own land)')}">${tr('Heerban ontbinden','Disband levy')}</button>` : ''}
      </div>`
          : ''
      }
      ${a0.garrisonOf < 0 ? this.convoyRow(armies) : ''}
      ${a0.garrisonOf >= 0 ? `<div class="row"><button data-action="sortie">${tr('Uitval (alles)','Sortie (all)')}</button><button data-action="sortie-half">${tr('Uitval (helft)','Sortie (half)')}</button></div>` : ''}
      <p class="hint">${tr(`Rechtsklik: bewegen (in formatie). Shift+rechtsklik: tussenpunt. Rechtsklik op een vijandelijk leger: achtervolgen; op een eigen leger: versterken. Op vijandelijk land of een nederzetting: aanvallen (alleen in oorlog). Buiten bevoorradingsbereik (${SUPPLY.range} tegels van een eigen nederzetting of burcht, door eigen land) verliest een leger kracht en soldaten.`, `Right-click: move (in formation). Shift+right-click: waypoint. Right-click an enemy army: chase; an own army: reinforce. On enemy land or a settlement: attack (only at war). Outside supply range (${SUPPLY.range} tiles from an own settlement or castle, through own land) an army loses strength and soldiers.`)}</p>`;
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
    const g = garrisonOfSettlement(s, st);
    const capital = st.owner && f.capitalId === st.id;
    let html = `<h2 style="--c: rgb(${f.color.join(',')})">${esc(st.name)} <small>${tier.name}${capital ? tr(' · hoofdstad', ' · capital') : ''}</small></h2>
      <p>${st.owner ? esc(f.name) : tr('Neutraal — verover het met een leger','Neutral — conquer it with an army')}</p>
      <div class="kv"><span>${tr('Bevolking','Population')}</span><b>${Math.floor(st.pop)} / ${tier.maxPop}</b></div>
      <div class="kv"><span>${tr('Invloed','Influence')}</span><b>${tier.radius} ${tr('tegels', 'tiles')}</b></div>`;
    if (st.owner) html += `<div class="kv"><span>${tr('Bouwplekken','Building slots')}</span><b>${slotsUsed(s, st)} / ${tier.slots}</b></div>`;
    if (own) {
      const ly = RES_KEYS.filter((k) => st.landYield[k] > 0.005).map((k) => `${rate(st.landYield[k])} ${icon(k)}`);
      html += `<div class="kv" title="${tr('Eigen land binnen de invloed wordt bewerkt', 'Own land within influence is worked')}: ${LAND.popPerTile} ${tr('inwoners per tegel', 'people per tile')}"><span>${tr('Land bewerkt','Land worked')}</span><b>${st.landWorked} / ${st.landTiles} ${tr('tegels', 'tiles')}</b></div>`;
      if (ly.length) html += `<div class="kv"><span>${tr('Landopbrengst','Land yield')}</span><b>${ly.join(' ')} /s</b></div>`;
      if (st.levied >= 1) html += `<div class="kv"><span>${tr('Heerban onder de wapens','Levy under arms')}</span><b>${Math.round(st.levied)}</b></div>`;
    }
    html += `<div class="kv"><span>${tr('Muur','Wall')}</span><b>${WALLS[st.walls].name}${st.walls ? ` (${Math.ceil(st.wallHp)}/${WALLS[st.walls].hp})` : ''}</b></div>`;
    const visible = own || (g?.visible ?? false) || !st.owner;
    html += `<h3>${tr('Garnizoen', 'Garrison')}</h3>${g && visible ? this.compTable(g.comp) : visible ? `<p class="muted">${tr('Geen', 'None')}</p>` : `<p class="muted">${tr('Onbekend (buiten zicht)', 'Unknown (out of sight)')}</p>`}`;
    if (!own) return html;
    const next = SETTLEMENT_TIERS[st.tier + 1];
    const gc = canGrow(s, st);
    const wc = canBuildWalls(s, st);
    html += `<div class="row">
      ${next ? `<button data-action="grow" ${gc.ok ? '' : 'disabled'} title="${esc(gc.reason || `${tr('Groei tot', 'Grow to')} ${next.name.toLowerCase()}`)}">${tr('Groei', 'Grow')} → ${next.name} <small>${costText(next.upgradeCost)}</small></button>` : ''}
      ${st.walls < 2 ? `<button data-action="walls" ${wc.ok ? '' : 'disabled'} title="${esc(wc.reason || '')}">${WALLS[st.walls + 1].name} <small>${costText(WALLS[st.walls + 1].cost)}</small></button>` : ''}
    </div>`;
    if (g && armySize(g) >= 1) html += `<div class="row"><button data-action="sortie">${tr('Uitval (alles)','Sortie (all)')}</button><button data-action="sortie-half">${tr('Uitval (helft)','Sortie (half)')}</button></div>`;
    const lc = canRaiseLevy(s, st);
    html += `<h3>${tr('Heerban', 'Levy')}</h3><div class="row"><button data-action="levy" ${lc.ok ? '' : 'disabled'} title="${esc(lc.ok ? tr(`Roep ${lc.n} boeren op: gratis en meteen, maar zwak. Zolang ze dienen, werken ze het land niet. (R)`, `Call up ${lc.n} peasants: free and instant, but weak. While they serve, they do not work the land. (R)`) : lc.reason)}">${tr('Heerban oproepen', 'Raise levy')}${lc.n ? ` (${lc.n})` : ''}</button></div>
      <p class="hint">${tr(`Hoogstens ${Math.round(LEVY.raiseFraction * 100)}% van de bevolking (max. ${LEVY.maxPerTier[st.tier]}). Voor beroepssoldaten heb je een kazerne, schietbaan of stal nodig.`, `At most ${Math.round(LEVY.raiseFraction * 100)}% of the population (max. ${LEVY.maxPerTier[st.tier]}). Professional soldiers need barracks, a range or a stable.`)}</p>`;
    html += this.tradeHtml(st);
    html += `<h3>${tr('Rekruteren', 'Recruit')}</h3><div class="recruit">`;
    for (const id of UNIT_IDS) {
      const d = UNITS[id];
      if (!d.requires) continue;
      const c = canRecruit(s, st, id);
      html += `<button data-action="recruit:${id}" ${c.ok ? '' : 'disabled'} title="${esc(`${d.name}: ${d.role}. ${tr('Aanval', 'Attack')} ${d.attack}, ${tr('verdediging', 'defence')} ${d.defense}, ${tr('pantser', 'armour')} ${d.armor}.${c.ok ? '' : ' — ' + c.reason}`)}">
        <span class="ut">${d.short}</span> ${d.name} ×${COMPANY_SIZE[id]}<small>${costText(d.cost, COMPANY_SIZE[id])}</small></button>`;
    }
    html += '</div>';
    if (st.queue.length) {
      html += `<h3>${tr('Wachtrij', 'Queue')}</h3>`;
      html += st.queue
        .map((q, k) => `<div class="queue">${UNITS[q.unit].name} ×${q.count}${k === 0 ? ` <progress max="${q.ticksTotal}" value="${q.ticksTotal - q.ticksLeft}"></progress>` : ''}</div>`)
        .join('');
    }
    return html;
  }

  private buildingPanel(id: number): string {
    const { s } = this.g;
    const b = s.buildings.get(id)!;
    const def = BUILDINGS[b.type];
    const f = s.factions[b.owner];
    const own = b.owner === s.playerId;
    const name = b.type === 'castle' ? castleName(b) : def.name;
    let html = `<h2 style="--c: rgb(${f.color.join(',')})">${name} <small>${tr('niveau', 'level')} ${b.level}</small></h2><p>${esc(f.name)}</p><p class="muted">${esc(def.description)}</p>`;
    if (b.buildLeft > 0) html += `<p>${b.upgrading ? tr('Opwaarderen', 'Upgrading') : tr('In aanbouw', 'Under construction')} <progress max="${b.buildTotal}" value="${b.buildTotal - b.buildLeft}"></progress></p>`;
    if (b.penalty > 0) html += `<p class="warn">${tr('Net ingenomen: halve productie', 'Just captured: half production')} (${Math.ceil(b.penalty / TICK_RATE)}s)</p>`;
    const out = buildingOutput(s, b, [...s.buildings.values()].filter((x) => x.type === 'market' && x.owner === b.owner && isActive(x)).length);
    const prod = RES_KEYS.filter((k) => out[k] > 0.001).map((k) => `${rate(out[k])} ${RES_NAMES[k].toLowerCase()}/s`);
    if (prod.length) html += `<div class="kv"><span>${tr('Productie','Production')}</span><b>${prod.join(', ')}</b></div>`;
    if (b.type === 'castle') html += `<div class="kv"><span>${tr('Muren','Walls')}</span><b>${Math.ceil(b.wallHp)} / ${CASTLE.wallHp[b.level]}</b></div>`;
    if (b.type === 'castle' && b.garrisonId >= 0) {
      const g = s.armies.get(b.garrisonId);
      if (g) html += `<h3>${tr('Garnizoen', 'Garrison')}</h3>${this.compTable(g.comp)}`;
    }
    if (!own) return html;
    const st = settlementFor(s, b.owner, b.x, b.y);
    if (st) html += `<div class="kv"><span>${tr('Hoort bij','Belongs to')}</span><b>${esc(st.name)}</b></div>`;
    const uc = canUpgrade(s, b);
    html += `<div class="row">${b.level < 3 ? `<button data-action="upgrade" ${uc.ok ? '' : 'disabled'} title="${esc(uc.reason)}">${tr('Opwaarderen', 'Upgrade')} → ${b.level + 1} <small>${costText(upgradeCost(b))}</small></button>` : ''}
      <button data-action="demolish" title="${tr('Afbreken (25% van de kosten terug)','Demolish (25% of the cost back)')}">${tr('Afbreken','Demolish')}</button></div>`;
    if (b.type === 'smithy') {
      for (const kind of ['weapon', 'armor'] as const) {
        const cur = kind === 'weapon' ? f.weaponLvl : f.armorLvl;
        const c = canResearch(s, f.id, kind);
        html += `<div class="row"><button data-action="research:${kind}" ${c.ok ? '' : 'disabled'} title="${esc(c.reason)}">${kind === 'weapon' ? `${tr('Wapens', 'Weapons')} ${cur} → ${cur + 1} (+${COMBAT.weaponLevelBonus * 100}% ${tr('aanval', 'attack')})` : `${tr('Harnassen', 'Armour')} ${cur} → ${cur + 1} (+${COMBAT.armorLevelBonus} ${tr('pantser', 'armour')})`} <small>${cur < 3 ? costText(smithyResearchCost(cur + 1)) : ''}</small></button></div>`;
      }
    }
    if (b.type === 'castle' && b.buildLeft === 0) html += `<p class="hint">${tr('Zet een leger in garnizoen: selecteer het naast de burcht en klik op Garnizoen.', 'To garrison an army: select it next to the castle and click Garrison.')}</p>`;
    return html;
  }

  private overviewPanel(): string {
    const { s } = this.g;
    const f = s.factions[s.playerId];
    if (!f) return '';
    const exp = f.expansions
      .map((e) => `<div class="queue">${tr('Uitbreiding: nog', 'Expansion: still')} ${Math.round(e.points)} ${tr('punten', 'points')} <button data-action="cancel-expansion:${e.id}" title="${tr('Stoppen: deel van het budget terug','Stop: part of the budget back')}">✕</button></div>`)
      .join('');
    const sts = s.settlements.filter((st) => st.owner === f.id);
    return `<h2 style="--c: rgb(${f.color.join(',')})">${esc(f.name)}</h2>
      <div class="kv"><span>${tr('Wapens / harnassen','Weapons / armour')}</span><b>${f.weaponLvl} / ${f.armorLvl}</b></div>
      <div class="kv"><span>${tr('Onrust','Unrest')}</span><b>${pct(f.unrest)}</b></div>
      ${exp}
      <div class="row"><button data-action="levy-all" title="${tr('Roep in elke nederzetting de heerban op','Raise the levy in every settlement')}">${tr('Alle heerban oproepen','Raise all levies')}</button><button data-action="line" class="${this.g.ui.mode.kind === 'line' ? 'on' : ''}" title="${tr('Teken een linie: klik punten, Enter of rechtsklik om af te ronden (L). Geselecteerde legers worden toegewezen.','Draw a line: click points, Enter or right-click to finish (L). Selected armies are assigned.')}">${tr('Linie tekenen','Draw line')}</button></div>
      <div class="row"><button data-action="supply-map" class="${this.g.ui.showSupply ? 'on' : ''}" title="${tr('Groen: goed bevoorraad · geel: rand van het bereik · rood: geen bevoorrading (B)', 'Green: well supplied · yellow: edge of range · red: no supply (B)')}">${tr('Bevoorradingskaart', 'Supply map')} (B)</button></div>
      ${this.routesSummary()}
      ${this.frontsHtml()}
      <h3>${tr('Nederzettingen', 'Settlements')}</h3>
      ${sts.map((st) => `<div class="link" data-goto="${st.x},${st.y}" data-select-settlement="${st.id}">${esc(st.name)} <small>${SETTLEMENT_TIERS[st.tier].name}, ${Math.floor(st.pop)} ${tr('inw.', 'pop.')}</small></div>`).join('')}
      <p class="hint">${tr('Klik op een nederzetting, gebouw of leger. Sleep om te schuiven, scroll om te zoomen. Shift+slepen selecteert legers.','Click a settlement, building or army. Drag to pan, scroll to zoom. Shift+drag selects armies.')}</p>`;
  }

  private convoyRow(armies: Army[]): string {
    const { s } = this.g;
    const a0 = armies[0];
    const cv = convoyFor(s, a0);
    const c = canSendConvoy(s, a0);
    const cost = convoyCost(a0);
    const auto = armies.every((a) => a.autoConvoy);
    let html = `<div class="row">
      <button data-action="convoy" ${c.ok ? '' : 'disabled'} title="${esc(c.ok ? tr('Stuur wagens van de dichtstbijzijnde eigen nederzetting, burcht of voorraadschuur. Bij aankomst is het leger volledig bevoorraad. Vijanden kunnen het konvooi onderweg plunderen.', 'Send wagons from the nearest own settlement, castle or granary. On arrival the army is fully supplied. Enemies can plunder the convoy on the way.') : c.reason)}">${tr('Konvooi sturen', 'Send convoy')} <small>${cost.food}${tr('V', 'F')} ${cost.gold}G</small></button>
      <button data-action="auto-convoy" class="${auto ? 'on' : ''}" title="${esc(tr('Automatisch een konvooi sturen zodra de bevoorrading laag is', 'Automatically send a convoy when supply runs low'))}">${tr('Auto', 'Auto')}</button>
    </div>`;
    if (cv) {
      const left = cv.path.length - cv.pathIdx;
      html += `<p class="muted small">${tr(`Konvooi onderweg: nog ~${left} tegels.`, `Convoy on its way: ~${left} tiles to go.`)}</p>`;
    }
    return html;
  }

  private tradeHtml(st: GameState['settlements'][number]): string {
    const { s, ui } = this.g;
    const markets = marketCount(s, st);
    const routes = routesFrom(s, st);
    let html = `<h3>${tr('Handel', 'Trade')}</h3>`;
    for (const r of routes) {
      const to = s.settlements[r.to];
      const foreign = to.owner !== st.owner;
      const stat =
        r.status === 'raided'
          ? `<span class="warn">${tr('geplunderd', 'raided')}</span>`
          : r.status === 'blocked'
            ? `<span class="warn">${tr('geblokkeerd', 'blocked')}</span>`
            : r.convoyId >= 0
              ? tr('onderweg', 'on the road')
              : tr('laden', 'loading');
      html += `<div class="route"><div><span class="link" data-goto="${to.x},${to.y}">→ ${esc(to.name)}</span>${foreign ? ` <small class="muted">${esc(s.factions[to.owner].name)}</small>` : ''} · ${stat}
        <button class="x" data-action="trade-del:${r.id}" title="${tr('Route opheffen', 'Cancel route')}">✕</button></div>
        <small class="muted">${r.path.length} ${tr('tegels', 'tiles')} · ~${Math.round(routeGoldPerMin(s, r))} ${tr('goud/min', 'gold/min')} · ${tr('totaal', 'total')} ${Math.round(r.earned)}</small></div>`;
    }
    const c = canStartRoute(s, s.playerId, st);
    const on = ui.mode.kind === 'trade' && ui.mode.from === st.id;
    if (markets || routes.length)
      html += `<div class="row"><button data-action="trade-new" class="${on ? 'on' : ''}" ${c.ok || on ? '' : 'disabled'} title="${esc(c.ok ? tr(`Karavaan: ${TRADE.cargoFood} voedsel per rit wordt goud. Meer goud voor langere routes en voor handel met een ander huis (zij krijgen ook een deel). Vijanden in oorlog plunderen karavanen.`, `Caravan: ${TRADE.cargoFood} food per trip becomes gold. More gold for longer routes and for trade with another house (they get a share too). Enemies at war plunder caravans.`) : c.reason)}">${tr('Nieuwe handelsroute', 'New trade route')}</button></div>`;
    else html += `<p class="hint">${tr('Bouw een markt om handelsroutes te openen: voedsel wordt goud.', 'Build a market to open trade routes: food becomes gold.')}</p>`;
    return html;
  }

  private routesSummary(): string {
    const { s } = this.g;
    const rs = s.routes.filter((r) => r.owner === s.playerId);
    if (!rs.length) return '';
    const gpm = rs.reduce((n, r) => n + (r.status === 'ok' ? routeGoldPerMin(s, r) : 0), 0);
    const bad = rs.filter((r) => r.status !== 'ok').length;
    return `<div class="kv"><span>${tr('Handelsroutes', 'Trade routes')}</span><b>${rs.length} · ~${Math.round(gpm)} ${tr('goud/min', 'gold/min')}${bad ? ` · <span class="warn">${bad} ${tr('verstoord', 'disrupted')}</span>` : ''}</b></div>`;
  }

  private frontsHtml(): string {
    const { s, ui } = this.g;
    const list = s.fronts.filter((f) => f.owner === s.playerId);
    if (!list.length) return '';
    let html = `<h3>${tr('Linies', 'Lines')}</h3>`;
    for (const fr of list) {
      const n = frontArmies(s, fr).length;
      const sel = ui.selFront === fr.id;
      html += `<div class="front ${sel ? 'sel' : ''}"><span class="link" data-action="front-select:${fr.id}">${esc(fr.name)}</span> <small>${n} ${n === 1 ? tr('leger', 'army') : tr('legers', 'armies')}${fr.attacking ? tr(' · offensief', ' · attacking') : fr.plan ? tr(' · plan klaar', ' · plan ready') : ''}</small>
        <div class="row">
          <button data-action="front-armies:${fr.id}" title="${tr('Selecteer de legers van deze linie','Select the armies of this line')}">${tr('Selecteer','Select')}</button>
          <button data-action="front-assign:${fr.id}" ${ui.selArmies.length ? '' : 'disabled'} title="${tr('Geselecteerde legers op deze linie zetten','Put selected armies on this line')}">${tr('Toewijzen','Assign')}</button>
          <button data-action="front-plan:${fr.id}" title="${tr('Teken een offensiefpijl (klik begin en eind, shift voor tussenpunten)','Draw an offensive arrow (click start and end, shift for waypoints)')}">Plan</button>
          ${fr.plan && !fr.attacking ? `<button data-action="front-exec:${fr.id}" class="danger" title="${tr('Alle legers van de linie vallen aan langs de pijl','All armies of the line attack along the arrow')}">${tr('Uitvoeren','Execute')}</button><button data-action="front-noplan:${fr.id}" title="${tr('Plan wissen','Clear plan')}">✕ plan</button>` : ''}
          <button data-action="front-delete:${fr.id}" title="${tr('Linie opheffen (legers blijven staan)','Dissolve line (armies stay)')}">${tr('Opheffen','Dissolve')}</button>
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
    let html = `<h2>${tr('Diplomatie', 'Diplomacy')} <button data-action="diplo" class="close">✕</button></h2>`;
    const offers = s.diplo.offers.filter((o) => o.to === pid);
    if (offers.length) {
      html += `<h3>${tr('Voorstellen', 'Proposals')}</h3>`;
      for (const o of offers) {
        const f = s.factions[o.from];
        const left = Math.ceil((o.expires - s.tick) / TICK_RATE);
        const what =
          o.kind === 'peace'
            ? `${tr('vrede', 'peace')}${o.gold > 0 ? tr(` — zij betalen ${o.gold} goud`, ` — they pay ${o.gold} gold`) : o.gold < 0 ? tr(` — jij betaalt ${-o.gold} goud`, ` — you pay ${-o.gold} gold`) : ''}`
            : o.kind === 'alliance'
              ? tr('bondgenootschap', 'alliance')
              : tr(`eist ${o.gold} goud schatting (weigeren = oorlog)`, `demands ${o.gold} gold tribute (refuse = war)`);
        html += `<div class="offer"><i style="background: rgb(${f.color.join(',')})"></i><b>${esc(f.name)}</b>: ${what} <small>(${left}s)</small>
          <span class="row"><button data-action="offer-yes:${o.id}">${tr('Aanvaarden', 'Accept')}</button><button data-action="offer-no:${o.id}">${tr('Weigeren', 'Refuse')}</button></span></div>`;
      }
    }
    html += `<table class="diplo"><tr><th>${tr('Huis','House')}</th><th>${tr('Relatie','Relation')}</th><th title="${tr('Wat zij van jou vinden','What they think of you')}">${tr('Mening','Opinion')}</th><th title="${tr('Leger + land, vergeleken met jou','Army + land, compared to you')}">${tr('Kracht','Power')}</th><th title="${tr('Oorlogsscore (positief = jij wint)','War score (positive = you win)')}">Score</th><th></th></tr>`;
    const myPow = Math.max(1, power(s, pid));
    for (const f of s.factions) {
      if (!f.id || f.id === pid) continue;
      if (!f.alive) {
        html += `<tr class="dead"><td><i style="background: rgb(${f.color.join(',')})"></i>${esc(f.name)}</td><td colspan="5">${tr('verslagen','defeated')}</td></tr>`;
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
      if (war) {
        const t = fair > 0 ? ` (+${fair} g)` : fair < 0 ? ` (−${-fair} g)` : '';
        btns.push(`<button data-action="peace:${f.id}" title="${tr('Vrede: wie verliest, betaalt volgens de oorlogsscore','Peace: the loser pays according to the war score')}">${tr('Vrede', 'Peace')}${t}</button>`);
      } else {
        const dw = canDeclareWar(s, pid, f.id);
        btns.push(`<button data-action="war:${f.id}" class="danger" ${dw.ok ? '' : 'disabled'} title="${esc(dw.reason || tr('Oorlog verklaren: hun bondgenoten kunnen meedoen', 'Declare war: their allies may join'))}">${tr('Oorlog', 'War')}</button>`);
        if (r === REL.Alliance) btns.push(`<button data-action="break:${f.id}">${tr('Opzeggen', 'Break')}</button>`);
        else {
          const ca = canAlly(s, pid, f.id);
          btns.push(`<button data-action="ally:${f.id}" ${ca.ok ? '' : 'disabled'} title="${esc(ca.reason || tr(`Bondgenootschap: zij aanvaarden bij mening ≥ ${DIPLOMACY.allianceMinOpinion} of een gemeenschappelijke vijand`, `Alliance: they accept at opinion ≥ ${DIPLOMACY.allianceMinOpinion} or a common enemy`))}">${tr('Bondgenoot', 'Ally')}</button>`);
        }
      }
      const allies = alliesOf(s, f.id).map((id) => `<i class="dot" title="${esc(s.factions[id].name)}" style="background: rgb(${s.factions[id].color.join(',')})"></i>`).join('');
      const theirWars = warsOf(s, f.id).filter((id) => id !== pid).map((id) => `<i class="dot war" title="${tr('In oorlog met', 'At war with')} ${esc(s.factions[id].name)}" style="background: rgb(${s.factions[id].color.join(',')})"></i>`).join('');
      html += `<tr><td><i style="background: rgb(${f.color.join(',')})"></i>${esc(f.name)}<div class="small">${allies ? `${tr('bondgenoten', 'allies')} ${allies}` : ''} ${theirWars ? `${tr('oorlog met', 'at war with')} ${theirWars}` : ''}</div></td>
        <td class="rel ${REL_CLASS[r]}">${relName(r)}${truce > 0 ? `<br><small>${tr('bestand', 'truce')} ${Math.ceil(truce)}s</small>` : ''}</td>
        <td class="num ${op < -20 ? 'neg' : op > 20 ? 'pos' : ''}">${op}</td>
        <td class="num">${pw < 0.7 ? tr('zwakker', 'weaker') : pw > 1.4 ? tr('sterker', 'stronger') : tr('gelijk', 'equal')} <small>×${pw.toFixed(1)}</small></td>
        <td class="num ${sc < 0 ? 'neg' : sc > 0 ? 'pos' : ''}">${war ? sc : ''}</td>
        <td class="btns">${btns.join('')}</td></tr>`;
    }
    html += '</table>';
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
    let html = '';
    for (const grp of BUILD_GROUPS) {
      html += `<div class="group"><span class="gname">${tr(grp.name[0], grp.name[1])}</span>`;
      for (const it of grp.items) {
        if (it === 'road') {
          html += `<button data-action="road" class="${ui.mode.kind === 'road' ? 'on' : ''}" title="${tr('Weg: klik begin- en eindpunt in eigen gebied. Sneller bewegen en verder bevoorraden. Per tegel', 'Road: click start and end point in own territory. Faster movement and longer supply. Per tile')} ${costText(ROAD_COST)}">${tr('Weg', 'Road')}<small>${costText(ROAD_COST)}/${tr('tegel', 'tile')}</small></button>`;
          continue;
        }
        if (it === 'bridge') {
          html += `<button data-action="bridge" class="${ui.mode.kind === 'bridge' ? 'on' : ''}" title="${tr('Brug over een rivier, grenzend aan eigen gebied','Bridge across a river, next to own territory')}">${tr('Brug','Bridge')}<small>${costText(BRIDGE_COST)}</small></button>`;
          continue;
        }
        const d = BUILDINGS[it];
        const on = ui.mode.kind === 'build' && ui.mode.type === it;
        const afford = RES_KEYS.every((k) => (d.cost[k] ?? 0) <= f.res[k]);
        html += `<button data-action="build:${it}" class="${on ? 'on' : ''} ${afford ? '' : 'poor'}" title="${esc(`${d.name}: ${d.description} ${tr('Bouwtijd', 'Build time')} ${d.buildTime}s.`)}">${d.name}<small>${costText(d.cost)}</small></button>`;
      }
      html += '</div>';
    }
    html += `<div class="group"><span class="gname">${tr('Uitbreiden (neutraal land)','Expand (neutral land)')}</span>`;
    EXPANSION.packages.forEach((p, k) => {
      const c = canStartExpansion(s, s.playerId, k);
      const on = ui.mode.kind === 'expand' && ui.mode.pkg === k;
      html += `<button data-action="expand:${k}" class="${on ? 'on' : ''} ${c.ok ? '' : 'poor'}" title="${esc(`${p.name}: ±${p.points} ${tr('vlaktetegels', 'plains tiles')}, ${p.colonists} ${tr('kolonisten. Klik daarna op de kaart in de gewenste richting.', 'colonists. Then click the map in the direction you want.')} ${c.reason}`)}">${p.name}<small>${costText(p.cost)} +${p.colonists} ${tr('kol.', 'col.')}</small></button>`;
    });
    html += '</div>';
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
    this.log.innerHTML = items
      .map((e) => {
        const t = Math.floor(e.tick / TICK_RATE);
        const at = e.x !== undefined ? ` data-goto="${e.x},${e.y}"` : '';
        return `<div class="ev${at ? ' link' : ''}"${at}><small>${Math.floor(t / 60)}:${String(t % 60).padStart(2, '0')}</small> ${esc(e.text)}</div>`;
      })
      .join('');
  }

  private renderRanking(): void {
    const { s } = this.g;
    const rows = s.factions
      .filter((f) => f.id !== 0)
      .sort((a, b) => b.landTiles - a.landTiles)
      .map(
        (f) =>
          `<div class="rank ${f.alive ? '' : 'dead'} ${f.id === s.playerId ? 'me' : ''}"><i style="background: rgb(${f.color.join(',')})"></i>${esc(f.name)}${f.id !== s.playerId && atWar(s, s.playerId, f.id) ? ` <span class="tag war" title="${tr('In oorlog', 'At war')}">⚔</span>` : ''}${f.id !== s.playerId && allied(s, s.playerId, f.id) ? ` <span class="tag ally" title="${tr('Bondgenoot', 'Ally')}">🤝</span>` : ''}<b>${((f.landTiles / s.totalLand) * 100).toFixed(1)}%</b></div>`,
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
    if (t === T.Mountain && fl & F.Pass) name = tr('Bergpas','Mountain pass');
    if (t === T.River && fl & F.Ford) name = tr('Doorwaadbare plaats','Ford');
    if (fl & F.Bridge) name = tr('Brug','Bridge');
    if (t === T.Water && fl & F.Lake) name = tr('Meer','Lake');
    const parts = [`<b>${name}</b>${fl & F.Road ? tr(' · weg', ' · road') : ''}`];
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
    this.tooltip.innerHTML = parts.join('<br>');
    this.tooltip.style.display = 'block';
    this.tooltip.style.left = `${sx + 16}px`;
    this.tooltip.style.top = `${sy + 16}px`;
  }

  private placeTip(html: string, sx: number, sy: number): void {
    this.tooltip.innerHTML = html;
    this.tooltip.style.display = 'block';
    this.tooltip.style.left = `${sx + 16}px`;
    this.tooltip.style.top = `${sy + 16}px`;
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
