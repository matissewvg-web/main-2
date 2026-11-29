// Ordercatalogus. Een order is altijd een van deze vaste vormen; de (latere) AI-vertaler
// mag alleen deze JSON produceren. validate() is de enige rechter over wat mag.

import { bbpTotaal, type Tx } from "../core/ledger.js";
import { LAWS, type Country, type CountryId, type LawKind, type SpendKind, type TaxKind, type WorldState } from "../core/types.js";
import { leen } from "../economy/budget.js";
import { nieuweRente, rating } from "../economy/credit.js";
import { stemming, type Stemming } from "../politics/parlement.js";
import { applyExtra, EXTRA_TYPES, validateExtra, type ExtraOrder } from "./extra.js";
import { LAW_LABEL, lawIndex, SPEND_LIMIT_DEFENSIE, SPEND_LIMIT_OTHER, TAX_LIMITS } from "../policy.js";

export type Order =
  | ExtraOrder
  | { type: "belasting"; soort: TaxKind; tarief: number }
  | { type: "uitgave"; post: SpendKind; pctBbp: number }
  | { type: "obligaties"; bedrag: number }
  | { type: "bijdrukken"; bedrag: number }
  | { type: "wet"; wet: LawKind; niveau: string };

export interface Check {
  ok: boolean;
  redenen: string[]; // waarom het niet kan
  kostPK: number; // politiek kapitaal
  vertraging: number; // beurten tot het effect
  omschrijving: string;
  alternatief?: string; // wat wél kan
  stemming?: Stemming; // hoe het parlement stemt (democratieën)
  /** Het mag, maar met een prijs: wat de speler moet weten voor hij bevestigt. */
  waarschuwingen: string[];
}

const govFactor = (c: Country) => (c.regering === "democratie" ? 1 : c.regering === "hybride" ? 0.8 : 0.6);
const pct = (x: number) => `${(x * 100).toFixed(1).replace(".", ",")}%`;
const mld = (x: number) => `${Math.abs(x) >= 100 ? x.toFixed(0) : x.toFixed(1).replace(".", ",")} mld`;

