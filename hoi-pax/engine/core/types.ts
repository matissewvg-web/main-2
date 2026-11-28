// Kerntypes van de wereldstaat. Geldbedragen in miljard USD (mld), bbp als jaarbedrag.
// Er zit bewust geen toeval in de engine: elke uitkomst volgt uit de toestand.

export type CountryId = string;

export const FACTIONS = [
  "leger",
  "bedrijfsleven",
  "werknemers",
  "boeren",
  "religieuzen",
  "nationalisten",
  "minderheden",
] as const;
export type FactionId = (typeof FACTIONS)[number];

export const TAXES = ["inkomen", "vennootschap", "btw", "invoer"] as const;
export type TaxKind = (typeof TAXES)[number];

export const SPENDING = ["defensie", "sociaal", "ambtenaren", "onderwijs", "infrastructuur", "subsidies"] as const;
export type SpendKind = (typeof SPENDING)[number];

export const SECTORS = ["landbouw", "industrie", "diensten", "grondstoffen"] as const;
export type Sector = (typeof SECTORS)[number];

export const RATINGS = ["AAA", "AA", "A", "BBB", "BB", "B", "CCC", "D"] as const;
export type Rating = (typeof RATINGS)[number];

export type GovType = "democratie" | "hybride" | "autocratie";
export type Currency = "eigen" | "euro";

export const LAWS = {
  economie: ["vrede", "gedeeltelijke_mobilisatie", "oorlogseconomie", "totale_oorlog"],
  pers: ["vrij", "beperkt", "staatsmedia"],
  dienstplicht: ["vrijwillig", "beperkt", "algemeen"],
  handel: ["vrijhandel", "beschermd", "autarkie"],
  centralebank: ["onafhankelijk", "politiek"],
} as const;
export type LawKind = keyof typeof LAWS;
export type LawLevel<K extends LawKind = LawKind> = (typeof LAWS)[K][number];
export type Laws = { [K in LawKind]: LawLevel<K> };

export const RESOURCES = ["staal", "olie", "chips"] as const;
export type Resource = (typeof RESOURCES)[number];

export type Terrain = "vlak" | "bos" | "berg" | "stad" | "woestijn";
export type RegionId = string;

export interface Region {
  id: RegionId;
  naam: string;
  land: CountryId; // huidige eigenaar
  kern: CountryId; // wie het als eigen grond ziet
  hoofdstad: boolean;
  bevolking: number; // miljoen
  infra: number; // 1-5
  bouwslots: number;
  civiel: number; // civiele fabrieken
  militair: number; // militaire fabrieken
  grondstoffen: Record<Resource, number>; // productie per maand
  terrein: Terrain;
  buren: RegionId[]; // over land
  zee: RegionId[]; // over zee (landing mogelijk, met straf)
  lon: number;
  lat: number;
  gewicht: number; // aandeel in de economie van het kernland bij de start
  waarde: number; // bbp (mld) dat bij overdracht verschuift
  verzet: number; // 0-100, alleen bij bezetting
  fort: number; // 0-3 vestingwerken
  voortgang: Record<CountryId, number>; // aanvalsvoortgang per aanvaller, 0-100
  gebied: string; // het grotere gebied waartoe de provincie hoort (terrein, zee-overtochten)
  opp: number; // oppervlakte, km²
}

export interface Army {
  divisies: number; // mag een breuk zijn: verliezen knagen eraan
  uitrusting: number; // eenheden, een divisie heeft er 1000 nodig
  mankracht: number; // beschikbare reserve, duizend
  organisatie: number; // 0-100
  ervaring: number; // 0-0,5
  efficientie: number; // productie-efficiëntie militaire fabrieken, 0,5-1
}

export interface War {
  id: string;
  aanvallers: CountryId[];
  verdedigers: CountryId[];
  start: number;
}

export interface FrontOrder {
  land: CountryId;
  van: RegionId;
  naar: RegionId;
  divisies: number;
  /** Door een frontplan gemaakt (wordt elke maand opnieuw gekozen). */
  plan?: boolean;
}

/** HoI4-achtig gevechtsplan: divisies op een front tegen één land; de engine kiest elke maand de doelen. */
export interface Frontplan {
  land: CountryId;
  tegen: CountryId;
  divisies: number;
  /** Speerpunt: provincie waar het plan naartoe duwt (bv. de hoofdstad). */
  doel?: RegionId;
}

export type TreatyType = "handelsverdrag" | "nonagressie" | "alliantie" | "garantie";
export interface Treaty {
  id: string;
  type: TreatyType;
  a: CountryId; // bij garantie: de garant
  b: CountryId; // bij garantie: wie beschermd wordt
  sinds: number;
}

