// Situatiekaarten en besluiten. De engine maakt keuzemomenten uit de toestand (drempels, geen
// toeval) en bepaalt opties en effecten; de AI mag later alleen de tekst mooier maken.
// Kaarten van de speler wachten op een keuze; computerlanden kiezen meteen volgens regels.

import { buurlanden } from "../core/index.js";
import { bbpTotaal, type Tx } from "../core/ledger.js";
import type { Country, CountryId, Situation, SituationOption, WorldState } from "../core/types.js";
import { leen } from "../economy/budget.js";
import { rating } from "../economy/credit.js";
import { dealwaarde, onthoud, heeftVerdrag, sluitVrede, voerDealUit } from "../diplomacy/diplomacy.js";
import { vijanden } from "../industry/industry.js";
import { inOorlog, kracht, mankrachtMax } from "../military/army.js";
import { oorlogOpEigenGrond } from "../economy/growth.js";
import { gecapituleerd } from "../military/war.js";

interface Optie extends SituationOption {
  effect: (tx: Tx, id: CountryId, sit: Situation) => void;
}

interface Kaart {
  id: string;
  wachttijd: number;
  /** Geeft de kaart terug als ze nu moet verschijnen, anders null. */
  wanneer: (s: WorldState, c: Country) => { titel: string; tekst: string; data?: Record<string, string | number> } | null;
  opties: (s: WorldState, c: Country, data?: Record<string, string | number>) => Optie[];
  standaard: string;
  computer: string | null; // keuze van een computerland, null = kaart alleen voor de speler
}

const pct = (x: number) => `${x.toFixed(1).replace(".", ",")}`;

