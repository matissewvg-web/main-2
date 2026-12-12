/**
 * Pure gevechtslogica: geen spelstatus, alleen getallen erin en eruit.
 * Hierdoor is alles testbaar in Vitest.
 *
 * Model: elke tick doet elke eenheidsgroep schade aan de vijand, verdeeld naar
 * rato van hun aantallen (wie meer soldaten heeft, krijgt meer klappen). De
 * schade wordt vermenigvuldigd met de countermatrix en terrein, en gedeeld door
 * levenspunten x verdediging x pantser x terrein x versterking van het doelwit.
 * Dit geeft Lanchester-achtig gedrag: aantallen tellen, maar counters en
 * terrein kunnen een kleiner leger laten winnen.
 */
import { COMBAT, COUNTER, FORD, SUPPLY, T, TERRAIN, UNITS, UNIT_COUNT, UNIT_IDS } from '../config/balance';
import { Comp, compTotal, emptyComp } from './state';
import { effUnit } from './doctrine';

export interface Side {
  comp: Comp;
  morale: number;
  supply: number;
  weaponLvl: number;
  armorLvl: number;
  /** Terrein waarop deze kant staat. */
  terrain: number;
  /** Verdedigingsvermenigvuldiger door muren, burcht, toren of ingraven. */
  fortDef: number;
  behindWalls: boolean;
  onFord: boolean;
  /** Cultuur (-1 = geen) en uitrusting per eenheidstype. */
  culture?: number;
  variants?: number[];
}

export function makeSide(comp: Comp, opts: Partial<Omit<Side, 'comp'>> = {}): Side {
  return {
    comp: comp.slice(),
    morale: 1,
    supply: 1,
    weaponLvl: 0,
    armorLvl: 0,
    terrain: T.Plains,
    fortDef: 1,
    behindWalls: false,
    onFord: false,
    ...opts,
  };
}

export function moraleMult(morale: number): number {
  return COMBAT.moraleFloor + (1 - COMBAT.moraleFloor) * Math.max(0, Math.min(1, morale));
}

function supplyMult(supply: number): number {
  return supply < SUPPLY.lowThreshold ? SUPPLY.lowSupplyPowerMult : 1;
}

function terrainDefense(t: number): number {
  return TERRAIN[t]?.defense ?? 1;
}

/** Aanvalsvermenigvuldiger van een eenheidstype aan een kant. */
function effOf(side: Side, u: number) {
  return effUnit(u, side.culture ?? -1, side.variants?.[u] ?? 0);
}

function attackMod(a: number, att: Side, defTerrain: number, opening: boolean): number {
  const ua = UNITS[UNIT_IDS[a]];
  const ea = effOf(att, a);
  let mod = ea.attack * moraleMult(att.morale) * supplyMult(att.supply) * (1 + att.weaponLvl * COMBAT.weaponLevelBonus);
  if (att.onFord) mod *= FORD.attackerPenalty;
  if (ua.cls === 'cavalry') mod *= TERRAIN[defTerrain]?.cavalry ?? 1;
  if (ua.cls === 'infantry') mod *= TERRAIN[att.terrain]?.infantry ?? 1;
  if (att.terrain === T.Forest) mod *= ea.forest;
  if (att.terrain === T.Hills) mod *= ea.hills;
  if (ua.cls === 'ranged') {
    mod *= (TERRAIN[att.terrain]?.ranged ?? 1) * ea.range ** 0.5;
    if (opening) mod *= COMBAT.rangedOpeningBonus;
    if (att.behindWalls) mod *= COMBAT.rangedWallBonus;
  }
  return mod;
}

function mitigation(d: number, a: number, def: Side, att: Side): number {
  const ed = effOf(def, d);
  const ea = effOf(att, a);
  const armor = Math.max(0, ed.armor + def.armorLvl * COMBAT.armorLevelBonus - ea.pierce);
  const shield = UNITS[UNIT_IDS[a]].cls === 'ranged' ? 1 / ed.rangedTaken : 1;
  return shield * (1 + ed.defense * COMBAT.defenseWeight) * (1 + armor * COMBAT.armorWeight) * terrainDefense(def.terrain) * def.fortDef;
}

/**
 * Verliezen (aantal soldaten per type) die `att` in één tick toebrengt aan `def`.
 * `scale` laat toe om schade te verdelen als een leger met meerdere vijanden vecht.
 */
export function casualties(att: Side, def: Side, opening = false, scale = 1): Comp {
  const cas = emptyComp();
  const nd = compTotal(def.comp);
  if (nd <= 0) return cas;
  for (let a = 0; a < UNIT_COUNT; a++) {
    const na = att.comp[a];
    if (na <= 0) continue;
    let mod = attackMod(a, att, def.terrain, opening);
    const cls = UNITS[UNIT_IDS[a]].cls;
    const vs = effOf(att, a).vs;
    if (def.behindWalls && (cls === 'infantry' || cls === 'cavalry')) mod *= COMBAT.meleeVsWallsMult;
    for (let d = 0; d < UNIT_COUNT; d++) {
      const cnt = def.comp[d];
      if (cnt <= 0) continue;
      const share = cnt / nd;
      const dmg = na * mod * COUNTER[a][d] * vs[UNITS[UNIT_IDS[d]].cls] * share;
      cas[d] += (dmg * COMBAT.battleRate * scale) / (UNITS[UNIT_IDS[d]].hp * mitigation(d, a, def, att));
    }
  }
  for (let d = 0; d < UNIT_COUNT; d++) cas[d] = Math.min(cas[d], def.comp[d]);
  return cas;
}

