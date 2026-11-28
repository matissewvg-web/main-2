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
} as const;
export type LawKind = keyof typeof LAWS;
export type LawLevel<K extends LawKind = LawKind> = (typeof LAWS)[K][number];
export type Laws = { [K in LawKind]: LawLevel<K> };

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
  | `uitgave.${SpendKind}`;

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
  };
  basis: Basis;
  wanbetaling: boolean;
}

export interface Modifier {
  id: string;
  land: CountryId;
  naam: string;
  oorzaak: string;
  groei?: Partial<Record<Sector, number>>; // procentpunt per jaar
  stabiliteitsdoel?: number;
  /** Wanneer het effect stopt: na een beurt, of als een factie weer tevreden is. */
  tot: { beurt: number } | { factieBoven: { factie: FactionId; waarde: number } };
}

export type Scheduled =
  | { soort: "stat"; beurt: number; land: CountryId; key: StatKey; delta: number; oorzaak: string }
  | { soort: "wet"; beurt: number; land: CountryId; wet: LawKind; niveau: string; oorzaak: string };

export interface WorldState {
  beurt: number;
  jaar: number;
  maand: number; // 1-12
  landen: Record<CountryId, Country>;
  wachtrij: Scheduled[];
  modifiers: Modifier[];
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