export const KAARTEN: Kaart[] = [
  {
    id: "staking",
    wachttijd: 12,
    wanneer: (s, c) =>
      c.facties.werknemers.tevredenheid < 32 && c.facties.werknemers.invloed >= 12 && !s.modifiers.some((m) => m.id === `onrust.${c.id}.werknemers`)
        ? { titel: "Vakbonden dreigen met een algemene staking", tekst: `De werknemers zitten op ${c.facties.werknemers.tevredenheid.toFixed(0)} tevredenheid. Onder 25 leggen ze het werk neer.` }
        : null,
    opties: (_s, c) => [
      { id: "toegeven", label: "Toegeven aan de looneisen", uitleg: `Kas -${pct(bbpTotaal(c) * 0.0025)} mld, werknemers +10, bedrijfsleven -3`, effect: (tx, id) => {
        tx.add(id, "kas", -bbpTotaal(tx.land(id)) * 0.0025, "Looneisen ingewilligd", "situatie");
        tx.add(id, "factie.werknemers", 10, "Looneisen ingewilligd", "situatie");
        tx.add(id, "factie.bedrijfsleven", -3, "Looneisen ingewilligd", "situatie");
      } },
      { id: "onderhandelen", label: "Onderhandelen", uitleg: "Politiek kapitaal -4, werknemers +5", effect: (tx, id) => {
        tx.add(id, "politiekKapitaal", -4, "Onderhandelingen met de vakbonden", "situatie");
        tx.add(id, "factie.werknemers", 5, "Onderhandelingen met de vakbonden", "situatie");
      } },
      { id: "onderdrukken", label: "De staking verbieden", uitleg: `Werknemers -8, stabiliteit -3, legitimiteit ${c.regering === "democratie" ? "-8" : "-4"}, leger +2`, effect: (tx, id) => {
        tx.add(id, "factie.werknemers", -8, "Staking verboden", "situatie");
        tx.add(id, "stabiliteit", -3, "Staking verboden", "situatie");
        tx.add(id, "legitimiteit", tx.land(id).regering === "democratie" ? -8 : -4, "Staking verboden", "situatie");
        tx.add(id, "factie.leger", 2, "Staking verboden", "situatie");
      } },
      { id: "niets", label: "Niets doen", uitleg: "Geen kosten nu; zakken ze onder 25, dan volgt de staking", effect: () => {} },
    ],
    standaard: "niets",
    computer: "onderhandelen",
  },
  {
    id: "schuldcrisis",
    wachttijd: 24,
    wanneer: (_s, c) => {
      const pctSchuld = (c.metrics.schuld / bbpTotaal(c)) * 100;
      return ["BB", "B", "CCC"].includes(rating(c)) && pctSchuld > 90 && !c.wanbetaling
        ? { titel: "Beleggers vluchten uit je staatsobligaties", tekst: `Rating ${rating(c)}, schuld ${pctSchuld.toFixed(0)}% van het bbp. De rente op nieuwe leningen loopt op.` }
        : null;
    },
    opties: () => [
      { id: "imf", label: "IMF-programma aanvragen", uitleg: "Kredietscore +12, werknemers -10, stabiliteit -3, sociale uitgaven -1%-punt", effect: (tx, id) => {
        tx.add(id, "kredietscore", 12, "IMF-programma", "situatie");
        tx.add(id, "factie.werknemers", -10, "IMF-voorwaarden", "situatie");
        tx.add(id, "stabiliteit", -3, "IMF-voorwaarden", "situatie");
        tx.add(id, "uitgave.sociaal", -0.01, "IMF-voorwaarden", "situatie");
      } },
      { id: "herstructureren", label: "Schuld herstructureren (gedeeltelijke wanbetaling)", uitleg: "Schuld -30%, daarna rating D tot het vertrouwen terug is, reputatie -15", effect: (tx, id) => {
        const c = tx.land(id);
        tx.add(id, "schuld", -c.metrics.schuld * 0.3, "Schuldherstructurering", "situatie");
        tx.add(id, "kredietscore", -c.metrics.kredietscore, "Wanbetaling", "situatie");
        tx.add(id, "reputatie", -15, "Wanbetaling", "situatie");
        c.wanbetaling = true;
        tx.event(id, "Wanbetaling: niemand leent ons voorlopig nog geld.");
      } },
      { id: "doorgaan", label: "Doorgaan zoals nu", uitleg: "Geen ingreep; de rente blijft oplopen", effect: () => {} },
    ],
    standaard: "doorgaan",
    computer: "imf",
  },
  {
    id: "hyperinflatie",
    wachttijd: 12,
    wanneer: (_s, c) => (c.metrics.inflatie > 50 ? { titel: "Hyperinflatie", tekst: `De prijzen stijgen ${c.metrics.inflatie.toFixed(0)}% per jaar. Belastingen zijn waardeloos tegen de tijd dat ze binnenkomen.` } : null),
    opties: () => [
      { id: "hervorming", label: "Munthervorming", uitleg: "Inflatie naar 15%, kas -50%, stabiliteit -10, legitimiteit -5", effect: (tx, id) => {
        const c = tx.land(id);
        tx.set(id, "inflatie", 15, "Munthervorming", "situatie");
        tx.add(id, "kas", -Math.max(0, c.metrics.kas) * 0.5, "Munthervorming", "situatie");
        tx.add(id, "stabiliteit", -10, "Munthervorming", "situatie");
        tx.add(id, "legitimiteit", -5, "Munthervorming", "situatie");
      } },
      { id: "niets", label: "Niets doen", uitleg: "Zolang er een tekort is, versnelt de inflatie", effect: () => {} },
    ],
    standaard: "niets",
    computer: "hervorming",
  },
  {
    id: "legeronrust",
    wachttijd: 12,
    wanneer: (_s, c) =>
      c.facties.leger.tevredenheid < 32 && c.facties.leger.invloed >= 15
        ? { titel: "Morrende generaals", tekst: `Het leger zit op ${c.facties.leger.tevredenheid.toFixed(0)} tevredenheid en heeft ${c.facties.leger.invloed.toFixed(0)} invloed.` }
        : null,
    opties: (_s, c) => [
      { id: "budget", label: "Defensiebudget verhogen", uitleg: `Defensie +0,3%-punt van het bbp (${pct((bbpTotaal(c) * 0.003) / 12)} mld per maand), leger +8`, effect: (tx, id) => {
        tx.add(id, "uitgave.defensie", 0.003, "Toegeving aan de generaals", "situatie");
        tx.add(id, "factie.leger", 8, "Toegeving aan de generaals", "situatie");
      } },
      { id: "zuivering", label: "De legertop vervangen", uitleg: "Invloed leger -5, leger -10, stabiliteit -4, organisatie -15", effect: (tx, id) => {
        tx.add(id, "invloed.leger", -5, "Zuivering van de legertop", "situatie");
        tx.add(id, "factie.leger", -10, "Zuivering van de legertop", "situatie");
        tx.add(id, "stabiliteit", -4, "Zuivering van de legertop", "situatie");
        tx.add(id, "leger.organisatie", -15, "Zuivering van de legertop", "situatie");
      } },
      { id: "negeren", label: "Negeren", uitleg: "Zakt het leger onder 25, dan volgt onrust in het leger", effect: () => {} },
    ],
    standaard: "negeren",
    computer: "budget",
  },
  {
    id: "vluchtelingen",
    wachttijd: 18,
    wanneer: (s, c) => {
      const buur = Object.keys(s.landen).find((x) => x !== c.id && !vijanden(s, c.id, x) && oorlogOpEigenGrond(s, x) && s.oorlogen.some((w) => w.verdedigers.includes(x)) &&
        buurlanden(s, c.id).has(x));
      return buur ? { titel: `Vluchtelingen uit ${s.landen[buur]!.naam}`, tekst: `De oorlog in ${s.landen[buur]!.naam} drijft mensen over de grens.`, data: { van: buur } } : null;
    },
    opties: (_s, c) => [
      { id: "opvangen", label: "Opvangen", uitleg: `Kas -${pct(bbpTotaal(c) * 0.002)} mld, reserve +50k, nationalisten -4, minderheden +3, vertrouwen van het buurland +10`, effect: (tx, id, sit) => {
        tx.add(id, "kas", -bbpTotaal(tx.land(id)) * 0.002, "Opvang van vluchtelingen", "situatie");
        tx.add(id, "leger.mankracht", 50, "Vluchtelingen melden zich", "situatie");
        tx.add(id, "factie.nationalisten", -4, "Opvang van vluchtelingen", "situatie");
        tx.add(id, "factie.minderheden", 3, "Opvang van vluchtelingen", "situatie");
        tx.add(String(sit.data?.van), `vertrouwen.${id}`, 10, "Nam onze vluchtelingen op", "diplomatie");
        onthoud(tx, String(sit.data?.van), id, "Nam onze vluchtelingen op", 5);
      } },
      { id: "grens_dicht", label: "Grens dicht", uitleg: "Nationalisten +5, minderheden -5, reputatie -3", effect: (tx, id) => {
        tx.add(id, "factie.nationalisten", 5, "Grens gesloten voor vluchtelingen", "situatie");
        tx.add(id, "factie.minderheden", -5, "Grens gesloten voor vluchtelingen", "situatie");
        tx.add(id, "reputatie", -3, "Grens gesloten voor vluchtelingen", "situatie");
      } },
    ],
    standaard: "opvangen",
    computer: "opvangen",
  },
  {
    id: "energiecrisis",
    wachttijd: 12,
    wanneer: (_s, c) => (c.tekorten.olie - c.basis.tekorten.olie > 0.15 ? { titel: "Energiecrisis", tekst: `Er komt ${(c.tekorten.olie * 100).toFixed(0)}% te weinig olie en brandstof binnen. De prijzen aan de pomp schieten omhoog.` } : null),
    opties: (_s, c) => [
      { id: "subsidie", label: "Energieprijzen subsidiëren", uitleg: `Kas -${pct(bbpTotaal(c) * 0.005)} mld, werknemers +4, inflatie -0,5`, effect: (tx, id) => {
        tx.add(id, "kas", -bbpTotaal(tx.land(id)) * 0.005, "Energiesubsidie", "situatie");
        tx.add(id, "factie.werknemers", 4, "Energiesubsidie", "situatie");
        tx.add(id, "inflatie", -0.5, "Energiesubsidie", "situatie");
      } },
      { id: "rantsoen", label: "Brandstof rantsoeneren", uitleg: "Stabiliteit -3, bedrijfsleven -3, inflatie -1", effect: (tx, id) => {
        tx.add(id, "stabiliteit", -3, "Brandstofrantsoen", "situatie");
        tx.add(id, "factie.bedrijfsleven", -3, "Brandstofrantsoen", "situatie");
        tx.add(id, "inflatie", -1, "Brandstofrantsoen", "situatie");
      } },
      { id: "niets", label: "De markt laten werken", uitleg: "Inflatie +1,5, werknemers -4", effect: (tx, id) => {
        tx.add(id, "inflatie", 1.5, "Energieprijzen stijgen", "situatie");
        tx.add(id, "factie.werknemers", -4, "Energieprijzen stijgen", "situatie");
      } },
    ],
    standaard: "niets",
    computer: "subsidie",
  },
  {
    id: "schandaal",
    wachttijd: 18,
    wanneer: (_s, c) => (c.regering === "democratie" && c.metrics.legitimiteit < 40 ? { titel: "Schandaal rond een minister", tekst: `De pers onthult belangenverstrengeling. Legitimiteit staat op ${c.metrics.legitimiteit.toFixed(0)}.` } : null),
    opties: () => [
      { id: "ontslaan", label: "De minister ontslaan", uitleg: "Politiek kapitaal -3, legitimiteit +4", effect: (tx, id) => {
        tx.add(id, "politiekKapitaal", -3, "Minister ontslagen", "situatie");
        tx.add(id, "legitimiteit", 4, "Minister ontslagen", "situatie");
      } },
      { id: "onderzoek", label: "Onafhankelijk onderzoek", uitleg: "Politiek kapitaal -1, legitimiteit +1", effect: (tx, id) => {
        tx.add(id, "politiekKapitaal", -1, "Onderzoek naar het schandaal", "situatie");
        tx.add(id, "legitimiteit", 1, "Onderzoek naar het schandaal", "situatie");
      } },
      { id: "ontkennen", label: "Ontkennen", uitleg: "Legitimiteit -5", effect: (tx, id) => tx.add(id, "legitimiteit", -5, "Schandaal ontkend", "situatie") },
    ],
    standaard: "ontkennen",
    computer: "ontslaan",
  },
  {
    id: "coalitiecrisis",
    wachttijd: 12,
    wanneer: (_s, c) => {
      const p = c.parlement.find((x) => x.inRegering && c.facties[x.factie].tevredenheid < 30);
      return p ? { titel: `${p.naam} dreigen de coalitie te verlaten`, tekst: `Hun achterban (${p.factie}) zit op ${c.facties[p.factie].tevredenheid.toFixed(0)}. Zonder hen heeft de coalitie ${c.parlement.filter((x) => x.inRegering && x !== p).reduce((s, x) => s + x.zetels, 0)} van de 150 zetels.`, data: { factie: p.factie } } : null;
    },
    opties: (_s, _c, data): Optie[] => [
      { id: "concessie", label: "Concessies doen", uitleg: `Politiek kapitaal -4, ${String(data?.factie)} +6`, effect: (tx, id, sit) => {
        tx.add(id, "politiekKapitaal", -4, "Concessies aan een coalitiepartner", "situatie");
        tx.add(id, `factie.${String(sit.data?.factie)}` as never, 6, "Concessies aan een coalitiepartner", "situatie");
      } },
      { id: "laten_gaan", label: "Laat ze gaan", uitleg: "De partij verlaat de coalitie", effect: (tx, id, sit) => {
        const p = tx.land(id).parlement.find((x) => x.factie === sit.data?.factie);
        if (p) p.inRegering = false;
        tx.event(id, `${p?.naam ?? "De partij"} verlaat de coalitie.`);
      } },
    ],
    standaard: "laten_gaan",
    computer: "concessie",
  },
  {
    id: "vredesvoorstel",
    wachttijd: 6,
    wanneer: (s, c) => {
      if (s.speler !== c.id) return null;
      for (const x of Object.keys(s.landen)) {
        if (!vijanden(s, c.id, x) || x === s.speler) continue;
        const X = s.landen[x]!;
        const verliest = kracht(X) < kracht(c) * 0.7 || X.metrics.oorlogssteun < 25;
        if (verliest && dealwaarde(s, c.id, x, [{ soort: "vrede", regios: [], herstel: 0 }]).akkoord) {
          return { titel: `${X.naam} vraagt om vrede`, tekst: `${X.naam} (oorlogssteun ${X.metrics.oorlogssteun.toFixed(0)}) stelt een witte vrede voor: alle bezette gebieden tussen jullie terug.`, data: { van: x } };
        }
      }
      return null;
    },
    opties: (s, _c, data) => [
      { id: "aanvaarden", label: "Witte vrede aanvaarden", uitleg: "De oorlog met dit land stopt, bezet gebied gaat terug", effect: (tx, id, sit) => {
        const x = String(sit.data?.van);
        if (vijanden(tx.state, id, x)) sluitVrede(tx, id, x, [], 0);
      } },
      { id: "weigeren", label: "Weigeren en doorvechten", uitleg: `${s.landen[String(data?.van)]?.naam ?? "Zij"} vechten door`, effect: () => {} },
    ],
    standaard: "weigeren",
    computer: null,
  },
  {
    id: "pactaanbod",
    wachttijd: 24,
    wanneer: (s, c) => {
      if (s.speler !== c.id) return null;
      for (const x of Object.keys(s.landen).sort()) {
        if (x === c.id || vijanden(s, c.id, x) || heeftVerdrag(s, c.id, x, "nonagressie") || heeftVerdrag(s, c.id, x, "alliantie")) continue;
        const r = s.landen[x]!.relaties[c.id];
        if (r && r.angst > 60 && r.vertrouwen > 30) {
          return { titel: `${s.landen[x]!.naam} stelt een niet-aanvalsverdrag voor`, tekst: `${s.landen[x]!.naam} vreest je (angst ${r.angst.toFixed(0)}) en wil zekerheid.`, data: { van: x } };
        }
      }
      return null;
    },
    opties: () => [
      { id: "tekenen", label: "Tekenen", uitleg: "Niet-aanvalsverdrag; breken kost later 20 reputatie", effect: (tx, id, sit) => voerDealUit(tx, String(sit.data?.van), id, [{ soort: "nonagressie" }]) },
      { id: "weigeren", label: "Weigeren", uitleg: "Hun vertrouwen in jou -5", effect: (tx, id, sit) => tx.add(String(sit.data?.van), `vertrouwen.${id}`, -5, "Voorstel geweigerd", "diplomatie") },
    ],
    standaard: "weigeren",
    computer: null,
  },
  {
    id: "hulpvraag",
    wachttijd: 12,
    wanneer: (s, c) => {
      if (s.speler !== c.id) return null;
      for (const t of s.verdragen) {
        if (t.type !== "alliantie" || (t.a !== c.id && t.b !== c.id)) continue;
        const bg = t.a === c.id ? t.b : t.a;
        const w = s.oorlogen.find((o) => o.verdedigers.includes(bg) && !o.verdedigers.includes(c.id) && !o.aanvallers.includes(c.id));
        if (w) return { titel: `${s.landen[bg]!.naam} vraagt om hulp`, tekst: `Bondgenoot ${s.landen[bg]!.naam} is aangevallen door ${w.aanvallers.map((a) => s.landen[a]!.naam).join(", ")}.`, data: { van: bg, oorlog: w.id } };
      }
      return null;
    },
    opties: () => [
      { id: "meedoen", label: "Meevechten", uitleg: "Je gaat mee de oorlog in als verdediger", effect: (tx, id, sit) => {
        const w = tx.state.oorlogen.find((o) => o.id === sit.data?.oorlog);
        if (w && !w.verdedigers.includes(id)) w.verdedigers.push(id);
        tx.event(id, `We vechten mee aan de kant van ${tx.state.landen[String(sit.data?.van)]!.naam}.`);
      } },
      { id: "weigeren", label: "Weigeren", uitleg: "Vertrouwen van de bondgenoot -20, reputatie -5", effect: (tx, id, sit) => {
        tx.add(String(sit.data?.van), `vertrouwen.${id}`, -20, "Liet ons in de steek", "diplomatie");
        tx.add(id, "reputatie", -5, "Bondgenoot in de steek gelaten", "diplomatie");
        onthoud(tx, String(sit.data?.van), id, "Liet ons in de steek toen we werden aangevallen", -12);
      } },
    ],
    standaard: "weigeren",
    computer: null,
  },
];

