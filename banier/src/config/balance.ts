/**
 * BANIER — alle balanscijfers op één plek.
 *
 * Conventies
 * - Tijd: de simulatie draait op TICK_RATE ticks per seconde. Waar een getal
 *   "per seconde" is, rekent de code het zelf om naar per tick.
 * - Kosten zijn objecten met grondstoffen: { food, wood, stone, iron, gold }.
 * - Vermenigvuldigers: 1 = neutraal, >1 = sterker/duurder/sneller.
 *
 * Tip bij tunen: verander één ding tegelijk en speel een paar minuten. De
 * tests in /tests controleren een paar kernbeloftes (speer klopt ridder, klein
 * slim leger klopt grote militie, ...). Als die falen na je aanpassing, heb je
 * het ontwerp veranderd, niet alleen de cijfers.
 */

// ---------------------------------------------------------------------------
// Algemeen
// ---------------------------------------------------------------------------

/** Simulatieticks per seconde (rendering staat los hiervan op ~60 fps). */
export const TICK_RATE = 10;

export const MAP_DEFAULTS = {
  width: 400,
  height: 250,
  /** Standaardaantal facties (inclusief de speler). */
  factions: 12,
};

export type ResKey = 'food' | 'wood' | 'stone' | 'iron' | 'gold';
export const RES_KEYS: ResKey[] = ['food', 'wood', 'stone', 'iron', 'gold'];
export type Cost = Partial<Record<ResKey, number>>;

export const RES_NAMES: Record<ResKey, string> = {
  food: 'Voedsel',
  wood: 'Hout',
  stone: 'Steen',
  iron: 'IJzer',
  gold: 'Goud',
};

/** Startvoorraad van elke factie. */
export const START_RESOURCES: Record<ResKey, number> = {
  food: 400,
  wood: 250,
  stone: 120,
  iron: 40,
  gold: 220,
};

/** Startbevolking van de hoofdstad. */
export const START_POP = 140;
/** Startgarnizoen van de hoofdstad (wachters uit de heerban, blijven thuis). */
export const START_GARRISON_LEVY = 25;
/** Straal (tegels) van het land waarmee je start. */
export const START_LAND_RADIUS = 6;

// ---------------------------------------------------------------------------
// Terrein
// ---------------------------------------------------------------------------

export const T = {
  Plains: 0,
  Forest: 1,
  Hills: 2,
  Mountain: 3,
  Swamp: 4,
  River: 5,
  Water: 6,
  Heath: 7,
} as const;
export type Terrain = (typeof T)[keyof typeof T];

export interface TerrainDef {
  name: string;
  /** Bewegingskost (1 = vlakte). Infinity = onbegaanbaar. */
  move: number;
  /** Kost om deze tegel in neutraal land in te nemen met een uitbreiding. */
  expand: number;
  /** Verdedigingsbonus voor wie op deze tegel verdedigt. */
  defense: number;
  /** Vermenigvuldiger voor cavalerie die hier vecht. */
  cavalry: number;
  /** Vermenigvuldiger voor afstandseenheden die hier staan. */
  ranged: number;
  /** Hoe moeilijk een leger deze tegel van een vijand afpakt. */
  capture: number;
  /**
   * Snelheidsvermenigvuldiger per eenheidsklasse bovenop `move`
   * (1 = normaal). Een leger gaat zo snel als zijn traagste eenheid hier.
   */
  speed: { infantry: number; ranged: number; cavalry: number; siege: number };
  /** Vermenigvuldiger voor voetvolk (man-tegen-man) dat hier vecht: hinderlagen in bos. */
  infantry: number;
  /** Extra zicht (tegels) voor een leger dat hier staat. */
  vision: number;
  /** Ziekte/uitputting: verlies per seconde voor een veldleger dat hier staat. */
  attrition: number;
  /** Opbrengst van een boerderij op dit terrein (0 = niet toegestaan). */
  farm: number;
}

const SP = (infantry: number, ranged: number, cavalry: number, siege: number) => ({ infantry, ranged, cavalry, siege });

/*
 * Lezen: vlakte is de maatstaf. Bos is traag, blind en goed voor voetvolk in
 * hinderlaag; heuvels geven zicht en een sterke verdediging; moeras is traag en
 * ziek; heide is snel en open (ruiterland) maar arm voor boeren.
 */
export const TERRAIN: Record<number, TerrainDef> = {
  [T.Plains]: { name: 'Vlakte', move: 1, expand: 1, defense: 1.0, cavalry: 1.2, ranged: 1.0, capture: 1, speed: SP(1, 1, 1.15, 1), infantry: 1, vision: 0, attrition: 0, farm: 1 },
  [T.Forest]: { name: 'Bos', move: 1.8, expand: 2.0, defense: 1.3, cavalry: 0.6, ranged: 0.8, capture: 1.6, speed: SP(1, 1, 0.7, 0.55), infantry: 1.15, vision: -2, attrition: 0, farm: 0 },
  [T.Hills]: { name: 'Heuvels', move: 1.6, expand: 1.8, defense: 1.4, cavalry: 0.85, ranged: 1.15, capture: 1.8, speed: SP(1, 1, 0.8, 0.65), infantry: 1, vision: 3, attrition: 0, farm: 0 },
  [T.Mountain]: { name: 'Bergen', move: Infinity, expand: Infinity, defense: 1.6, cavalry: 0.5, ranged: 1.0, capture: 3, speed: SP(1, 1, 0.6, 0.45), infantry: 1, vision: 4, attrition: 0.002, farm: 0 },
  [T.Swamp]: { name: 'Moeras', move: 2.4, expand: 2.5, defense: 1.1, cavalry: 0.5, ranged: 0.9, capture: 1.5, speed: SP(1, 1, 0.6, 0.5), infantry: 0.9, vision: -1, attrition: 0.004, farm: 0 },
  [T.River]: { name: 'Rivier', move: Infinity, expand: Infinity, defense: 1.0, cavalry: 0.7, ranged: 1.0, capture: 1.5, speed: SP(1, 1, 0.8, 0.6), infantry: 0.9, vision: 0, attrition: 0, farm: 0 },
  [T.Water]: { name: 'Water', move: Infinity, expand: Infinity, defense: 1, cavalry: 1, ranged: 1, capture: 1, speed: SP(1, 1, 1, 1), infantry: 1, vision: 0, attrition: 0, farm: 0 },
  [T.Heath]: { name: 'Heide', move: 0.9, expand: 0.8, defense: 0.9, cavalry: 1.3, ranged: 1.05, capture: 0.8, speed: SP(1, 1, 1.2, 1), infantry: 1, vision: 1, attrition: 0, farm: 0.55 },
};

/** Bergpas: een bergtegel die toch begaanbaar is. */
export const PASS = { move: 2.6, expand: 3.0, defense: 1.7 };
/** Doorwaadbare plaats in een rivier. */
export const FORD = { move: 2.2, expand: 2.0, attackerPenalty: 0.7 };
/** Brug over een rivier. */
export const BRIDGE = { move: 1.1, expand: 1.2 };
/** Wegen: bewegingskost wordt vermenigvuldigd met dit getal. */
export const ROAD_MOVE_MULT = 0.45;
/** Wegen: bevoorradingskost wordt vermenigvuldigd met dit getal. */
export const ROAD_SUPPLY_MULT = 0.35;

// ---------------------------------------------------------------------------
// Kaartgeneratie
// ---------------------------------------------------------------------------

export const MAPGEN = {
  /**
   * Hoogte en vochtigheid zijn genormaliseerd naar percentielen (0..1), dus
   * seaLevel 0.27 betekent: de laagste 27% van de kaart is water.
   */
  seaLevel: 0.27,
  hillLevel: 0.8,
  mountainLevel: 0.905,
  /** Vochtigheid boven deze waarde = bos. */
  forestMoisture: 0.63,
  /** Laag en nat = moeras. */
  swampMoisture: 0.84,
  swampMaxHeight: 0.42,
  riverCount: 14,
  riverMinLength: 18,
  /** Gemiddelde afstand tussen doorwaadbare plaatsen op een rivier. */
  fordSpacing: 22,
  /** Droog en laag-middelhoog = heide. */
  heathMoisture: 0.2,
  heathMaxHeight: 0.62,
  /** Meren: aantal 'putten' in het binnenland. */
  lakes: 7,
  /** Oude handelswegen tussen gehuchten (fractie van de gehuchten die verbonden wordt). */
  oldRoads: 0.55,
  /** Aantal neutrale gehuchten per factie (+ een vast aantal extra). */
  hamletsPerFaction: 3.5,
  hamletsExtra: 6,
  hamletMinDistance: 13,
  hamletGarrison: [14, 40] as [number, number],
  /** Hoeveel goudaders er op de hele kaart komen. */
  goldVeins: 10,
};

