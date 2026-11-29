// Bevelen buiten de begroting: industrie, leger, oorlog, diplomatie, besluiten, situaties, inlichtingen.

import { bbpTotaal, type Tx } from "../core/ledger.js";
import type { CountryId, RegionId, TreatyType, WorldState } from "../core/types.js";
import { dealwaarde, onthoud, heeftVerdrag, heffEmbargoOp, stelEmbargoIn, verklaarOorlog, voerDealUit, type Clausule } from "../diplomacy/diplomacy.js";
import { BESLUITEN, besluitStatus, kiesOptie, situatieOpties } from "../events/situations.js";
import { BOUW, MAX_PROJECTEN, vijanden } from "../industry/industry.js";
import { investeer, niveau } from "../intel/intel.js";
import { MAN_PER_DIVISIE, UITRUSTING_PER_DIVISIE } from "../military/army.js";
import { berekenGevecht, voerPlannenUit, vrijVoorPlan } from "../military/war.js";
import { kustgebieden, landingsfactor, VLOOT_BOUWTIJD, VLOOT_KOST, vlootIn, ZEEGEBIEDEN } from "../military/navy.js";
import type { Check } from "./orders.js";
import { POSTEN, type FactionId, type Post } from "../core/types.js";
import { kandidaten, POST_LABEL } from "../politics/kabinet.js";
import { coalitieZetels } from "../politics/parlement.js";
import { taylor } from "../economy/monetair.js";
import { MAX_NATIONALE_PROJECTEN, projectKost, PROJECTEN } from "../economy/projecten.js";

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
  | { type: "frontplan"; tegen: CountryId; divisies: number; doel?: RegionId }
  | { type: "frontplan_stop"; tegen: CountryId }
  | { type: "verklaring"; soort: Verklaringsoort; doel?: CountryId; tekst: string }
  | { type: "kies"; situatie: string; optie: string }
  | { type: "inlichtingen"; doel: CountryId; bedrag: number }
  | { type: "benoem"; post: Post; kandidaat: number }
  | { type: "ontsla"; post: Post }
  | { type: "rente"; niveau: number }
  | { type: "rente_regel" }
  | { type: "project"; project: string }
  | { type: "project_versnel"; project: string }
  | { type: "project_stop"; project: string }
  | { type: "coalitie"; factie: FactionId; aan: boolean }
  | { type: "vloot_bouw"; punten: number }
  | { type: "vloot_verdeel"; zone: string; gewicht: number }
  | { type: "gesprek"; met: CountryId; overtuiging: number; samenvatting: string };

export const EXTRA_TYPES = new Set(["bouw", "rekruteer", "demobiliseer", "oorlog", "aanval", "stop_aanval", "embargo", "voorstel", "verbreek", "besluit", "kies", "inlichtingen", "gesprek", "vloot_bouw", "vloot_verdeel", "benoem", "ontsla", "rente", "rente_regel", "project", "project_versnel", "project_stop", "coalitie", "frontplan", "frontplan_stop", "verklaring"]);

/** Openbare regeringsverklaringen: woorden met een (kleine) diplomatieke rekening. */
export type Verklaringsoort = "neutraliteit" | "steun" | "veroordeling" | "vrede" | "handel";
export const VERKLARING_KOST: Record<Verklaringsoort, number> = { neutraliteit: 4, steun: 2, veroordeling: 2, vrede: 1, handel: 1 };

const nl1 = (x: number) => x.toFixed(1).replace(".", ",");