export function situatieOpties(state: WorldState, sit: Situation): Optie[] {
  const k = KAARTEN.find((x) => x.id === sit.kaart);
  const c = state.landen[sit.land];
  return k && c ? k.opties(state, c, sit.data) : [];
}

export function kiesOptie(tx: Tx, sit: Situation, optie: string): void {
  const o = situatieOpties(tx.state, sit).find((x) => x.id === optie);
  if (!o) return;
  o.effect(tx, sit.land, sit);
  tx.event(sit.land, `${sit.titel}: gekozen voor "${o.label}".`);
  tx.state.situaties = tx.state.situaties.filter((x) => x.id !== sit.id);
}

/** Nieuwe kaarten, verlopen kaarten (standaardkeuze), en meteen beslissen voor computerlanden. */
export function situatiefase(tx: Tx): void {
  const s = tx.state;
  for (const sit of [...s.situaties]) if (sit.deadline <= s.beurt) kiesOptie(tx, sit, sit.standaard);
  for (const id of Object.keys(s.landen).sort()) {
    const c = s.landen[id]!;
    if (c.slaapt) continue;
    let nieuw = 0;
    for (const k of KAARTEN) {
      if (nieuw >= 2) break;
      if ((c.wachttijd[k.id] ?? -1) > s.beurt) continue;
      if (s.situaties.some((x) => x.land === id && x.kaart === k.id)) continue;
      if (id !== s.speler && k.computer === null) continue;
      const w = k.wanneer(s, c);
      if (!w) continue;
      c.wachttijd[k.id] = s.beurt + k.wachttijd;
      const sit: Situation = {
        id: tx.nieuwId("sit"), kaart: k.id, land: id, titel: w.titel, tekst: w.tekst,
        opties: k.opties(s, c, w.data).map(({ id: oid, label, uitleg }) => ({ id: oid, label, uitleg })),
        standaard: k.standaard, deadline: s.beurt + 2, ...(w.data ? { data: w.data } : {}),
      };
      nieuw++;
      if (id === s.speler) {
        s.situaties.push(sit);
        tx.event(id, `Beslissing nodig: ${w.titel} (${sit.opties.map((o) => o.label).join(" / ")}).`);
      } else {
        s.situaties.push(sit);
        kiesOptie(tx, sit, k.computer!);
      }
    }
  }
}