/** Kaarttypes: overschrijven delen van MAPGEN. */
export type MapShape = 'continent' | 'archipel' | 'binnenzee' | 'zeestraat' | 'kust';
export type Climate = 'gematigd' | 'noord' | 'zuid' | 'herfst';
export interface MapTypeDef {
  name: string;
  description: string;
  shape?: MapShape;
  climate?: Climate;
  over: Partial<typeof MAPGEN> & { warp?: number; ridge?: number };
}
export const MAP_TYPES: Record<string, MapTypeDef> = {
  continent: { name: 'Vasteland', description: 'Eén groot land met kusten, rivieren en bergketens.', over: {} },
  rivierland: { name: 'Rivierland', description: 'Vlak en nat: veel rivieren, moerassen en meren. Doorwaadbare plaatsen zijn goud waard.', over: { riverCount: 24, swampMoisture: 0.74, swampMaxHeight: 0.5, hillLevel: 0.86, mountainLevel: 0.95, lakes: 12, fordSpacing: 18, ridge: 0.25 } },
  hooglanden: { name: 'Hooglanden', description: 'Ruige bergketens met passen en dalen. Verdedigers hebben het makkelijk.', over: { hillLevel: 0.66, mountainLevel: 0.84, riverCount: 10, forestMoisture: 0.58, lakes: 5, ridge: 0.75 } },
  heide: { name: 'Heide en bos', description: 'Droge heide en grote bossen: snel ruiterland naast trage wouden.', climate: 'herfst', over: { heathMoisture: 0.42, forestMoisture: 0.56, swampMoisture: 0.95, riverCount: 9, lakes: 4 } },
  archipel: { name: 'Eilandenrijk', description: 'Grote en kleine eilanden. Zonder haven en vloot kom je nergens: oorlog wordt over zee gevoerd.', shape: 'archipel', over: { seaLevel: 0.5, riverCount: 6, lakes: 2, warp: 34 } },
  binnenzee: { name: 'Binnenzee', description: 'Land rond een grote zee in het midden. Wie de zee beheerst, kan overal landen.', shape: 'binnenzee', climate: 'zuid', over: { seaLevel: 0.3, riverCount: 12, lakes: 3, heathMoisture: 0.32, forestMoisture: 0.68 } },
  zeestraat: { name: 'Twee rijken', description: 'Twee landmassa\'s, gescheiden door een zeestraat met één smalle landengte.', shape: 'zeestraat', over: { seaLevel: 0.26, riverCount: 12 } },
  noorden: { name: 'Het Noorden', description: 'Koud en ruig: fjordkusten, sneeuw op de toppen, dennenwouden en veel eilanden langs de kust.', shape: 'kust', climate: 'noord', over: { forestMoisture: 0.5, hillLevel: 0.74, mountainLevel: 0.9, heathMoisture: 0.25, swampMoisture: 0.8, lakes: 10, warp: 40, ridge: 0.65 } },
  steppe: { name: 'Zuiderse steppe', description: 'Droog en open: heide, weinig bos en lange rivieren. Ruiters heersen hier.', climate: 'zuid', over: { heathMoisture: 0.55, heathMaxHeight: 0.8, forestMoisture: 0.8, swampMoisture: 0.97, riverCount: 10, lakes: 3, seaLevel: 0.18 } },
  willekeurig: { name: 'Willekeurig', description: 'Elke seed een andere wereld: vorm, klimaat, zeeniveau, bergen, bossen, rivieren en meren worden gedobbeld.', over: {} },
};

export const RESOURCE = {
  None: 0,
  Fertile: 1,
  Stone: 2,
  Iron: 3,
  Gold: 4,
} as const;
export const RESOURCE_NAMES = ['', 'Vruchtbare grond', 'Steengroeve', 'IJzerader', 'Goudader'];

// ---------------------------------------------------------------------------
// Territorium
// ---------------------------------------------------------------------------

export const TERRITORY = {
  controlMax: 100,
  /** Controle per seconde die land binnen invloed terugwint. */
  regenPerSec: 6,
  /** Land tot zoveel tegels buiten de invloedsradius vervalt niet. */
  graceDistance: 20,
  /** Controleverlies per seconde voor land verder dan graceDistance. */
  decayPerSec: 0.15,
  /** Elke X tegels verder van invloed = +100% verval. */
  decayDistanceScale: 15,
  /** Onder deze controle kan land in opstand komen. */
  rebelThreshold: 25,
  /** Kans per seconde (per tegel onder drempel) op een opstand. */
  rebelChancePerSec: 0.01,
  /** Legers houden land in deze straal vast (geen verval). */
  armyHoldRadius: 3,
  /** Controle van land dat net is ingenomen door uitbreiding. */
  expandedControl: 55,
  /** Controle van land dat net is veroverd door een leger. */
  conqueredControl: 30,
};

/** Uitbreidingspakketten (neutraal land). */
export const EXPANSION = {
  packages: [
    { name: 'Uitbreiden', cost: { food: 180, gold: 70 } as Cost, colonists: 10, points: 320 },
  ],
  /** Maximaal aantal (vlakte-)tegels per seconde per uitbreiding. */
  tilesPerSec: 16,
  /** Halve openingshoek van de uitbreidingskegel (graden). */
  coneDegrees: 65,
  /** Bevolking die na het vertrek van de kolonisten minstens moet overblijven. */
  minPopAfter: 50,
  /** Deel van de punten dat terugkomt als de uitbreiding vastloopt. */
  refundFraction: 0.5,
};

// ---------------------------------------------------------------------------
// Nederzettingen
// ---------------------------------------------------------------------------

export interface SettlementTier {
  name: string;
  maxPop: number;
  /** Invloedsradius (tegels). */
  radius: number;
  /** Aantal gebouwen dat bij deze nederzetting mag horen. */
  slots: number;
  /** Kosten om naar dit niveau te groeien (vanaf het vorige). */
  upgradeCost: Cost;
  /** Minimale bevolking om te mogen upgraden naar dit niveau. */
  upgradePop: number;
  /** Zichtradius voor de mist van oorlog. */
  vision: number;
}

export const SETTLEMENT_TIERS: SettlementTier[] = [
  { name: 'Gehucht', maxPop: 70, radius: 6, slots: 4, upgradeCost: {}, upgradePop: 0, vision: 10 },
  { name: 'Dorp', maxPop: 220, radius: 10, slots: 8, upgradeCost: { wood: 150, stone: 60, gold: 100 }, upgradePop: 55, vision: 13 },
  { name: 'Stad', maxPop: 520, radius: 14, slots: 14, upgradeCost: { wood: 300, stone: 260, gold: 300 }, upgradePop: 180, vision: 16 },
];

/** Muren rond een nederzetting. Index 1 = palissade, 2 = stenen muur. */
export const WALLS = [
  { name: 'Geen muur', cost: {} as Cost, hp: 0, defense: 1 },
  { name: 'Palissade', cost: { wood: 120 } as Cost, hp: 400, defense: 1.5 },
  { name: 'Stenen muur', cost: { stone: 300, gold: 100 } as Cost, hp: 1400, defense: 2.2 },
];

/** Straal waarbinnen een nederzetting of burcht met muren land beschermt. */
export const FORT_ZONE_RADIUS = 3;
/** Binnen deze straal kan een vijandelijk leger een nederzetting innemen. */
export const CAPTURE_SETTLEMENT_RANGE = 2;
/** Straal van het land dat direct meegaat met een ingenomen nederzetting. */
export const CAPTURE_SETTLEMENT_LAND = 3;
/** Bevolking (per seconde, als fractie) bij voedseloverschot. */
export const POP_GROWTH_PER_SEC = 0.005;
/** Minimale groei (inwoners per seconde per nederzetting) bij voedseloverschot: inwijking. */
export const POP_MIN_GROWTH_PER_SEC = 0.25;
/** Bevolkingsdaling (fractie per seconde) bij honger. */
export const POP_STARVE_PER_SEC = 0.004;
/** Voedsel per inwoner per seconde. */
export const FOOD_PER_POP_PER_SEC = 0.011;
/** Belasting: goud per inwoner per seconde. */
export const TAX_PER_POP_PER_SEC = 0.018;
/** Bevolking die in een nederzetting moet blijven (niet rekruteerbaar). */
export const MIN_POP_AFTER_RECRUIT = 10;

// ---------------------------------------------------------------------------
// Gebouwen
// ---------------------------------------------------------------------------

export type BuildingType =
  | 'farm'
  | 'lumber'
  | 'quarry'
  | 'ironmine'
  | 'goldmine'
  | 'market'
  | 'barracks'
  | 'range'
  | 'stable'
  | 'smithy'
  | 'siegeworks'
  | 'tower'
  | 'castle'
  | 'granary'
  | 'harbour';

/** Terreinregels; de code in sim/buildings.ts voert ze uit. */
export type PlacementRule =
  | 'plains'
  | 'nearForest'
  | 'hills'
  | 'hillsOrMountainEdge'
  | 'goldVein'
  | 'inVillage'
  | 'inTown'
  | 'plainsOrRiver'
  | 'nearWater'
  | 'coast'
  | 'land';

export interface BuildingDef {
  name: string;
  cost: Cost;
  /** Bouwtijd in seconden. */
  buildTime: number;
  rule: PlacementRule;
  /** Productie per seconde op niveau 1. */
  produces?: Cost;
  /** Telt mee voor bouwplekken van een nederzetting. */
  usesSlot: boolean;
  hp: number;
  description: string;
}

