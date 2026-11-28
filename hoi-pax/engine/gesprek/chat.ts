// Gesprekken zonder vaste knoppen. De speler schrijft vrij; dit bestand leest daar een keuze of
// een voorstel uit en schrijft een antwoord dat klopt met de berekening van de engine.
// Werkt zonder AI (trefwoorden + dealwaarde). Met AI mag de toon mooier worden, de uitkomst niet.

import type { Clausule } from "../diplomacy/diplomacy.js";
import { dealwaarde, heeftVerdrag } from "../diplomacy/diplomacy.js";
import { embargoTussen, vijanden } from "../industry/industry.js";
import type { CountryId, Situation, SituationOption, WorldState } from "../core/types.js";

/** Kleine letters, zonder accenten, alleen letters/cijfers en spaties. */
export function normaliseer(t: string): string {
  return t.toLowerCase().normalize("NFD").replace(/[̀-ͯ]/g, "").replace(/[^a-z0-9,.\s-]/g, " ").replace(/\s+/g, " ").trim();
}

/** Vaste (deterministische) keuze uit varianten op basis van de tekst, voor wat afwisseling. */
function variant<T>(lijst: T[], sleutel: string): T {
  let h = 0;
  for (let i = 0; i < sleutel.length; i++) h = (h * 31 + sleutel.charCodeAt(i)) >>> 0;
  return lijst[h % lijst.length]!;
}

// ── Situaties ────────────────────────────────────────────────────────────

/** Woorden die op een optie wijzen, per optie-id. Woordstammen: "verbied" vangt ook "verbieden". */
const OPTIE_WOORDEN: Record<string, string[]> = {
  toegeven: ["toegeven", "geef toe", "looneis", "loonsverhoging", "verhoog de lonen", "betaal", "inwillig", "akkoord met de bond", "geef ze"],
  onderhandelen: ["onderhandel", "overleg", "praten", "gesprek", "compromis", "aan tafel", "middenweg", "sociaal akkoord"],
  onderdrukken: ["verbied", "verbod", "onderdruk", "breek de staking", "politie", "hard optreden", "illegaal"],
  niets: ["niets", "negeer", "afwachten", "wacht", "laat maar", "doe niks", "niks doen", "laat het"],
  imf: ["imf", "monetair fonds", "noodsteun", "steunprogramma", "lening van"],
  herstructureren: ["herstructur", "wanbetaling", "afschrijv", "haircut", "niet terugbetalen", "schuld kwijt"],
  doorgaan: ["doorgaan", "zoals nu", "volhouden", "niks veranderen", "gewoon door"],
  hervorming: ["munthervorming", "nieuwe munt", "hervorm", "nullen schrappen", "stabiliseer de munt"],
  budget: ["budget", "meer geld", "defensie omhoog", "verhoog defensie", "investeer in het leger", "geef het leger"],
  zuivering: ["vervang", "ontsla", "zuiver", "legertop", "generaals", "nieuwe leiding"],
  negeren: ["negeer", "niets", "afwachten", "laat maar"],
  opvangen: ["opvang", "vang", "welkom", "humanitair", "toelaten", "binnenlaten", "helpen"],
  grens_dicht: ["grens dicht", "sluit de grens", "tegenhouden", "weigeren", "terugsturen", "niet binnen"],
  subsidie: ["subsid", "prijsplafond", "compens", "energietoeslag", "steun huishoudens"],
  rantsoen: ["rantsoen", "rantsoeneer", "beperk", "bonnen", "verdeel"],
  ontslaan: ["ontsla", "ontslag", "weg met", "aftreden", "laten gaan"],
  onderzoek: ["onderzoek", "commissie", "uitzoeken", "onafhankelijk"],
  ontkennen: ["ontken", "niet waar", "nepnieuws", "leugen", "klopt niet"],
  concessie: ["concessie", "toezegging", "tegemoetkom", "geef ze wat", "geld", "beloof"],
  laten_gaan: ["laat ze gaan", "laat gaan", "prima", "stap maar uit", "niet nodig"],
  aanvaarden: ["aanvaard", "vrede", "accepteer", "akkoord", "stoppen", "ja"],
  weigeren: ["weiger", "nee", "doorvechten", "niet akkoord", "afwijzen", "nooit"],
  tekenen: ["teken", "akkoord", "ja", "accepteer", "graag", "doen"],
  meedoen: ["meevecht", "help", "steun", "bondgenoot", "doe mee", "sta naast", "ja", "troepen"],
};

export interface Interpretatie {
  optie: string | null;
  zeker: boolean;
  /** Voor elke optie de score; handig voor uitleg en tests. */
  scores: Record<string, number>;
}

