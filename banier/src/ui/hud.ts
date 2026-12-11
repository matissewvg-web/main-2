/** HTML-interface: bovenbalk, selectiepaneel, bouwbalk, logboek, ranglijst. */
import {
  BUILDINGS,
  BuildingType,
  CASTLE,
  COMBAT,
  COMPANY_SIZE,
  EXPANSION,
  MARKET_LOT,
  MARKET_PRICES,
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
  WALLS,
} from '../config/balance';
import { armySize, canRecruit, garrisonOfSettlement } from '../sim/armies';
import { BRIDGE_COST, ROAD_COST, canBuildWalls, canGrow, canUpgrade, costText, settlementFor, slotsUsed, upgradeCost } from '../sim/buildings';
import { buildingOutput, canResearch, canSell, isActive, smithyResearchCost } from '../sim/economy';
import { Army, Comp, GameState, castleName, emptyComp } from '../sim/state';
import { totalSoldiers } from '../sim/sim';
import { canStartExpansion } from '../sim/territory';
import { F } from '../world/map';
import { UIState } from '../render/renderer';

const ICON_RES: Record<ResKey, string> = { food: 'V', wood: 'H', stone: 'S', iron: 'IJ', gold: 'G' };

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

export const BUILD_GROUPS: { name: string; items: (BuildingType | 'road' | 'bridge')[] }[] = [
  { name: 'Economie', items: ['farm', 'fishery', 'lumber', 'quarry', 'ironmine', 'goldmine', 'mill', 'market', 'tavern'] },
  { name: 'Leger', items: ['barracks', 'range', 'stable', 'smithy', 'siegeworks', 'granary'] },
  { name: 'Verdediging & invloed', items: ['tower', 'castle', 'church'] },
  { name: 'Wegen', items: ['road', 'bridge'] },
];

/** Korte samenvatting van wat dit terrein doet met legers. */
function terrainStats(m: GameState['map'], i: number): string {
  const t = m.terrain[i];
  if (t === T.Water) return '';
  if (t === T.River && !(m.flags[i] & (F.Ford | F.Bridge))) return 'Onbegaanbaar';
  if (t === T.Mountain && !(m.flags[i] & F.Pass)) return 'Onbegaanbaar';
  const d = TERRAIN[t];
  const pct = (v: number) => `${v >= 1 ? '+' : '−'}${Math.round(Math.abs(v - 1) * 100)}%`;
  const out: string[] = [];
  const mc = m.moveCost(i);
  if (isFinite(mc) && Math.abs(mc - 1) > 0.01) out.push(`beweging ${mc < 1 ? 'sneller' : 'trager'} ×${(1 / mc).toFixed(2)}`);
  if (Math.abs(d.speed.cavalry - 1) > 0.01 && !(m.flags[i] & F.Road)) out.push(`ruiters ${pct(d.speed.cavalry)} snelheid`);
  if (Math.abs(d.speed.siege - 1) > 0.01 && !(m.flags[i] & F.Road)) out.push(`belegering ${pct(d.speed.siege)} snelheid`);
  if (Math.abs(m.defenseBonus(i) - 1) > 0.01) out.push(`verdediging ${pct(m.defenseBonus(i))}`);
  if (Math.abs(d.cavalry - 1) > 0.01) out.push(`ruiters vechten ${pct(d.cavalry)}`);
  if (Math.abs(d.infantry - 1) > 0.01) out.push(`voetvolk ${pct(d.infantry)}`);
  if (Math.abs(d.ranged - 1) > 0.01) out.push(`schutters ${pct(d.ranged)}`);
  if (d.vision) out.push(`zicht ${d.vision > 0 ? '+' : '−'}${Math.abs(d.vision)}`);
  if (t === T.Forest) out.push('verbergt legers');
  if (d.attrition > 0) out.push('<span class="warn">ziekte/uitputting</span>');
  if (d.farm > 0 && d.farm < 1) out.push(`boerderij ${pct(d.farm)}`);
  return out.join(' · ');
}

export interface HudHost {
  s: GameState;
  ui: UIState;
  speed: number;
  paused: boolean;
}