export const BUILDINGS: Record<BuildingType, BuildingDef> = {
  farm: { name: 'Boerderij', cost: { wood: 40, gold: 15 }, buildTime: 8, rule: 'plains', produces: { food: 2.2 }, usesSlot: true, hp: 120, description: 'Voedsel. +60% op vruchtbare grond.' },
  lumber: { name: 'Houthakkershut', cost: { wood: 20, gold: 15 }, buildTime: 7, rule: 'nearForest', produces: { wood: 0.5 }, usesSlot: true, hp: 100, description: 'Hout, meer met veel bos in de buurt.' },
  quarry: { name: 'Steengroeve', cost: { wood: 50, gold: 20 }, buildTime: 10, rule: 'hills', produces: { stone: 1.0 }, usesSlot: true, hp: 160, description: 'Steen. +80% op een steenveld.' },
  ironmine: { name: 'IJzermijn', cost: { wood: 70, stone: 30, gold: 30 }, buildTime: 12, rule: 'hillsOrMountainEdge', produces: { iron: 0.55 }, usesSlot: true, hp: 160, description: 'IJzer. +100% op een ijzerader.' },
  goldmine: { name: 'Goudmijn', cost: { wood: 80, stone: 60, gold: 40 }, buildTime: 15, rule: 'goldVein', produces: { gold: 1.6 }, usesSlot: true, hp: 160, description: 'Goud. Alleen op een goudader.' },
  market: { name: 'Markt', cost: { wood: 100, stone: 40, gold: 60 }, buildTime: 14, rule: 'inVillage', produces: { gold: 1.1 }, usesSlot: true, hp: 150, description: 'Goud, meer per andere eigen markt. Elke markt opent één handelsroute (karavaan: voedsel wordt goud).' },
  barracks: { name: 'Kazerne', cost: { wood: 90, stone: 20, gold: 40 }, buildTime: 12, rule: 'land', usesSlot: true, hp: 200, description: 'Militie, speerdragers, zwaardvechters.' },
  range: { name: 'Schuttersbaan', cost: { wood: 110, gold: 50 }, buildTime: 12, rule: 'land', usesSlot: true, hp: 160, description: 'Boogschutters, kruisboogschutters.' },
  stable: { name: 'Stal', cost: { wood: 120, stone: 30, gold: 80 }, buildTime: 15, rule: 'land', usesSlot: true, hp: 180, description: 'Verkenners, ridders.' },
  smithy: { name: 'Smidse', cost: { wood: 80, stone: 60, gold: 60 }, buildTime: 14, rule: 'land', usesSlot: true, hp: 200, description: 'Upgrades voor wapens en harnassen.' },
  siegeworks: { name: 'Belegeringswerkplaats', cost: { wood: 200, stone: 60, gold: 120 }, buildTime: 20, rule: 'inTown', usesSlot: true, hp: 220, description: 'Stormram en trebuchet. Alleen in een stad.' },
  tower: { name: 'Wachttoren', cost: { wood: 60, stone: 40 }, buildTime: 10, rule: 'land', usesSlot: false, hp: 300, description: 'Zicht, kleine verdedigingsbonus en invloed.' },
  granary: { name: 'Voorraadschuur', cost: { wood: 80, stone: 20, gold: 30 }, buildTime: 10, rule: 'land', usesSlot: false, hp: 220, description: 'Bevoorradingspunt: verlengt de bevoorrading naar het front, legers vlakbij herstellen sneller.' },
  harbour: { name: 'Haven', cost: { wood: 150, stone: 40, gold: 70 }, buildTime: 16, rule: 'coast', produces: { gold: 0.6 }, usesSlot: true, hp: 240, description: 'Aan zee. Je legers kunnen inschepen en over zee varen; hier bouw je oorlogsschepen. Wat goud uit visserij en handel (niet als een vijandelijke vloot de haven blokkeert).' },
  castle: { name: 'Burcht', cost: { wood: 150, stone: 250, gold: 150 }, buildTime: 30, rule: 'land', usesSlot: false, hp: 1500, description: 'Garnizoen, grote verdedigingsbonus en invloed. Alleen in te nemen met belegering.' },
};

/**
 * Zee: met een haven mogen legers over water varen (inschepen kost tijd).
 * Oorlogsschepen vormen vloten die vijandelijke vloten en ingescheepte legers aanvallen.
 */
export const NAVAL = {
  /** Bewegingskost van een watertegel voor een ingescheept leger (vlakte = 1). */
  seaCost: 0.7,
  /** Extra kost bij in- of ontschepen. */
  embarkCost: 4,
  /** Een leger dat vanaf zee aanvalt, doet maar zoveel schade (landing). */
  landingMult: 0.6,
  ship: { name: 'Oorlogsschip', cost: { wood: 140, iron: 20, gold: 90 } as Cost, buildTime: 22, hp: 100, attack: 7 },
  maxQueue: 5,
  /** Tegels per seconde. */
  fleetSpeed: 2.6,
  engageRange: 3,
  /** Soldaten per schip per seconde die een vloot doodt van een ingescheept leger. */
  killPerShip: 1.6,
  /** Schade (hp per seconde) die een ingescheept leger per 100 man terugdoet. */
  armyHitBack: 6,
  blockadeRadius: 6,
  /** Herstel per seconde (hp) voor een vloot vlak bij een eigen haven. */
  repairPerSec: 2,
  vision: 9,
};

/**
 * Spelstijl Territoriaal: één troepenpool per huis die vanzelf groeit. Je stuurt
 * een deel van je troepen als golf over de grens; elke tegel kost troepen.
 */
/** Spelstijl Strijd: alleen legers nemen land in; bevoorrading en omsingeling. */
export const STRIJD = {
  startTroops: 1600,
  /** Seconden dat land afgesneden mag zijn voor het afbrokkelt. */
  pocketSec: 12,
  /** Inzetten: geen vijandelijk leger binnen deze afstand. */
  deployEnemyDist: 5,
  /** Minimum troepen per inzet. */
  deployMin: 40,
  presets: {
    infanterie: { spear: 0.5, sword: 0.3, militia: 0.2 },
    schutters: { archer: 0.5, crossbow: 0.3, spear: 0.2 },
    ruiters: { knight: 0.75, scout: 0.25 },
    gemengd: { spear: 0.3, sword: 0.2, archer: 0.25, knight: 0.15, militia: 0.1 },
  } as Record<string, Record<string, number>>,
};

/** Dieper gevecht (alle stijlen). */
export const COMBAT_X = {
  /** Ingraven: seconden stilstaan tot volledig ingegraven, en verdedigingsbonus. */
  digSeconds: 30,
  digBonus: 0.3,
  /** Aangevallen uit twee richtingen (≥100°): meer verliezen en moraalverlies. */
  flankMult: 1.35,
  flankCos: -0.17,
  /** Leger op afgesneden eigen land of diep in vijandelijk land: extra moraalverlies per seconde. */
  encircledMoraleDrain: 0.02,
};

export const TERR = {
  startTroops: 350,
  capBase: 500,
  capPerTile: 2.2,
  /** Extra plafond per nederzetting (gehucht, dorp, stad). */
  capPerTier: [150, 500, 1200],
  growthBase: 2,
  /** Groei per seconde als fractie van de troepen, minder naarmate het plafond nadert. */
  growthRate: 0.045,
  growthPerTile: 0.004,
  /** Kost per tegel neutraal land (× terreinkost). */
  neutralCost: 1,
  /** Vijandelijke tegel: basis × terreinverdediging, plus de troependichtheid van de verdediger. */
  enemyMult: 2,
  densityMult: 2,
  /** Deel van de dichtheid dat de verdediger per verloren tegel echt kwijt is. */
  defenderLoss: 0.85,
  fortMult: 2.5,
  /** Nederzetting innemen: (niveau+1) × dit, × 1,5 voor een hoofdstad, + 50% per muurniveau. */
  settlementCost: 90,
  hamletPerDefender: 1.6,
  speedBase: 6,
  speedPerSqrtTroop: 0.5,
  speedMax: 40,
  maxWaves: 4,
  ratios: [0.1, 0.25, 0.5, 0.75, 1],
  cityCost: 400,
  /** Elke volgende stad kost zoveel keer meer. */
  cityCostGrowth: 1.35,
  cityMinDist: 11,
  fortCost: 350,
  harbourCost: 300,
  shipCost: 120,
  /** Overschot boven het plafond verdwijnt met dit deel per seconde. */
  overCapDecay: 0.02,
  /** Legers: troepen per soldaat (rekruteren kost troepen uit de pool, ontbinden geeft een deel terug). */
  unitTroops: { militia: 1, spear: 1.4, sword: 2, archer: 1.6, crossbow: 2, scout: 1.8, knight: 4, ram: 30, trebuchet: 50, levy: 0.8 } as Record<string, number>,
  /** Compagnieën per klik. */
  recruitBatch: 5,
  disbandRefund: 0.8,
  /** Golven betalen ×armyMult per tegel binnen armyRadius van een vijandelijk veldleger (min. armyMin man). */
  armyMult: 3,
  armyRadius: 3,
  armyMin: 20,
  /** Legers lopen sneller in Territoriaal en Strijd (de kaart is groot, golven zijn snel). */
  armySpeedMult: 2.5,
  /** Vazal draagt dit deel van zijn groei af. */
  vassalShare: 0.25,
};

/** Productie- en upgradefactoren per niveau (index = niveau). */
export const LEVEL_OUTPUT = [0, 1, 1.75, 2.5];
export const LEVEL_UPGRADE_COST = [0, 0, 1.6, 2.6];
export const MAX_BUILDING_LEVEL = 3;

