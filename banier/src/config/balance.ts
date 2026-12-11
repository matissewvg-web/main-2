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
  factions: 8,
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
export const MAP_TYPES: Record<string, { name: string; description: string; over: Partial<typeof MAPGEN> & { warp?: number; ridge?: number } }> = {
  continent: { name: 'Vasteland', description: 'Eén groot land met kusten, rivieren en bergketens.', over: {} },
  rivierland: { name: 'Rivierland', description: 'Vlak en nat: veel rivieren, moerassen en meren. Doorwaadbare plaatsen zijn goud waard.', over: { riverCount: 24, swampMoisture: 0.74, swampMaxHeight: 0.5, hillLevel: 0.86, mountainLevel: 0.95, lakes: 12, fordSpacing: 18, ridge: 0.25 } },
  hooglanden: { name: 'Hooglanden', description: 'Ruige bergketens met passen en dalen. Verdedigers hebben het makkelijk.', over: { hillLevel: 0.66, mountainLevel: 0.84, riverCount: 10, forestMoisture: 0.58, lakes: 5, ridge: 0.75 } },
  heide: { name: 'Heide en bos', description: 'Droge heide en grote bossen: snel ruiterland naast trage wouden.', over: { heathMoisture: 0.42, forestMoisture: 0.56, swampMoisture: 0.95, riverCount: 9, lakes: 4 } },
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
    { name: 'Klein', cost: { food: 80, gold: 30 } as Cost, colonists: 4, points: 120 },
    { name: 'Middel', cost: { food: 180, gold: 70 } as Cost, colonists: 10, points: 320 },
    { name: 'Groot', cost: { food: 360, gold: 140 } as Cost, colonists: 20, points: 700 },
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
  | 'mill'
  | 'barracks'
  | 'range'
  | 'stable'
  | 'smithy'
  | 'siegeworks'
  | 'church'
  | 'tower'
  | 'castle'
  | 'fishery'
  | 'granary'
  | 'tavern';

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
  market: { name: 'Markt', cost: { wood: 100, stone: 40, gold: 60 }, buildTime: 14, rule: 'inVillage', produces: { gold: 1.1 }, usesSlot: true, hp: 150, description: 'Goud + handel: extra goud per andere eigen markt.' },
  mill: { name: 'Molen', cost: { wood: 80, stone: 20, gold: 30 }, buildTime: 10, rule: 'plainsOrRiver', usesSlot: true, hp: 120, description: '+25% voedsel per niveau voor boerderijen binnen 5 tegels.' },
  barracks: { name: 'Kazerne', cost: { wood: 90, stone: 20, gold: 40 }, buildTime: 12, rule: 'land', usesSlot: true, hp: 200, description: 'Militie, speerdragers, zwaardvechters.' },
  range: { name: 'Schuttersbaan', cost: { wood: 110, gold: 50 }, buildTime: 12, rule: 'land', usesSlot: true, hp: 160, description: 'Boogschutters, kruisboogschutters.' },
  stable: { name: 'Stal', cost: { wood: 120, stone: 30, gold: 80 }, buildTime: 15, rule: 'land', usesSlot: true, hp: 180, description: 'Verkenners, ridders.' },
  smithy: { name: 'Smidse', cost: { wood: 80, stone: 60, gold: 60 }, buildTime: 14, rule: 'land', usesSlot: true, hp: 200, description: 'Upgrades voor wapens en harnassen.' },
  siegeworks: { name: 'Belegeringswerkplaats', cost: { wood: 200, stone: 60, gold: 120 }, buildTime: 20, rule: 'inTown', usesSlot: true, hp: 220, description: 'Stormram en trebuchet. Alleen in een stad.' },
  church: { name: 'Kerk', cost: { wood: 60, stone: 120, gold: 80 }, buildTime: 18, rule: 'land', usesSlot: true, hp: 250, description: 'Moraal + bevolkingsgroei, minder onrust.' },
  tower: { name: 'Wachttoren', cost: { wood: 60, stone: 40 }, buildTime: 10, rule: 'land', usesSlot: false, hp: 300, description: 'Zicht, kleine verdedigingsbonus en invloed.' },
  fishery: { name: 'Visserij', cost: { wood: 50, gold: 15 }, buildTime: 8, rule: 'nearWater', produces: { food: 0.8 }, usesSlot: true, hp: 100, description: 'Voedsel uit zee, meer of rivier: meer water in de buurt = meer vis.' },
  granary: { name: 'Voorraadschuur', cost: { wood: 80, stone: 20, gold: 30 }, buildTime: 10, rule: 'land', usesSlot: false, hp: 220, description: 'Bevoorradingspunt: verlengt de bevoorrading naar het front, legers vlakbij herstellen sneller.' },
  tavern: { name: 'Herberg', cost: { wood: 70, stone: 20, gold: 40 }, buildTime: 10, rule: 'inVillage', produces: { gold: 0.5 }, usesSlot: true, hp: 120, description: 'Goud, sneller rekruteren in deze nederzetting en minder onrust.' },
  castle: { name: 'Burcht', cost: { wood: 150, stone: 250, gold: 150 }, buildTime: 30, rule: 'land', usesSlot: false, hp: 1500, description: 'Garnizoen, grote verdedigingsbonus en invloed. Alleen in te nemen met belegering.' },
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
  woodPerForestTile: 0.12,
  woodForestCap: 14,
  millRadius: 5,
  millBonusPerLevel: 0.25,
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
  /** Visserij: voedsel per water-/riviertegel binnen 2 tegels. */
  fishPerWaterTile: 0.11,
  fishWaterCap: 14,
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

/** Herberg. */
export const TAVERN = { recruitSpeedPerLevel: 0.25, unrestReductionPerSec: 0.002, radius: 6 };

/** Markt: verkoopprijs in goud per eenheid (alleen met een markt). */
export const MARKET_PRICES: Partial<Record<ResKey, number>> = {
  food: 0.2,
  wood: 0.25,
  stone: 0.3,
  iron: 0.6,
};
/** Hoeveel je per klik verkoopt. */
export const MARKET_LOT = 100;

export const CHURCH = {
  popGrowthBonus: 0.35,
  moraleRegenBonus: 0.01,
  unrestReductionPerSec: 0.004,
  radius: 10,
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
  giftGold: 100,
  giftOpinion: 12,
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
  maxBorderGap: 10,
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
];
export const NEUTRAL_COLOR: [number, number, number] = [120, 110, 95];
