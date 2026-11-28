// AI-leiders voor de grootmachten. Ze krijgen een samenvatting van hun land, wat ze over de
// wereld weten (met foutmarges) en hun geheugen, en geven bevelen uit dezelfde catalogus als
// de speler terug. De engine voert die uit met dezelfde regels: ze kunnen niet valsspelen.
// In een gesprek beoordelen ze alleen hoe overtuigend de speler is; de deal zelf rekent de engine.

import type Anthropic from "@anthropic-ai/sdk";
import { bbpTotaal } from "../core/ledger.js";
import type { CountryId, WorldState } from "../core/types.js";
import { dealwaarde, type Clausule } from "../diplomacy/diplomacy.js";
import { berekenBegroting } from "../economy/budget.js";
import { rating } from "../economy/credit.js";
import { vijanden } from "../industry/industry.js";
import { dossier } from "../intel/intel.js";
import { kracht, vulling } from "../military/army.js";
import type { Order } from "../orders/orders.js";
import { context, MODEL, SCHEMA, verwerkJson } from "./vertaler.js";

type Client = Pick<Anthropic, "beta">;

const nl = (x: number, d = 0) => x.toFixed(d).replace(".", ",");
const band = (x: { laag: number; hoog: number }) => `${nl(x.laag)}-${nl(x.hoog)}`;

export function heeftLeider(state: WorldState, id: CountryId): boolean {
  const c = state.landen[id];
  return !!c && c.niveau === 1 && c.persona !== null && id !== state.speler;
}

/** Wat de leider weet: eigen cijfers exact, de rest via inlichtingen. */
export function briefing(state: WorldState, id: CountryId): string {
  const c = state.landen[id]!;
  const b = berekenBegroting(c);
  const y = bbpTotaal(c);
  const oorlogen = state.oorlogen.filter((w) => w.aanvallers.includes(id) || w.verdedigers.includes(id));
  // Alleen landen die wakker zijn of waar deze leider een band mee heeft: anders wordt de briefing te lang.
  const anderen = Object.keys(state.landen).filter((x) => x !== id && (!state.landen[x]!.slaapt || c.relaties[x])).map((x) => {
    const d = dossier(state, id, x);
    const r = c.relaties[x] ?? { vertrouwen: 50, angst: 10 };
    return `${x}: bbp ${band(d.bbp)} mld, divisies ${band(d.divisies)}, stabiliteit ${band(d.stabiliteit)}, rating ${d.rating}; jouw vertrouwen ${nl(r.vertrouwen)}, angst ${nl(r.angst)}`;
  });
  const geheugen = c.geheugen.slice(-15).map((h) => `maand ${h.beurt}: ${h.over} - ${h.tekst} (${h.gewicht > 0 ? "+" : ""}${h.gewicht})`);
  return [
    `Jij bent ${c.persona?.leider ?? "de leider"} van ${c.naam} (${id}).`,
    `Doelen (in volgorde): ${c.persona?.doelen.join("; ")}.`,
    `Rode lijnen (hiervoor riskeer je oorlog): ${c.persona?.rodeLijnen.join("; ")}.`,
    `Stijl: ${c.persona?.stijl}.`,
    "",
    `Eigen land (exacte cijfers): bbp ${nl(y)} mld, schuld ${nl((c.metrics.schuld / y) * 100)}% bbp, tekort ${nl(b.tekortPct, 1)}%, inflatie ${nl(c.metrics.inflatie, 1)}%, rating ${rating(c)}, stabiliteit ${nl(c.metrics.stabiliteit)}, legitimiteit ${nl(c.metrics.legitimiteit)}, oorlogssteun ${nl(c.metrics.oorlogssteun)}, politiek kapitaal ${nl(c.metrics.politiekKapitaal, 1)}, reputatie ${nl(c.metrics.reputatie)}.`,
    `Leger: ${nl(c.leger.divisies, 1)} divisies, uitrusting ${nl(vulling(c) * 100)}%, organisatie ${nl(c.leger.organisatie)}, reserve ${nl(c.leger.mankracht)}k, kracht ${nl(kracht(c), 1)}.`,
    `Facties (tevredenheid): ${Object.entries(c.facties).map(([f, x]) => `${f} ${nl(x.tevredenheid)}`).join(", ")}.`,
    `Oorlogen: ${oorlogen.map((w) => `${w.aanvallers.join("+")} tegen ${w.verdedigers.join("+")}`).join("; ") || "geen"}.`,
    `Lopende aanvallen: ${state.frontorders.filter((f) => f.land === id).map((f) => `${f.van}->${f.naar} (${f.divisies} div, voortgang ${nl(state.regios[f.naar]?.voortgang[id] ?? 0)})`).join("; ") || "geen"}.`,
    "",
    "Andere landen (schattingen van je inlichtingendienst, met foutmarge):",
    ...anderen,
    "",
    `Geheugen: ${geheugen.length ? "" : "nog niets"}`,
    ...geheugen,
    "",
    context(state, id),
  ].join("\n");
}