export const PRODUCTION = {
  fertileFarmBonus: 1.6,
  stoneFieldBonus: 1.8,
  ironVeinBonus: 2.0,
  /** Hout per bostegel binnen 2 tegels van een houthakkershut. */
  woodForestCap: 14,
  woodPerForestTile: 0.12,
  /** Extra goud per seconde per andere eigen markt (handel). */
  tradePerMarket: 0.35,
  tradeMaxPartners: 6,
  /** Productie van een ingenomen gebouw tijdens de overgangsperiode. */
  capturedOutput: 0.5,
  capturedPenaltySec: 60,
  /** Fractie van de bouwkosten die je terugkrijgt als buit bij plunderen. */
  plunderLoot: 0.5,
  /** Onrust verlaagt productie tot dit percentage. */
  unrestOutputPenalty: 0.4,
  /** Akkerbouw: +X per andere boerderij binnen 2 tegels (max farmClusterMax). */
  farmClusterBonus: 0.08,
  farmClusterMax: 3,
};

/** Voorraadschuur: bevoorradingsbron. */
export const GRANARY = {
  /** Legers binnen deze straal vullen bevoorrading sneller aan. */
  radius: 5,
  refillMult: 2.5,
  moraleRegenBonus: 0.01,
  /** Minimale afstand tussen twee eigen voorraadschuren. */
  minSpacing: 9,
  /** Invloed (land vasthouden) rond de schuur. */
  influence: 3,
};

/** Wachttoren en burcht: invloed, zicht en verdediging per niveau (index = niveau). */
export const TOWER = { radius: [0, 5, 6, 7], vision: [0, 13, 15, 17], defense: [1, 1.1, 1.15, 1.2], defenseRadius: 3 };
export const CASTLE = {
  radius: [0, 9, 12, 15],
  vision: [0, 12, 14, 16],
  defense: [1, 2.0, 2.5, 3.0],
  wallHp: [0, 1500, 2600, 4000],
  hillsBonus: 1.3,
  names: ['', 'Burcht', 'Versterkte burcht', 'Kasteel'],
};

// ---------------------------------------------------------------------------
// Eenheden
// ---------------------------------------------------------------------------

export const UNIT_IDS = ['militia', 'spear', 'sword', 'archer', 'crossbow', 'scout', 'knight', 'ram', 'trebuchet', 'levy'] as const;
export type UnitId = (typeof UNIT_IDS)[number];
export const U: Record<UnitId, number> = {
  militia: 0,
  spear: 1,
  sword: 2,
  archer: 3,
  crossbow: 4,
  scout: 5,
  knight: 6,
  ram: 7,
  trebuchet: 8,
  levy: 9,
};
export const UNIT_COUNT = UNIT_IDS.length;

export type UnitClass = 'infantry' | 'ranged' | 'cavalry' | 'siege';

export interface UnitDef {
  name: string;
  short: string;
  cls: UnitClass;
  attack: number;
  defense: number;
  hp: number;
  armor: number;
  /** Negeert zoveel pantser (kruisboog). */
  pierce: number;
  /** Snelheid (tegels per seconde op vlakte). */
  speed: number;
  cost: Cost;
  /** Onderhoud per soldaat per seconde. */
  upkeep: Cost;
  /** Trainingstijd per compagnie in seconden. */
  trainTime: number;
  /** Gebouw nodig om te rekruteren (null = niet te rekruteren, zoals de heerban). */
  requires: BuildingType | null;
  /** Moraalverlies-vermenigvuldiger (opgeroepen boeren breken sneller). */
  moraleLoss?: number;
  /** Schade aan muren per soldaat per seconde. */
  siege: number;
  /**
   * Bereik tegen muren (tegels, gemeten vanaf het midden van de nederzetting).
   * Een leger kan niet dichter komen dan de fortzone (FORT_ZONE_RADIUS), dus
   * een stormram 'aan de poort' heeft hier ~4.5.
   */
  siegeRange: number;
  /** Zicht (tegels). */
  vision: number;
  role: string;
}

export const UNITS: Record<UnitId, UnitDef> = {
  militia: { name: 'Boerenmilitie', short: 'MIL', cls: 'infantry', attack: 4, defense: 3, hp: 10, armor: 0, pierce: 0, speed: 1.0, cost: { food: 14, gold: 3 }, upkeep: { food: 0.004, gold: 0.0008 }, trainTime: 4, requires: 'barracks', siege: 0.02, siegeRange: 4.5, vision: 5, role: 'Goedkoop, land vasthouden' },
  spear: { name: 'Speerdragers', short: 'SPR', cls: 'infantry', attack: 5, defense: 7, hp: 12, armor: 1, pierce: 0, speed: 0.95, cost: { food: 15, wood: 10, gold: 6, iron: 2 }, upkeep: { food: 0.005, gold: 0.002 }, trainTime: 6, requires: 'barracks', siege: 0.02, siegeRange: 4.5, vision: 5, role: 'Anti-cavalerie, defensief' },
  sword: { name: 'Zwaardvechters', short: 'ZWD', cls: 'infantry', attack: 9, defense: 6, hp: 14, armor: 2, pierce: 0, speed: 0.9, cost: { food: 20, gold: 12, iron: 8 }, upkeep: { food: 0.006, gold: 0.004 }, trainTime: 8, requires: 'barracks', siege: 0.03, siegeRange: 4.5, vision: 5, role: 'Zware infanterie' },
  archer: { name: 'Boogschutters', short: 'BOG', cls: 'ranged', attack: 6, defense: 2, hp: 9, armor: 0, pierce: 0, speed: 1.0, cost: { food: 15, wood: 15, gold: 8 }, upkeep: { food: 0.005, gold: 0.003 }, trainTime: 7, requires: 'range', siege: 0.01, siegeRange: 5, vision: 6, role: 'Afstand, sterk achter muren' },
  crossbow: { name: 'Kruisboogschutters', short: 'KRB', cls: 'ranged', attack: 8, defense: 3, hp: 10, armor: 1, pierce: 3, speed: 0.85, cost: { food: 15, wood: 10, gold: 12, iron: 6 }, upkeep: { food: 0.005, gold: 0.004 }, trainTime: 9, requires: 'range', siege: 0.015, siegeRange: 5, vision: 6, role: 'Afstand, doorboort pantser' },
  scout: { name: 'Verkenners', short: 'VRK', cls: 'cavalry', attack: 5, defense: 3, hp: 12, armor: 0, pierce: 0, speed: 2.2, cost: { food: 25, gold: 12 }, upkeep: { food: 0.007, gold: 0.004 }, trainTime: 7, requires: 'stable', siege: 0, siegeRange: 0, vision: 11, role: 'Snel, zicht, plunderen' },
  knight: { name: 'Ridders', short: 'RID', cls: 'cavalry', attack: 14, defense: 9, hp: 22, armor: 3, pierce: 0, speed: 1.6, cost: { food: 35, gold: 30, iron: 12 }, upkeep: { food: 0.01, gold: 0.01 }, trainTime: 12, requires: 'stable', siege: 0.02, siegeRange: 4.5, vision: 6, role: 'Schokcavalerie, sterk in open veld' },
  ram: { name: 'Stormram', short: 'RAM', cls: 'siege', attack: 1, defense: 4, hp: 40, armor: 2, pierce: 0, speed: 0.5, cost: { wood: 60, gold: 20 }, upkeep: { food: 0.004, gold: 0.004 }, trainTime: 15, requires: 'siegeworks', siege: 6, siegeRange: 4.5, vision: 3, role: 'Rammen van poorten en muren' },
  levy: { name: 'Heerban', short: 'HRB', cls: 'infantry', attack: 3, defense: 2, hp: 9, armor: 0, pierce: 0, speed: 0.95, cost: {}, upkeep: { food: 0.004 }, trainTime: 0, requires: null, siege: 0.015, siegeRange: 4.5, vision: 5, role: 'Opgeroepen boeren: gratis maar zwak, en ze werken je land niet zolang ze onder de wapens zijn', moraleLoss: 1.5 },
  trebuchet: { name: 'Trebuchet', short: 'TRB', cls: 'siege', attack: 3, defense: 1, hp: 30, armor: 0, pierce: 0, speed: 0.35, cost: { wood: 100, stone: 40, gold: 40 }, upkeep: { food: 0.004, gold: 0.006 }, trainTime: 25, requires: 'siegeworks', siege: 12, siegeRange: 7, vision: 4, role: 'Muren slopen van afstand' },
};

/** Soldaten per compagnie (één rekruteerorder). Belegeringswapens per stuk. */
export const COMPANY_SIZE: Record<UnitId, number> = {
  militia: 10, spear: 10, sword: 10, archer: 10, crossbow: 10, scout: 5, knight: 5, ram: 1, trebuchet: 1, levy: 10,
};

/**
 * Countermatrix: COUNTER[aanvaller][verdediger]. 1 = neutraal.
 * Rijen/kolommen volgen UNIT_IDS:
 *        mil  spr  swd  arc  crb  sct  kni  ram  trb  hrb
 */
export const COUNTER: number[][] = [
  /* militia  */ [1.0, 0.8, 0.7, 1.1, 1.0, 0.8, 0.5, 1.5, 1.5, 1.2],
  /* spear    */ [1.1, 1.0, 0.7, 0.9, 0.9, 2.2, 2.5, 1.3, 1.3, 1.2],
  /* sword    */ [1.6, 1.7, 1.0, 1.4, 1.3, 1.0, 0.8, 2.0, 2.0, 1.8],
  /* archer   */ [1.5, 1.5, 1.2, 1.0, 1.0, 0.6, 0.6, 0.8, 1.0, 1.6],
  /* crossbow */ [1.2, 1.3, 1.6, 1.0, 1.0, 0.9, 2.0, 1.0, 1.2, 1.3],
  /* scout    */ [1.2, 0.4, 0.6, 1.8, 1.6, 1.0, 0.5, 2.5, 2.5, 1.4],
  /* knight   */ [1.6, 0.4, 1.4, 2.2, 2.0, 1.5, 1.0, 2.0, 2.0, 1.9],
  /* ram      */ [0.3, 0.3, 0.3, 0.3, 0.3, 0.3, 0.3, 0.3, 0.3, 0.3],
  /* trebuchet*/ [0.5, 0.5, 0.5, 0.5, 0.5, 0.5, 0.5, 0.5, 0.5, 0.5],
  /* levy     */ [0.9, 0.7, 0.6, 1.0, 0.9, 0.7, 0.45, 1.3, 1.3, 1.0],
];