// ── Besluiten: vaste ingrepen die alleen beschikbaar zijn als de situatie erom vraagt ──

export interface Besluit {
  id: string;
  naam: string;
  uitleg: string;
  kostPK: number;
  wachttijd: number;
  beschikbaar: (s: WorldState, c: Country) => string | null; // null = mag, anders de reden
  effect: (tx: Tx, id: CountryId) => void;
}

export const BESLUITEN: Besluit[] = [
  {
    id: "noodtoestand", naam: "Noodtoestand afkondigen", kostPK: 0, wachttijd: 24,
    uitleg: "Politiek kapitaal +10, legitimiteit -10 (democratie -15), stabiliteit trekt 6 maanden 12 punten hoger",
    beschikbaar: (_s, c) => (c.metrics.stabiliteit < 30 ? null : `Pas als de stabiliteit onder 30 zakt (nu ${c.metrics.stabiliteit.toFixed(0)}).`),
    effect: (tx, id) => {
      const c = tx.land(id);
      tx.add(id, "politiekKapitaal", 10, "Noodtoestand", "besluit");
      tx.add(id, "legitimiteit", c.regering === "democratie" ? -15 : -10, "Noodtoestand", "besluit");
      tx.state.modifiers.push({ id: tx.nieuwId("nood"), land: id, naam: "Noodtoestand", oorzaak: "Besluit", stabiliteitsdoel: 12, tot: { beurt: tx.state.beurt + 6 } });
    },
  },
  {
    id: "oorlogsobligaties", naam: "Oorlogsobligaties", kostPK: 3, wachttijd: 12,
    uitleg: "Leen 3% van het bbp bij de eigen bevolking, zonder risico-opslag; werknemers -2",
    beschikbaar: (s, c) => (inOorlog(s, c.id) ? null : "Alleen in oorlog."),
    effect: (tx, id) => {
      const c = tx.land(id);
      leen(tx, id, bbpTotaal(c) * 0.03, Math.max(0.5, c.vast.basisrente + c.metrics.inflatie), "Oorlogsobligaties");
      tx.add(id, "factie.werknemers", -2, "Oorlogsobligaties", "besluit");
    },
  },
  {
    id: "rantsoenering", naam: "Rantsoenering", kostPK: 5, wachttijd: 24,
    uitleg: "Inflatie -3, stabiliteit -4, industriegroei +1,5%-punt per jaar gedurende 12 maanden",
    beschikbaar: (s, c) => (inOorlog(s, c.id) ? null : "Alleen in oorlog."),
    effect: (tx, id) => {
      tx.add(id, "inflatie", -3, "Rantsoenering", "besluit");
      tx.add(id, "stabiliteit", -4, "Rantsoenering", "besluit");
      tx.state.modifiers.push({ id: tx.nieuwId("rantsoen"), land: id, naam: "Rantsoenering", oorzaak: "Besluit", groei: { industrie: 1.5 }, tot: { beurt: tx.state.beurt + 12 } });
    },
  },
  {
    id: "mobilisatie", naam: "Algemene mobilisatie", kostPK: 8, wachttijd: 24,
    uitleg: "Reserve +50% van het maximum, werknemers -5, dienstengroei -1%-punt per jaar gedurende 12 maanden",
    beschikbaar: (s, c) => (inOorlog(s, c.id) || Object.values(c.relaties).some((r) => r.angst > 70) ? null : "Alleen in oorlog of bij een grote dreiging (angst boven 70)."),
    effect: (tx, id) => {
      tx.add(id, "leger.mankracht", mankrachtMax(tx.state, id) * 0.5, "Algemene mobilisatie", "besluit");
      tx.add(id, "factie.werknemers", -5, "Algemene mobilisatie", "besluit");
      tx.state.modifiers.push({ id: tx.nieuwId("mob"), land: id, naam: "Mobilisatie", oorzaak: "Besluit", groei: { diensten: -1 }, tot: { beurt: tx.state.beurt + 12 } });
    },
  },
  {
    id: "pensioenhervorming", naam: "Pensioenhervorming (pensioenleeftijd omhoog)", kostPK: 10, wachttijd: 60,
    uitleg: "Vergrijzingskosten -1,5% van het bbp, werknemers -8, stabiliteit -3",
    beschikbaar: (_s, c) => (c.metrics.vergrijzing >= 0.5 ? null : `Pas zinvol als de vergrijzingskosten oplopen (nu ${c.metrics.vergrijzing.toFixed(1)}% bbp, minstens 0,5).`),
    effect: (tx, id) => {
      tx.add(id, "vergrijzing", -1.5, "Pensioenhervorming", "besluit");
      tx.add(id, "factie.werknemers", -8, "Pensioenhervorming", "besluit");
      tx.add(id, "stabiliteit", -3, "Pensioenhervorming", "besluit");
    },
  },
  {
    id: "privatisering", naam: "Staatsbedrijven verkopen", kostPK: 6, wachttijd: 60,
    uitleg: "Schuld -2% van het bbp, werknemers -6, bedrijfsleven +6",
    beschikbaar: () => null,
    effect: (tx, id) => {
      tx.add(id, "schuld", -bbpTotaal(tx.land(id)) * 0.02, "Privatisering", "besluit");
      tx.add(id, "factie.werknemers", -6, "Privatisering", "besluit");
      tx.add(id, "factie.bedrijfsleven", 6, "Privatisering", "besluit");
    },
  },
  {
    id: "investeringsplan", naam: "Nationaal investeringsplan", kostPK: 5, wachttijd: 36,
    uitleg: "Kost 1% van het bbp, alle sectoren +0,5%-punt groei gedurende 24 maanden, bedrijfsleven +3",
    beschikbaar: () => null,
    effect: (tx, id) => {
      tx.add(id, "kas", -bbpTotaal(tx.land(id)) * 0.01, "Nationaal investeringsplan", "besluit");
      tx.add(id, "factie.bedrijfsleven", 3, "Nationaal investeringsplan", "besluit");
      tx.state.modifiers.push({ id: tx.nieuwId("invest"), land: id, naam: "Investeringsplan", oorzaak: "Besluit", groei: { landbouw: 0.5, industrie: 0.5, diensten: 0.5, grondstoffen: 0.5 }, tot: { beurt: tx.state.beurt + 24 } });
    },
  },
];

export function besluitStatus(state: WorldState, id: CountryId, b: Besluit): string | null {
  const c = state.landen[id]!;
  if ((c.wachttijd[`besluit.${b.id}`] ?? -1) > state.beurt) return `Kan pas weer over ${(c.wachttijd[`besluit.${b.id}`]! - state.beurt)} maanden.`;
  return b.beschikbaar(state, c);
}

export { gecapituleerd };