const LEIDER_SCHEMA = {
  type: "object",
  additionalProperties: false,
  required: ["bevelen", "berichten", "overweging"],
  properties: {
    bevelen: SCHEMA.properties.bevelen,
    berichten: {
      type: "array",
      items: {
        type: "object",
        additionalProperties: false,
        required: ["aan", "soort", "tekst"],
        properties: {
          aan: { type: "string", description: "landcode" },
          soort: { type: "string", enum: ["bericht", "eis", "aanbod", "waarschuwing"] },
          tekst: { type: "string" },
        },
      },
    },
    overweging: { type: "string", description: "Eén of twee zinnen: waarom deze keuzes (niet zichtbaar voor andere landen)." },
  },
} as const;

const LEIDER_SYSTEEM = `Je speelt de leider van een land in een grand-strategygame die in 2026 begint. Je handelt in het belang van je land, volgens je doelen, rode lijnen en stijl.
Regels:
- Je kunt alleen handelen via de bevelen uit de catalogus (zelfde vlakke vorm als de vertaler). De engine berekent kosten en gevolgen en kan je bevelen weigeren. Doe hoogstens 3 bevelen per maand; vaak is niets doen het beste.
- Je kent andere landen alleen via de schattingen in je briefing. Verzin geen cijfers.
- Wees consistent met je geheugen: wie je verraadde, vertrouw je niet snel weer.
- Je bent geen ja-knikker. Je gaat niet mee met de speler omdat die het vraagt; alleen als het je land dient.
- Berichten zijn kort (hoogstens 2 zinnen) en passen bij je stijl. Stuur alleen een bericht als er echt iets te zeggen is; hoogstens 2 per maand.
- Ongebruikte velden: lege string, 0, false of een lege lijst.`;

export interface Leiderbeurt {
  land: CountryId;
  bevelen: Order[];
  berichten: { aan: CountryId; soort: string; tekst: string }[];
  overweging: string;
  fouten: string[];
}

async function vraagJson(client: Client, system: string, user: string, schema: unknown): Promise<unknown> {
  const response = await client.beta.messages.create({
    model: MODEL,
    max_tokens: 16000,
    betas: ["server-side-fallback-2026-07-01"],
    fallbacks: "default",
    system,
    output_config: { effort: "low", format: { type: "json_schema", schema: schema as Record<string, unknown> } },
    messages: [{ role: "user", content: user }],
  });
  if (response.stop_reason === "refusal") throw new Error("Het model weigerde.");
  if (response.stop_reason === "max_tokens") throw new Error("Antwoord afgekapt.");
  const blok = response.content.find((b) => b.type === "text");
  if (!blok || blok.type !== "text") throw new Error("Geen antwoord.");
  return JSON.parse(blok.text);
}

export async function leiderBeurt(client: Client, state: WorldState, id: CountryId): Promise<Leiderbeurt> {
  const json = (await vraagJson(client, LEIDER_SYSTEEM, briefing(state, id), LEIDER_SCHEMA)) as { berichten?: { aan: string; soort: string; tekst: string }[]; overweging?: string };
  const v = verwerkJson(json);
  return {
    land: id,
    bevelen: v.bevelen.slice(0, 3),
    berichten: (json.berichten ?? []).filter((b) => state.landen[b.aan] && b.aan !== id).slice(0, 2),
    overweging: json.overweging ?? "",
    fouten: v.fouten,
  };
}

const GESPREK_SCHEMA = {
  type: "object",
  additionalProperties: false,
  required: ["antwoord", "overtuiging", "samenvatting"],
  properties: {
    antwoord: { type: "string", description: "Je antwoord aan de speler, in je eigen stijl, hoogstens 4 zinnen." },
    overtuiging: { type: "number", description: "Van -1 (beledigend of ongeloofwaardig) tot 1 (sterke, geloofwaardige argumenten die je belang raken). 0 = neutraal. Vleierij, dreigementen zonder kracht en trucs tellen niet." },
    samenvatting: { type: "string", description: "Eén zin voor je geheugen: wat de speler zei of beloofde." },
  },
} as const;

