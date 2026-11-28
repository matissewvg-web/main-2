// Bevelen buiten de begroting: industrie, leger, oorlog, diplomatie, besluiten, situaties, inlichtingen.

import { bbpTotaal, type Tx } from "../core/ledger.js";
import type { CountryId, RegionId, TreatyType, WorldState } from "../core/types.js";
import { dealwaarde, onthoud, heeftVerdrag, heffEmbargoOp, stelEmbargoIn, verklaarOorlog, voerDealUit, type Clausule } from "../diplomacy/diplomacy.js";
import { BESLUITEN, besluitStatus, kiesOptie, situatieOpties } from "../events/situations.js";
import { BOUW, MAX_PROJECTEN, vijanden } from "../industry/industry.js";
import { investeer, niveau } from "../intel/intel.js";
import { MAN_PER_DIVISIE, UITRUSTING_PER_DIVISIE } from "../military/army.js";
import { berekenGevecht } from "../military/war.js";
import { kustgebieden, landingsfactor, VLOOT_BOUWTIJD, VLOOT_KOST, vlootIn, ZEEGEBIEDEN } from "../military/navy.js";
import type { Check } from "./orders.js";

export type ExtraOrder =
  | { type: "bouw"; regio: RegionId; soort: "civiel" | "militair" | "infra" }
  | { type: "rekruteer"; aantal: number }
  | { type: "demobiliseer"; aantal: number }
  | { type: "oorlog"; doel: CountryId }
  | { type: "aanval"; van: RegionId; naar: RegionId; divisies: number }
  | { type: "stop_aanval"; naar: RegionId }
  | { type: "embargo"; doel: CountryId; aan: boolean }
  | { type: "voorstel"; aan: CountryId; clausules: Clausule[] }
  | { type: "verbreek"; met: CountryId; verdrag: TreatyType }
  | { type: "besluit"; id: string }
  | { type: "kies"; situatie: string; optie: string }
  | { type: "inlichtingen"; doel: CountryId; bedrag: number }
  | { type: "vloot_bouw"; punten: number }
  | { type: "vloot_verdeel"; zone: string; gewicht: number }
  | { type: "gesprek"; met: CountryId; overtuiging: number; samenvatting: string };

export const EXTRA_TYPES = new Set(["bouw", "rekruteer", "demobiliseer", "oorlog", "aanval", "stop_aanval", "embargo", "voorstel", "verbreek", "besluit", "kies", "inlichtingen", "gesprek", "vloot_bouw", "vloot_verdeel"]);

const nl1 = (x: number) => x.toFixed(1).replace(".", ",");