// ---------------------------------------------------------------------------
// Heerban (opgeroepen boeren)
// ---------------------------------------------------------------------------

export const LEVY = {
  /** Hoogstens dit deel van de bevolking van een nederzetting kan opgeroepen worden. */
  raiseFraction: 0.35,
  /** Maximale heerban per nederzetting, per niveau (gehucht, dorp, stad). */
  maxPerTier: [30, 80, 160],
  /** Zoveel inwoners blijven altijd thuis. */
  minPopLeft: 20,
  /** Moraal van een net opgeroepen heerban. */
  startMorale: 0.75,
  /** Na het ontbinden kan een nederzetting zo lang geen nieuwe heerban leveren (s). */
  cooldownSec: 45,
};

// ---------------------------------------------------------------------------
// Opbrengst van het land
// ---------------------------------------------------------------------------

/**
 * Elke bewerkte tegel binnen de invloed van een nederzetting levert dit per
 * seconde op (bij 100% controle). Hoeveel tegels bewerkt worden hangt af van
 * de bevolking: LAND.popPerTile inwoners per tegel. Opgeroepen boeren werken
 * het land niet, dus een grote heerban kost je opbrengst.
 */
export const LAND_YIELD: Record<number, Cost> = {
  0: { food: 0.012 },
  1: { wood: 0.008, food: 0.003 },
  2: { stone: 0.004, food: 0.005, iron: 0.001 },
  3: {},
  4: { food: 0.004 },
  5: {},
  6: {},
  7: { food: 0.006, gold: 0.003 },
};
export const LAND = {
  popPerTile: 2,
  fertileFood: 0.012,
  coastFood: 0.004,
  goldVein: 0.015,
  /** Hoe vaak (s) de bewerkte tegels per nederzetting opnieuw geteld worden. */
  cacheSec: 5,
};

// ---------------------------------------------------------------------------
// Diplomatie
// ---------------------------------------------------------------------------

export const DIPLOMACY = {
  /** Wapenstilstand na een vrede (s): geen oorlog verklaren. */
  truceSec: 180,
  /** Mening van het slachtoffer over wie oorlog verklaart. */
  declareOpinion: -45,
  /** Mening van alle anderen over een agressor. */
  aggressorOpinion: -6,
  /** Mening drijft per seconde naar de basiswaarde. */
  opinionDriftPerSec: 0.05,
  borderOpinion: -10,
  allyOpinion: 25,
  warOpinion: -40,
  allianceMinOpinion: 30,
  /** Oorlogsscore. */
  scorePerTile: 0.04,
  scorePerSettlement: [6, 14, 24],
  scoreCapital: 15,
  scorePerSoldier: 0.04,
  /** AI vraagt/aanvaardt vrede bij dit scoreverschil. */
  aiPeaceScore: 18,
  /** Na zoveel seconden oorlog zonder duidelijke winnaar wil de AI vrede. */
  aiStalemateSec: 480,
  /** Schatting bij vrede: goud per punt scoreverschil (verliezer betaalt). */
  tributePerScore: 8,
  /** Een aanbod vervalt na zoveel seconden. */
  offerSec: 45,
};

/** Versterkingen die naar een leger marcheren, voegen zich binnen deze afstand bij. */
export const REINFORCE = { joinRange: 1.8 };

// ---------------------------------------------------------------------------
// Gevecht
// ---------------------------------------------------------------------------

export const COMBAT = {
  /** Algemene snelheid van gevechten: hoger = sneller doden. */
  battleRate: 0.008,
  /** Hoeveel verdediging meetelt in de schadereductie per punt. */
  defenseWeight: 0.08,
  /** Schadereductie per punt pantser. */
  armorWeight: 0.15,
  /** Gevechtsafstand tussen vijandige legers (tegels). */
  engageRange: 3,
  /** Afstandseenheden zijn sterker in de eerste ticks van een gevecht. */
  rangedOpeningTicks: 30,
  rangedOpeningBonus: 1.5,
  /** Afstandseenheden achter muren. */
  rangedWallBonus: 1.4,
  /** Infanterie en cavalerie die een garnizoen achter intacte muren aanvallen (moeten klimmen). */
  meleeVsWallsMult: 0.5,
  /** Moraalverlies = verliesfractie * dit getal. */
  moraleLossMult: 1.3,
  /** Moraalverlies per gevechtstick, los van verliezen. */
  moraleDrainPerTick: 0.0015,
  /** Onder deze moraal slaat een leger op de vlucht. */
  routMorale: 0.25,
  /** Hoe lang een gevlucht leger niet kan vechten (seconden). */
  routSeconds: 10,
  /** Moraal na het vluchten. */
  moraleAfterRout: 0.4,
  /** Extra schade die een vluchtend leger oploopt. */
  routDamageMult: 1.5,
  moraleRegenPerSec: 0.02,
  /** Kracht = (0.4 + 0.6 * moraal). */
  moraleFloor: 0.4,
  /** Stance 'verdedigen' geeft deze bonus. */
  holdDefenseBonus: 1.15,
  /** Gewicht van verdediging in de frontkracht. */
  defenseStrengthWeight: 0.5,
  /** Smidse: +X aanval per wapenniveau, +Y pantser per harnasniveau. */
  weaponLevelBonus: 0.1,
  armorLevelBonus: 0.6,
  smithyMaxLevel: 3,
  smithyCost: (lvl: number): Cost => ({ iron: 60 * lvl, gold: 80 * lvl }),
};

// ---------------------------------------------------------------------------
// Front en verovering
// ---------------------------------------------------------------------------

export const FRONT = {
  /** Een leger in aanval drukt op vijandelijk land binnen deze straal. */
  radius: 4,
  /** Verdedigende legers binnen deze straal tellen mee in het frontsegment. */
  defenseRadius: 6,
  /** Weerstand van onverdedigd land (kracht). */
  landResistance: 40,
  /** Tegels per seconde per punt netto frontdruk. */
  tilesPerPowerPerSec: 0.006,
  maxTilesPerSec: 7,
  /** Hoe lang een tegel als 'betwist' gearceerd blijft (seconden). */
  contestedSeconds: 6,
};

/** Belegering: schade van niet-belegeringseenheden aan palissades. */
export const SIEGE = {
  /** Stenen muren en burchten kunnen alleen door belegeringswapens beschadigd worden. */
  onlySiegeDamagesStone: true,
  wallRepairPerSec: 4,
  /** Muren herstellen alleen als er geen vijand binnen deze straal staat. */
  repairSafeRadius: 6,
};

// ---------------------------------------------------------------------------
// Bevoorrading
// ---------------------------------------------------------------------------

export const SUPPLY = {
  /** Maximale bevoorradingsafstand (in vlakte-tegels) vanaf een nederzetting of burcht. */
  range: 22,
  /** Bevoorrading die een leger per seconde verliest buiten bereik. */
  drainPerSec: 0.025,
  refillPerSec: 0.1,
  /** Onder deze bevoorrading: uitputting (verliezen) en minder kracht. */
  lowThreshold: 0.3,
  attritionPerSec: 0.01,
  lowSupplyPowerMult: 0.7,
  lowSupplyMoraleDrainPerSec: 0.01,
};

/** Bevoorradingskonvooien: wagens die een leger buiten bereik bevoorraden. */
export const CONVOY = {
  /** Kost per konvooi: vast + per soldaat. */
  foodBase: 30,
  foodPerSoldier: 0.25,
  gold: 10,
  /** Snelheid in vlakte-tegels per seconde (wegen tellen zoals bij legers). */
  speed: 1.9,
  /** Afstand (tegels) waarop het konvooi het leger bereikt. */
  reach: 1.6,
  /** Auto-konvooi: sturen als de bevoorrading hieronder zakt. */
  autoBelow: 0.55,
  /** Een vijandelijk leger (in oorlog) binnen deze afstand plundert een konvooi of karavaan. */
  raidRange: 2.2,
  /** Maximale padlengte (tegels). */
  maxPath: 140,
  /** AI: inactieve legers jagen op karavanen binnen deze afstand. */
  aiHuntRange: 9,
};

/** Handelsroutes: karavanen ruilen voedsel voor goud tussen een markt en een andere nederzetting. */
/**
 * Markthandel: met minstens één markt koop of verkoop je grondstoffen voor goud.
 * Elke partij duwt de prijs op (per factie); die druk zakt langzaam terug.
 */
export const EXCHANGE = {
  lot: 50,
  buy: { wood: 1.4, stone: 2.2, iron: 2.8, food: 0.45 } as Record<string, number>,
  sell: { wood: 0.45, stone: 0.7, iron: 0.9, food: 0.18 } as Record<string, number>,
  /** Prijsdruk per partij (+8%) en hoeveel daarvan per seconde terugzakt. */
  pressurePerLot: 0.08,
  pressureDecayPerSec: 0.004,
  maxPressure: 2,
};

