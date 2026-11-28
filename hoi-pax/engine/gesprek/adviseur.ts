// De adviseur: maakt van een ruw idee een professionele regeringsverklaring en een plan met
// concrete acties en diplomatie. Werkt zonder AI (herkenning op trefwoorden en landnamen);
// met AI mag alleen de tekst mooier worden, het plan blijft van de engine.

import type { Order } from "../orders/orders.js";
import type { CountryId, WorldState } from "../core/types.js";
import { normaliseer } from "./chat.js";

export interface Planstap {
  order: Order;
  waarom: string;
  /** Niet nodig voor het doel, en met een prijs (reputatie, bondgenoten). */
  optioneel?: boolean;
}

export interface Advies {
  /** Wat de adviseur in de tekst herkende. */
  herkend: string[];
  /** De professionele tekst, klaar om uit te spreken of te sturen. */
  verklaring: string;
  /** Alleen de kern (zonder kop en ondertekening): voor een chatbericht. */
  kern: string;
  plan: Planstap[];
  /** Eerlijke waarschuwingen over gevolgen. */
  let_op: string[];
}

const MAANDEN = ["januari", "februari", "maart", "april", "mei", "juni", "juli", "augustus", "september", "oktober", "november", "december"];

/** Landen die in de tekst genoemd worden (op naam of code). */
export function genoemdeLanden(state: WorldState, tekst: string, behalve?: CountryId): CountryId[] {
  const t = ` ${normaliseer(tekst).replace(/[,.]/g, " ")} `;
  const uit: CountryId[] = [];
  for (const c of Object.values(state.landen)) {
    if (c.id === behalve) continue;
    const naam = normaliseer(c.naam);
    // Ook bijvoeglijke vormen en korte namen: "russische" → rusland, "amerika" → VS.
    const vormen = [naam, naam.replace(/(land|ije|ie|e)$/, ""), ...(EXTRA_NAMEN[c.id] ?? [])].filter((v) => v.length >= 4);
    if (vormen.some((v) => t.includes(` ${v}`)) || new RegExp(`\\s${c.id.toLowerCase()}\\s`).test(t)) uit.push(c.id);
  }
  return uit;
}

const EXTRA_NAMEN: Record<string, string[]> = {
  VS: ["amerika", "amerikaans", "usa", "verenigde staten"],
  VK: ["engeland", "brits", "groot-brittannie", "uk"],
  RU: ["russisch", "moskou", "kremlin"],
  CN: ["chinees", "peking", "beijing"],
  UA: ["oekraiens", "kyiv", "kiev"],
  DE: ["duits", "berlijn"],
  FR: ["frans", "parijs"],
  IL: ["israelisch"],
  IR: ["iraans", "teheran"],
};

const heeft = (t: string, ...w: string[]) => w.some((x) => t.includes(x));

