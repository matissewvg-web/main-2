// De krant van deze maand, geschreven uit de gebeurtenissen en het grootboek. Elk getal komt
// rechtstreeks uit de staat, dus er valt niets te verzinnen. Drie kranten met een eigen kleur:
// je eigen nationale krant (propaganda als de persvrijheid weg is), een buitenlandse krant,
// en de krant van je grootste rivaal.

import { bbpTotaal } from "../core/ledger.js";
import type { CountryId, GameEvent, LedgerEntry, WorldState } from "../core/types.js";
import { rating } from "../economy/credit.js";

export interface Krant {
  naam: string;
  kleur: "nationaal" | "buitenland" | "rivaal";
  koppen: string[];
}

const nl = (x: number, d = 1) => x.toLocaleString("nl-NL", { minimumFractionDigits: d, maximumFractionDigits: d });

function rivaal(state: WorldState, id: CountryId): CountryId | null {
  const c = state.landen[id]!;
  let best: CountryId | null = null;
  let max = -1;
  for (const [x, r] of Object.entries(c.relaties)) {
    const score = r.angst - r.vertrouwen * 0.5;
    if (score > max && state.landen[x]) { max = score; best = x; }
  }
  return best;
}

export function kranten(vorige: WorldState, nu: WorldState, id: CountryId, events: GameEvent[], ledger: LedgerEntry[]): Krant[] {
  const v = vorige.landen[id]!;
  const c = nu.landen[id]!;
  const groei = ((bbpTotaal(c) / bbpTotaal(v)) ** 12 - 1) * 100;
  const feiten: { tekst: string; goed: boolean }[] = [];
  feiten.push({ tekst: `Economie groeit in jaartempo ${nl(groei)}%`, goed: groei >= 1 });
  if (Math.abs(c.metrics.inflatie - v.metrics.inflatie) >= 0.3) {
    feiten.push({ tekst: `Inflatie ${c.metrics.inflatie > v.metrics.inflatie ? "stijgt" : "daalt"} naar ${nl(c.metrics.inflatie)}%`, goed: c.metrics.inflatie <= v.metrics.inflatie });
  }
  if (rating(c) !== rating(v)) feiten.push({ tekst: `Kredietbeoordelaars: rating van ${rating(v)} naar ${rating(c)}`, goed: c.metrics.kredietscore > v.metrics.kredietscore });
  for (const e of events.filter((e) => e.land === id)) {
    const t = e.tekst;
    if (/staking|vlucht|onrust|verzet|Opstand|protesten|verloren|capituleert|Wanbetaling/i.test(t)) feiten.push({ tekst: t, goed: false });
    else if (/gewonnen|Opgeleverd|bevrijd|Vrede|Doorbraak/i.test(t)) feiten.push({ tekst: t, goed: true });
  }
  const verliezen = ledger.filter((e) => e.land === id && e.key === "leger.mankracht" && e.oorzaak.startsWith("Verliezen")).reduce((s, e) => s - e.delta, 0);
  if (verliezen > 0.5) feiten.push({ tekst: `${nl(verliezen * 1000, 0)} soldaten gesneuveld of gewond deze maand`, goed: false });

  const pers = c.wetten.pers;
  const nationaal = feiten
    .filter((f) => pers === "vrij" || f.goed || (pers === "beperkt" && feiten.indexOf(f) % 2 === 0))
    .map((f) => (pers === "staatsmedia" && f.goed ? `Triomf: ${f.tekst}` : f.tekst));
  if (pers === "staatsmedia" && nationaal.length === 0) nationaal.push("Rust en orde in het hele land");
  const buitenland = feiten.map((f) => (f.goed ? f.tekst : `Zorgen in ${c.naam}: ${f.tekst.charAt(0).toLowerCase()}${f.tekst.slice(1)}`));
  const r = rivaal(nu, id);
  const kr: Krant[] = [
    { naam: `${c.naam} Dagblad`, kleur: "nationaal", koppen: nationaal.slice(0, 5) },
    { naam: "The World Observer", kleur: "buitenland", koppen: buitenland.slice(0, 5) },
  ];
  if (r) {
    const R = nu.landen[r]!;
    kr.push({ naam: `${R.naam}se Staatskrant`, kleur: "rivaal", koppen: feiten.filter((f) => !f.goed).map((f) => `${c.naam} wankelt: ${f.tekst.charAt(0).toLowerCase()}${f.tekst.slice(1)}`).slice(0, 3) });
  }
  return kr;
}
