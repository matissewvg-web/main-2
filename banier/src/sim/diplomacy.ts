/**
 * Diplomatie: oorlog, vrede (met schatting), bondgenootschappen, geschenken,
 * eisen en de mening die facties over elkaar hebben. Iedereen begint in vrede;
 * oorlog moet verklaard worden. Neutrale gehuchten mogen altijd aangevallen worden.
 */
import { tr } from '../i18n';
import { AI, DIPLOMACY, TICK_RATE, U, VASSAL } from '../config/balance';
import { GameState, REL, allied, atWar, log, newId, relation, setRelation, setOwner, Faction, DiploOffer, isWarMode, vassalOf } from './state';

const idx = (s: GameState, a: number, b: number) => a * s.diplo.n + b;

export function opinion(s: GameState, a: number, b: number): number {
  return s.diplo.opinion[idx(s, a, b)];
}

export function addOpinion(s: GameState, a: number, b: number, d: number): void {
  if (!a || !b || a === b) return;
  const i = idx(s, a, b);
  s.diplo.opinion[i] = Math.max(-100, Math.min(100, s.diplo.opinion[i] + d));
}

/** Oorlogsscore van `a` tegenover `b` (positief = a wint). */
export function warScore(s: GameState, a: number, b: number): number {
  return s.diplo.score[idx(s, a, b)] - s.diplo.score[idx(s, b, a)];
}

export function addWarScore(s: GameState, winner: number, loser: number, amt: number): void {
  if (!winner || !loser || amt <= 0 || !atWar(s, winner, loser)) return;
  s.diplo.score[idx(s, winner, loser)] += amt;
}

export function warSeconds(s: GameState, a: number, b: number): number {
  return (s.tick - s.diplo.warStart[idx(s, a, b)]) / TICK_RATE;
}

export function truceLeft(s: GameState, a: number, b: number): number {
  return Math.max(0, (s.diplo.truceUntil[idx(s, a, b)] - s.tick) / TICK_RATE);
}

export function borders(s: GameState, a: number, b: number): boolean {
  return s.diplo.border[idx(s, a, b)] > 0;
}

export function power(s: GameState, a: number): number {
  return s.diplo.power[a] ?? 0;
}

export function warsOf(s: GameState, a: number): number[] {
  const out: number[] = [];
  for (const f of s.factions) if (f.alive && f.id && atWar(s, a, f.id)) out.push(f.id);
  return out;
}

export function alliesOf(s: GameState, a: number): number[] {
  const out: number[] = [];
  for (const f of s.factions) if (f.alive && f.id && f.id !== a && allied(s, a, f.id)) out.push(f.id);
  return out;
}

const fname = (s: GameState, id: number) => s.factions[id]?.name ?? '?';

/** Logboek voor beide partijen (en voor de speler als die toekijkt). */
function announce(s: GameState, a: number, b: number, text: string): void {
  log(s, a, text);
  if (b !== a) log(s, b, text);
  if (s.playerId && s.playerId !== a && s.playerId !== b) log(s, s.playerId, text);
}

// ---------------------------------------------------------------------------
// Oorlog
// ---------------------------------------------------------------------------

export function canDeclareWar(s: GameState, a: number, b: number): { ok: boolean; reason: string } {
  if (!a || !b || a === b) return { ok: false, reason: tr('Ongeldig', 'Invalid') };
  if (!s.factions[b]?.alive) return { ok: false, reason: tr('Deze factie bestaat niet meer', 'This faction no longer exists') };
  if (atWar(s, a, b)) return { ok: false, reason: tr('Al in oorlog', 'Already at war') };
  if (vassalOf(s, a, b)) return { ok: true, reason: '' }; // onafhankelijkheidsoorlog
  if (vassalOf(s, b, a)) return { ok: false, reason: tr('Dit is je vazal: inlijven of vrijlaten', 'This is your vassal: annex or release it') };
  const lord = s.factions[a].overlord;
  if (lord) return { ok: false, reason: tr(`Je bent vazal van ${fname(s, lord)}: je kunt alleen je onafhankelijkheid verklaren`, `You are a vassal of ${fname(s, lord)}: you can only declare independence`) };
  if (allied(s, a, b)) return { ok: false, reason: tr('Eerst het bondgenootschap opzeggen', 'Break the alliance first') };
  const t = truceLeft(s, a, b);
  if (t > 0) return { ok: false, reason: tr(`Wapenstilstand nog ${Math.ceil(t)} s`, `Truce for another ${Math.ceil(t)} s`) };
  return { ok: true, reason: '' };
}