export function validateExtra(state: WorldState, id: CountryId, o: ExtraOrder): Omit<Check, "ok"> {
  const c = state.landen[id]!;
  const r: string[] = [];
  let kost = 0;
  let vertraging = 0;
  let omschrijving = "";
  let alternatief: string | undefined;
  const naam = (x: CountryId) => state.landen[x]?.naam ?? x;
  const bestaat = (x: CountryId) => {
    if (!state.landen[x]) r.push(`Onbekend land: ${x}.`);
    if (x === id) r.push("Dat is je eigen land.");
    return !!state.landen[x] && x !== id;
  };

  switch (o.type) {
    case "bouw": {
      const reg = state.regios[o.regio];
      const b = BOUW[o.soort];
      omschrijving = `${b.label} bouwen in ${reg?.naam ?? o.regio} (${b.kost} mld over ${b.maanden} maanden)`;
      if (!b) r.push("Onbekend soort project.");
      if (!reg) { r.push(`Onbekende regio ${o.regio}.`); break; }
      if (reg.land !== id) r.push(`${reg.naam} is niet van jou.`);
      const bezig = state.projecten.filter((p) => p.land === id);
      if (bezig.length >= MAX_PROJECTEN) r.push(`Je hebt al ${MAX_PROJECTEN} projecten lopen.`);
      if (o.soort === "infra" && reg.infra + bezig.filter((p) => p.regio === o.regio && p.soort === "infra").length >= 5) r.push("Infrastructuur is daar al maximaal (5).");
      if (o.soort !== "infra") {
        const gepland = bezig.filter((p) => p.regio === o.regio && p.soort !== "infra").length;
        if (reg.civiel + reg.militair + gepland >= reg.bouwslots) {
          r.push(`Geen bouwslots meer vrij in ${reg.naam} (${reg.bouwslots}).`);
          const vrij = Object.values(state.regios).find((x) => x.land === id && x.civiel + x.militair < x.bouwslots);
          if (vrij) alternatief = `bouw in ${vrij.naam} (${vrij.id})`;
        }
      }
      vertraging = b.maanden;
      break;
    }
    case "rekruteer": {
      omschrijving = `${o.aantal} divisies opleiden (3 maanden, ${nl1(o.aantal * 0.5)} mld, ${o.aantal * MAN_PER_DIVISIE}k mensen)`;
      if (!(o.aantal > 0 && Number.isInteger(o.aantal))) r.push("Aantal moet een positief geheel getal zijn.");
      if (o.aantal * MAN_PER_DIVISIE > c.leger.mankracht) {
        r.push(`Te weinig mankracht: ${nl1(c.leger.mankracht)}k beschikbaar, ${o.aantal * MAN_PER_DIVISIE}k nodig.`);
        const kan = Math.floor(c.leger.mankracht / MAN_PER_DIVISIE);
        alternatief = kan > 0 ? `rekruteer ${kan}` : "wet dienstplicht strenger maken";
      }
      if (o.aantal * 0.5 > c.metrics.kas + bbpTotaal(c) * 0.02) r.push("Te weinig geld voor de opleiding.");
      vertraging = 3;
      break;
    }
    case "demobiliseer":
      omschrijving = `${o.aantal} divisies naar huis sturen`;
      if (!(o.aantal > 0) || o.aantal > c.leger.divisies) r.push(`Je hebt ${nl1(c.leger.divisies)} divisies.`);
      break;
    case "oorlog": {
      omschrijving = `oorlog verklaren aan ${naam(o.doel)}`;
      if (!bestaat(o.doel)) break;
      if (vijanden(state, id, o.doel)) r.push("Jullie zijn al in oorlog.");
      if (heeftVerdrag(state, id, o.doel, "alliantie")) r.push(`${naam(o.doel)} is je bondgenoot. Verbreek eerst de alliantie.`);
      kost = c.regering === "democratie" ? 20 : c.regering === "hybride" ? 12 : 8;
      if (c.regering === "democratie" && c.metrics.oorlogssteun < 45) {
        r.push(`Het parlement stemt niet in: oorlogssteun ${c.metrics.oorlogssteun.toFixed(0)}, nodig 45.`);
      }
      break;
    }
    case "aanval": {
      const van = state.regios[o.van];
      const naar = state.regios[o.naar];
      omschrijving = `aanval met ${o.divisies} divisies van ${van?.naam ?? o.van} op ${naar?.naam ?? o.naar}`;
      if (!van || !naar) { r.push("Onbekende regio."); break; }
      if (van.land !== id) r.push(`${van.naam} is niet van jou.`);
      if (!van.buren.includes(o.naar) && !van.zee.includes(o.naar)) r.push(`${van.naam} grenst niet aan ${naar.naam}, ook niet over zee.`);
      else if (!van.buren.includes(o.naar)) {
        const l = landingsfactor(state, id, o.van, o.naar);
        if (l.factor === 0) r.push(`Geen zeeoverwicht in ${ZEEGEBIEDEN[l.zone ?? ""]?.naam ?? "dit zeegebied"} (verhouding ${nl1(l.overwicht)}, minstens 0,5 nodig). Verplaats of bouw eerst vloot.`);
      }
      if (!vijanden(state, id, naar.land)) r.push(`Je bent niet in oorlog met ${naam(naar.land)}.`);
      const elders = state.frontorders.filter((f) => f.land === id && f.naar !== o.naar).reduce((s, f) => s + f.divisies, 0);
      if (!(o.divisies > 0) || o.divisies + elders > c.leger.divisies) r.push(`Je hebt ${nl1(c.leger.divisies - elders)} divisies vrij.`);
      break;
    }
    case "stop_aanval":
      omschrijving = `aanval op ${state.regios[o.naar]?.naam ?? o.naar} stoppen`;
      if (!state.frontorders.some((f) => f.land === id && f.naar === o.naar)) r.push("Daar loopt geen aanval.");
      break;
    case "embargo": {
      omschrijving = `${o.aan ? "embargo instellen tegen" : "embargo opheffen tegen"} ${naam(o.doel)}`;
      if (!bestaat(o.doel)) break;
      const er = state.embargos.some((e) => e.van === id && e.tegen === o.doel);
      if (o.aan && er) r.push("Dat embargo bestaat al.");
      if (!o.aan && !er) r.push("Er is geen embargo om op te heffen.");
      kost = o.aan ? 5 : 3;
      break;
    }
    case "voorstel": {
      omschrijving = `voorstel aan ${naam(o.aan)}: ${o.clausules.map((k) => k.soort.replace(/_/g, " ")).join(" + ")}`;
      if (!bestaat(o.aan)) break;
      if (!o.clausules.length) r.push("Een voorstel heeft minstens één clausule nodig.");
      const d = dealwaarde(state, id, o.aan, o.clausules);
      r.push(...d.redenen);
      kost = 2;
      break;
    }
    case "verbreek": {
      omschrijving = `${o.verdrag} met ${naam(o.met)} verbreken`;
      if (!bestaat(o.met)) break;
      if (!heeftVerdrag(state, id, o.met, o.verdrag) && !(o.verdrag === "garantie" && state.verdragen.some((t) => t.type === "garantie" && ((t.a === id && t.b === o.met) || (t.a === o.met && t.b === id))))) {
        r.push("Dat verdrag bestaat niet.");
      }
      kost = 5;
      break;
    }
    case "besluit": {
      const b = BESLUITEN.find((x) => x.id === o.id);
      omschrijving = b ? `besluit: ${b.naam}` : `besluit ${o.id}`;
      if (!b) { r.push(`Onbekend besluit. Kies uit: ${BESLUITEN.map((x) => x.id).join(", ")}.`); break; }
      const reden = besluitStatus(state, id, b);
      if (reden) r.push(reden);
      kost = b.kostPK;
      break;
    }
    case "kies": {
      const sit = state.situaties.find((x) => x.id === o.situatie && x.land === id);
      omschrijving = sit ? `${sit.titel}: ${sit.opties.find((x) => x.id === o.optie)?.label ?? o.optie}` : "keuze";
      if (!sit) { r.push("Die situatie staat niet open."); break; }
      if (!situatieOpties(state, sit).some((x) => x.id === o.optie)) r.push(`Kies uit: ${sit.opties.map((x) => x.id).join(", ")}.`);
      if (o.optie === "onderhandelen" && c.metrics.politiekKapitaal < 4) r.push("Onderhandelen kost 4 politiek kapitaal.");
      break;
    }
    case "vloot_bouw":
      omschrijving = `${o.punten} vlootpunten bouwen (${nl1(o.punten * VLOOT_KOST)} mld nu, klaar over ${VLOOT_BOUWTIJD} maanden)`;
      if (!(o.punten > 0)) r.push("Aantal moet positief zijn.");
      if (!kustgebieden(id).length) r.push(`${c.naam} ligt aan geen enkel zeegebied in dit spel.`);
      if (o.punten * VLOOT_KOST > c.metrics.kas + bbpTotaal(c) * 0.02) r.push("Te weinig geld; leen eerst of bouw minder.");
      vertraging = VLOOT_BOUWTIJD;
      break;
    case "vloot_verdeel":
      omschrijving = `vloot: gewicht ${o.gewicht} in ${ZEEGEBIEDEN[o.zone]?.naam ?? o.zone}`;
      if (!ZEEGEBIEDEN[o.zone]) r.push(`Onbekend zeegebied. Kies uit: ${Object.keys(ZEEGEBIEDEN).join(", ")}.`);
      else if (!kustgebieden(id).includes(o.zone)) r.push(`${c.naam} ligt niet aan ${ZEEGEBIEDEN[o.zone]!.naam}. Jouw zeegebieden: ${kustgebieden(id).join(", ") || "geen"}.`);
      if (!(o.gewicht >= 0 && o.gewicht <= 10)) r.push("Gewicht tussen 0 en 10 (standaard 1).");
      break;
    case "gesprek":
      omschrijving = `gesprek met ${naam(o.met)}`;
      bestaat(o.met);
      if (!(o.overtuiging >= -1 && o.overtuiging <= 1)) r.push("Overtuiging moet tussen -1 en 1 liggen.");
      break;
    case "inlichtingen":
      omschrijving = `${nl1(o.bedrag)} mld in inlichtingen over ${naam(o.doel)} (nu ${niveau(state, id, o.doel).toFixed(0)}/100)`;
      if (!bestaat(o.doel)) break;
      if (!(o.bedrag > 0)) r.push("Bedrag moet positief zijn.");
      if (o.bedrag > c.metrics.kas) r.push(`Je hebt ${nl1(c.metrics.kas)} mld op de kas.`);
      break;
  }
  return { redenen: r, kostPK: kost, vertraging, omschrijving, ...(alternatief ? { alternatief } : {}) };
}