export interface Embargo {
  van: CountryId;
  tegen: CountryId;
  sinds: number;
  basis: boolean; // bestond al bij de start (al in de cijfers verwerkt)
}

export interface Project {
  id: string;
  land: CountryId;
  regio: RegionId;
  soort: "civiel" | "militair" | "infra";
  klaar: number; // beurt
  kostPerMaand: number;
}

export interface SituationOption {
  id: string;
  label: string;
  uitleg: string; // wat het doet, in getallen
}

export interface Situation {
  id: string;
  kaart: string; // sleutel in de kaartencatalogus
  land: CountryId;
  titel: string;
  tekst: string;
  opties: SituationOption[];
  standaard: string; // gekozen als je niets doet
  deadline: number; // beurt
  data?: Record<string, string | number>;
}

export interface Relation {
  vertrouwen: number; // 0-100
  angst: number; // 0-100
}

export const METRICS = [
  "kas", // mld
  "schuld", // mld
  "inflatie", // % per jaar
  "stabiliteit", // 0-100
  "oorlogssteun", // 0-100
  "legitimiteit", // 0-100
  "politiekKapitaal", // punten
  "schuldrente", // gemiddelde rente op de staatsschuld, %
  "kredietscore", // 0-100, bepaalt de rating
  "reputatie", // 0-100, betrouwbaarheid in de ogen van de wereld
  "vloot", // vlootsterkte, abstracte punten
  "werkloosheid", // % van de beroepsbevolking
  "groei", // bbp-groei, % per jaar (afgelopen maand, op jaarbasis)
  "beleidsrente", // rente van de centrale bank, %
  "wisselkoers", // index, 100 = start; lager = zwakkere munt
  "vergrijzing", // extra pensioen- en zorgkosten, % bbp (loopt jaarlijks op)
] as const;
export type MetricKey = (typeof METRICS)[number];

/** Alles wat een getal is en in het grootboek kan staan. */
export type StatKey =
  | MetricKey
  | `bbp.${Sector}`
  | `trend.${Sector}`
  | `factie.${FactionId}`
  | `invloed.${FactionId}`
  | `belasting.${TaxKind}`
  | `uitgave.${SpendKind}`
  | `leger.${keyof Army}`
  | `vertrouwen.${CountryId}`
  | `angst.${CountryId}`;

export interface Faction {
  invloed: number; // 0-100, relatief gewicht
  tevredenheid: number; // 0-100
}

/** Beleid bij de start: daaraan meet de engine "meer" of "minder" af. */
export interface Basis {
  belasting: Record<TaxKind, number>;
  uitgave: Record<SpendKind, number>;
  wetten: Laws;
  tevredenheid: Record<FactionId, number>;
  stabiliteit: number;
  legitimiteit: number;
  inflatie: number;
  tekort: number; // begrotingstekort bij de start, % bbp (positief = tekort)
  spread: number; // risico-opslag bij de start, %-punt
  werkloosheid: number;
  groei: number; // bbp-groei bij de start, % per jaar
  kabinetFacties: Record<FactionId, number>; // ministers per factie bij de start
  reputatie: number;
  oorlogssteun: number;
  oorlog: boolean; // was al in oorlog bij de start
  tekorten: Record<Resource, number>; // grondstoffentekort bij de start
}

export interface Country {
  id: CountryId;
  naam: string;
  regering: GovType;
  munt: Currency;
  niveau: 1 | 2 | 3;
  metrics: Record<MetricKey, number>;
  bbp: Record<Sector, number>; // jaarbedrag per sector, mld
  trend: Record<Sector, number>; // potentiële groei, % per jaar
  belasting: Record<TaxKind, number>; // tarief 0-1
  uitgave: Record<SpendKind, number>; // deel van het bbp per jaar, 0-1
  wetten: Laws;
  facties: Record<FactionId, Faction>;
  /** Vaste landeigenschappen (scenario), geen beleid. */
  vast: {
    basisrente: number; // reële risicovrije rente (rente min inflatie), %
    kredietbonus: number; // reservemunt, binnenlandse spaarders, instellingen
    belastingbasis: number; // ijkfactor zodat de startbegroting klopt
    steunPerMaand: number; // buitenlandse steun, mld per maand
    steunUitrusting: number; // militaire steun, uitrustingseenheden per maand
    vergrijzingTempo: number; // extra kosten van vergrijzing, % bbp per tien jaar
  };
  basis: Basis;
  wanbetaling: boolean;
  leger: Army;
  /** Hoe dit land andere landen ziet. */
  relaties: Record<CountryId, Relation>;
  basisAngst: Record<CountryId, number>;
  openheid: number; // handel als deel van het bbp
  verkiezing: number | null; // beurt van de volgende verkiezing
  verkiezingsperiode: number;
  tekorten: Record<Resource, number>; // tekort deze maand, 0-1 (voor de speler zichtbaar)
  wachttijd: Record<string, number>; // beurt waarop een besluit/kaart weer kan
  verliezen: number; // gesneuveld, duizend, totaal
  vlootverdeling: Record<string, number>;
  kabinet: Record<Post, Minister | null>;
  parlement: Partij[]; // leeg = geen echt parlement
  renteGestuurd: boolean; // de regering zet zelf de rente (alleen met wet centralebank = politiek)
  energieFactor: number; // olieverbruik t.o.v. de start (kerncentrales, energietransitie) // gewicht per zeegebied (standaard 1)
  persona: Persona | null; // alleen grootmachten met een AI-leider
  /** Land dat mag slapen als niemand ermee bezig is (de rest van de wereld). */
  slaper?: boolean;
  /** Slaapt nu: alleen trendgroei, geen begroting, politiek of beleid. Wordt wakker bij contact. */
  slaapt?: boolean;
  /** Blijft minstens tot deze beurt wakker. */
  wakkerTot?: number;
  geheugen: Herinnering[];
}