function startWar(s: GameState, a: number, b: number): void {
  setRelation(s, a, b, REL.War);
  const n = s.diplo.n;
  s.diplo.warStart[a * n + b] = s.tick;
  s.diplo.warStart[b * n + a] = s.tick;
  s.diplo.score[a * n + b] = 0;
  s.diplo.score[b * n + a] = 0;
  // Lopende aanbiedingen tussen beide vervallen.
  s.diplo.offers = s.diplo.offers.filter((o) => !((o.from === a && o.to === b) || (o.from === b && o.to === a)));
}

export function declareWar(s: GameState, a: number, b: number): boolean {
  if (!canDeclareWar(s, a, b).ok) return false;
  if (vassalOf(s, a, b)) {
    s.factions[a].overlord = 0;
    startWar(s, a, b);
    announce(s, a, b, tr(`⚔ ${fname(s, a)} verklaart zich onafhankelijk van ${fname(s, b)}!`, `⚔ ${fname(s, a)} declares independence from ${fname(s, b)}!`));
    return true;
  }
  startWar(s, a, b);
  addOpinion(s, b, a, DIPLOMACY.declareOpinion);
  for (const f of s.factions) if (f.alive && f.id && f.id !== a && f.id !== b) addOpinion(s, f.id, a, DIPLOMACY.aggressorOpinion);
  announce(s, a, b, tr(`⚔ ${fname(s, a)} verklaart ${fname(s, b)} de oorlog!`, `⚔ ${fname(s, a)} declares war on ${fname(s, b)}!`));
  // Bondgenoten van de verdediger komen te hulp, die van de aanvaller doen mee.
  for (const c of alliesOf(s, b)) {
    if (c === a || allied(s, c, a) || atWar(s, c, a)) continue;
    if (s.factions[c].ai && opinion(s, c, b) > -10) {
      startWar(s, c, a);
      announce(s, c, a, tr(`${fname(s, c)} komt bondgenoot ${fname(s, b)} te hulp tegen ${fname(s, a)}.`, `${fname(s, c)} comes to the aid of its ally ${fname(s, b)} against ${fname(s, a)}.`));
    } else if (c === s.playerId) {
      log(s, c, tr(`Je bondgenoot ${fname(s, b)} wordt aangevallen door ${fname(s, a)} en vraagt je hulp (Diplomatie, P).`, `Your ally ${fname(s, b)} is attacked by ${fname(s, a)} and asks for your help (Diplomacy, P).`));
    }
  }
  for (const c of alliesOf(s, a)) {
    if (c === b || allied(s, c, b) || atWar(s, c, b)) continue;
    if (s.factions[c].ai && opinion(s, c, a) >= DIPLOMACY.allianceMinOpinion * 0.5) {
      startWar(s, c, b);
      announce(s, c, b, tr(`${fname(s, c)} sluit zich aan bij de oorlog van ${fname(s, a)} tegen ${fname(s, b)}.`, `${fname(s, c)} joins the war of ${fname(s, a)} against ${fname(s, b)}.`));
    }
  }
  return true;
}

/** Vrede sluiten. `gold` > 0: a betaalt b; < 0: b betaalt a. */
export function makePeace(s: GameState, a: number, b: number, gold = 0): boolean {
  if (!atWar(s, a, b)) return false;
  const payer = gold >= 0 ? a : b;
  const payee = gold >= 0 ? b : a;
  const amt = Math.min(Math.abs(gold), Math.max(0, s.factions[payer].res.gold));
  s.factions[payer].res.gold -= amt;
  s.factions[payee].res.gold += amt;
  setRelation(s, a, b, REL.Peace);
  const n = s.diplo.n;
  const until = s.tick + DIPLOMACY.truceSec * TICK_RATE;
  s.diplo.truceUntil[a * n + b] = until;
  s.diplo.truceUntil[b * n + a] = until;
  // Legers die op weg waren naar de ander, stoppen hun aanval.
  for (const ar of s.armies.values()) {
    if (ar.owner !== a && ar.owner !== b) continue;
    const other = ar.owner === a ? b : a;
    const st = ar.targetSettlement >= 0 ? s.settlements[ar.targetSettlement] : null;
    if (st && st.owner === other) ar.targetSettlement = -1;
    const t = ar.followId >= 0 ? s.armies.get(ar.followId) : undefined;
    if (t && t.owner === other) ar.followId = -1;
  }
  for (const f of [s.factions[a], s.factions[b]]) if (f.ai && f.ai.targetSettlement >= 0 && s.settlements[f.ai.targetSettlement]?.owner === (f.id === a ? b : a)) f.ai.targetSettlement = -1;
  const tail = amt >= 1 ? tr(` ${fname(s, payer)} betaalt ${Math.round(amt)} goud.`, ` ${fname(s, payer)} pays ${Math.round(amt)} gold.`) : '';
  announce(s, a, b, tr(`🕊 Vrede tussen ${fname(s, a)} en ${fname(s, b)}.${tail}`, `🕊 Peace between ${fname(s, a)} and ${fname(s, b)}.${tail}`));
  return true;
}

