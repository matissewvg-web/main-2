import type { Tx } from "../core/ledger.js";
import { FACTIONS, type Country, type CountryId, type FactionId } from "../core/types.js";
import { lawShift } from "../policy.js";
import { kabinetFacties } from "./kabinet.js";

export const FACTION_LABEL: Record<FactionId, string> = {
  leger: "Leger",
  bedrijfsleven: "Bedrijfsleven",
  werknemers: "Werknemers",
  boeren: "Boeren",
  religieuzen: "Religieuzen",
  nationalisten: "Nationalisten",
  minderheden: "Minderheden",
};

/** Beleidssignalen, gemeten ten opzichte van het startbeleid. */
type Signal =
  | "inkomen" | "vennootschap" | "btw" | "invoer"
  | "defensie" | "sociaal" | "ambtenaren" | "onderwijs" | "infrastructuur" | "subsidies"
  | "inflatie" | "economie" | "pers" | "dienstplicht" | "handel";

const SIGNAL_LABEL: Record<Signal, string> = {
  inkomen: "inkomstenbelasting",
  vennootschap: "vennootschapsbelasting",
  btw: "btw",
  invoer: "invoertarieven",
  defensie: "defensie-uitgaven",
  sociaal: "sociale uitgaven",
  ambtenaren: "ambtenarenapparaat",
  onderwijs: "onderwijsuitgaven",
  infrastructuur: "infrastructuuruitgaven",
  subsidies: "subsidies",
  inflatie: "inflatie",
  economie: "economiewet",
  pers: "perswet",
  dienstplicht: "dienstplicht",
  handel: "handelswet",
};

function signals(c: Country): Record<Signal, number> {
  const b = c.basis;
  return {
    inkomen: (c.belasting.inkomen - b.belasting.inkomen) * 100,
    vennootschap: (c.belasting.vennootschap - b.belasting.vennootschap) * 100,
    btw: (c.belasting.btw - b.belasting.btw) * 100,
    invoer: (c.belasting.invoer - b.belasting.invoer) * 100,
    defensie: (c.uitgave.defensie - b.uitgave.defensie) * 100,
    sociaal: (c.uitgave.sociaal - b.uitgave.sociaal) * 100,
    ambtenaren: (c.uitgave.ambtenaren - b.uitgave.ambtenaren) * 100,
    onderwijs: (c.uitgave.onderwijs - b.uitgave.onderwijs) * 100,
    infrastructuur: (c.uitgave.infrastructuur - b.uitgave.infrastructuur) * 100,
    subsidies: (c.uitgave.subsidies - b.uitgave.subsidies) * 100,
    inflatie: Math.max(-5, Math.min(60, c.metrics.inflatie - b.inflatie)),
    economie: lawShift(c, "economie"),
    pers: lawShift(c, "pers"),
    dienstplicht: lawShift(c, "dienstplicht"),
    handel: lawShift(c, "handel"),
  };
}

/** Hoeveel tevredenheidspunten een factie geeft per eenheid signaal (%-punt of wetstap). */
export const PREFERENCES: Record<FactionId, Partial<Record<Signal, number>>> = {
  leger: { defensie: 5, dienstplicht: 4, economie: 4, sociaal: -0.4, pers: 1 },
  bedrijfsleven: { vennootschap: -3, inkomen: -1, invoer: -0.6, subsidies: 2.5, handel: -5, inflatie: -0.4, economie: -3, infrastructuur: 1.5 },
  werknemers: { sociaal: 3, btw: -2.5, inkomen: -1.5, inflatie: -1, dienstplicht: -4, economie: -4, ambtenaren: 1, onderwijs: 1 },
  boeren: { subsidies: 3, invoer: 0.8, btw: -1, inflatie: -0.8, handel: 3, infrastructuur: 1 },
  religieuzen: { pers: 3, sociaal: 1, onderwijs: 0.5 },
  nationalisten: { defensie: 2.5, invoer: 0.8, handel: 4, pers: 3, dienstplicht: 3, economie: 2 },
  minderheden: { pers: -5, sociaal: 1.5, dienstplicht: -3, onderwijs: 1 },
};

export const SNELHEID_FACTIE = 0.15;

/** Wat een factie vindt van het huidige beleid: de tevredenheid waar ze naartoe beweegt, per oorzaak. */
export function factieDoel(c: Country, f: FactionId): { naam: string; waarde: number }[] {
  const s = signals(c);
  const out: { naam: string; waarde: number }[] = [];
  const wl = c.metrics.werkloosheid - c.basis.werkloosheid;
  if (f === "werknemers" && Math.abs(wl) > 0.05) out.push({ naam: wl > 0 ? "hogere werkloosheid" : "lagere werkloosheid", waarde: -wl * 1.5 });
  if (c.kabinet) {
    const nu = kabinetFacties(c)[f];
    const toen = c.basis.kabinetFacties?.[f] ?? 0;
    if (nu !== toen) out.push({ naam: nu > toen ? "meer ministers in het kabinet" : "minder ministers in het kabinet", waarde: (nu - toen) * 3 });
  }
  for (const [k, w] of Object.entries(PREFERENCES[f]) as [Signal, number][]) {
    const v = s[k] * w;
    if (Math.abs(v) > 1e-6) {
      const richting = k === "inflatie" ? (s[k] > 0 ? "hogere" : "lagere") : s[k] > 0 ? (lawSignal(k) ? "strengere" : "hogere") : lawSignal(k) ? "soepelere" : "lagere";
      out.push({ naam: `${richting} ${SIGNAL_LABEL[k]}`, waarde: v });
    }
  }
  return out;
}

function lawSignal(k: Signal): boolean {
  return k === "economie" || k === "pers" || k === "dienstplicht" || k === "handel";
}

export function factiefase(tx: Tx, id: CountryId): void {
  const c = tx.land(id);
  for (const f of FACTIONS) {
    const key = `factie.${f}` as const;
    const nu = c.facties[f].tevredenheid;
    const terug = (c.basis.tevredenheid[f] - nu) * SNELHEID_FACTIE;
    if (Math.abs(terug) > 1e-9) tx.add(id, key, terug, "Went aan de situatie (terug naar evenwicht)", "factie");
    for (const d of factieDoel(c, f)) tx.add(id, key, d.waarde * SNELHEID_FACTIE, `Reactie op ${d.naam}`, "factie");
  }
}

/** Gewogen tevredenheid over alle facties, naar invloed. */
export function gewogenTevredenheid(c: Country, basis = false): number {
  let som = 0;
  let w = 0;
  for (const f of FACTIONS) {
    const fx = c.facties[f];
    som += fx.invloed * (basis ? c.basis.tevredenheid[f] : fx.tevredenheid);
    w += fx.invloed;
  }
  return w > 0 ? som / w : 50;
}