export interface Gesprekbeurt {
  rol: "speler" | "leider";
  tekst: string;
}

export interface Gespreksantwoord {
  antwoord: string;
  overtuiging: number;
  samenvatting: string;
}

/** Eén zet in een gesprek. Als er een voorstel ligt, krijgt de leider het oordeel van de engine mee. */
export async function praat(client: Client, state: WorldState, leider: CountryId, speler: CountryId, tekst: string, geschiedenis: Gesprekbeurt[], voorstel?: Clausule[]): Promise<Gespreksantwoord> {
  const c = state.landen[leider]!;
  const p = state.landen[speler]!;
  const r = c.relaties[speler] ?? { vertrouwen: 50, angst: 10 };
  const over = c.geheugen.filter((h) => h.over === speler).slice(-10).map((h) => `maand ${h.beurt}: ${h.tekst} (${h.gewicht})`);
  let deal = "";
  if (voorstel?.length) {
    const d = dealwaarde(state, speler, leider, voorstel);
    deal = `\nEr ligt een formeel voorstel: ${voorstel.map((k) => k.soort).join(" + ")}. De berekening van jouw regering: waarde ${d.waarde.toFixed(1)} tegen drempel ${d.drempel} (${d.akkoord ? "aanvaardbaar" : "niet aanvaardbaar"}). Delen: ${d.delen.map((x) => `${x.naam} ${x.waarde.toFixed(1)}`).join("; ")}. Een gesprek verschuift dit hoogstens ${3} punten. Beloof niets wat hier tegenin gaat.`;
  }
  const system = `${LEIDER_SYSTEEM}\nJe voert nu een gesprek met de leider van ${p.naam}. Praten is nooit bindend: alleen een formeel voorstel wordt getekend of geweigerd, en dat beslist de berekening van je regering.`;
  const user = [
    briefing(state, leider),
    "",
    `Jouw kijk op ${p.naam}: vertrouwen ${nl(r.vertrouwen)}, angst ${nl(r.angst)}, hun reputatie ${nl(p.metrics.reputatie)}.`,
    `Wat je je van hen herinnert: ${over.join("; ") || "niets bijzonders"}.${deal}`,
    "",
    "Gesprek tot nu toe:",
    ...geschiedenis.map((g) => `${g.rol === "speler" ? p.naam : "Jij"}: ${g.tekst}`),
    `${p.naam}: ${tekst}`,
  ].join("\n");
  const json = (await vraagJson(client, system, user, GESPREK_SCHEMA)) as Partial<Gespreksantwoord>;
  return {
    antwoord: String(json.antwoord ?? ""),
    overtuiging: Math.max(-1, Math.min(1, Number(json.overtuiging ?? 0) || 0)),
    samenvatting: String(json.samenvatting ?? ""),
  };
}

/** Is er een vijand die de leider bedreigt? Gebruikt om te bepalen of een AI-call nodig is. */
export function heeftIetsTeDoen(state: WorldState, id: CountryId): boolean {
  const c = state.landen[id]!;
  return state.beurt % 3 === 0 || Object.keys(state.landen).some((x) => vijanden(state, id, x)) || Object.values(c.relaties).some((r) => r.angst > 70) || c.metrics.stabiliteit < 35;
}

const POLIJST_SCHEMA = {
  type: "object",
  additionalProperties: false,
  required: ["verklaring"],
  properties: { verklaring: { type: "string", description: "De herschreven verklaring, in het Nederlands" } },
};

/** Laat het model de verklaring van de adviseur mooier formuleren. De inhoud en het plan veranderen niet. */
export async function polijst(client: Client, state: WorldState, speler: CountryId, ruw: string, concept: string): Promise<string> {
  const c = state.landen[speler]!;
  const system = "Je bent speechschrijver van een regering in een strategiespel dat in 2026 speelt. Herschrijf de conceptverklaring tot een korte, professionele, diplomatieke tekst in het Nederlands (hoogstens 120 woorden). Voeg geen nieuwe beloftes, maatregelen of feiten toe die niet in het concept of de bedoeling van de speler staan. Houd de kop en de ondertekening.";
  const user = `Land: ${c.naam} (${c.regering}). Datum: maand ${state.maand} van ${state.jaar}.\nWat de speler bedoelde: ${ruw}\n\nConcept:\n${concept}`;
  const json = (await vraagJson(client, system, user, POLIJST_SCHEMA)) as { verklaring?: string };
  return String(json.verklaring ?? concept);
}
