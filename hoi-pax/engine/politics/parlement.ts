// Parlement en coalitie (alleen democratieën). Partijen vertegenwoordigen facties; hun zetels
// volgen uit invloed × tevredenheid. Voor belastingen, uitgaven en wetten is een meerderheid nodig.
// Een partij stemt voor als haar factie er niet op achteruitgaat; coalitiepartners slikken een
// kleine pijn (tot -4), maar geen grote. Ontbrekende zetels koop je met politiek kapitaal.

import type { Country, FactionId, Partij } from "../core/types.js";
import { factieDoel } from "./factions.js";

export const ZETELS = 150;
export const MEERDERHEID = 76;
export const PK_PER_ZETEL = 0.4;
export const COALITIE_PIJNGRENS = -4;

export const PARTIJNAAM: Partial<Record<FactionId, string>> = {
  werknemers: "Sociaaldemocraten",
  bedrijfsleven: "Liberalen",
  religieuzen: "Christendemocraten",
  nationalisten: "Nationalisten",
  boeren: "Boerenpartij",
  minderheden: "Progressieven",
};

/** Zetelverdeling naar invloed × tevredenheid, met grootste-restmethode. */
export function zetelverdeling(c: Country): Record<string, number> {
  const facties = Object.keys(PARTIJNAAM) as FactionId[];
  const gewicht = facties.map((f) => c.facties[f].invloed * Math.max(5, c.facties[f].tevredenheid));
  const som = gewicht.reduce((a, b) => a + b, 0) || 1;
  const ruw = gewicht.map((g) => (ZETELS * g) / som);
  const uit = ruw.map(Math.floor);
  let rest = ZETELS - uit.reduce((a, b) => a + b, 0);
  for (const [, i] of ruw.map((x, i) => [x - Math.floor(x), i] as const).sort((a, b) => b[0] - a[0])) if (rest-- > 0) uit[i]! += 1;
  return Object.fromEntries(facties.map((f, i) => [f, uit[i]!]));
}

export function startParlement(c: Country): Partij[] {
  if (c.regering !== "democratie") return [];
  const z = zetelverdeling(c);
  const partijen: Partij[] = (Object.keys(PARTIJNAAM) as FactionId[]).map((f) => ({ naam: PARTIJNAAM[f]!, factie: f, zetels: z[f] ?? 0, inRegering: false }));
  // Coalitie: de kleinste meerderheid waar de grootste partij in zit.
  const grootste = partijen.reduce((a, b) => (b.zetels > a.zetels ? b : a));
  let beste: number | null = null;
  let besteZetels = Infinity;
  for (let m = 0; m < 1 << partijen.length; m++) {
    const leden = partijen.filter((_, i) => m & (1 << i));
    if (!leden.includes(grootste)) continue;
    const z = leden.reduce((a, p) => a + p.zetels, 0);
    if (z >= MEERDERHEID && (z < besteZetels || (z === besteZetels && leden.length < partijen.filter((_, i) => beste! & (1 << i)).length))) {
      beste = m;
      besteZetels = z;
    }
  }
  partijen.forEach((p, i) => (p.inRegering = beste !== null && (beste & (1 << i)) !== 0));
  return partijen;
}

export function coalitieZetels(c: Country): number {
  return c.parlement.filter((p) => p.inRegering).reduce((s, p) => s + p.zetels, 0);
}

export interface Stemming {
  voor: number;
  tegen: number;
  partijen: { naam: string; zetels: number; voor: boolean; reactie: number; inRegering: boolean }[];
  tekort: number; // zetels die ontbreken voor een meerderheid
  extraPK: number;
}

/** Hoe het parlement stemt over een beleidswijziging: vergelijk de factiereactie voor en na. */
export function stemming(voor: Country, na: Country): Stemming | null {
  if (voor.regering !== "democratie" || !voor.parlement.length) return null;
  const partijen = voor.parlement.map((p) => {
    const som = (c: Country) => factieDoel(c, p.factie).reduce((s, d) => s + d.waarde, 0);
    const reactie = som(na) - som(voor);
    const steunt = reactie >= -0.5 || (p.inRegering && reactie > COALITIE_PIJNGRENS);
    return { naam: p.naam, zetels: p.zetels, voor: steunt, reactie, inRegering: p.inRegering };
  });
  const voorZ = partijen.filter((p) => p.voor).reduce((s, p) => s + p.zetels, 0);
  const tekort = Math.max(0, MEERDERHEID - voorZ);
  return { voor: voorZ, tegen: ZETELS - voorZ, partijen, tekort, extraPK: tekort * PK_PER_ZETEL };
}
