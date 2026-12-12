/**
 * Cultuur en uitrusting: berekent de effectieve cijfers van een eenheidstype
 * voor een huis. Wordt gebruikt door het automatische gevecht (combat.ts) én
 * door het slagveld (battle/), zodat beide dezelfde getallen gebruiken.
 */
import { CULTURES, CULTURE_UNIT, RETRAIN, UNITS, UNIT_COUNT, UNIT_IDS, UnitClass, UnitId, UnitMod, VARIANTS } from '../config/balance';
import { tr } from '../i18n';
import type { Faction, GameState } from './state';

export interface Eff {
  attack: number;
  defense: number;
  armor: number;
  pierce: number;
  speed: number;
  moraleLoss: number;
  charge: number;
  range: number;
  rangedTaken: number;
  fatigue: number;
  forest: number;
  hills: number;
  shoots: boolean;
  moraleDmg: number;
  vs: Record<UnitClass, number>;
}

function apply(e: Eff, m: UnitMod | undefined): void {
  if (!m) return;
  if (m.attack) e.attack *= m.attack;
  if (m.defense) e.defense += m.defense;
  if (m.armor) e.armor += m.armor;
  if (m.pierce) e.pierce += m.pierce;
  if (m.speed) e.speed *= m.speed;
  if (m.moraleLoss) e.moraleLoss *= m.moraleLoss;
  if (m.charge) e.charge *= m.charge;
  if (m.range) e.range *= m.range;
  if (m.rangedTaken) e.rangedTaken *= m.rangedTaken;
  if (m.fatigue) e.fatigue *= m.fatigue;
  if (m.forest) e.forest *= m.forest;
  if (m.hills) e.hills *= m.hills;
  if (m.shoots) e.shoots = true;
  if (m.moraleDmg) e.moraleDmg *= m.moraleDmg;
  if (m.vs) for (const k in m.vs) e.vs[k as UnitClass] *= m.vs[k as UnitClass] ?? 1;
}

const cache: (Eff | undefined)[] = [];

/** Effectieve cijfers. culture = -1 voor geen cultuur (neutralen, tests). */
export function effUnit(u: number, culture: number, variant: number): Eff {
  const key = (u * 16 + culture + 1) * 8 + variant;
  const hit = cache[key];
  if (hit) return hit;
  const id = UNIT_IDS[u];
  const d = UNITS[id];
  const e: Eff = {
    attack: d.attack,
    defense: d.defense,
    armor: d.armor,
    pierce: d.pierce,
    speed: d.speed,
    moraleLoss: d.moraleLoss ?? 1,
    charge: 1,
    range: 1,
    rangedTaken: 1,
    fatigue: id === 'levy' ? 1.4 : 1,
    forest: 1,
    hills: 1,
    shoots: d.cls === 'ranged',
    moraleDmg: 1,
    vs: { infantry: 1, ranged: 1, cavalry: 1, siege: 1 },
  };
  const c = CULTURES[culture];
  if (c) {
    apply(e, c.all);
    apply(e, c.cls[d.cls]);
    apply(e, CULTURE_UNIT[culture]?.[id]);
  }
  apply(e, VARIANTS[id]?.[variant]?.mod);
  cache[key] = e;
  return e;
}

export function factionEff(f: Faction | undefined, u: number): Eff {
  return effUnit(u, f ? f.culture : -1, f ? (f.variants[u] ?? 0) : 0);
}

export function cultureName(c: number): string {
  const d = CULTURES[c];
  return d ? tr(d.name, d.nameEn) : '';
}
export function cultureDesc(c: number): string {
  const d = CULTURES[c];
  return d ? tr(d.desc, d.descEn) : '';
}

export function variantName(u: number, v: number): string {
  const d = VARIANTS[UNIT_IDS[u]]?.[v];
  return d ? tr(d.name, d.nameEn) : '';
}

export function retrainCost(s: GameState, fid: number, u: number): { gold: number; iron: number } {
  let n = 0;
  for (const a of s.armies.values()) if (a.owner === fid) n += a.comp[u];
  return { gold: Math.round(RETRAIN.gold + n * RETRAIN.goldPerSoldier), iron: RETRAIN.iron };
}

export function canRetrain(s: GameState, fid: number, u: number, v: number): { ok: boolean; reason: string } {
  const f = s.factions[fid];
  const list = VARIANTS[UNIT_IDS[u] as UnitId];
  if (!f || !list || !list[v]) return { ok: false, reason: '' };
  if ((f.variants[u] ?? 0) === v) return { ok: false, reason: tr('Al gekozen', 'Already chosen') };
  const c = retrainCost(s, fid, u);
  if (f.res.gold < c.gold || f.res.iron < c.iron) return { ok: false, reason: tr('Te weinig goud of ijzer', 'Not enough gold or iron') };
  return { ok: true, reason: '' };
}

export function retrain(s: GameState, fid: number, u: number, v: number): boolean {
  if (!canRetrain(s, fid, u, v).ok) return false;
  const f = s.factions[fid];
  const c = retrainCost(s, fid, u);
  f.res.gold -= c.gold;
  f.res.iron -= c.iron;
  f.variants[u] = v;
  return true;
}

export function defaultVariants(): number[] {
  return new Array(UNIT_COUNT).fill(0);
}
