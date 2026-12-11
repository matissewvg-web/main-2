/**
 * Heerban: opgeroepen boeren. Snel en gratis, maar zwak, wankel van moraal en
 * ze werken je land niet meer zolang ze onder de wapens zijn. Een echt leger
 * vraagt kazernes en beroepssoldaten.
 */
import { tr } from '../i18n';
import { LEVY, TICK_RATE, U, UNIT_COUNT } from '../config/balance';
import { createArmy, removeArmy, sendReinforcement } from './armies';
import { Army, GameState, Settlement, emptyComp, getArmy, log } from './state';

export function levyAvailable(s: GameState, st: Settlement): number {
  if (!st.owner) return 0;
  const cap = Math.min(st.pop * LEVY.raiseFraction, LEVY.maxPerTier[st.tier] ?? 0) - st.levied;
  return Math.max(0, Math.floor(Math.min(cap, st.pop - LEVY.minPopLeft)));
}

export function canRaiseLevy(s: GameState, st: Settlement): { ok: boolean; reason: string; n: number } {
  if (st.levyCooldown > s.tick) return { ok: false, reason: tr(`Boeren rusten nog ${Math.ceil((st.levyCooldown - s.tick) / TICK_RATE)} s`, `Peasants are resting for ${Math.ceil((st.levyCooldown - s.tick) / TICK_RATE)} s`), n: 0 };
  if (st.capturedTicks > 0) return { ok: false, reason: tr('Pas veroverd: geen trouwe boeren', 'Recently conquered: no loyal peasants'), n: 0 };
  const n = levyAvailable(s, st);
  if (n < 5) return { ok: false, reason: tr('Te weinig boeren', 'Too few peasants'), n };
  return { ok: true, reason: '', n };
}

/** Roep de heerban van een nederzetting op. Geeft het nieuwe leger terug. */
export function raiseLevy(s: GameState, st: Settlement): Army | null {
  const c = canRaiseLevy(s, st);
  if (!c.ok) return null;
  const comp = emptyComp();
  comp[U.levy] = c.n;
  const a = createArmy(s, st.owner, st.x, st.y, comp);
  a.morale = LEVY.startMorale;
  a.name = tr(`Heerban van ${st.name}`, `Levy of ${st.name}`);
  a.stance = 'hold';
  st.pop -= c.n;
  st.levied += c.n;
  const f = s.factions[st.owner];
  const rally = getArmy(s, f.rallyArmy);
  if (rally && rally.owner === st.owner && rally.garrisonOf < 0 && rally.id !== a.id) sendReinforcement(s, a, rally);
  return a;
}

/** Alle beschikbare heerban van een factie oproepen. */
export function raiseAllLevies(s: GameState, fid: number): number {
  let n = 0;
  for (const st of s.settlements) if (st.owner === fid && raiseLevy(s, st)) n++;
  if (n && fid === s.playerId) log(s, fid, tr(`De heerban van ${n} nederzetting(en) is opgeroepen.`, `The levy of ${n} settlement(s) has been raised.`));
  return n;
}

export function levyCount(a: Army): number {
  return a.comp[U.levy];
}

/** Bestaat het leger (bijna) alleen uit heerban? */
export function isLevyArmy(a: Army): boolean {
  let tot = 0;
  for (let u = 0; u < UNIT_COUNT; u++) tot += a.comp[u];
  return tot > 0 && a.comp[U.levy] / tot > 0.5;
}

/**
 * Stuur de heerban uit een leger naar huis: de boeren keren terug naar hun
 * nederzettingen (naar verhouding van wie er opgeroepen werd).
 */
export function canDisband(s: GameState, a: Army): { ok: boolean; reason: string } {
  if (a.comp[U.levy] < 0.5) return { ok: false, reason: tr('Geen heerban in dit leger', 'No levy in this army') };
  if (a.inCombat) return { ok: false, reason: tr('In gevecht', 'In combat') };
  if (s.map.owner[s.map.idx(a.x, a.y)] !== a.owner) return { ok: false, reason: tr('Alleen op eigen land', 'Only on your own land') };
  return { ok: true, reason: '' };
}

export function disbandLevies(s: GameState, a: Army): number {
  if (!canDisband(s, a).ok) return 0;
  const n = a.comp[U.levy];
  a.comp[U.levy] = 0;
  returnPeasants(s, a.owner, n);
  let rest = 0;
  for (let u = 0; u < UNIT_COUNT; u++) rest += a.comp[u];
  if (rest < 0.5) removeArmy(s, a);
  return n;
}

function returnPeasants(s: GameState, fid: number, n: number): void {
  const sts = s.settlements.filter((st) => st.owner === fid && st.levied > 0);
  const total = sts.reduce((t, st) => t + st.levied, 0);
  if (total <= 0) return;
  for (const st of sts) {
    const back = Math.min(st.levied, (n * st.levied) / total);
    st.levied -= back;
    st.pop += back;
    st.levyCooldown = s.tick + LEVY.cooldownSec * TICK_RATE;
  }
}

/**
 * Eén keer per seconde: gesneuvelde of gedeserteerde heerban komt niet meer
 * terug. Is er minder heerban onder de wapens dan opgeroepen, dan krimpt
 * `levied` naar verhouding (de doden).
 */
export function reconcileLevies(s: GameState): void {
  const alive = new Float64Array(s.factions.length);
  for (const a of s.armies.values()) if (a.owner) alive[a.owner] += a.comp[U.levy];
  const levied = new Float64Array(s.factions.length);
  for (const st of s.settlements) if (st.owner) levied[st.owner] += st.levied;
  for (const st of s.settlements) {
    if (!st.owner || st.levied <= 0) continue;
    const L = levied[st.owner];
    if (alive[st.owner] < L - 0.5) st.levied *= alive[st.owner] / L;
    if (st.levied < 0.5) st.levied = 0;
  }
}