/** PK die al vastligt in eerder bevestigde orders van deze beurt. */
export function validate(state: WorldState, id: CountryId, o: Order, reedsUitgegevenPK = 0): Check {
  const c = state.landen[id];
  if (!c) return { ok: false, redenen: [`Onbekend land ${id}`], kostPK: 0, vertraging: 0, omschrijving: "?", waarschuwingen: [] };
  const r: string[] = [];
  const w: string[] = [];
  let kost = 0;
  let vertraging = 0;
  let omschrijving = "";
  let alternatief: string | undefined;
  const y = bbpTotaal(c);

  if (EXTRA_TYPES.has(o.type)) {
    const e = validateExtra(state, id, o as ExtraOrder);
    r.push(...e.redenen);
    w.push(...e.waarschuwingen);
    kost = e.kostPK;
    vertraging = e.vertraging;
    omschrijving = e.omschrijving;
    alternatief = e.alternatief;
  } else switch (o.type) {
    case "belasting": {
      const max = TAX_LIMITS[o.soort];
      // Vrij te kiezen tussen 0% en 95%; boven de gangbare grens vlucht de belastingbasis en kost het groei.
      if (!(o.tarief >= 0 && o.tarief <= 0.95)) r.push("Een tarief ligt tussen 0% en 95%.");
      else if (o.tarief > max) w.push(`Boven ${pct(max)} is dit extreem: ontwijking, kapitaalvlucht en zware groeischade.`);
      const d = o.tarief - c.belasting[o.soort];
      if (Math.abs(d) < 1e-9) r.push("Dat is al het huidige tarief.");
      kost = Math.abs(d) * 100 * 1.5 * govFactor(c);
      omschrijving = `${o.soort}: ${pct(c.belasting[o.soort])} → ${pct(o.tarief)}`;
      break;
    }
    case "uitgave": {
      const max = o.post === "defensie" ? SPEND_LIMIT_DEFENSIE : SPEND_LIMIT_OTHER;
      if (!(o.pctBbp >= 0 && o.pctBbp <= 0.6)) r.push("Een uitgavenpost ligt tussen 0% en 60% van het bbp.");
      else if (o.pctBbp > max) w.push(`Boven ${pct(max)} van het bbp is dit uitzonderlijk: het tekort en de schuld lopen snel op.`);
      const d = o.pctBbp - c.uitgave[o.post];
      if (Math.abs(d) < 1e-9) r.push("Dat is al het huidige niveau.");
      // Bezuinigen kost meer politiek kapitaal dan uitgeven.
      kost = Math.abs(d) * 100 * (d < 0 ? 1.5 : 0.8) * govFactor(c);
      omschrijving = `${o.post}: ${pct(c.uitgave[o.post])} → ${pct(o.pctBbp)} van het bbp (${mld((d * y) / 12)} per maand)`;
      break;
    }
    case "obligaties": {
      if (!(o.bedrag > 0)) r.push("Bedrag moet groter dan 0 zijn.");
      if (rating(c) === "D") r.push("Rating D: niemand koopt nog obligaties van dit land.");
      if (o.bedrag > y * 0.1) {
        w.push(`Meer dan 10% van het bbp (${mld(y * 0.1)}) in één keer: de markt eist een hogere rente en je kredietscore zakt.`);
        alternatief = `obligaties ${Math.floor(y * 0.1)}`;
      }
      omschrijving = `${mld(o.bedrag)} lenen tegen ${nieuweRente(c).toFixed(1).replace(".", ",")}% (rating ${rating(c)})`;
      break;
    }
    case "bijdrukken": {
      if (c.munt === "euro") {
        r.push("Dit land gebruikt de euro: de ECB beslist over geld bijdrukken, niet de regering.");
        alternatief = "obligaties uitgeven of bezuinigen";
      }
      if (!(o.bedrag > 0)) r.push("Bedrag moet groter dan 0 zijn.");
      if (o.bedrag > y) r.push(`Meer dan het hele bbp (${mld(y)}) in één keer bijdrukken kan de centrale bank technisch niet.`);
      else if (o.bedrag > y * 0.2) w.push(`Meer dan 20% van het bbp (${mld(y * 0.2)}) bijdrukken: grote kans op hyperinflatie en een vlucht uit de munt.`);
      vertraging = 2;
      omschrijving = `${mld(o.bedrag)} bijdrukken (${((o.bedrag / y) * 100).toFixed(1).replace(".", ",")}% van het bbp)`;
      break;
    }
    case "wet": {
      const levels = LAWS[o.wet] as readonly string[] | undefined;
      if (!levels) {
        r.push(`Onbekende wet: ${o.wet}`);
        break;
      }
      if (!levels.includes(o.niveau)) {
        r.push(`Onbekend niveau. Kies uit: ${levels.join(", ")}.`);
        break;
      }
      const stappen = Math.abs(lawIndex(o.wet, o.niveau) - lawIndex(o.wet, c.wetten[o.wet]));
      if (stappen === 0) r.push("Die wet geldt al.");
      if (state.wachtrij.some((q) => q.soort === "wet" && q.land === id && q.wet === o.wet)) r.push(`Er loopt al een wijziging van de ${LAW_LABEL[o.wet]}.`);
      const perStap = o.wet === "pers" || o.wet === "dienstplicht" ? 12 : 8;
      kost = stappen * perStap * govFactor(c);
      if (o.wet === "pers" && c.regering === "democratie" && lawIndex("pers", o.niveau) > lawIndex("pers", c.wetten.pers)) {
        kost += 10;
      }
      vertraging = o.wet === "economie" ? 3 : 1;
      omschrijving = `${LAW_LABEL[o.wet]}: ${c.wetten[o.wet]} → ${o.niveau}`.replace(/_/g, " ");
      break;
    }
  }

  // Parlement: belastingen, uitgaven en wetten hebben een meerderheid nodig.
  let stem: Stemming | undefined;
  if ((o.type === "belasting" || o.type === "uitgave" || o.type === "wet") && r.length === 0) {
    const na = structuredClone(c);
    if (o.type === "belasting") na.belasting[o.soort] = o.tarief;
    if (o.type === "uitgave") na.uitgave[o.post] = o.pctBbp;
    if (o.type === "wet") (na.wetten as Record<string, string>)[o.wet] = o.niveau;
    stem = stemming(c, na) ?? undefined;
    if (stem && stem.tekort > 0) kost += stem.extraPK;
  }
  for (const m of state.modifiers) if (m.land === id && m.kostfactorPK) kost *= m.kostfactorPK;
  kost = Math.round(kost * 10) / 10;
  // Politiek kapitaal is geen slot op de deur: je mag erin het rood. Dat heeft wel gevolgen.
  const beschikbaar = c.metrics.politiekKapitaal - reedsUitgegevenPK;
  if (kost > beschikbaar + 1e-9) {
    const na = beschikbaar - kost;
    w.push(`Kost ${kost.toFixed(1).replace(".", ",")} politiek kapitaal, je hebt er ${beschikbaar.toFixed(1).replace(".", ",")}: je gaat naar ${na.toFixed(1).replace(".", ",")}. Zolang je politiek kapitaal negatief is, dalen legitimiteit en stabiliteit elke maand en morren de coalitiepartners.`);
  }
  if (stem && stem.tekort > 0) w.push(`Geen eigen meerderheid: ${stem.voor} van 150 zetels voor. ${stem.tekort} zetels steun kopen zit in de kost (${stem.extraPK.toFixed(1).replace(".", ",")} politiek kapitaal).`);
  return { ok: r.length === 0, redenen: r, kostPK: kost, vertraging, omschrijving, waarschuwingen: w, ...(alternatief ? { alternatief } : {}), ...(stem ? { stemming: stem } : {}) };
}