/** Leest uit vrije tekst welke van de opties de speler bedoelt. */
export function kiesUitTekst(opties: SituationOption[], tekst: string): Interpretatie {
  const t = ` ${normaliseer(tekst).replace(/[,.]/g, " ").replace(/\s+/g, " ")} `;
  const scores: Record<string, number> = {};
  const ontkend = /\b(niet|geen|nooit)\b/.test(t);
  for (const o of opties) {
    let s = 0;
    const woorden = [...(OPTIE_WOORDEN[o.id] ?? []), ...normaliseer(o.label).split(" ").filter((w) => w.length > 4)];
    for (const w of woorden) {
      const n = normaliseer(w);
      if (!n) continue;
      // Korte woorden ("ja", "nee") alleen als heel woord; langere ook als woordstam.
      if (n.length <= 3 ? t.includes(` ${n} `) : t.includes(` ${n}`)) s += n.includes(" ") ? 3 : 2;
    }
    // "niet verbieden" telt niet als verbieden.
    if (ontkend && woorden.some((w) => new RegExp(`\\b(niet|geen|nooit)\\s+(\\w+\\s+)?${normaliseer(w).split(" ")[0]}`).test(t))) s -= 4;
    scores[o.id] = s;
  }
  const rang = Object.entries(scores).sort((a, b) => b[1] - a[1]);
  const [eerste, tweede] = rang;
  if (!eerste || eerste[1] <= 0) return { optie: null, zeker: false, scores };
  const zeker = !tweede || eerste[1] - tweede[1] >= 2;
  return { optie: eerste[0], zeker, scores };
}

/** Wie er aan de andere kant van een situatie zit (voor de chatweergave). */
export function situatieAfzender(sit: Situation): string {
  const AFZENDER: Record<string, string> = {
    staking: "Voorzitter van de vakbondsfederatie",
    schuldcrisis: "Minister van Financiën",
    hyperinflatie: "President van de centrale bank",
    legeronrust: "Chef-defensiestaf",
    vluchtelingen: "Minister van Binnenlandse Zaken",
    energiecrisis: "Minister van Economische Zaken",
    schandaal: "Woordvoerder van de regering",
    coalitiecrisis: "Fractievoorzitter van de coalitiepartner",
    vredesvoorstel: "Gezant van de tegenpartij",
    pactaanbod: "Ambassadeur",
    hulpvraag: "Ambassadeur van een bondgenoot",
  };
  return AFZENDER[sit.kaart] ?? "Je kabinet";
}

/** Het openingsbericht: de situatie in gewone taal, met wat er op tafel ligt (zonder knoppen). */
export function situatieOpening(sit: Situation): string {
  const richtingen = sit.opties.map((o) => o.label.charAt(0).toLowerCase() + o.label.slice(1));
  const lijst = richtingen.length > 1 ? `${richtingen.slice(0, -1).join(", ")} of ${richtingen.at(-1)}` : richtingen[0] ?? "";
  return `${sit.tekst} Wat wilt u doen? U kunt bijvoorbeeld kiezen voor: ${lijst}. Zeg het in uw eigen woorden.`;
}

/** Antwoord als de keuze onduidelijk is. */
export function vraagVerduidelijking(sit: Situation, interp: Interpretatie): string {
  const kandidaten = Object.entries(interp.scores).filter(([, s]) => s > 0).map(([id]) => sit.opties.find((o) => o.id === id)?.label.toLowerCase()).filter(Boolean);
  if (kandidaten.length >= 2) return `Ik hoor twee dingen: ${kandidaten.slice(0, 2).join(" of ")}. Wat wordt het?`;
  return variant([
    "Pardon, wat bedoelt u precies? Ik moet het kabinet een duidelijke lijn geven.",
    "Daar kan ik nog niets mee. Wat doen we concreet?",
    "Ik begrijp u niet helemaal. Zeg in één zin wat we gaan doen.",
  ], sit.id + interp.optie);
}

/** Bevestiging van de afzender na een duidelijke keuze (het effect volgt uit de engine). */
export function bevestigKeuze(sit: Situation, optie: SituationOption): string {
  return variant([
    `Begrepen: ${optie.label.toLowerCase()}. ${optie.uitleg}.`,
    `Helder. We gaan voor: ${optie.label.toLowerCase()}. Reken op: ${optie.uitleg}.`,
    `Dan doen we dat: ${optie.label.toLowerCase()}. Gevolgen: ${optie.uitleg}.`,
  ], sit.id + optie.id);
}

// ── Diplomatie ───────────────────────────────────────────────────────────