export function canAlly(s: GameState, a: number, b: number): { ok: boolean; reason: string } {
  if (!a || !b || a === b || !s.factions[b]?.alive) return { ok: false, reason: tr('Ongeldig', 'Invalid') };
  if (s.factions[a].overlord || s.factions[b].overlord) return { ok: false, reason: tr('Vazallen sluiten geen bondgenootschappen', 'Vassals do not form alliances') };
  if (allied(s, a, b)) return { ok: false, reason: tr('Al bondgenoten', 'Already allies') };
  if (atWar(s, a, b)) return { ok: false, reason: tr('Eerst vrede sluiten', 'Make peace first') };
  // Geen bondgenootschap met iemand die in oorlog is met een bondgenoot.
  for (const c of alliesOf(s, a)) if (atWar(s, c, b)) return { ok: false, reason: tr(`${fname(s, b)} is in oorlog met je bondgenoot ${fname(s, c)}`, `${fname(s, b)} is at war with your ally ${fname(s, c)}`) };
  return { ok: true, reason: '' };
}

export function formAlliance(s: GameState, a: number, b: number): boolean {
  if (!canAlly(s, a, b).ok) return false;
  setRelation(s, a, b, REL.Alliance);
  addOpinion(s, a, b, 10);
  addOpinion(s, b, a, 10);
  announce(s, a, b, tr(`🤝 ${fname(s, a)} en ${fname(s, b)} sluiten een bondgenootschap.`, `🤝 ${fname(s, a)} and ${fname(s, b)} form an alliance.`));
  return true;
}

export function breakAlliance(s: GameState, a: number, b: number): boolean {
  if (!allied(s, a, b) || a === b || vassalOf(s, a, b) || vassalOf(s, b, a)) return false;
  setRelation(s, a, b, REL.Peace);
  addOpinion(s, b, a, -30);
  const n = s.diplo.n;
  const until = s.tick + Math.round(DIPLOMACY.truceSec * 0.5 * TICK_RATE);
  s.diplo.truceUntil[a * n + b] = until;
  s.diplo.truceUntil[b * n + a] = until;
  announce(s, a, b, tr(`${fname(s, a)} zegt het bondgenootschap met ${fname(s, b)} op.`, `${fname(s, a)} breaks its alliance with ${fname(s, b)}.`));
  return true;
}

// ---------------------------------------------------------------------------
// Aanbiedingen
// ---------------------------------------------------------------------------

/** Schatting die `a` volgens de stand verdient van `b` (positief = b moet betalen). */
export function fairTribute(s: GameState, a: number, b: number): number {
  return Math.round(warScore(s, a, b) * DIPLOMACY.tributePerScore);
}

/**
 * Wil AI-factie `b` vrede met `a`? `gold` > 0: a betaalt b; < 0: b betaalt a.
 */
export function aiAcceptsPeace(s: GameState, b: number, a: number, gold: number): boolean {
  const fb = s.factions[b];
  if (!atWar(s, a, b)) return false;
  if (gold < 0 && fb.res.gold < -gold) return false;
  const d = warScore(s, b, a);
  const dur = warSeconds(s, a, b);
  const want = d * DIPLOMACY.tributePerScore; // wat b vindt dat hij verdient
  const pa = power(s, a);
  const pb = power(s, b);
  const aggr = fb.ai?.aggression ?? 1;
  let resist = 60 * aggr;
  if (dur > DIPLOMACY.aiStalemateSec) resist = 0;
  if (d <= -DIPLOMACY.aiPeaceScore) resist = 0;
  if (pb < pa * 0.55) resist = -80; // veel zwakker: graag vrede
  if (dur < 45) resist += 150; // net begonnen
  // Andere oorlogen maken vrede aantrekkelijker.
  resist -= (warsOf(s, b).length - 1) * 40;
  return gold >= want * 0.75 + resist;
}

export function aiAcceptsAlliance(s: GameState, b: number, a: number): boolean {
  if (!canAlly(s, a, b).ok) return false;
  if (alliesOf(s, b).length >= 2) return false;
  const op = opinion(s, b, a);
  const common = warsOf(s, a).some((e) => atWar(s, b, e));
  return op >= DIPLOMACY.allianceMinOpinion || (common && op >= -5);
}