/** Huurlingen: soldaten voor goud, zonder bevolking. */
export const MERCENARY = {
  /** Goudwaarde van elke grondstof in de normale prijs. */
  goldValue: { food: 0.3, wood: 0.6, stone: 0.8, iron: 1.1, gold: 1 } as Record<string, number>,
  priceMult: 2.2,
  /** Prijsstijging per huur (zakt terug zoals de marktprijs). */
  pressurePerHire: 0.15,
  /** Huurlingen staan sneller klaar. */
  timeMult: 0.5,
};

/** AI-handel op de markt. */
export const AI_TRADE = {
  goldReserve: 200,
  warReserve: 250,
  /** Boven dit goud bouwt en verbetert de AI extra. */
  richGold: 1500,
  minStone: 120,
  minWood: 150,
  minIron: 60,
  minFood: 200,
  keepFood: 2500,
  keepOther: 1500,
  lotsPerThink: 3,
  /** Koop niet als de prijs hoger is dan zoveel keer de basisprijs. */
  maxPriceMult: 1.8,
  /** Een vijandelijk veldleger binnen zoveel tegels aanvallen als we zoveel sterker zijn. */
  preyRange: 14,
  preyRatio: 1.5,
};

export const TRADE = {
  /** Voedsel dat een karavaan bij vertrek meeneemt. */
  cargoFood: 60,
  /** Goud bij aankomst: vast + per tegel afstand. */
  goldBase: 10,
  goldPerTile: 1.4,
  /** Handel met een ander huis levert meer op; zij krijgen ook een deel. */
  foreignMult: 1.35,
  partnerShare: 0.35,
  /** Mening van de partner per geslaagde rit. */
  partnerOpinion: 1.5,
  speed: 1.5,
  maxPath: 110,
  /** Wachttijd (s) na een plundering of blokkade. */
  retrySec: 25,
  /** Wachttijd (s) bij vertrek, ook om voedsel te laden. */
  loadSec: 3,
  /** Routes per markt. */
  perMarket: 1,
  /** Plunderaar krijgt dit deel van de waarde in goud. */
  lootShare: 0.6,
};

// ---------------------------------------------------------------------------
// Economie: honger, onrust, onderhoud
// ---------------------------------------------------------------------------

export const UPKEEP = {
  /** Desertie per seconde bij honger of geen soldij. */
  starveDesertionPerSec: 0.01,
  unpaidDesertionPerSec: 0.005,
  starveMoraleLossPerSec: 0.02,
  unrestGainStarvingPerSec: 0.01,
  unrestGainUnpaidPerSec: 0.005,
  unrestDecayPerSec: 0.003,
};

export const ARMY = {
  /** Basissnelheid; wordt vermenigvuldigd met de traagste eenheid. */
  baseSpeed: 1.6,
  lowSupplySpeedMult: 0.8,
  /** Legers op dezelfde tegel kunnen samengevoegd worden binnen deze afstand. */
  mergeRange: 1.5,
  /** Minimale grootte; kleiner = leger lost op. */
  minSize: 0.5,
};

// ---------------------------------------------------------------------------
// Overwinning
// ---------------------------------------------------------------------------

export const VICTORY = {
  /** Fractie van alle landtegels die je moet bezitten om te winnen. */
  landShare: 0.55,
};

// ---------------------------------------------------------------------------
// AI
// ---------------------------------------------------------------------------

export const AI = {
  /** Om de hoeveel seconden een AI-factie beslist. */
  thinkEverySec: 2,
  /** Een AI valt aan als zijn veldleger zoveel sterker is dan wat hij verwacht. */
  attackRatio: 1.3,
  /** Minimaal veldleger (soldaten) voor een aanval. */
  minAttackSize: 60,
  /** Maximale afstand (tegels) van de hoofdstad tot een aanvalsdoel. */
  maxTargetDistance: 140,
  /** Een doel moet binnen zoveel tegels van eigen land liggen (bevoorrading!). */
  maxBorderGap: 28,
  /** Scorebonus voor een vijandelijke nederzetting als doel (in oorlog). */
  warTargetBonus: 20,
  /** Voor neutrale gehuchten mag de afstand tot eigen land groter zijn. */
  maxHamletGap: 30,
  /** Vanaf welke seconde AI's mogen aanvallen (rustige opening). */
  peaceSeconds: 150,
  /** Om de hoeveel seconden de AI aan diplomatie denkt. */
  diploEverySec: 6,
  /** Grensoorlog: hoe lang een veldleger aan het front blijft (s) en hoe ver het zoekt. */
  raidSeconds: 90,
  raidRange: 30,
  /** Doelgrootte van het leger per inwoner. */
  armyPerPop: 0.45,
  difficulty: {
    makkelijk: { economy: 0.8, aggression: 0.6 },
    normaal: { economy: 1.0, aggression: 1.0 },
    moeilijk: { economy: 1.25, aggression: 1.35 },
  } as Record<string, { economy: number; aggression: number }>,
};

// ---------------------------------------------------------------------------
// Facties (uiterlijk)
// ---------------------------------------------------------------------------

export const FACTION_STYLES: { name: string; color: [number, number, number]; emblem: number }[] = [
  { name: 'Huis Valcke', color: [196, 48, 43], emblem: 0 },
  { name: 'Huis Aerden', color: [42, 92, 170], emblem: 1 },
  { name: 'Huis Gruyter', color: [214, 166, 32], emblem: 2 },
  { name: 'Huis Mertens', color: [44, 140, 74], emblem: 3 },
  { name: 'Huis Dornick', color: [128, 58, 150], emblem: 4 },
  { name: 'Huis Lanoy', color: [226, 112, 30], emblem: 5 },
  { name: 'Huis Strael', color: [30, 150, 160], emblem: 6 },
  { name: 'Huis Brabe', color: [210, 210, 200], emblem: 7 },
  { name: 'Huis Coninck', color: [120, 20, 30], emblem: 8 },
  { name: 'Huis Vos', color: [20, 50, 110], emblem: 9 },
  { name: 'Huis Haecht', color: [150, 200, 60], emblem: 10 },
  { name: 'Huis Rijckel', color: [230, 120, 160], emblem: 11 },
  { name: 'Huis Sterck', color: [70, 70, 75], emblem: 3 },
  { name: 'Huis Leeuw', color: [240, 200, 110], emblem: 0 },
  { name: 'Huis Moerman', color: [90, 60, 30], emblem: 5 },
  { name: 'Huis Dyle', color: [100, 170, 230], emblem: 6 },
  { name: 'Huis Wauters', color: [170, 90, 200], emblem: 1 },
  { name: 'Huis Beke', color: [20, 110, 90], emblem: 4 },
  { name: 'Huis Ravens', color: [160, 40, 110], emblem: 2 },
  { name: 'Huis Aelst', color: [200, 80, 60], emblem: 9 },
  { name: 'Huis Linden', color: [60, 120, 30], emblem: 8 },
  { name: 'Huis Speeck', color: [255, 160, 60], emblem: 11 },
  { name: 'Huis Corte', color: [80, 90, 170], emblem: 10 },
  { name: 'Huis Pauwels', color: [0, 170, 200], emblem: 7 },
];
/** Maximaal aantal facties in een spel. */
export const MAX_FACTIONS = FACTION_STYLES.length;
/** Aantal wapenfiguren (zie drawShield). */
export const EMBLEM_COUNT = 12;

/** Tempo "snel": eenvoudiger en vlotter begin. */
export const FAST = {
  startResMult: 2,
  startPop: 190,
  buildTimeMult: 0.5,
  trainTimeMult: 0.6,
  expansionSpeedMult: 2,
  expansionPointsMult: 1.5,
  popGrowthMult: 1.6,
  supplyDrainMult: 0.3,
};

/** Startbonus naar keuze voor de speler. */
export const PERKS = ['evenwicht', 'handel', 'krijg', 'groei', 'bouw'] as const;
export type Perk = (typeof PERKS)[number];

/** Spelmodus "Alleen oorlog". */
export const WAR_MODE = {
  startRes: { food: 1500, wood: 800, stone: 400, iron: 300, gold: 1200 } as Record<ResKey, number>,
  /** Startleger per factie (per eenheidstype). */
  army: { militia: 30, spear: 40, sword: 20, archer: 30, knight: 12 } as Partial<Record<UnitId, number>>,
  /** Om de zoveel seconden komen er gratis versterkingen bij de hoofdstad. */
  reinforceSec: 30,
  reinforceBase: 10,
  reinforcePerSettlement: 4,
  reinforceMax: 60,
  /** Verdeling van versterkingen. */
  mix: { spear: 0.35, archer: 0.25, sword: 0.2, knight: 0.12, militia: 0.08 } as Partial<Record<UnitId, number>>,
  aggressionMult: 1.4,
};

/** Vazallen. */
export const VASSAL = {
  /** Deel van het goudinkomen van een vazal dat naar de leenheer gaat. */
  tributeShare: 0.3,
  /** Vrijwillig vazal als de eisende partij zoveel keer sterker is. */
  peaceRatio: 3.5,
  /** In oorlog: vazal worden als je zoveel zwakker bent of duidelijk verliest. */
  warRatio: 2.2,
  /** Na zoveel seconden kan de leenheer de vazal inlijven. */
  annexAfterSec: 240,
  /** Goud per landtegel om in te lijven. */
  annexGoldPerTile: 0.6,
  /** Een vazal wordt onafhankelijk als hij sterker wordt dan dit deel van de leenheer. */
  breakFreeRatio: 0.9,
};
export const NEUTRAL_COLOR: [number, number, number] = [120, 110, 95];