export const POSTEN = ["financien", "economie", "binnenland", "defensie", "buitenland"] as const;
export type Post = (typeof POSTEN)[number];

export interface Minister {
  naam: string;
  factie: FactionId;
  competentie: number; // 1-5
  loyaliteit: number; // 0-100
}

export interface Partij {
  naam: string;
  factie: FactionId;
  zetels: number;
  inRegering: boolean;
}

export interface NationaalProject {
  id: string;
  land: CountryId;
  project: string;
  start: number;
  klaar: number;
  kostPerMaand: number;
  versneld: boolean;
}

export interface Meting {
  beurt: number;
  bbp: number;
  groei: number;
  schuldPct: number;
  tekort: number;
  inflatie: number;
  werkloosheid: number;
  stabiliteit: number;
  legitimiteit: number;
  peiling: number;
}

export interface Bericht {
  beurt: number;
  van: CountryId;
  aan: CountryId;
  soort: string;
  tekst: string;
}

export interface Persona {
  leider: string;
  doelen: string[];
  rodeLijnen: string[];
  stijl: string;
}

export interface Herinnering {
  beurt: number;
  over: CountryId;
  tekst: string;
  gewicht: number; // + goed voor de relatie, - slecht
}

export interface Modifier {
  id: string;
  land: CountryId;
  naam: string;
  oorzaak: string;
  groei?: Partial<Record<Sector, number>>; // procentpunt per jaar
  stabiliteitsdoel?: number;
  kostfactorPK?: number; // politiek kapitaal kost dit veelvoud
  organisatiePlafond?: number; // max organisatie van het leger
  /** Wanneer het effect stopt: na een beurt, of als een factie weer tevreden is. */
  tot: { beurt: number } | { factieBoven: { factie: FactionId; waarde: number } };
}

export type Scheduled =
  | { soort: "stat"; beurt: number; land: CountryId; key: StatKey; delta: number; oorzaak: string }
  | { soort: "wet"; beurt: number; land: CountryId; wet: LawKind; niveau: string; oorzaak: string }
  | { soort: "divisies"; beurt: number; land: CountryId; aantal: number; oorzaak: string };

export interface WorldState {
  beurt: number;
  jaar: number;
  maand: number; // 1-12
  landen: Record<CountryId, Country>;
  wachtrij: Scheduled[];
  modifiers: Modifier[];
  regios: Record<RegionId, Region>;
  oorlogen: War[];
  frontorders: FrontOrder[];
  frontplannen: Frontplan[];
  verdragen: Treaty[];
  embargos: Embargo[];
  projecten: Project[];
  situaties: Situation[];
  inlichtingen: Record<string, number>; // "A>B": hoe goed A zicht heeft op B, 0-100
  teller: number; // voor unieke id's
  berichten: Bericht[]; // inbox: berichten van leiders (alleen tekst; gevolgen komen uit hun bevelen)
  gesprekken: Record<string, { beurt: number; overtuiging: number }>; // "P>T": indruk uit een gesprek deze beurt
  nationaleProjecten: NationaalProject[];
  geschiedenis: Meting[]; // maandcijfers van de speler (voor grafieken)
  einde: { land: CountryId; reden: string; beurt: number } | null; // game over voor de speler
  speler: CountryId | null; // situaties van de speler wachten op een keuze, die van computerlanden niet
}

export interface LedgerEntry {
  beurt: number;
  land: CountryId;
  key: StatKey;
  delta: number;
  na: number;
  oorzaak: string;
  categorie: string;
}

export interface GameEvent {
  beurt: number;
  land: CountryId;
  tekst: string;
}