export function aiAcceptsDemand(s: GameState, b: number, a: number, gold: number): boolean {
  const fb = s.factions[b];
  if (fb.res.gold < gold) return false;
  return power(s, a) > power(s, b) * 1.8 && warsOf(s, b).length > 0 ? true : power(s, a) > power(s, b) * 2.5;
}

function findOffer(s: GameState, from: number, to: number, kind: DiploOffer['kind']): DiploOffer | undefined {
  return s.diplo.offers.find((o) => o.from === from && o.to === to && o.kind === kind);
}

/**
 * Doe een voorstel. Een AI-ontvanger beslist meteen; de speler krijgt het in
 * het diplomatiepaneel. Geeft 'accepted', 'declined' of 'pending'.
 */
export function propose(s: GameState, from: number, to: number, kind: DiploOffer['kind'], gold = 0): 'accepted' | 'declined' | 'pending' | 'invalid' {
  if (!from || !to || from === to || !s.factions[to]?.alive) return 'invalid';
  if (kind === 'peace' && (!atWar(s, from, to) || isWarMode(s))) return 'invalid';
  if (kind === 'vassal' && !canDemandVassal(s, from, to).ok) return 'invalid';
  if (kind === 'alliance' && !canAlly(s, from, to).ok) return 'invalid';
  if (kind === 'demand' && (atWar(s, from, to) || gold <= 0)) return 'invalid';
  if (gold > 0 && kind === 'peace' && s.factions[from].res.gold < gold) return 'invalid';
  const ft = s.factions[to];
  if (ft.ai) {
    let ok = false;
    if (kind === 'peace') ok = aiAcceptsPeace(s, to, from, gold);
    else if (kind === 'alliance') ok = aiAcceptsAlliance(s, to, from);
    else if (kind === 'vassal') ok = aiAcceptsVassal(s, to, from);
    else ok = aiAcceptsDemand(s, to, from, gold);
    if (ok) applyOffer(s, { id: 0, from, to, kind, gold, expires: 0 });
    else {
      s.diplo.nextAsk[idx(s, from, to)] = s.tick + 90 * TICK_RATE;
      const what = kind === 'peace' ? tr('vrede', 'peace') : kind === 'alliance' ? tr('een bondgenootschap', 'an alliance') : kind === 'vassal' ? tr('je vazal te worden', 'to become your vassal') : tr(`${gold} goud schatting`, `${gold} gold tribute`);
      log(s, from, tr(`${ft.name} weigert ${what}.`, `${ft.name} refuses ${what}.`));
      if (kind === 'demand') addOpinion(s, to, from, -10);
    }
    return ok ? 'accepted' : 'declined';
  }
  if (findOffer(s, from, to, kind)) return 'pending';
  s.diplo.offers.push({ id: newId(s), from, to, kind, gold, expires: s.tick + DIPLOMACY.offerSec * TICK_RATE });
  const ff = s.factions[from];
  const txt =
    kind === 'peace'
      ? gold > 0
        ? tr(`${ff.name} biedt vrede aan en betaalt ${gold} goud.`, `${ff.name} offers peace and pays ${gold} gold.`)
        : gold < 0
          ? tr(`${ff.name} biedt vrede aan in ruil voor ${-gold} goud.`, `${ff.name} offers peace in exchange for ${-gold} gold.`)
          : tr(`${ff.name} biedt vrede aan.`, `${ff.name} offers peace.`)
      : kind === 'alliance'
        ? tr(`${ff.name} stelt een bondgenootschap voor.`, `${ff.name} proposes an alliance.`)
        : kind === 'vassal'
          ? tr(`${ff.name} eist dat je zijn vazal wordt.`, `${ff.name} demands that you become its vassal.`)
          : tr(`${ff.name} eist ${gold} goud schatting — of oorlog.`, `${ff.name} demands ${gold} gold tribute — or war.`);
  log(s, to, tr(`✉ ${txt} (Diplomatie, P)`, `✉ ${txt} (Diplomacy, P)`));
  return 'pending';
}