/** Ruwe tekst → advies. */
export function adviseer(state: WorldState, speler: CountryId, tekst: string): Advies {
  const c = state.landen[speler]!;
  const t = ` ${normaliseer(tekst)} `;
  const landen = genoemdeLanden(state, tekst, speler);
  const herkend: string[] = [];
  const plan: Planstap[] = [];
  const let_op: string[] = [];
  const zinnen: string[] = [];

  const datum = `${MAANDEN[state.maand - 1]} ${state.jaar}`;
  const inOorlog = state.oorlogen.some((w) => w.aanvallers.includes(speler) || w.verdedigers.includes(speler));
  const eigenEmbargos = state.embargos.filter((e) => e.van === speler);
  const bondgenoten = state.verdragen.filter((v) => (v.type === "alliantie" || v.type === "garantie") && (v.a === speler || v.b === speler)).map((v) => ({ id: v.a === speler ? v.b : v.a, type: v.type }));

  // ── neutraliteit ──
  if (heeft(t, "neutra", "geen kant", "niks te maken", "niets te maken", "buiten de oorlog", "buiten conflicten", "afzijdig")) {
    herkend.push("neutraliteit");
    const regel = `${c.naam} verklaart zich neutraal in alle lopende conflicten en neemt geen deel aan oorlogshandelingen of sanctieregimes.`;
    zinnen.push(
      `De regering van ${c.naam} verklaart met ingang van ${datum} haar volledige en duurzame neutraliteit.`,
      `${c.naam} neemt geen deel aan gewapende conflicten, stelt zijn grondgebied niet ter beschikking aan strijdende partijen en sluit zich niet aan bij sanctieregimes tegen welke staat dan ook.`,
      `Wij blijven openstaan voor vreedzaam overleg, handel en humanitaire samenwerking met alle landen, op basis van wederzijds respect en het internationaal recht.`,
    );
    plan.push({ order: { type: "verklaring", soort: "neutraliteit", tekst: regel }, waarom: "De verklaring zelf: minder dreiging naar iedereen; bondgenoten vertrouwen je iets minder." });
    if (inOorlog) let_op.push("Je bent zelf in oorlog. Neutraliteit is pas geloofwaardig na vrede; het spel weigert de verklaring tot dan.");
    if (heeft(t, "sanctie", "embargo") || eigenEmbargos.length) {
      for (const e of eigenEmbargos) plan.push({ order: { type: "embargo", doel: e.tegen, aan: false }, waarom: `Je eigen embargo tegen ${state.landen[e.tegen]?.naam ?? e.tegen} opheffen: past bij "geen sancties".` });
      if (eigenEmbargos.some((e) => e.basis)) let_op.push("Een deel van die embargo's zijn westerse sancties (bv. tegen Rusland). Opheffen kost vertrouwen bij je partners en kan je EU-handel raken.");
    }
    for (const b of bondgenoten.filter((x) => x.type === "alliantie")) {
      plan.push({ order: { type: "verbreek", met: b.id, verdrag: "alliantie" }, waarom: `Alliantie met ${state.landen[b.id]?.naam} verbreken: strikte neutraliteit betekent geen militaire verplichtingen.`, optioneel: true });
    }
    if (bondgenoten.some((x) => x.type === "alliantie")) let_op.push(`Je zit in ${bondgenoten.filter((x) => x.type === "alliantie").length} allianties (bv. NAVO). Verbreken is optioneel maar kost veel reputatie (-15 per verdrag) en vertrouwen; zonder verbreken blijft je neutraliteit vooral een woord.`);
  }

  // ── steun / veroordeling ──
  const doel = landen[0];
  if (doel && heeft(t, "steun", "solidair", "sta achter", "staan achter", "bondgenoot van", "aan de zijde")) {
    const n = state.landen[doel]!.naam;
    herkend.push(`steun aan ${n}`);
    zinnen.push(`${c.naam} spreekt zijn steun en solidariteit uit met ${n} en het volk van ${n}.`);
    plan.push({ order: { type: "verklaring", soort: "steun", doel, tekst: `${c.naam} spreekt steun uit voor ${n}.` }, waarom: `${n} vertrouwt je meer; wie met ${n} in oorlog is, minder.` });
  }
  if (doel && heeft(t, "veroordeel", "afkeur", "schande", "onacceptabel", "agressie van", "protest")) {
    const n = state.landen[doel]!.naam;
    herkend.push(`veroordeling van ${n}`);
    zinnen.push(`${c.naam} veroordeelt het optreden van ${n} in de krachtigste bewoordingen en roept op tot onmiddellijke de-escalatie.`);
    plan.push({ order: { type: "verklaring", soort: "veroordeling", doel, tekst: `${c.naam} veroordeelt het optreden van ${n}.` }, waarom: `${n} vertrouwt je flink minder; zijn tegenstanders iets meer.` });
  }

  // ── vrede ──
  if (heeft(t, "vrede", "staakt-het-vuren", "staakt het vuren", "bemiddel", "de-escal", "dialoog")) {
    herkend.push("oproep tot vrede");
    zinnen.push(`Wij roepen alle strijdende partijen op de wapens neer te leggen en ${heeft(t, "bemiddel") ? `bieden onze goede diensten aan als bemiddelaar` : `de weg van onderhandelingen te kiezen`}.`);
    plan.push({ order: { type: "verklaring", soort: "vrede", tekst: `${c.naam} roept op tot vrede en onderhandelingen.` }, waarom: "Klein plus bij landen in oorlog en voor je reputatie." });
    for (const w of state.oorlogen.filter((x) => x.aanvallers.includes(speler) || x.verdedigers.includes(speler))) {
      for (const v of [...w.aanvallers, ...w.verdedigers].filter((x) => x !== speler && !w[w.aanvallers.includes(speler) ? "aanvallers" : "verdedigers"].includes(x))) {
        plan.push({ order: { type: "voorstel", aan: v, clausules: [{ soort: "vrede", regios: [], herstel: 0 }] }, waarom: `Je bent zelf in oorlog met ${state.landen[v]?.naam}: een formeel vredesvoorstel (witte vrede).` });
      }
    }
  }

  // ── handel ──
  if (heeft(t, "handel", "vrijhandel", "investering", "economische samenwerking", "markt open")) {
    herkend.push("open voor handel");
    zinnen.push(`${c.naam} staat open voor handel en investeringen met alle landen die de regels van eerlijke handel respecteren.`);
    plan.push({ order: { type: "verklaring", soort: "handel", tekst: `${c.naam} staat open voor handel met iedereen.` }, waarom: "Kleine plus bij handelspartners en het bedrijfsleven." });
    for (const l of landen.filter((x) => !state.verdragen.some((v) => v.type === "handelsverdrag" && ((v.a === speler && v.b === x) || (v.b === speler && v.a === x))))) {
      plan.push({ order: { type: "voorstel", aan: l, clausules: [{ soort: "handelsverdrag" }] }, waarom: `Handelsverdrag voorstellen aan ${state.landen[l]?.naam}.` });
    }
  }

  // ── sancties tegen iemand ──
  if (doel && heeft(t, "sanctie", "embargo", "boycot") && !herkend.includes("neutraliteit")) {
    const n = state.landen[doel]!.naam;
    const al = state.embargos.some((e) => e.van === speler && e.tegen === doel);
    const opheffen = heeft(t, "ophef", "opheffen", "stoppen met", "geen sancties", "weg met");
    herkend.push(opheffen ? `sancties tegen ${n} opheffen` : `sancties tegen ${n}`);
    zinnen.push(opheffen ? `${c.naam} heft de beperkende maatregelen tegen ${n} op, in de verwachting dat dit de weg naar dialoog opent.` : `${c.naam} stelt beperkende economische maatregelen in tegen ${n}.`);
    if (opheffen ? al : !al) plan.push({ order: { type: "embargo", doel, aan: !opheffen }, waarom: opheffen ? `Embargo tegen ${n} opheffen.` : `Embargo tegen ${n} instellen: kost je zelf ook handel.` });
  }

  // Niets herkend: alleen de tekst netjes maken.
  if (!zinnen.length) zinnen.push(netjes(tekst));

  const verklaringTekst = [`Verklaring van de regering van ${c.naam}`, `${datum}`, "", ...zinnen, "", `Namens de regering van ${c.naam}.`].join("\n");
  return { herkend, verklaring: verklaringTekst, kern: zinnen.join(" "), plan, let_op };
}

/** Maakt een ruwe zin netjes: hoofdletter, interpunctie, geen spreektaal. */
export function netjes(tekst: string): string {
  let t = tekst.trim().replace(/\s+/g, " ");
  const vervang: [RegExp, string][] = [
    [/\bniks\b/gi, "niets"], [/\bgwn\b/gi, "gewoon"], [/\bff\b/gi, "even"], [/\bwnt\b/gi, "want"], [/\bmn\b/gi, "mijn"], [/\bzn\b/gi, "zijn"],
  ];
  for (const [a, b] of vervang) t = t.replace(a, b);
  t = t.charAt(0).toUpperCase() + t.slice(1);
  if (!/[.!?]$/.test(t)) t += ".";
  return t;
}