/** Leest clausules uit vrije tekst ("handelsverdrag en 5 miljard", "laten we vrede sluiten"). */
export function voorstelUitTekst(state: WorldState, speler: CountryId, ander: CountryId, tekst: string): Clausule[] {
  const t = ` ${normaliseer(tekst)} `;
  const c: Clausule[] = [];
  const heeft = (...w: string[]) => w.some((x) => t.includes(x));
  if (heeft("handelsverdrag", "handelsakkoord", "vrijhandel", "handel ", "handel,", "handel.")) c.push({ soort: "handelsverdrag" });
  if (heeft("niet-aanval", "niet aanval", "nonagressie", "aanvalspact", "elkaar niet aanvallen", "elkaar niet aan te vallen")) c.push({ soort: "nonagressie" });
  if (heeft("alliantie", "bondgenoot", "bondgenootschap", "militair verbond", "verdedigingspact")) c.push({ soort: "alliantie" });
  if (heeft("bescherm ons", "beschermen ons", "garantie voor ons", "ons beschermen", "ons verdedigen")) c.push({ soort: "garantie_voor_mij" });
  else if (heeft("garantie", "wij beschermen", "ik bescherm", "we beschermen", "beschermen jullie", "jullie beschermen")) c.push({ soort: "garantie_van_mij" });
  if (heeft("embargo", "sancties")) {
    if (state.embargos.some((e) => e.van === ander && e.tegen === speler)) c.push({ soort: "embargo_opheffen" });
  }
  if (heeft("vrede", "staakt-het-vuren", "staakt het vuren", "wapenstilstand") && vijanden(state, speler, ander)) c.push({ soort: "vrede", regios: [], herstel: 0 });
  const geld = /(\d+(?:[.,]\d+)?)\s*(mld|miljard|md)/.exec(t);
  if (geld) c.push({ soort: "geld", bedrag: Number(geld[1]!.replace(",", ".")) });
  return c;
}

/** Hoe vriendelijk of dreigend de toon is: -1 tot 1. Vriendelijkheid helpt weinig, dreigen kost. */
export function toon(tekst: string): number {
  const t = ` ${normaliseer(tekst)} `;
  let s = 0;
  for (const w of ["alstublieft", "graag", "samen", "vriend", "partner", "respect", "waardeer", "dank", "wederzijds", "gezamenlijk"]) if (t.includes(w)) s += 0.25;
  for (const w of ["anders", "dreig", "spijt krijgen", "vernietig", "oorlog", "sancties", "waarschuw", "laatste kans", "dwing", "zwak"]) if (t.includes(w)) s -= 0.35;
  return Math.max(-1, Math.min(1, s));
}

const CLAUSULE_NAAM: Record<Clausule["soort"], string> = {
  handelsverdrag: "een handelsverdrag",
  nonagressie: "een niet-aanvalsverdrag",
  alliantie: "een alliantie",
  garantie_van_mij: "jullie bescherming",
  garantie_voor_mij: "onze bescherming voor jullie",
  geld: "geld",
  embargo_opheffen: "het opheffen van ons embargo",
  vrede: "vrede",
};

export interface Chatantwoord {
  antwoord: string;
  overtuiging: number;
  samenvatting: string;
  /** Een voorstel dat de speler kan indienen; akkoord = de engine zegt nu ja. */
  voorstel: { clausules: Clausule[]; akkoord: boolean } | null;
}

/** Wat de andere regering zou tekenen, als hint wanneer de speler niets concreets vraagt. */
function watKanWel(state: WorldState, speler: CountryId, ander: CountryId): Clausule["soort"][] {
  const kan: Clausule["soort"][] = [];
  for (const soort of ["handelsverdrag", "nonagressie", "alliantie"] as const) {
    if (soort === "handelsverdrag" && (heeftVerdrag(state, speler, ander, "handelsverdrag") || embargoTussen(state, speler, ander))) continue;
    if (heeftVerdrag(state, speler, ander, soort)) continue;
    if (dealwaarde(state, speler, ander, [{ soort }]).akkoord) kan.push(soort);
  }
  return kan;
}