export class Hud {
  private top = document.getElementById('topbar')!;
  private panel = document.getElementById('panel')!;
  private toolbar = document.getElementById('toolbar')!;
  private log = document.getElementById('log')!;
  private ranking = document.getElementById('ranking')!;
  private tooltip = document.getElementById('tooltip')!;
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
        `<span class="res" title="${RES_NAMES[k]}: ${rate(f.rates[k])}/s"><i class="r-${k}">${ICON_RES[k]}</i>${fmt(f.res[k])}<small class="${f.rates[k] < 0 ? 'neg' : 'pos'}">${rate(f.rates[k])}</small></span>`,
    ).join('');
    const secs = Math.floor(s.tick / TICK_RATE);
    const time = `${Math.floor(secs / 60)}:${String(secs % 60).padStart(2, '0')}`;
    const land = (f.landTiles / s.totalLand) * 100;
    const warn = [f.starving ? '<b class="warn">Honger!</b>' : '', f.unpaid ? '<b class="warn">Geen soldij!</b>' : '', f.unrest > 0.15 ? `<b class="warn">Onrust ${pct(f.unrest)}</b>` : ''].join('');
    const speeds = [0, 1, 2, 4]
      .map((sp) => `<button data-action="speed:${sp}" class="${(sp === 0 ? this.g.paused : !this.g.paused && this.g.speed === sp) ? 'on' : ''}">${sp === 0 ? '❚❚' : `${sp}×`}</button>`)
      .join('');
    this.top.innerHTML = `
      <span class="brand" style="--c: rgb(${f.color.join(',')})">BANIER</span>
      ${res}
      <span class="res" title="Bevolking / maximum"><i class="r-pop">B</i>${fmt(pop)}<small>/${fmt(maxPop)}</small></span>
      <span class="res" title="Soldaten"><i class="r-sol">L</i>${fmt(totalSoldiers(s, f.id))}</span>
      <span class="res" title="Jouw deel van het land (55% = overwinning)"><i class="r-land">%</i>${land.toFixed(1)}%</span>
      ${warn}
      <span class="spacer"></span>
      <span class="time">${time}</span>
      <span class="speeds">${speeds}</span>
      <button data-action="help" title="Uitleg en toetsen (F1)">?</button>`;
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
    return rows.length ? `<table class="comp">${rows.join('')}</table>` : '<p class="muted">Geen soldaten</p>';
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
    const title = armies.length > 1 ? `${armies.length} legers` : a0.garrisonOf >= 0 ? 'Garnizoen' : 'Leger';
    let status = '';
    if (a0.routTicks > 0) status = '<p class="warn">Op de vlucht</p>';
    else if (a0.inCombat) status = '<p class="warn">In gevecht</p>';
    else if (a0.pathIdx < a0.path.length) status = '<p class="muted">Onderweg</p>';
    const sup = n ? supply / n : 1;
    let html = `<h2 style="--c: rgb(${f.color.join(',')})">${title} <small>${esc(f.name)}</small></h2>
      ${status}
      <div class="bars">
        <label>Moraal <meter min="0" max="1" value="${(n ? morale / n : 1).toFixed(2)}"></meter> ${pct(n ? morale / n : 1)}</label>
        <label>Bevoorrading <meter min="0" max="1" low="${SUPPLY.lowThreshold}" optimum="1" value="${sup.toFixed(2)}"></meter> ${pct(sup)}</label>
      </div>
      ${this.compTable(comp)}`;
    if (own) {
      const st = a0.stance;
      html += `<div class="row">
        <button data-action="stance:hold" class="${st === 'hold' ? 'on' : ''}" title="Blijf staan, +15% verdediging, neemt geen land in">Verdedigen</button>
        <button data-action="stance:attack" class="${st === 'attack' ? 'on' : ''}" title="Frontdruk: neemt vijandelijk land in (H)">Aanvallen</button>
        <button data-action="stance:plunder" class="${st === 'plunder' ? 'on' : ''}" title="Als aanvallen, maar vernietigt veroverde gebouwen voor buit">Plunderen</button>
      </div>
      <div class="row">
        <button data-action="split" title="Splits het leger in twee">Splitsen</button>
        <button data-action="merge" title="Voeg geselecteerde legers samen (moeten dicht bij elkaar staan)">Samenvoegen</button>
        <button data-action="station" title="In garnizoen in een nabije eigen nederzetting of burcht">Garnizoen</button>
        <button data-action="stop">Stop</button>
      </div>
      ${a0.garrisonOf >= 0 ? '<div class="row"><button data-action="sortie">Uitval (alles)</button><button data-action="sortie-half">Uitval (helft)</button></div>' : ''}
      <p class="hint">Rechtsklik op de kaart: bewegen. Rechtsklik op vijandelijk land of een nederzetting: aanvallen. Buiten bevoorradingsbereik (${SUPPLY.range} tegels van een eigen nederzetting of burcht, door eigen land) verliest een leger kracht en soldaten.</p>`;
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
    let html = `<h2 style="--c: rgb(${f.color.join(',')})">${esc(st.name)} <small>${tier.name}${capital ? ' · hoofdstad' : ''}</small></h2>
      <p>${st.owner ? esc(f.name) : 'Neutraal — verover het met een leger'}</p>
      <div class="kv"><span>Bevolking</span><b>${Math.floor(st.pop)} / ${tier.maxPop}</b></div>
      <div class="kv"><span>Invloed</span><b>${tier.radius} tegels</b></div>`;
    if (st.owner) html += `<div class="kv"><span>Bouwplekken</span><b>${slotsUsed(s, st)} / ${tier.slots}</b></div>`;
    html += `<div class="kv"><span>Muur</span><b>${WALLS[st.walls].name}${st.walls ? ` (${Math.ceil(st.wallHp)}/${WALLS[st.walls].hp})` : ''}</b></div>`;
    const visible = own || (g?.visible ?? false) || !st.owner;
    html += `<h3>Garnizoen</h3>${g && visible ? this.compTable(g.comp) : visible ? '<p class="muted">Geen</p>' : '<p class="muted">Onbekend (buiten zicht)</p>'}`;
    if (!own) return html;
    const next = SETTLEMENT_TIERS[st.tier + 1];
    const gc = canGrow(s, st);
    const wc = canBuildWalls(s, st);
    html += `<div class="row">
      ${next ? `<button data-action="grow" ${gc.ok ? '' : 'disabled'} title="${esc(gc.reason || `Groei tot ${next.name.toLowerCase()}`)}">Groei → ${next.name} <small>${costText(next.upgradeCost)}</small></button>` : ''}
      ${st.walls < 2 ? `<button data-action="walls" ${wc.ok ? '' : 'disabled'} title="${esc(wc.reason || '')}">${WALLS[st.walls + 1].name} <small>${costText(WALLS[st.walls + 1].cost)}</small></button>` : ''}
    </div>`;
    if (g && armySize(g) >= 1) html += `<div class="row"><button data-action="sortie">Uitval (alles)</button><button data-action="sortie-half">Uitval (helft)</button></div>`;
    html += '<h3>Rekruteren</h3><div class="recruit">';
    for (const id of UNIT_IDS) {
      const d = UNITS[id];
      const c = canRecruit(s, st, id);
      html += `<button data-action="recruit:${id}" ${c.ok ? '' : 'disabled'} title="${esc(`${d.name}: ${d.role}. Aanval ${d.attack}, verdediging ${d.defense}, pantser ${d.armor}.${c.ok ? '' : ' — ' + c.reason}`)}">
        <span class="ut">${d.short}</span> ${d.name} ×${COMPANY_SIZE[id]}<small>${costText(d.cost, COMPANY_SIZE[id])}</small></button>`;
    }
    html += '</div>';
    if (st.queue.length) {
      html += '<h3>Wachtrij</h3>';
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
    let html = `<h2 style="--c: rgb(${f.color.join(',')})">${name} <small>niveau ${b.level}</small></h2><p>${esc(f.name)}</p><p class="muted">${esc(def.description)}</p>`;
    if (b.buildLeft > 0) html += `<p>${b.upgrading ? 'Opwaarderen' : 'In aanbouw'} <progress max="${b.buildTotal}" value="${b.buildTotal - b.buildLeft}"></progress></p>`;
    if (b.penalty > 0) html += `<p class="warn">Net ingenomen: halve productie (${Math.ceil(b.penalty / TICK_RATE)}s)</p>`;
    const out = buildingOutput(s, b, [...s.buildings.values()].filter((x) => x.type === 'mill'), [...s.buildings.values()].filter((x) => x.type === 'market' && x.owner === b.owner && isActive(x)).length);
    const prod = RES_KEYS.filter((k) => out[k] > 0.001).map((k) => `${rate(out[k])} ${RES_NAMES[k].toLowerCase()}/s`);
    if (prod.length) html += `<div class="kv"><span>Productie</span><b>${prod.join(', ')}</b></div>`;
    if (b.type === 'castle') html += `<div class="kv"><span>Muren</span><b>${Math.ceil(b.wallHp)} / ${CASTLE.wallHp[b.level]}</b></div>`;
    if (b.type === 'castle' && b.garrisonId >= 0) {
      const g = s.armies.get(b.garrisonId);
      if (g) html += `<h3>Garnizoen</h3>${this.compTable(g.comp)}`;
    }
    if (!own) return html;
    const st = settlementFor(s, b.owner, b.x, b.y);
    if (st) html += `<div class="kv"><span>Hoort bij</span><b>${esc(st.name)}</b></div>`;
    const uc = canUpgrade(s, b);
    html += `<div class="row">${b.level < 3 ? `<button data-action="upgrade" ${uc.ok ? '' : 'disabled'} title="${esc(uc.reason)}">Opwaarderen → ${b.level + 1} <small>${costText(upgradeCost(b))}</small></button>` : ''}
      <button data-action="demolish" title="Afbreken (25% van de kosten terug)">Afbreken</button></div>`;
    if (b.type === 'smithy') {
      for (const kind of ['weapon', 'armor'] as const) {
        const cur = kind === 'weapon' ? f.weaponLvl : f.armorLvl;
        const c = canResearch(s, f.id, kind);
        html += `<div class="row"><button data-action="research:${kind}" ${c.ok ? '' : 'disabled'} title="${esc(c.reason)}">${kind === 'weapon' ? `Wapens ${cur} → ${cur + 1} (+${COMBAT.weaponLevelBonus * 100}% aanval)` : `Harnassen ${cur} → ${cur + 1} (+${COMBAT.armorLevelBonus} pantser)`} <small>${cur < 3 ? costText(smithyResearchCost(cur + 1)) : ''}</small></button></div>`;
      }
    }
    if (b.type === 'market') {
      html += '<h3>Verkopen</h3><div class="row">';
      for (const k of Object.keys(MARKET_PRICES) as ResKey[]) {
        html += `<button data-action="sell:${k}" ${canSell(s, f.id, k) ? '' : 'disabled'}>${MARKET_LOT} ${RES_NAMES[k].toLowerCase()} → ${Math.round(MARKET_LOT * (MARKET_PRICES[k] ?? 0))} goud</button>`;
      }
      html += '</div>';
    }
    if (b.type === 'castle' && b.buildLeft === 0) html += '<p class="hint">Zet een leger in garnizoen: selecteer het naast de burcht en klik op Garnizoen.</p>';
    return html;
  }

  private overviewPanel(): string {
    const { s } = this.g;
    const f = s.factions[s.playerId];
    if (!f) return '';
    const exp = f.expansions
      .map((e) => `<div class="queue">Uitbreiding: nog ${Math.round(e.points)} punten <button data-action="cancel-expansion:${e.id}" title="Stoppen: deel van het budget terug">✕</button></div>`)
      .join('');
    const sts = s.settlements.filter((st) => st.owner === f.id);
    return `<h2 style="--c: rgb(${f.color.join(',')})">${esc(f.name)}</h2>
      <div class="kv"><span>Wapens / harnassen</span><b>${f.weaponLvl} / ${f.armorLvl}</b></div>
      <div class="kv"><span>Onrust</span><b>${pct(f.unrest)}</b></div>
      ${exp}
      <h3>Nederzettingen</h3>
      ${sts.map((st) => `<div class="link" data-goto="${st.x},${st.y}" data-select-settlement="${st.id}">${esc(st.name)} <small>${SETTLEMENT_TIERS[st.tier].name}, ${Math.floor(st.pop)} inw.</small></div>`).join('')}
      <p class="hint">Klik op een nederzetting, gebouw of leger. Sleep om te schuiven, scroll om te zoomen. Shift+slepen selecteert legers.</p>`;
  }

  // -------------------------------------------------------------------------

  private renderToolbar(): void {
    const { s, ui } = this.g;
    const f = s.factions[s.playerId];
    if (!f) return;
    let html = '';
    for (const grp of BUILD_GROUPS) {
      html += `<div class="group"><span class="gname">${grp.name}</span>`;
      for (const it of grp.items) {
        if (it === 'road') {
          html += `<button data-action="road" class="${ui.mode.kind === 'road' ? 'on' : ''}" title="Weg: klik begin- en eindpunt in eigen gebied. Sneller bewegen en verder bevoorraden. Per tegel ${costText(ROAD_COST)}">Weg<small>${costText(ROAD_COST)}/tegel</small></button>`;
          continue;
        }
        if (it === 'bridge') {
          html += `<button data-action="bridge" class="${ui.mode.kind === 'bridge' ? 'on' : ''}" title="Brug over een rivier, grenzend aan eigen gebied">Brug<small>${costText(BRIDGE_COST)}</small></button>`;
          continue;
        }
        const d = BUILDINGS[it];
        const on = ui.mode.kind === 'build' && ui.mode.type === it;
        const afford = RES_KEYS.every((k) => (d.cost[k] ?? 0) <= f.res[k]);
        html += `<button data-action="build:${it}" class="${on ? 'on' : ''} ${afford ? '' : 'poor'}" title="${esc(`${d.name}: ${d.description} Bouwtijd ${d.buildTime}s.`)}">${d.name}<small>${costText(d.cost)}</small></button>`;
      }
      html += '</div>';
    }
    html += `<div class="group"><span class="gname">Uitbreiden (neutraal land)</span>`;
    EXPANSION.packages.forEach((p, k) => {
      const c = canStartExpansion(s, s.playerId, k);
      const on = ui.mode.kind === 'expand' && ui.mode.pkg === k;
      html += `<button data-action="expand:${k}" class="${on ? 'on' : ''} ${c.ok ? '' : 'poor'}" title="${esc(`${p.name}: ±${p.points} vlaktetegels, ${p.colonists} kolonisten. Klik daarna op de kaart in de gewenste richting. ${c.reason}`)}">${p.name}<small>${costText(p.cost)} +${p.colonists} kol.</small></button>`;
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
      .filter((e) => e.faction === pid || /verslagen|neemt|gevallen/.test(e.text))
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
          `<div class="rank ${f.alive ? '' : 'dead'} ${f.id === s.playerId ? 'me' : ''}"><i style="background: rgb(${f.color.join(',')})"></i>${esc(f.name)}<b>${((f.landTiles / s.totalLand) * 100).toFixed(1)}%</b></div>`,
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
    if (t === T.Mountain && fl & F.Pass) name = 'Bergpas';
    if (t === T.River && fl & F.Ford) name = 'Doorwaadbare plaats';
    if (fl & F.Bridge) name = 'Brug';
    if (t === T.Water && fl & F.Lake) name = 'Meer';
    const parts = [`<b>${name}</b>${fl & F.Road ? ' · weg' : ''}`];
    const stats = terrainStats(m, i);
    if (stats) parts.push(`<span class="muted">${stats}</span>`);
    if (m.resource[i]) parts.push(RESOURCE_NAMES[m.resource[i]]);
    const o = m.owner[i];
    if (o) {
      parts.push(`${esc(s.factions[o].name)} · controle ${Math.round(m.control[i])}%`);
      if (o === s.playerId) {
        const sc = s.supplyCost[i];
        parts.push(sc <= SUPPLY.range ? 'Bevoorraad' : '<span class="warn">Buiten bevoorrading</span>');
        if (s.supportDist[i] > 0 && s.supportDist[i] < 65535) parts.push(`${s.supportDist[i]} tegels buiten invloed`);
      }
    } else parts.push('Neutraal');
    const b = m.building[i] ? s.buildings.get(m.building[i] - 1) : undefined;
    if (b) parts.push(`${b.type === 'castle' ? castleName(b) : BUILDINGS[b.type].name} (niv. ${b.level})`);
    if (s.contested[i]) parts.push('<span class="warn">Betwist</span>');
    this.tooltip.innerHTML = parts.join('<br>');
    this.tooltip.style.display = 'block';
    this.tooltip.style.left = `${sx + 16}px`;
    this.tooltip.style.top = `${sy + 16}px`;
  }

  hideTooltip(): void {
    this.tooltip.style.display = 'none';
  }

  forceRefresh(): void {
    this.lastPanel = '';
    this.lastToolbar = '';
    this.lastLogLen = -1;
    this.update();
  }
}