// ---------------------------------------------------------------------------
// Cultuur en uitrusting (deel 2)
// ---------------------------------------------------------------------------

/**
 * Wijziging van een eenheid door cultuur of uitrusting. Alles is een
 * vermenigvuldiger (1 = neutraal) behalve armor/pierce/defense/range (optellen).
 */
export interface UnitMod {
  attack?: number;
  defense?: number;
  armor?: number;
  pierce?: number;
  speed?: number;
  /** Moraalverlies (lager = taaier). */
  moraleLoss?: number;
  /** Charge-schade van ruiters. */
  charge?: number;
  /** Bereik van schutters (vermenigvuldiger). */
  range?: number;
  /** Schade die deze eenheid oploopt van pijlen en bouten. */
  rangedTaken?: number;
  /** Extra counter tegen een klasse (aanvaller-kant). */
  vs?: Partial<Record<UnitClass, number>>;
  /** Vermoeidheid (lager = minder moe). */
  fatigue?: number;
  /** Gevechtskracht in bos / op heuvels. */
  forest?: number;
  hills?: number;
  /** Ruiters schieten (ruiterboogschutters). */
  shoots?: boolean;
  /** Moraalschade die deze eenheid toebrengt. */
  moraleDmg?: number;
  /** Draagt (geen) schilden: bepaalt of een schildmuur kan. */
  shield?: boolean;
  /** Draagt pieken: pikenhaag in plaats van schildmuur. */
  pike?: boolean;
}

export interface CultureDef {
  name: string;
  nameEn: string;
  desc: string;
  descEn: string;
  /** Per eenheidsklasse. */
  cls: Partial<Record<UnitClass, UnitMod>>;
  /** Geldt voor iedereen. */
  all?: UnitMod;
  /** Voorkeursopstelling van de slag-AI. */
  template: 'line' | 'defend' | 'hook' | 'wedge';
}

export const CULTURES: CultureDef[] = [
  {
    name: 'Woudvolk',
    nameEn: 'Forest folk',
    desc: 'Vechten +25% in bos, schutters schieten 15% verder.',
    descEn: 'Fight +25% in forest, archers shoot 15% further.',
    all: { forest: 1.25 },
    cls: { ranged: { range: 1.15 } },
    template: 'defend',
  },
  {
    name: 'Heidevolk',
    nameEn: 'Heath riders',
    desc: 'Ruiters 15% sneller en charge +30%. Voetvolk iets zwakker.',
    descEn: 'Cavalry 15% faster and +30% charge. Infantry slightly weaker.',
    cls: { cavalry: { speed: 1.15, charge: 1.3 }, infantry: { attack: 0.92 } },
    template: 'hook',
  },
  {
    name: 'Hooglanders',
    nameEn: 'Highlanders',
    desc: 'Voetvolk taai: 20% minder moraalverlies en vermoeidheid, +20% op heuvels.',
    descEn: 'Tough infantry: 20% less morale loss and fatigue, +20% on hills.',
    cls: { infantry: { moraleLoss: 0.8, fatigue: 0.8 } },
    all: { hills: 1.2 },
    template: 'wedge',
  },
  {
    name: 'Stedelingen',
    nameEn: 'Burghers',
    desc: 'Gildemilities: +1 pantser voor speren en kruisbogen, militie +15% aanval.',
    descEn: 'Guild militias: +1 armour for spears and crossbows, militia +15% attack.',
    cls: {},
    template: 'line',
  },
  {
    name: 'Kustvolk',
    nameEn: 'Coast folk',
    desc: 'Schutters +15% aanval, iedereen 10% sneller door moeras en doorwaadbare plaatsen.',
    descEn: 'Archers +15% attack, everyone 10% faster through swamp and fords.',
    cls: { ranged: { attack: 1.15 } },
    template: 'line',
  },
];
/** Uitzonderingen per eenheid die niet per klasse gaan (Stedelingen). */
export const CULTURE_UNIT: Record<number, Partial<Record<UnitId, UnitMod>>> = {
  3: { spear: { armor: 1 }, crossbow: { armor: 1 }, militia: { attack: 1.15 } },
};
/** Kustvolk: snelheid in moeras/doorwaadbare plaats. */
export const COAST_WET_SPEED = 1.1;

export interface VariantDef {
  name: string;
  nameEn: string;
  desc: string;
  descEn: string;
  mod: UnitMod;
}

/**
 * Uitrusting per eenheidstype. Index 0 is altijd de standaard. Een keuze geldt
 * voor alle soldaten van dat type in je rijk, ook in automatische gevechten.
 */
export const VARIANTS: Partial<Record<UnitId, VariantDef[]>> = {
  militia: [
    { name: 'Standaard', nameEn: 'Standard', desc: 'Speer en dorsvlegel.', descEn: 'Spear and flail.', mod: {} },
    { name: 'Hellebaarden', nameEn: 'Halberds', desc: 'Counter ruiters ×1.6, aanval -10%.', descEn: 'Counter cavalry ×1.6, attack -10%.', mod: { attack: 0.9, vs: { cavalry: 1.6 } } },
    { name: 'Schilden', nameEn: 'Shields', desc: 'Pijlen doen 35% minder, +2 verdediging, 10% trager. Kan een schildmuur vormen.', descEn: 'Arrows deal 35% less, +2 defence, 10% slower. Can form a shield wall.', mod: { rangedTaken: 0.65, defense: 2, speed: 0.9, shield: true } },
  ],
  spear: [
    { name: 'Standaard', nameEn: 'Standard', desc: 'Speer en schild.', descEn: 'Spear and shield.', mod: {} },
    { name: 'Lange pieken', nameEn: 'Long pikes', desc: 'Counter ruiters ×1.4, aanval -15%, 10% trager. Pikenhaag in plaats van schildmuur: nog sterker tegen charges, maar geen schilden tegen pijlen.', descEn: 'Counter cavalry ×1.4, attack -15%, 10% slower. Pike hedge instead of shield wall: even stronger against charges, but no shields against arrows.', mod: { attack: 0.85, speed: 0.9, vs: { cavalry: 1.4 }, shield: false, pike: true } },
    { name: 'Groot schild', nameEn: 'Tower shield', desc: 'Pijlen doen 50% minder, +2 verdediging, counter ruiters ×0.8.', descEn: 'Arrows deal 50% less, +2 defence, counter cavalry ×0.8.', mod: { rangedTaken: 0.5, defense: 2, vs: { cavalry: 0.8 } } },
  ],
  sword: [
    { name: 'Standaard', nameEn: 'Standard', desc: 'Zwaard en schild.', descEn: 'Sword and shield.', mod: {} },
    { name: 'Tweehanders', nameEn: 'Greatswords', desc: 'Aanval +35%, -1 pantser, counter voetvolk ×1.1. Geen schild: geen schildmuur.', descEn: 'Attack +35%, -1 armour, counter infantry ×1.1. No shield: no shield wall.', mod: { attack: 1.35, armor: -1, vs: { infantry: 1.1 }, shield: false } },
    { name: 'Maliën', nameEn: 'Mail', desc: '+1 pantser, +2 verdediging, aanval -10%, sneller moe.', descEn: '+1 armour, +2 defence, attack -10%, tire faster.', mod: { armor: 1, defense: 2, attack: 0.9, fatigue: 1.25 } },
  ],
  archer: [
    { name: 'Standaard', nameEn: 'Standard', desc: 'Korte boog.', descEn: 'Short bow.', mod: {} },
    { name: 'Langboog', nameEn: 'Longbow', desc: 'Bereik +30%, aanval +10%, 10% trager.', descEn: 'Range +30%, attack +10%, 10% slower.', mod: { range: 1.3, attack: 1.1, speed: 0.9 } },
    { name: 'Brandpijlen', nameEn: 'Fire arrows', desc: 'Moraalschade ×1.6, counter belegering ×2, aanval -10%.', descEn: 'Morale damage ×1.6, counter siege ×2, attack -10%.', mod: { attack: 0.9, moraleDmg: 1.6, vs: { siege: 2 } } },
  ],
  crossbow: [
    { name: 'Standaard', nameEn: 'Standard', desc: 'Kruisboog.', descEn: 'Crossbow.', mod: {} },
    { name: 'Pavese', nameEn: 'Pavise', desc: 'Pijlen doen 55% minder, +2 verdediging, 20% trager. Kan achter een schildmuur van pavesen schieten.', descEn: 'Arrows deal 55% less, +2 defence, 20% slower. Can shoot from behind a wall of pavises.', mod: { rangedTaken: 0.45, defense: 2, speed: 0.8, shield: true } },
    { name: 'Zware kruisboog', nameEn: 'Heavy crossbow', desc: '+2 doorboring, counter ruiters ×1.2, aanval -10%.', descEn: '+2 pierce, counter cavalry ×1.2, attack -10%.', mod: { pierce: 2, attack: 0.9, vs: { cavalry: 1.2 } } },
  ],
  scout: [
    { name: 'Standaard', nameEn: 'Standard', desc: 'Lichte ruiters.', descEn: 'Light riders.', mod: {} },
    { name: 'Ruiterboogschutters', nameEn: 'Horse archers', desc: 'Schieten op afstand in een veldslag, melee -30%.', descEn: 'Shoot at range in a field battle, melee -30%.', mod: { attack: 0.7, shoots: true } },
  ],
  knight: [
    { name: 'Standaard', nameEn: 'Standard', desc: 'Lans en zwaard.', descEn: 'Lance and sword.', mod: {} },
    { name: 'Zware lansen', nameEn: 'Heavy lances', desc: 'Charge +60%, maar daarna -15% in de melee.', descEn: 'Charge +60%, but -15% in melee afterwards.', mod: { charge: 1.6, attack: 0.85 } },
    { name: 'Lichte ruiterij', nameEn: 'Light horse', desc: '25% sneller, -1 pantser, counter schutters ×1.3.', descEn: '25% faster, -1 armour, counter ranged ×1.3.', mod: { speed: 1.25, armor: -1, vs: { ranged: 1.3 } } },
  ],
};
/** Eenheden met een schild in de standaarduitrusting. */
export const SHIELD_UNITS: Partial<Record<UnitId, boolean>> = { spear: true, sword: true };