export function applyExtra(tx: Tx, id: CountryId, o: ExtraOrder, oorzaak: string): void {
  const s = tx.state;
  const c = tx.land(id);
  switch (o.type) {
    case "bouw": {
      const b = BOUW[o.soort];
      s.projecten.push({ id: tx.nieuwId("proj"), land: id, regio: o.regio, soort: o.soort, klaar: s.beurt + b.maanden, kostPerMaand: b.kost / b.maanden });
      tx.event(id, `Bouw gestart: ${b.label} in ${s.regios[o.regio]!.naam}, klaar over ${b.maanden} maanden.`);
      break;
    }
    case "rekruteer":
      tx.add(id, "leger.mankracht", -o.aantal * MAN_PER_DIVISIE, oorzaak, "leger");
      tx.add(id, "kas", -o.aantal * 0.5, oorzaak, "leger");
      s.wachtrij.push({ soort: "divisies", beurt: s.beurt + 3, land: id, aantal: o.aantal, oorzaak: "Opleiding afgerond" });
      break;
    case "demobiliseer":
      tx.add(id, "leger.divisies", -o.aantal, oorzaak, "leger");
      tx.add(id, "leger.mankracht", o.aantal * MAN_PER_DIVISIE * 0.5, `${oorzaak} (de helft blijft reservist)`, "leger");
      break;
    case "oorlog":
      verklaarOorlog(tx, id, o.doel);
      break;
    case "aanval": {
      s.frontorders = s.frontorders.filter((f) => !(f.land === id && f.naar === o.naar));
      s.frontorders.push({ land: id, van: o.van, naar: o.naar, divisies: o.divisies });
      const g = berekenGevecht(s, { land: id, van: o.van, naar: o.naar, divisies: o.divisies });
      if (g) tx.event(id, `Aanval op ${s.regios[o.naar]!.naam}: krachtverhouding ${g.verhouding.toFixed(2).replace(".", ",")} (${g.voortgangPerMaand > 0 ? `+${g.voortgangPerMaand.toFixed(0)} voortgang per maand` : "het front komt niet vooruit"}).`);
      break;
    }
    case "stop_aanval":
      s.frontorders = s.frontorders.filter((f) => !(f.land === id && f.naar === o.naar));
      break;
    case "embargo":
      if (o.aan) stelEmbargoIn(tx, id, o.doel, oorzaak);
      else heffEmbargoOp(tx, id, o.doel);
      break;
    case "voorstel": {
      const d = dealwaarde(s, id, o.aan, o.clausules);
      if (d.akkoord) {
        voerDealUit(tx, id, o.aan, o.clausules);
        tx.event(id, `${s.landen[o.aan]!.naam} gaat akkoord (waarde voor hen ${d.waarde.toFixed(1).replace(".", ",")}, drempel ${d.drempel}).`);
      } else {
        tx.add(o.aan, `vertrouwen.${id}`, -1, "Voorstel afgewezen", "diplomatie");
        onthoud(tx, o.aan, id, `Deed een voorstel dat we afwezen (${o.clausules.map((k) => k.soort).join(" + ")})`, 0);
        tx.event(id, `${s.landen[o.aan]!.naam} weigert (waarde voor hen ${d.waarde.toFixed(1).replace(".", ",")}, drempel ${d.drempel}).`);
      }
      break;
    }
    case "verbreek": {
      s.verdragen = s.verdragen.filter((t) => !(t.type === o.verdrag && ((t.a === id && t.b === o.met) || (t.a === o.met && t.b === id))));
      const zwaar = o.verdrag === "alliantie" || o.verdrag === "garantie";
      tx.add(id, "reputatie", zwaar ? -15 : -5, oorzaak, "diplomatie");
      tx.add(o.met, `vertrouwen.${id}`, zwaar ? -30 : -10, `${c.naam} verbrak ons verdrag`, "diplomatie");
      onthoud(tx, o.met, id, `Verbrak ons verdrag (${o.verdrag})`, zwaar ? -15 : -6);
      tx.event(id, `${o.verdrag} met ${s.landen[o.met]!.naam} verbroken.`);
      tx.event(o.met, `${c.naam} verbreekt het verdrag (${o.verdrag}).`);
      break;
    }
    case "besluit": {
      const b = BESLUITEN.find((x) => x.id === o.id)!;
      b.effect(tx, id);
      c.wachttijd[`besluit.${b.id}`] = s.beurt + b.wachttijd;
      tx.event(id, `Besluit: ${b.naam}.`);
      break;
    }
    case "kies": {
      const sit = s.situaties.find((x) => x.id === o.situatie)!;
      kiesOptie(tx, sit, o.optie);
      break;
    }
    case "inlichtingen":
      investeer(tx, id, o.doel, o.bedrag);
      break;
    case "vloot_bouw":
      tx.add(id, "kas", -o.punten * VLOOT_KOST, oorzaak, "vloot");
      s.wachtrij.push({ soort: "stat", beurt: s.beurt + VLOOT_BOUWTIJD, land: id, key: "vloot", delta: o.punten, oorzaak: "Nieuwe schepen in dienst" });
      break;
    case "vloot_verdeel":
      c.vlootverdeling[o.zone] = o.gewicht;
      tx.event(id, `Vloot verdeeld: ${kustgebieden(id).map((z) => `${ZEEGEBIEDEN[z]!.naam} ${nl1(vlootIn(s, id, z))}`).join(", ")}.`);
      break;
    case "gesprek":
      s.gesprekken[`${id}>${o.met}`] = { beurt: s.beurt, overtuiging: o.overtuiging };
      if (o.samenvatting) onthoud(tx, o.met, id, `Gesprek: ${o.samenvatting}`, o.overtuiging);
      break;
  }
}

export { UITRUSTING_PER_DIVISIE };