function applyOffer(s: GameState, o: DiploOffer): void {
  if (o.kind === 'peace') makePeace(s, o.from, o.to, o.gold);
  else if (o.kind === 'alliance') formAlliance(s, o.from, o.to);
  else if (o.kind === 'vassal') makeVassal(s, o.to, o.from);
  else {
    const amt = Math.min(o.gold, s.factions[o.to].res.gold);
    s.factions[o.to].res.gold -= amt;
    s.factions[o.from].res.gold += amt;
    addOpinion(s, o.to, o.from, -15);
    announce(s, o.from, o.to, tr(`${fname(s, o.to)} betaalt ${Math.round(amt)} goud schatting aan ${fname(s, o.from)}.`, `${fname(s, o.to)} pays ${Math.round(amt)} gold tribute to ${fname(s, o.from)}.`));
  }
}

export function answerOffer(s: GameState, id: number, accept: boolean): boolean {
  const k = s.diplo.offers.findIndex((o) => o.id === id);
  if (k < 0) return false;
  const o = s.diplo.offers[k];
  s.diplo.offers.splice(k, 1);
  if (accept) {
    if (o.kind === 'peace' && !atWar(s, o.from, o.to)) return false;
    if (o.kind === 'alliance' && !canAlly(s, o.from, o.to).ok) return false;
    if (o.kind === 'vassal' && !canDemandVassal(s, o.from, o.to).ok) return false;
    applyOffer(s, o);
  } else rejected(s, o);
  return true;
}

function rejected(s: GameState, o: DiploOffer): void {
  s.diplo.nextAsk[idx(s, o.from, o.to)] = s.tick + 90 * TICK_RATE;
  log(s, o.from, tr(`${fname(s, o.to)} wijst het voorstel af.`, `${fname(s, o.to)} rejects the proposal.`));
  if (o.kind === 'demand' || o.kind === 'vassal') {
    addOpinion(s, o.from, o.to, -15);
    // Geweigerde eis: de AI maakt zijn dreiging waar.
    if (s.factions[o.from].ai && canDeclareWar(s, o.from, o.to).ok) declareWar(s, o.from, o.to);
  }
}

// ---------------------------------------------------------------------------
// Tick
// ---------------------------------------------------------------------------

/** Grenzen en kracht herberekenen (duur: niet elke seconde). */
export function recomputeRelations(s: GameState): void {
  const m = s.map;
  const n = s.diplo.n;
  const B = s.diplo.border;
  B.fill(0);
  for (let y = 0; y < m.h; y += 1) {
    const row = y * m.w;
    for (let x = 0; x < m.w; x += 1) {
      const i = row + x;
      const o = m.owner[i];
      if (!o) continue;
      if (x + 1 < m.w) {
        const p = m.owner[i + 1];
        if (p && p !== o && B[o * n + p] < 65000) {
          B[o * n + p]++;
          B[p * n + o]++;
        }
      }
      if (y + 1 < m.h) {
        const p = m.owner[i + m.w];
        if (p && p !== o && B[o * n + p] < 65000) {
          B[o * n + p]++;
          B[p * n + o]++;
        }
      }
    }
  }
  const P = s.diplo.power;
  P.fill(0);
  for (const a of s.armies.values()) {
    if (!a.owner) continue;
    let sz = 0;
    for (let u = 0; u < a.comp.length; u++) sz += a.comp[u] * (u === U.levy ? 0.5 : 1);
    P[a.owner] += sz;
  }
  for (const f of s.factions) if (f.id) P[f.id] += f.landTiles * 0.04 + (s.style === 'territoriaal' || s.style === 'strijd' ? (f.troops ?? 0) * 0.5 : f.res.gold * 0.02);
}

/** Eén keer per seconde. */
export function tickDiplomacy(s: GameState): void {
  const n = s.diplo.n;
  if (s.tick % (5 * TICK_RATE) === 0 || s.diplo.power[1] === 0) recomputeRelations(s);
  // Mening drijft naar een basiswaarde.
  for (let a = 1; a < n; a++)
    for (let b = 1; b < n; b++) {
      if (a === b) continue;
      const r = relation(s, a, b);
      let base = 0;
      if (s.diplo.border[a * n + b] > 0) base += DIPLOMACY.borderOpinion;
      if (r === REL.Alliance) base += DIPLOMACY.allyOpinion;
      if (r === REL.War) base += DIPLOMACY.warOpinion;
      // Gemeenschappelijke vijand verbroedert.
      for (let c = 1; c < n; c++) if (c !== a && c !== b && atWar(s, a, c) && atWar(s, b, c)) base += 10;
      const i = a * n + b;
      const o = s.diplo.opinion[i];
      const d = DIPLOMACY.opinionDriftPerSec;
      s.diplo.opinion[i] = o < base ? Math.min(base, o + d) : Math.max(base, o - d);
    }
  // Grensschending: legers in vredesland ergeren de eigenaar.
  const m = s.map;
  for (const ar of s.armies.values()) {
    if (!ar.owner || ar.garrisonOf >= 0) continue;
    const o = m.owner[m.idx(ar.x, ar.y)];
    if (o && o !== ar.owner && !atWar(s, ar.owner, o) && !allied(s, ar.owner, o)) addOpinion(s, o, ar.owner, -0.4);
  }
  // Verlopen aanbiedingen.
  for (const o of [...s.diplo.offers]) {
    if (s.tick < o.expires) continue;
    s.diplo.offers.splice(s.diplo.offers.indexOf(o), 1);
    rejected(s, o);
  }
}