/**
 * Voorkeursuitrusting van de AI per cultuur (index in VARIANTS). Bij de start
 * kiest elk AI-huis met 60% kans deze uitrusting; later past het zich aan
 * aan wat zijn vijanden in het veld hebben.
 */
export const CULTURE_GEAR: Record<number, Partial<Record<UnitId, number>>> = {
  0: { archer: 1, spear: 2, scout: 1 },
  1: { knight: 1, scout: 1, militia: 1 },
  2: { sword: 1, spear: 1, militia: 1 },
  3: { crossbow: 1, spear: 2, militia: 2 },
  4: { archer: 2, crossbow: 2, sword: 2 },
};
export const AI_GEAR = {
  /** Kans per uitrusting om bij de start de cultuurvoorkeur te nemen. */
  startChance: 0.6,
  /** Zo vaak (s) bekijkt de AI zijn uitrusting opnieuw. */
  reviewSec: 90,
  /** Alleen omscholen met zoveel goud over na de kost. */
  goldReserve: 250,
  /** Vanaf dit aandeel ruiters bij de vijand: anti-ruitergerei. */
  cavShare: 0.25,
  /** Vanaf dit aandeel schutters bij de vijand: schilden. */
  rangedShare: 0.35,
};

/** Omscholen: vaste kost + per soldaat van dat type dat je nu hebt. */
export const RETRAIN = { gold: 60, goldPerSoldier: 1.2, iron: 10 };

// ---------------------------------------------------------------------------
// Veldslagen (deel 2)
// ---------------------------------------------------------------------------

export const BATTLE = {
  /** Een veldslag start als beide kanten minstens zoveel man hebben. */
  minSize: 60,
  /** Ook legers binnen deze afstand (tegels) doen mee. */
  joinRange: 5,
  /** Slagveld in cellen. */
  w: 80,
  h: 50,
  /** Cellen per kaarttegel. */
  cellsPerTile: 8,
  /** Opstellingszone: dit deel van de breedte aan elke kant. */
  deployFrac: 0.28,
  /** Mannen per blok, per klasse. */
  blockSize: { infantry: 40, ranged: 30, cavalry: 20, siege: 2 } as Record<UnitClass, number>,
  /** Cellen per seconde op open veld bij snelheid 1. */
  cellsPerSec: 2.6,
  /** Rijen per formatie en hoeveel cellen per man in de breedte. */
  formations: {
    line: { ranks: 4, speed: 1, defense: 1, rangedTaken: 1 },
    column: { ranks: 10, speed: 1.35, defense: 0.8, rangedTaken: 1.1 },
    square: { ranks: 6, speed: 0, defense: 1.25, rangedTaken: 1.25 },
    loose: { ranks: 2, speed: 1.05, defense: 0.75, rangedTaken: 0.55 },
    /** Schildmuur/pikenhaag: alleen van voren sterk, traag, flanken zwak. */
    wall: { ranks: 3, speed: 0.45, defense: 1.4, rangedTaken: 0.4 },
    /** Wig: smal, sneller, harde eerste klap, flanken zwak. */
    wedge: { ranks: 6, speed: 1.1, defense: 0.9, rangedTaken: 1.1 },
  } as Record<string, { ranks: number; speed: number; defense: number; rangedTaken: number }>,
  /** Schildmuur en wig in flank of rug. */
  weakFlankDefense: 0.8,
  weakFlankRanged: 1.15,
  /** Wig: extra charge (ruiters) of eerste-klap (voetvolk). */
  wedgeCharge: 1.35,
  wedgeAttack: 1.15,
  /** Pikenhaag: extra tegen een charge. */
  pikeBrace: 1.3,
  /** Formatie wisselen duurt zo lang (ticks); zolang is het blok kwetsbaar. */
  reformTicks: 20,
  reformSlowTicks: 35,
  reformDefense: 0.8,
  /** Steun: een eigen blok vlak erachter. */
  supportRange: 7,
  supportMorale: 0.7,
  /** Rusten zonder vijand in de buurt: moraal per seconde terug (tot 0.9). */
  restMorale: 0.012,
  restRange: 9,
  /** Terugduwen: wie duidelijk meer schade doet, drukt de vijand terug (cellen per tick). */
  pushRate: 0.012,
  pushMax: 0.035,
  wallPush: 0.3,
  /** Terugvallen met het gezicht naar de vijand: snelheid en hoe hard je terugvecht. */
  withdrawSpeed: 0.45,
  withdrawFight: 0.5,
  /** Aflossing: wanneer een blok in de voorste linie vervangen wordt. */
  reliefFatigue: 0.55,
  reliefMorale: 0.45,
  reliefMen: 0.45,
  /** De voorste linie houdt de pas: hoeveel cellen voor de traagste. */
  lineStep: 2.5,
  /** Blokken van de voorste linie vallen zelf aan binnen deze afstand. */
  engageRange: 9,
  /** Cellen per man in de breedte (een rij). */
  cellsPerMan: 0.45,
  /** Diepte per rij (cellen). */
  rankDepth: 0.55,
  /** Hoeveel rijen vechten mee in de melee. */
  fightingRanks: 2,
  /** Schadeschaal per tick (dezelfde orde als COMBAT.battleRate). */
  rate: 0.01,
  /** Flank- en rugvermenigvuldiger. */
  flankMult: 1.5,
  rearMult: 2.0,
  /** Extra moraalverlies per tick als je in flank/rug wordt aangevallen. */
  flankMorale: 0.004,
  rearMorale: 0.008,
  /** Charge: eenmalige vermenigvuldiger op de eerste ticks na contact. */
  chargeMult: 3.0,
  chargeTicks: 6,
  /** Ruiters hebben zoveel cellen aanloop nodig om opnieuw te chargen. */
  chargeRunup: 5,
  /** Speren (of kring) van voren tegen een charge: de ruiters krijgen dit terug. */
  braceMult: 2.0,
  /** Schutters. */
  range: { archer: 20, crossbow: 16, scout: 11 } as Partial<Record<UnitId, number>>,
  ammo: 40,
  /** Schoten per seconde (een schot = één schadeberekening). */
  fireRate: 1,
  rangedRate: 0.085,
  /** Slag-AI trekt zich terug: na zoveel seconden, bij minder dan zoveel keer de vijand en lage moraal. */
  aiRetreatAfter: 15,
  aiRetreatRatio: 0.45,
  aiRetreatMorale: 0.5,
  /** Schieten over eigen linies heen. */
  overheadMult: 0.6,
  /** Heuvel: schutters schieten verder, wie omhoog vecht is zwakker. */
  hillRange: 1.2,
  uphillMult: 0.8,
  /** Moraal. */
  moraleLoss: 1.25,
  routMorale: 0.2,
  rallyMorale: 0.45,
  rallyPerSec: 0.03,
  /** Een vluchtend blok binnen deze afstand kost moraal (kettingreactie). */
  panicRange: 8,
  panicHit: 0.1,
  /** Vluchtende blokken lopen schade op en lopen naar hun rand. */
  routTakenMult: 2,
  /** Vermoeidheid per seconde. */
  fatigueMove: 0.012,
  fatigueFight: 0.02,
  fatigueRest: 0.03,
  fatigueAttack: 0.35,
  fatigueSpeed: 0.3,
  /** Zicht in cellen. */
  vision: 22,
  scoutVision: 60,
  forestHide: 5,
  /** Terrein in het slagveld: snelheid en gevecht. */
  terrain: {
    open: { speed: 1, def: 1, cav: 1 },
    forest: { speed: 0.55, def: 1.25, cav: 0.55 },
    hill: { speed: 0.8, def: 1.2, cav: 0.85 },
    swamp: { speed: 0.4, def: 0.9, cav: 0.5 },
    ford: { speed: 0.35, def: 0.7, cav: 0.7 },
    road: { speed: 1.2, def: 1, cav: 1 },
  },
  /** Eén slag duurt hoogstens zoveel seconden (daarna gelijkspel). */
  maxSec: 300,
  /** Na een slag geen nieuwe slag voor deze legers (s). */
  cooldownSec: 40,
  /** Opstellingstijd (s spelertijd). */
  deploySec: 90,
  /** Achtervolging: elke ruiter van de winnaar doodt zoveel vluchters. */
  pursuitPerCav: 0.5,
  pursuitMax: 0.25,
  /** Veteranen: ervaring per overleefde slag (niet gebruikt in v1). */
};