export function validateExtra(state: WorldState, id: CountryId, o: ExtraOrder): Omit<Check, "ok"> {
  const c = state.landen[id]!;
  const r: string[] = [];
  let kost = 0;
  let vertraging = 0;
  let omschrijving = "";
  let alternatief: string | undefined;
  const w: string[] = [];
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
      if (bezig.length >= MAX_PROJECTEN) w.push(`Al ${bezig.length} bouwprojecten tegelijk: aannemers en materiaal worden schaars, alles kost meer kas.`);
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
      if (o.aantal * 0.5 > c.metrics.kas) w.push("Te weinig op de kas: het tekort wordt automatisch geleend.");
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
      if (heeftVerdrag(state, id, o.doel, "alliantie")) w.push(`${naam(o.doel)} is je bondgenoot: de alliantie breekt meteen, je reputatie stort in en hun andere bondgenoten keren zich tegen je.`);
      kost = c.regering === "democratie" ? 20 : c.regering === "hybride" ? 12 : 8;
      if (c.regering === "democratie" && c.metrics.oorlogssteun < 45) {
        w.push(`Het parlement stemt niet in (oorlogssteun ${c.metrics.oorlogssteun.toFixed(0)}, nodig 45): je gaat zonder mandaat. Legitimiteit −15, stabiliteit −5.`);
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
    case "frontplan": {
      const doel = o.doel ? state.regios[o.doel] : undefined;
      omschrijving = `frontplan tegen ${naam(o.tegen)}: ${o.divisies} divisies${doel ? `, speerpunt ${doel.naam}` : ""}`;
      if (!bestaat(o.tegen)) break;
      if (!vijanden(state, id, o.tegen)) r.push(`Je bent niet in oorlog met ${naam(o.tegen)}.`);
      else if (!Object.values(state.regios).some((x) => x.land === id && x.buren.some((b) => state.regios[b]?.land === o.tegen))) r.push(`Er is geen landfront met ${naam(o.tegen)}. Val over zee aan vanaf een kustprovincie.`);
      const vrij = vrijVoorPlan(state, id, o.tegen);
      if (!(o.divisies >= 1) || o.divisies > vrij) r.push(`Je hebt ${nl1(vrij)} divisies vrij voor dit front.`);
      if (o.doel && (!doel || doel.land !== o.tegen)) r.push("Het speerpunt moet een provincie van de vijand zijn.");
      break;
    }
    case "verklaring": {
      const doelnaam = o.doel ? naam(o.doel) : "";
      omschrijving = { neutraliteit: "verklaring van neutraliteit", steun: `verklaring van steun aan ${doelnaam}`, veroordeling: `verklaring: veroordeling van ${doelnaam}`, vrede: "oproep tot vrede", handel: "verklaring: open voor handel met iedereen" }[o.soort] ?? "verklaring";
      if (!(o.soort in VERKLARING_KOST)) { r.push("Onbekende soort verklaring."); break; }
      if ((o.soort === "steun" || o.soort === "veroordeling") && (!o.doel || !bestaat(o.doel) || o.doel === id)) r.push("Voor wie of tegen wie is de verklaring?");
      if (o.soort === "neutraliteit" && state.oorlogen.some((x) => x.aanvallers.includes(id) || x.verdedigers.includes(id))) w.push("Je bent zelf in oorlog: neutraliteit is weinig geloofwaardig en je reputatie lijdt eronder.");
      kost = VERKLARING_KOST[o.soort];
      break;
    }
    case "frontplan_stop":
      omschrijving = `frontplan tegen ${naam(o.tegen)} stoppen (troepen graven zich in)`;
      if (!(state.frontplannen ?? []).some((p) => p.land === id && p.tegen === o.tegen)) r.push("Daar loopt geen frontplan.");
      break;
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
      // Wachttijd is hard (het besluit loopt nog); 'geen aanleiding' is een politieke keuze met een prijs.
      if (reden && reden.startsWith("Kan pas weer")) r.push(reden);
      else if (reden) w.push(`${reden} Je doet het toch: zonder aanleiding begrijpt het land het niet (legitimiteit −6, stabiliteit −3).`);
      kost = b.kostPK;
      break;
    }
    case "kies": {
      const sit = state.situaties.find((x) => x.id === o.situatie && x.land === id);
      omschrijving = sit ? `${sit.titel}: ${sit.opties.find((x) => x.id === o.optie)?.label ?? o.optie}` : "keuze";
      if (!sit) { r.push("Die situatie staat niet open."); break; }
      if (!situatieOpties(state, sit).some((x) => x.id === o.optie)) r.push(`Kies uit: ${sit.opties.map((x) => x.id).join(", ")}.`);
      if (o.optie === "onderhandelen" && c.metrics.politiekKapitaal < 4) w.push("Onderhandelen kost 4 politiek kapitaal; je gaat in het rood.");
      break;
    }
    case "benoem": {
      const k = POSTEN.includes(o.post) ? kandidaten(state, id, o.post)[o.kandidaat] : undefined;
      omschrijving = k ? `${k.naam} (${k.factie}, competentie ${k.competentie}) benoemen tot minister van ${POST_LABEL[o.post]}` : "minister benoemen";
      if (!POSTEN.includes(o.post)) r.push(`Onbekende post. Kies uit: ${POSTEN.join(", ")}.`);
      else if (!k) r.push("Kies kandidaat 0, 1 of 2.");
      kost = 2 + (c.kabinet[o.post] ? 3 : 0);
      break;
    }
    case "ontsla":
      omschrijving = `minister van ${POST_LABEL[o.post] ?? o.post} ontslaan`;
      if (!c.kabinet[o.post]) r.push("Die post is al vacant.");
      kost = 3;
      break;
    case "rente":
      omschrijving = `beleidsrente op ${nl1(o.niveau)}% (regel: ${nl1(taylor(state, c))}%)`;
      if (c.munt === "euro") r.push("De ECB bepaalt de rente voor de eurozone.");
      else if (c.wetten.centralebank !== "politiek") { r.push("De centrale bank is onafhankelijk."); alternatief = "wet centralebank politiek (kost kredietscore en legitimiteit)"; }
      if (!(o.niveau >= 0 && o.niveau <= 100)) r.push("Rente tussen 0% en 100%.");
      kost = 1;
      break;
    case "rente_regel":
      omschrijving = "de centrale bank weer de regel laten volgen";
      if (!c.renteGestuurd) r.push("De bank volgt de regel al.");
      break;
    case "project": {
      const def = PROJECTEN[o.project];
      if (!def) { r.push(`Onbekend project. Kies uit: ${Object.keys(PROJECTEN).join(", ")}.`); break; }
      const k = projectKost(state, id, o.project);
      omschrijving = `${def.naam}: ${nl1(k.totaal)} mld over ${def.maanden} maanden (${nl1(k.perMaand)} mld per maand)`;
      const lopend = state.nationaleProjecten.filter((p) => p.land === id);
      if (lopend.some((p) => p.project === o.project)) r.push("Dit project loopt al.");
      if (lopend.length >= MAX_NATIONALE_PROJECTEN) w.push(`Al ${lopend.length} nationale projecten: de ambtenarij raakt overbelast en alles loopt trager en duurder.`);
      kost = 5;
      vertraging = def.maanden;
      break;
    }
    case "project_versnel": {
      const p = state.nationaleProjecten.find((x) => x.land === id && x.project === o.project);
      omschrijving = `${PROJECTEN[o.project]?.naam ?? o.project} versnellen (+50% per maand, kwart van de resterende tijd eraf)`;
      if (!p) r.push("Dat project loopt niet.");
      else if (p.versneld) r.push("Al versneld.");
      break;
    }
    case "project_stop":
      omschrijving = `${PROJECTEN[o.project]?.naam ?? o.project} stopzetten (betaald geld is weg)`;
      if (!state.nationaleProjecten.some((x) => x.land === id && x.project === o.project)) r.push("Dat project loopt niet.");
      kost = 2;
      break;
    case "coalitie": {
      const p = c.parlement.find((x) => x.factie === o.factie);
      omschrijving = `${p?.naam ?? o.factie} ${o.aan ? "in de coalitie opnemen" : "uit de coalitie zetten"}`;
      if (!p) { r.push(c.parlement.length ? "Die partij bestaat niet." : "Dit land heeft geen echt parlement."); break; }
      if (o.aan && p.inRegering) r.push("Die partij zit al in de coalitie.");
      if (!o.aan && !p.inRegering) r.push("Die partij zit niet in de coalitie.");
      if (o.aan && c.facties[o.factie].tevredenheid < 40) r.push(`${p.naam} wil niet: hun achterban (${o.factie}) is te ontevreden (${c.facties[o.factie].tevredenheid.toFixed(0)}, nodig 40).`);
      kost = o.aan ? 6 : 2;
      break;
    }
    case "vloot_bouw":
      omschrijving = `${o.punten} vlootpunten bouwen (${nl1(o.punten * VLOOT_KOST)} mld nu, klaar over ${VLOOT_BOUWTIJD} maanden)`;
      if (!(o.punten > 0)) r.push("Aantal moet positief zijn.");
      if (!kustgebieden(id).length) r.push(`${c.naam} ligt aan geen enkel zeegebied in dit spel.`);
      if (o.punten * VLOOT_KOST > c.metrics.kas) w.push("Te weinig op de kas: het tekort wordt automatisch geleend.");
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
      if (o.bedrag > c.metrics.kas) w.push(`Je hebt ${nl1(c.metrics.kas)} mld op de kas: de rest wordt automatisch geleend.`);
      break;
  }
  return { redenen: r, waarschuwingen: w, kostPK: kost, vertraging, omschrijving, ...(alternatief ? { alternatief } : {}) };
}