// ---------------------------------------------------------------------------
// AI
// ---------------------------------------------------------------------------

/** Mag de AI `a` opnieuw iets vragen aan `b`? (geen lopend voorstel, geen recente weigering) */
function mayAsk(s: GameState, a: number, b: number): boolean {
  if (s.tick < s.diplo.nextAsk[idx(s, a, b)]) return false;
  return !s.diplo.offers.some((o) => o.from === a && o.to === b);
}

export function aiDiplomacy(s: GameState, f: Faction): void {
  const ai = f.ai!;
  ai.nextDiplo = s.tick + Math.round(AI.diploEverySec * TICK_RATE * (0.7 + s.rng.next() * 0.6));
  if (!f.alive) return;
  const me = f.id;
  const wars = warsOf(s, me);
  const myPow = power(s, me);
  // Vazallen volgen hun leenheer (zie tickVassals).
  if (f.overlord) return;
  aiVassalPolicy(s, f, wars, myPow);
  if (isWarMode(s)) return;

  // 1. Vrede zoeken of opleggen.
  for (const e of wars) {
    const d = warScore(s, me, e);
    const dur = warSeconds(s, me, e);
    if (dur < 60) continue;
    const losing = d <= -DIPLOMACY.aiPeaceScore || myPow < power(s, e) * 0.5;
    const stalemate = dur > DIPLOMACY.aiStalemateSec;
    const winning = d >= DIPLOMACY.aiPeaceScore * 1.6 && dur > 240;
    if (!(losing || stalemate || winning)) continue;
    if (!mayAsk(s, me, e)) continue;
    if (!s.rng.chance(0.5)) continue;
    // Positief goud = ik betaal. Wie verliest, biedt schatting aan.
    let gold = -Math.round(d * DIPLOMACY.tributePerScore * 0.8);
    if (gold > 0) gold = Math.min(gold, Math.floor(f.res.gold * 0.8));
    propose(s, me, e, 'peace', gold);
  }

  if (s.tick < AI.peaceSeconds * TICK_RATE) return;

  // 2. Bondgenoten zoeken: tegen een gemeenschappelijke vijand of bij goede mening.
  if (alliesOf(s, me).length < 2 && s.rng.chance(0.35)) {
    let best = 0;
    let bestScore = -Infinity;
    for (const c of s.factions) {
      if (!c.alive || !c.id || c.id === me || !canAlly(s, me, c.id).ok) continue;
      if (!mayAsk(s, me, c.id)) continue;
      const common = wars.some((e) => atWar(s, c.id, e));
      const op = opinion(s, me, c.id);
      const sc = op + (common ? 40 : 0);
      if (sc > bestScore && (common || op >= DIPLOMACY.allianceMinOpinion)) {
        bestScore = sc;
        best = c.id;
      }
    }
    if (best) propose(s, me, best, 'alliance');
  }

  // 3. Oorlog verklaren aan een zwakkere buur als we nergens in oorlog zijn.
  // Ingesloten (geen vrij land meer): groeien kan alleen nog door oorlog.
  const boxed = (ai.stuck ?? 0) >= 6;
  if (wars.length === 0 && s.rng.chance(0.18 * ai.aggression * (boxed ? 2.5 : 1))) {
    let best = 0;
    let bestScore = -Infinity;
    for (const c of s.factions) {
      if (!c.alive || !c.id || c.id === me || !borders(s, me, c.id)) continue;
      if (!canDeclareWar(s, me, c.id).ok) continue;
      const ratio = myPow / Math.max(1, power(s, c.id));
      // Bondgenoten van het doelwit tellen mee.
      let theirAllies = 0;
      for (const x of alliesOf(s, c.id)) theirAllies += power(s, x);
      const ratioAll = myPow / Math.max(1, power(s, c.id) + theirAllies * 0.6);
      if (ratioAll < (boxed ? 0.95 : 1.15) / ai.aggression) continue;
      const sc = ratio * 10 - opinion(s, me, c.id) * 0.3 + s.diplo.border[me * s.diplo.n + c.id] * 0.02;
      if (sc > bestScore) {
        bestScore = sc;
        best = c.id;
      }
    }
    if (best) declareWar(s, me, best);
  }
}