/** Voert een (opnieuw gevalideerde) order uit binnen een beurt. */
export function applyOrder(tx: Tx, id: CountryId, o: Order): Check {
  const chk = validate(tx.state, id, o);
  if (!chk.ok) {
    tx.event(id, `Bevel geweigerd (${chk.omschrijving}): ${chk.redenen.join(" ")}`);
    return chk;
  }
  const oorzaak = `Bevel: ${chk.omschrijving}`;
  if (chk.kostPK > 0) tx.add(id, "politiekKapitaal", -chk.kostPK, oorzaak, "bevel");
  const c = tx.land(id);
  const y = bbpTotaal(c);
  if (EXTRA_TYPES.has(o.type)) {
    applyExtra(tx, id, o as ExtraOrder, oorzaak);
    return chk;
  }
  switch (o.type) {
    case "belasting":
      tx.set(id, `belasting.${o.soort}`, o.tarief, oorzaak, "bevel");
      break;
    case "uitgave":
      // Onderwijs betaalt zich pas na vijf jaar terug in productiviteit.
      if (o.post === "onderwijs") {
        const d = (o.pctBbp - c.uitgave.onderwijs) * 100 * 0.25;
        for (const s of ["landbouw", "industrie", "diensten", "grondstoffen"] as const) {
          tx.state.wachtrij.push({ soort: "stat", beurt: tx.state.beurt + 60, land: id, key: `trend.${s}`, delta: d, oorzaak: `${oorzaak} (vijf jaar later)` });
        }
      }
      tx.set(id, `uitgave.${o.post}`, o.pctBbp, oorzaak, "bevel");
      break;
    case "obligaties":
      leen(tx, id, o.bedrag, nieuweRente(c), oorzaak);
      // Een te grote uitgifte in één keer kost vertrouwen van de markt.
      if (o.bedrag > y * 0.1) tx.add(id, "kredietscore", -((o.bedrag - y * 0.1) / y) * 100 * 0.6, "Te grote obligatie-uitgifte in één keer", "bevel");
      break;
    case "bijdrukken": {
      tx.add(id, "kas", o.bedrag, oorzaak, "bevel");
      const punten = (o.bedrag / y) * 100 * 3;
      tx.state.wachtrij.push({ soort: "stat", beurt: tx.state.beurt + 2, land: id, key: "inflatie", delta: punten / 2, oorzaak: `Bijgedrukt geld bereikt de winkels (${chk.omschrijving})` });
      tx.state.wachtrij.push({ soort: "stat", beurt: tx.state.beurt + 3, land: id, key: "inflatie", delta: punten / 2, oorzaak: `Bijgedrukt geld bereikt de winkels (${chk.omschrijving})` });
      break;
    }
    case "wet":
      tx.state.wachtrij.push({ soort: "wet", beurt: tx.state.beurt + chk.vertraging, land: id, wet: o.wet, niveau: o.niveau, oorzaak });
      tx.event(id, `${chk.omschrijving}: gaat in over ${chk.vertraging} ${chk.vertraging === 1 ? "maand" : "maanden"}.`);
      break;
  }
  return chk;
}