export function applyExtra(tx: Tx, id: CountryId, o: ExtraOrder, oorzaak: string): void {
  const s = tx.state;
  const c = tx.land(id);
  switch (o.type) {
    case "bouw": {
      const b = BOUW[o.soort];
      // Meer bouwprojecten dan het land aankan: elk extra project kost een kwart meer.
      const tegelijk = s.projecten.filter((p) => p.land === id).length;
      const toeslag = tegelijk >= MAX_PROJECTEN ? 1 + 0.25 * (tegelijk - MAX_PROJECTEN + 1) : 1;
      s.projecten.push({ id: tx.nieuwId("proj"), land: id, regio: o.regio, soort: o.soort, klaar: s.beurt + b.maanden, kostPerMaand: (b.kost / b.maanden) * toeslag });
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
    case "oorlog": {
      // Oorlog tegen een bondgenoot: het verdrag breekt meteen, met de bijbehorende schande.
      if (heeftVerdrag(s, id, o.doel, "alliantie")) {
        s.verdragen = s.verdragen.filter((t) => !(t.type === "alliantie" && ((t.a === id && t.b === o.doel) || (t.a === o.doel && t.b === id))));
        tx.add(id, "reputatie", -25, "Viel een eigen bondgenoot aan", "diplomatie");
        for (const x of Object.keys(c.relaties)) if (s.landen[x] && heeftVerdrag(s, x, o.doel, "alliantie")) tx.add(x, `vertrouwen.${id}`, -20, `${c.naam} viel onze bondgenoot aan`, "diplomatie");
        onthoud(tx, o.doel, id, "Verklaarde ons de oorlog terwijl we bondgenoten waren", -30);
      }
      // Zonder mandaat van het parlement (democratie): ten koste van legitimiteit en rust.
      if (c.regering === "democratie" && c.metrics.oorlogssteun < 45) {
        tx.add(id, "legitimiteit", -15, "Oorlog zonder mandaat van het parlement", "bevel");
        tx.add(id, "stabiliteit", -5, "Oorlog zonder mandaat van het parlement", "bevel");
      }
      verklaarOorlog(tx, id, o.doel);
      break;
    }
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
    case "frontplan": {
      s.frontplannen = (s.frontplannen ?? []).filter((p) => !(p.land === id && p.tegen === o.tegen));
      s.frontplannen.push({ land: id, tegen: o.tegen, divisies: o.divisies, ...(o.doel ? { doel: o.doel } : {}) });
      voerPlannenUit(s);
      const aanvallen = s.frontorders.filter((f) => f.plan && f.land === id && s.regios[f.naar]?.land === o.tegen);
      tx.event(id, `Frontplan tegen ${s.landen[o.tegen]!.naam}: ${o.divisies} divisies, aanvallen op ${aanvallen.map((f) => s.regios[f.naar]!.naam).join(", ") || "nog geen geschikt doel"}.`);
      break;
    }
    case "verklaring": {
      const bondgenoten = s.verdragen.filter((t) => (t.type === "alliantie" || t.type === "garantie") && (t.a === id || t.b === id)).map((t) => (t.a === id ? t.b : t.a));
      const vijandenVan = (x: CountryId) => [...new Set(s.oorlogen.flatMap((w) => (w.aanvallers.includes(x) ? w.verdedigers : w.verdedigers.includes(x) ? w.aanvallers : [])))];
      const bekend = Object.keys(c.relaties).filter((x) => s.landen[x]);
      if (o.soort === "neutraliteit") {
        // Minder dreiging voor iedereen, maar bondgenoten voelen zich in de steek gelaten.
        for (const x of bekend) tx.add(x, `angst.${id}`, -5, `${c.naam} verklaart zich neutraal`, "diplomatie");
        for (const b of bondgenoten) { tx.add(b, `vertrouwen.${id}`, -8, `${c.naam} kiest voor neutraliteit`, "diplomatie"); onthoud(tx, b, id, "Verklaarde zich neutraal terwijl we bondgenoten zijn", -4); }
        for (const e of s.embargos.filter((x) => x.van === id)) tx.add(e.tegen, `vertrouwen.${id}`, 4, `${c.naam} verklaart zich neutraal`, "diplomatie");
        tx.add(id, "factie.nationalisten", -2, "Neutraliteit: geen kant kiezen", "diplomatie");
        tx.add(id, "factie.bedrijfsleven", 2, "Neutraliteit: handel met iedereen", "diplomatie");
      } else if (o.soort === "steun" && o.doel) {
        tx.add(o.doel, `vertrouwen.${id}`, 6, `${c.naam} spreekt steun uit`, "diplomatie");
        onthoud(tx, o.doel, id, "Sprak openlijk steun voor ons uit", 4);
        for (const v of vijandenVan(o.doel)) tx.add(v, `vertrouwen.${id}`, -6, `${c.naam} steunt ${s.landen[o.doel]!.naam}`, "diplomatie");
      } else if (o.soort === "veroordeling" && o.doel) {
        tx.add(o.doel, `vertrouwen.${id}`, -10, `${c.naam} veroordeelt ons`, "diplomatie");
        onthoud(tx, o.doel, id, "Veroordeelde ons openlijk", -6);
        for (const v of vijandenVan(o.doel)) tx.add(v, `vertrouwen.${id}`, 4, `${c.naam} veroordeelt ${s.landen[o.doel]!.naam}`, "diplomatie");
      } else if (o.soort === "vrede") {
        for (const w of s.oorlogen) for (const x of [...w.aanvallers, ...w.verdedigers]) if (x !== id) tx.add(x, `vertrouwen.${id}`, 1, `${c.naam} roept op tot vrede`, "diplomatie");
        tx.add(id, "reputatie", 1, "Oproep tot vrede", "diplomatie");
      } else if (o.soort === "handel") {
        for (const x of bekend) if (!s.embargos.some((e) => e.van === id && e.tegen === x)) tx.add(x, `vertrouwen.${id}`, 1, `${c.naam} wil met iedereen handelen`, "diplomatie");
        tx.add(id, "factie.bedrijfsleven", 2, "Open voor handel", "diplomatie");
      }
      tx.event(id, `Regeringsverklaring: ${o.tekst}`);
      for (const x of [...new Set([...bondgenoten, ...(o.doel ? [o.doel] : [])])]) tx.event(x, `${c.naam}: ${o.tekst}`);
      break;
    }
    case "frontplan_stop":
      s.frontplannen = (s.frontplannen ?? []).filter((p) => !(p.land === id && p.tegen === o.tegen));
      s.frontorders = s.frontorders.filter((f) => !(f.plan && f.land === id && s.regios[f.naar]?.land === o.tegen));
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
      const zonderAanleiding = !!b.beschikbaar(s, c);
      b.effect(tx, id);
      if (zonderAanleiding) {
        tx.add(id, "legitimiteit", -6, `${b.naam} zonder duidelijke aanleiding`, "bevel");
        tx.add(id, "stabiliteit", -3, `${b.naam} zonder duidelijke aanleiding`, "bevel");
      }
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
    case "benoem": {
      const k = kandidaten(s, id, o.post)[o.kandidaat]!;
      const oud = c.kabinet[o.post];
      if (oud) tx.add(id, `factie.${oud.factie}`, -5, `${oud.naam} ontslagen als minister van ${POST_LABEL[o.post]}`, "kabinet");
      c.kabinet[o.post] = { ...k };
      tx.event(id, `${k.naam} is de nieuwe minister van ${POST_LABEL[o.post]} (${k.factie}, competentie ${k.competentie}).`);
      break;
    }
    case "ontsla": {
      const oud = c.kabinet[o.post]!;
      c.kabinet[o.post] = null;
      tx.add(id, `factie.${oud.factie}`, -5, `${oud.naam} ontslagen als minister van ${POST_LABEL[o.post]}`, "kabinet");
      tx.event(id, `${oud.naam} ontslagen. De post ${POST_LABEL[o.post]} is vacant.`);
      break;
    }
    case "rente":
      c.renteGestuurd = true;
      tx.set(id, "beleidsrente", o.niveau, oorzaak, "monetair");
      break;
    case "rente_regel":
      c.renteGestuurd = false;
      tx.event(id, "De centrale bank volgt weer de regel.");
      break;
    case "project": {
      const def = PROJECTEN[o.project]!;
      const k = projectKost(s, id, o.project);
      // Boven het gangbare aantal: trager en duurder (de ambtenarij raakt overbelast).
      const lopend = s.nationaleProjecten.filter((p) => p.land === id).length;
      const extra = Math.max(0, lopend - MAX_NATIONALE_PROJECTEN + 1);
      s.nationaleProjecten.push({ id: tx.nieuwId("np"), land: id, project: o.project, start: s.beurt, klaar: s.beurt + Math.round(def.maanden * (1 + 0.2 * extra)), kostPerMaand: k.perMaand * (1 + 0.15 * extra), versneld: false });
      tx.event(id, `Gestart: ${def.naam}, klaar over ${def.maanden} maanden.`);
      break;
    }
    case "project_versnel": {
      const p = s.nationaleProjecten.find((x) => x.land === id && x.project === o.project)!;
      const rest = p.klaar - s.beurt;
      p.klaar = s.beurt + Math.ceil(rest * 0.75);
      p.kostPerMaand *= 1.5;
      p.versneld = true;
      tx.event(id, `${PROJECTEN[o.project]!.naam} versneld: klaar over ${p.klaar - s.beurt} maanden.`);
      break;
    }
    case "project_stop":
      s.nationaleProjecten = s.nationaleProjecten.filter((x) => !(x.land === id && x.project === o.project));
      tx.event(id, `${PROJECTEN[o.project]!.naam} stopgezet.`);
      break;
    case "coalitie": {
      const p = c.parlement.find((x) => x.factie === o.factie)!;
      p.inRegering = o.aan;
      tx.add(id, `factie.${o.factie}`, o.aan ? 5 : -8, o.aan ? `${p.naam} treedt toe tot de coalitie` : `${p.naam} uit de coalitie gezet`, "parlement");
      tx.event(id, `${p.naam} ${o.aan ? "treedt toe tot" : "verlaat"} de coalitie. Coalitie: ${coalitieZetels(c)} van 150 zetels.`);
      break;
    }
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