/** Antwoord van een regering zonder AI: volgt de dealwaarde, dus het klopt met wat er later gebeurt. */
export function antwoordOffline(state: WorldState, ander: CountryId, speler: CountryId, tekst: string): Chatantwoord {
  const t = state.landen[ander]!;
  const p = state.landen[speler]!;
  const rel = t.relaties[speler] ?? { vertrouwen: 50, angst: 10 };
  const overtuiging = toon(tekst);
  const clausules = voorstelUitTekst(state, speler, ander, tekst);
  const sleutel = `${state.beurt}${ander}${tekst}`;
  const kil = rel.vertrouwen < 30;
  const aanhef = kil ? variant(["Wij nemen nota van uw woorden.", "U vraagt veel, gezien het verleden.", "Laten we zakelijk blijven."], sleutel)
    : rel.vertrouwen > 65 ? variant(["Altijd goed u te spreken.", "Fijn dat u contact zoekt, vriend.", "We luisteren graag."], sleutel)
    : variant(["Dank voor uw bericht.", "We hebben uw boodschap ontvangen.", "Goed dat we praten."], sleutel);
  const toonzin = overtuiging < -0.3 ? " Dreigementen helpen u niet." : overtuiging > 0.3 ? " We waarderen de toon." : "";

  if (clausules.length) {
    const d = dealwaarde(state, speler, ander, clausules);
    const wat = clausules.map((c) => (c.soort === "geld" ? `${c.bedrag} mld` : CLAUSULE_NAAM[c.soort])).join(" en ");
    if (d.redenen.length) {
      return { antwoord: `${aanhef} Over ${wat}: dat kan zo niet. ${d.redenen.join(" ")}${toonzin}`, overtuiging, samenvatting: `vroeg ${wat}, kon niet`, voorstel: null };
    }
    // Een gesprek mag het hoogstens een paar punten verschuiven; reken dat eerlijk mee.
    const metGesprek = d.waarde + overtuiging * 3;
    const akkoord = metGesprek >= d.drempel;
    const zwaarst = [...d.delen].sort((a, b) => a.waarde - b.waarde)[0];
    const sterkst = [...d.delen].sort((a, b) => b.waarde - a.waarde)[0];
    const antwoord = akkoord
      ? `${aanhef} ${wat.charAt(0).toUpperCase() + wat.slice(1)}: daar kunnen wij mee leven${sterkst ? `, vooral om ${sterkst.naam.charAt(0).toLowerCase()}${sterkst.naam.slice(1)}` : ""}. Dien het formeel in en we tekenen.${toonzin}`
      : `${aanhef} ${wat.charAt(0).toUpperCase() + wat.slice(1)}? Nee, nu niet.${zwaarst && zwaarst.waarde < 0 ? ` ${zwaarst.naam} weegt te zwaar.` : ""} ${metGesprek > d.drempel - 6 ? "Met iets extra's komen we misschien in de buurt." : "Daarvoor moet er eerst veel veranderen."}${toonzin}`;
    return { antwoord, overtuiging, samenvatting: `${p.naam} stelde ${wat} voor`, voorstel: { clausules, akkoord } };
  }

  const kan = watKanWel(state, speler, ander);
  const hint = kan.length ? ` Als u iets concreets wilt: ${kan.map((s) => CLAUSULE_NAAM[s]).join(" of ")} zien wij wel zitten.` : rel.angst > 60 ? " Eerlijk gezegd vertrouwen we uw bedoelingen niet." : " Op dit moment zien we geen afspraak die ons verder helpt.";
  return { antwoord: `${aanhef}${toonzin}${hint}`, overtuiging, samenvatting: `algemeen gesprek met ${p.naam}`, voorstel: null };
}

// ── Kabinet: besluiten in eigen woorden ─────────────────────────────────

const BESLUIT_WOORDEN: Record<string, string[]> = {
  noodtoestand: ["noodtoestand", "uitzonderingstoestand", "staat van beleg"],
  oorlogsobligaties: ["oorlogsobligatie", "oorlogslening", "obligaties voor de oorlog"],
  rantsoenering: ["rantsoen", "bonnen"],
  mobilisatie: ["mobilis", "roep iedereen op", "algemene opkomst"],
  pensioenhervorming: ["pensioen", "aow", "pensioenleeftijd", "langer werken"],
  privatisering: ["privatis", "staatsbedrijven verkopen", "verkoop staatsbedrijven", "verkoop de staatsbedrijven"],
  investeringsplan: ["investeringsplan", "investeringsprogramma", "groot investeren", "investeer in het land"],
};

/** Welk besluit bedoelt de speler, of null. */
export function besluitUitTekst(tekst: string): string | null {
  const t = ` ${normaliseer(tekst)} `;
  let beste: [string, number] | null = null;
  for (const [id, woorden] of Object.entries(BESLUIT_WOORDEN)) {
    const s = woorden.filter((w) => t.includes(` ${normaliseer(w)}`)).length;
    if (s > 0 && (!beste || s > beste[1])) beste = [id, s];
  }
  return beste?.[0] ?? null;
}