// ---------------------------------------------------------------------------
// Vazallen
// ---------------------------------------------------------------------------

export function vassalsOf(s: GameState, o: number): number[] {
  return s.factions.filter((f) => f.alive && f.overlord === o).map((f) => f.id);
}

export function canDemandVassal(s: GameState, a: number, b: number): { ok: boolean; reason: string } {
  if (!a || !b || a === b || !s.factions[b]?.alive) return { ok: false, reason: tr('Ongeldig', 'Invalid') };
  if (s.factions[a].overlord) return { ok: false, reason: tr('Je bent zelf vazal', 'You are a vassal yourself') };
  if (s.factions[b].overlord) return { ok: false, reason: tr('Al vazal van iemand', 'Already someone\'s vassal') };
  if (vassalsOf(s, b).length) return { ok: false, reason: tr('Heeft zelf vazallen', 'Has vassals of its own') };
  if (!atWar(s, a, b) && truceLeft(s, a, b) > 0) return { ok: false, reason: tr('Wapenstilstand', 'Truce') };
  return { ok: true, reason: '' };
}

/** Kans dat een AI vazal wil worden: zwakker, of verliezend in oorlog. */
export function aiAcceptsVassal(s: GameState, b: number, a: number): boolean {
  if (!canDemandVassal(s, a, b).ok) return false;
  const ratio = power(s, a) / Math.max(1, power(s, b));
  if (atWar(s, a, b)) return ratio >= VASSAL.warRatio || warScore(s, b, a) <= -DIPLOMACY.aiPeaceScore;
  return ratio >= VASSAL.peaceRatio && opinion(s, b, a) > -30;
}

export function makeVassal(s: GameState, v: number, o: number): void {
  const fv = s.factions[v];
  const n = s.diplo.n;
  // Oude bondgenootschappen van de vazal vervallen.
  for (const c of alliesOf(s, v)) if (c !== o) setRelation(s, v, c, REL.Peace);
  setRelation(s, v, o, REL.Alliance);
  s.diplo.truceUntil[v * n + o] = s.diplo.truceUntil[o * n + v] = 0;
  fv.overlord = o;
  fv.vassalSince = s.tick;
  if (fv.ai) fv.ai.targetSettlement = -1;
  for (const ar of s.armies.values()) {
    if (ar.owner !== v && ar.owner !== o) continue;
    const other = ar.owner === v ? o : v;
    const st = ar.targetSettlement >= 0 ? s.settlements[ar.targetSettlement] : null;
    if (st && st.owner === other) ar.targetSettlement = -1;
  }
  s.diplo.offers = s.diplo.offers.filter((x) => !((x.from === v && x.to === o) || (x.from === o && x.to === v)));
  announce(s, v, o, tr(`👑 ${fname(s, v)} wordt vazal van ${fname(s, o)}.`, `👑 ${fname(s, v)} becomes a vassal of ${fname(s, o)}.`));
  syncVassalWars(s, v, o);
}

function syncVassalWars(s: GameState, v: number, o: number): void {
  const n = s.diplo.n;
  for (const f of s.factions) {
    const e = f.id;
    if (!e || !f.alive || e === v || e === o) continue;
    if (atWar(s, o, e) && !atWar(s, v, e)) {
      if (allied(s, v, e)) setRelation(s, v, e, REL.Peace);
      startWar(s, v, e);
    } else if (atWar(s, v, e) && !atWar(s, o, e)) {
      setRelation(s, v, e, REL.Peace);
      const until = s.tick + 30 * TICK_RATE;
      s.diplo.truceUntil[v * n + e] = s.diplo.truceUntil[e * n + v] = until;
    }
  }
}

export function annexCost(s: GameState, v: number): number {
  return Math.round(s.factions[v].landTiles * VASSAL.annexGoldPerTile);
}

export function canAnnex(s: GameState, o: number, v: number): { ok: boolean; reason: string } {
  if (!vassalOf(s, v, o)) return { ok: false, reason: tr('Geen vazal van jou', 'Not your vassal') };
  const left = VASSAL.annexAfterSec - (s.tick - (s.factions[v].vassalSince ?? 0)) / TICK_RATE;
  if (left > 0) return { ok: false, reason: tr(`Nog ${Math.ceil(left)} s vazal voor je kunt inlijven`, `${Math.ceil(left)} s more as a vassal before you can annex`) };
  const c = annexCost(s, v);
  if (s.factions[o].res.gold < c) return { ok: false, reason: tr(`Kost ${c} goud`, `Costs ${c} gold`) };
  return { ok: true, reason: '' };
}