/** Trekt verliezen af; geeft de verloren fractie van het totaal terug. */
export function applyLosses(comp: Comp, cas: Comp): number {
  const before = compTotal(comp);
  if (before <= 0) return 0;
  let lost = 0;
  for (let i = 0; i < comp.length; i++) {
    const l = Math.min(comp[i], cas[i]);
    comp[i] -= l;
    if (comp[i] < 1e-6) comp[i] = 0;
    lost += l;
  }
  return lost / before;
}

export function moraleAfterLoss(morale: number, lossFrac: number): number {
  return Math.max(0, morale - lossFrac * COMBAT.moraleLossMult - COMBAT.moraleDrainPerTick);
}

/**
 * Frontkracht van een kant tegenover een vijandelijke samenstelling. Gebruikt
 * voor frontdruk: aanval gewogen met counters, plus verdediging gewogen met
 * terrein en versterking.
 */
export function strength(side: Side, vs: Comp, enemyTerrain: number = T.Plains): number {
  const nv = compTotal(vs);
  let total = 0;
  for (let a = 0; a < UNIT_COUNT; a++) {
    const na = side.comp[a];
    if (na <= 0) continue;
    let counter = 1;
    if (nv > 0) {
      counter = 0;
      const ev = effOf(side, a).vs;
      for (let d = 0; d < UNIT_COUNT; d++) if (vs[d] > 0) counter += (vs[d] / nv) * COUNTER[a][d] * ev[UNITS[UNIT_IDS[d]].cls];
    }
    const ua = effOf(side, a);
    const atk = attackMod(a, side, enemyTerrain, false) * counter;
    const def =
      ua.defense *
      COMBAT.defenseStrengthWeight *
      terrainDefense(side.terrain) *
      side.fortDef *
      (1 + (ua.armor + side.armorLvl * COMBAT.armorLevelBonus) * COMBAT.armorWeight) *
      moraleMult(side.morale);
    total += na * (atk + def);
  }
  return total;
}

export interface RoundResult {
  casA: Comp;
  casB: Comp;
  lossA: number;
  lossB: number;
}

/** Eén gevechtstick tussen twee kanten (gelijktijdig). Wijzigt comp en moraal. */
export function resolveRound(a: Side, b: Side, opening = false, scaleA = 1, scaleB = 1): RoundResult {
  const casB = casualties(a, b, opening, scaleA);
  const casA = casualties(b, a, opening, scaleB);
  const lossA = applyLosses(a.comp, casA);
  const lossB = applyLosses(b.comp, casB);
  a.morale = moraleAfterLoss(a.morale, lossA);
  b.morale = moraleAfterLoss(b.morale, lossB);
  return { casA, casB, lossA, lossB };
}

export interface BattleResult {
  winner: 'a' | 'b' | 'draw';
  ticks: number;
  a: Side;
  b: Side;
}

/** Laat een gevecht uitvechten tot iemand vlucht of sneuvelt (voor tests en de AI). */
export function simulateBattle(a: Side, b: Side, maxTicks = 3000): BattleResult {
  const A = { ...a, comp: a.comp.slice() };
  const B = { ...b, comp: b.comp.slice() };
  let t = 0;
  for (; t < maxTicks; t++) {
    resolveRound(A, B, t < COMBAT.rangedOpeningTicks);
    const aOut = compTotal(A.comp) < 0.5 || A.morale < COMBAT.routMorale;
    const bOut = compTotal(B.comp) < 0.5 || B.morale < COMBAT.routMorale;
    if (aOut && bOut) return { winner: 'draw', ticks: t, a: A, b: B };
    if (aOut) return { winner: 'b', ticks: t, a: A, b: B };
    if (bOut) return { winner: 'a', ticks: t, a: A, b: B };
  }
  return { winner: 'draw', ticks: t, a: A, b: B };
}

/** Totale kosten van een samenstelling in "goudwaarde" (voor eerlijke vergelijkingen). */
export function compValue(comp: Comp): number {
  let v = 0;
  for (let i = 0; i < UNIT_COUNT; i++) {
    const c = UNITS[UNIT_IDS[i]].cost;
    v += comp[i] * ((c.food ?? 0) * 0.5 + (c.wood ?? 0) * 0.6 + (c.stone ?? 0) * 0.7 + (c.iron ?? 0) * 1.2 + (c.gold ?? 0));
  }
  return v;
}