/** Lijf een vazal in: al zijn land, steden, gebouwen en legers gaan naar de leenheer. */
export function annex(s: GameState, o: number, v: number): boolean {
  if (!canAnnex(s, o, v).ok) return false;
  s.factions[o].res.gold -= annexCost(s, v);
  const m = s.map;
  for (let i = 0; i < m.size; i++) if (m.owner[i] === v) setOwner(s, i, o, m.control[i]);
  for (const st of s.settlements) if (st.owner === v) st.owner = o;
  for (const b of s.buildings.values()) if (b.owner === v) b.owner = o;
  for (const a of s.armies.values()) if (a.owner === v) {
    a.owner = o;
    a.targetSettlement = -1;
  }
  for (const fl of s.fleets?.values() ?? []) if (fl.owner === v) fl.owner = o;
  for (const [id, c] of s.convoys) if (c.owner === v) s.convoys.delete(id);
  s.routes = s.routes.filter((r) => r.owner !== v);
  s.fronts = s.fronts.filter((f) => f.owner !== v);
  const fv = s.factions[v];
  for (const k of Object.keys(fv.res) as (keyof typeof fv.res)[]) {
    s.factions[o].res[k] += fv.res[k];
    fv.res[k] = 0;
  }
  fv.expansions = [];
  fv.alive = false;
  fv.overlord = 0;
  s.influenceDirty = true;
  announce(s, o, v, tr(`👑 ${fname(s, o)} lijft ${fname(s, v)} in.`, `👑 ${fname(s, o)} annexes ${fname(s, v)}.`));
  return true;
}

/** Vazal vrijlaten. */
export function releaseVassal(s: GameState, o: number, v: number): boolean {
  if (!vassalOf(s, v, o)) return false;
  s.factions[v].overlord = 0;
  setRelation(s, v, o, REL.Peace);
  addOpinion(s, v, o, 30);
  announce(s, o, v, tr(`${fname(s, o)} laat ${fname(s, v)} vrij.`, `${fname(s, o)} releases ${fname(s, v)}.`));
  return true;
}

/** Eén keer per seconde: schatting, oorlogen volgen, losbreken. */
export function tickVassals(s: GameState): void {
  for (const f of s.factions) {
    const o = f.overlord;
    if (!o || !f.alive) continue;
    const lord = s.factions[o];
    if (!lord?.alive) {
      f.overlord = 0;
      continue;
    }
    if (f.rates.gold > 0) {
      const amt = Math.min(f.res.gold, f.rates.gold * VASSAL.tributeShare);
      f.res.gold -= amt;
      lord.res.gold += amt;
    }
    syncVassalWars(s, f.id, o);
    if (f.ai && s.tick % (10 * TICK_RATE) === 0 && power(s, f.id) > power(s, o) * VASSAL.breakFreeRatio && s.rng.chance(0.3)) declareWar(s, f.id, o);
  }
}

/** AI: vazallen eisen van zwakke vijanden en buren, eigen vazallen inlijven. */
function aiVassalPolicy(s: GameState, f: Faction, wars: number[], myPow: number): void {
  const me = f.id;
  for (const v of vassalsOf(s, me)) if (canAnnex(s, me, v).ok && f.res.gold > annexCost(s, v) + 300 && s.rng.chance(0.4)) annex(s, me, v);
  if (vassalsOf(s, me).length >= 3) return;
  for (const e of wars) {
    if (!mayAsk(s, me, e) || !canDemandVassal(s, me, e).ok) continue;
    const ratio = myPow / Math.max(1, power(s, e));
    if ((ratio >= VASSAL.warRatio || warScore(s, me, e) >= DIPLOMACY.aiPeaceScore) && s.rng.chance(0.5)) {
      propose(s, me, e, 'vassal');
      return;
    }
  }
  if (isWarMode(s) || wars.length || !s.rng.chance(0.08)) return;
  for (const c of s.factions) {
    if (!c.alive || !c.id || c.id === me || !borders(s, me, c.id) || !mayAsk(s, me, c.id)) continue;
    if (!canDemandVassal(s, me, c.id).ok || !canDeclareWar(s, me, c.id).ok) continue;
    if (myPow / Math.max(1, power(s, c.id)) >= VASSAL.peaceRatio) {
      propose(s, me, c.id, 'vassal');
      return;
    }
  }
}
