export type EmergencyKind = 'medical' | 'fuel' | 'engine' | 'departureEngine' | 'rejectedTakeoff';

export interface Weather {
  windDir: number;
  windKt: number;
  gustKt?: number;
  visibilitySm: number;
  ceilingFt?: number;
  wet: boolean;
  label: string;
}

export interface LevelDef {
  id: string;
  title: string;
  airport: 'KSAN' | 'KLGA' | 'KLAX' | 'OMDB' | 'VOBL' | 'EGLL' | 'EIDW' | 'EGKK' | 'EDDF' | 'LFPG' | 'EDDM' | 'WSSS';
  difficulty: 'Tutorial' | 'Easy' | 'Medium' | 'Hard' | 'Expert';
  blurb: string;
  arrivalRunway: string;
  departureRunway: string;
  /** Heading departures turn to once airborne (default runway heading). */
  departureHeading?: number;
  /** Heading for missed approaches (default runway heading). */
  missedHeading?: number;
  /** Number of flights (arrivals + departures) to handle to complete the level. */
  goal: number;
  /** Seconds between new arrivals / departures, [min, max]. */
  arrivalEvery: [number, number];
  departureEvery: [number, number];
  /** Probability a new flight is a heavy. */
  heavyChance: number;
  airlines: string[];
  heavyAirlines: string[];
  weather: Weather;
  /** Scripted emergencies at given sim times (seconds). */
  emergencies?: { at: number; kind: EmergencyKind }[];
  /** Chance per gusty approach of a pilot-initiated go-around (not penalised). */
  windshearChance?: number;
  tutorial?: boolean;
  /** Star thresholds as a fraction of the maximum score. */
  seed: number;
}

const DOMESTIC_WEST = ['SWA', 'ASA', 'AAL', 'UAL', 'DAL', 'SKW', 'JBU'];
const DOMESTIC_EAST = ['DAL', 'AAL', 'UAL', 'JBU', 'SWA', 'RPA', 'EDV'];
const LONG_HAUL = ['QFA', 'BAW', 'KAL', 'CPA', 'UAE', 'DLH'];
const INDIA = ['IGO', 'IGO', 'AIC', 'AKJ', 'AXB', 'SVA', 'ETD'];
const INDIA_LONG = ['SIA', 'UAE', 'BAW', 'DLH', 'AIC'];
const IRELAND = ['EIN', 'EIN', 'RYR', 'RYR', 'BAWS', 'DLHS', 'AFR', 'KLM'];
const LONDON_LHR = ['BAWS', 'BAWS', 'EIN', 'DLHS', 'AFR', 'KLM', 'IBE', 'SAS'];
const LONDON_LGW = ['EZY', 'EZY', 'BAWS', 'WZZ', 'TOM', 'IBE'];
const GERMANY = ['DLHS', 'DLHS', 'DLHS', 'EZY', 'AFR', 'KLM', 'IBE', 'SAS'];
const FRANCE = ['AFR', 'AFR', 'AFR', 'EZY', 'DLHS', 'KLM', 'IBE', 'BAWS'];
const TRANSATLANTIC = ['BAW', 'VIR', 'UAE', 'QFA', 'SIA', 'CPA'];
const BAVARIA = ['DLHS', 'DLHS', 'DLHS', 'EWG', 'CFG', 'AFR', 'KLM', 'SAS', 'IBE'];
const SINGAPORE = ['SIAS', 'SIAS', 'TGW', 'TGW', 'JSA', 'AXM', 'MAS', 'GIA', 'CPA'];
const SINGAPORE_LONG = ['SIA', 'SIA', 'QFA', 'BAW', 'UAE', 'THA', 'CPA'];
const GULF = ['FDB', 'FDB', 'UAE', 'AIC', 'IGO', 'SVA', 'ETD'];
const GULF_LONG = ['UAE', 'UAE', 'UAE', 'BAW', 'QFA', 'SIA', 'CPA', 'KAL'];

export const LEVELS: LevelDef[] = [
  {
    id: 'tutorial',
    title: 'Tutorial: first shift at San Diego',
    airport: 'KSAN',
    difficulty: 'Tutorial',
    blurb: 'Learn the basics step by step: landing clearances, taxi, line up and takeoff, and typed radio calls.',
    arrivalRunway: '27',
    departureRunway: '27',
    goal: 3,
    arrivalEvery: [9999, 9999],
    departureEvery: [9999, 9999],
    heavyChance: 0,
    airlines: DOMESTIC_WEST,
    heavyAirlines: [],
    weather: { windDir: 270, windKt: 8, visibilitySm: 10, wet: false, label: 'Clear' },
    tutorial: true,
    seed: 11,
  },
  {
    id: 'san-day',
    title: 'San Diego: sunny afternoon',
    airport: 'KSAN',
    difficulty: 'Easy',
    blurb: 'One runway shared by arrivals and departures. Keep the runway clear for each landing and takeoff.',
    arrivalRunway: '27',
    departureRunway: '27',
    departureHeading: 290,
    missedHeading: 250,
    goal: 8,
    arrivalEvery: [130, 170],
    departureEvery: [110, 160],
    heavyChance: 0,
    airlines: DOMESTIC_WEST,
    heavyAirlines: [],
    weather: { windDir: 270, windKt: 10, visibilitySm: 10, wet: false, label: 'Clear skies' },
    seed: 101,
  },
  {
    id: 'dub-morning',
    title: 'Dublin: Monday morning',
    airport: 'EIDW',
    difficulty: 'Easy',
    blurb: 'Land 28L, depart the new north runway 28R. Terminals sit between the runways, so no crossings: a gentle start with ICAO phraseology.',
    arrivalRunway: '28L',
    departureRunway: '28R',
    departureHeading: 280,
    missedHeading: 250,
    goal: 10,
    arrivalEvery: [120, 160],
    departureEvery: [110, 150],
    heavyChance: 0.1,
    airlines: IRELAND,
    heavyAirlines: ['EIN', 'UAL', 'DAL', 'AAL'],
    weather: { windDir: 250, windKt: 16, visibilitySm: 6, ceilingFt: 1400, wet: true, label: 'Light rain, broken cloud' },
    seed: 1001,
  },
  {
    id: 'san-marine',
    title: 'San Diego: marine layer, medical emergency',
    airport: 'KSAN',
    difficulty: 'Easy',
    blurb: 'Busier, misty, damp runway (longer rollouts). A medical emergency and a low-fuel aircraft will need priority.',
    arrivalRunway: '27',
    departureRunway: '27',
    departureHeading: 290,
    missedHeading: 250,
    goal: 11,
    arrivalEvery: [105, 140],
    departureEvery: [95, 130],
    heavyChance: 0,
    airlines: DOMESTIC_WEST,
    heavyAirlines: [],
    weather: { windDir: 260, windKt: 6, visibilitySm: 3, ceilingFt: 900, wet: true, label: 'Marine layer, mist' },
    emergencies: [
      { at: 240, kind: 'medical' },
      { at: 600, kind: 'fuel' },
    ],
    seed: 202,
  },
  {
    id: 'lgw-summer',
    title: 'Gatwick: summer Saturday',
    airport: 'EGKK',
    difficulty: 'Medium',
    blurb: "The world's busiest single runway: arrivals and departures share 26L. Squeeze departures into the gaps between landings.",
    arrivalRunway: '26L',
    departureRunway: '26L',
    departureHeading: 255,
    missedHeading: 257,
    goal: 14,
    arrivalEvery: [95, 125],
    departureEvery: [85, 115],
    heavyChance: 0.1,
    airlines: LONDON_LGW,
    heavyAirlines: ['VIR', 'TOM', 'UAE'],
    weather: { windDir: 240, windKt: 9, visibilitySm: 10, wet: false, label: 'Fair weather cumulus' },
    seed: 1101,
  },
  {
    id: 'lga-crossing',
    title: 'LaGuardia: land 22, depart 13',
    airport: 'KLGA',
    difficulty: 'Medium',
    blurb: 'Crossing runways. Departures must cross runway 22 and roll through the intersection that landing traffic uses.',
    arrivalRunway: '22',
    departureRunway: '13',
    departureHeading: 160,
    missedHeading: 190,
    goal: 12,
    arrivalEvery: [110, 150],
    departureEvery: [100, 140],
    heavyChance: 0,
    airlines: DOMESTIC_EAST,
    heavyAirlines: [],
    weather: { windDir: 200, windKt: 12, visibilitySm: 10, wet: false, label: 'Scattered clouds' },
    seed: 303,
  },
  {
    id: 'blr-morning',
    title: 'Bengaluru: morning bank',
    airport: 'VOBL',
    difficulty: 'Medium',
    blurb: 'Widely spaced parallel runways with the terminals in between: land 27R, depart 27L. Long taxi routes and a steady stream of traffic.',
    arrivalRunway: '27R',
    departureRunway: '27L',
    departureHeading: 250,
    missedHeading: 290,
    goal: 14,
    arrivalEvery: [90, 125],
    departureEvery: [80, 115],
    heavyChance: 0.15,
    airlines: INDIA,
    heavyAirlines: INDIA_LONG,
    weather: { windDir: 280, windKt: 12, visibilitySm: 5, wet: false, label: 'Haze, westerly breeze' },
    emergencies: [{ at: 480, kind: 'medical' }],
    seed: 707,
  },
  {
    id: 'muc-west',
    title: 'Munich: westerly afternoon',
    airport: 'EDDM',
    difficulty: 'Medium',
    blurb: 'Independent parallels 2.3 km apart: land 26R, depart 26L. Plenty of room, so the challenge is volume: keep the ground flowing and the departures rolling.',
    arrivalRunway: '26R',
    departureRunway: '26L',
    departureHeading: 262,
    missedHeading: 262,
    goal: 16,
    arrivalEvery: [80, 110],
    departureEvery: [75, 105],
    heavyChance: 0.12,
    airlines: BAVARIA,
    heavyAirlines: ['DLH', 'UAE', 'SIA', 'THA'],
    weather: { windDir: 250, windKt: 11, visibilitySm: 10, wet: false, label: 'Foehn, clear skies' },
    emergencies: [{ at: 540, kind: 'departureEngine' }],
    seed: 1501,
  },
  {
    id: 'lga-storm',
    title: 'LaGuardia: thunderstorms nearby',
    airport: 'KLGA',
    difficulty: 'Hard',
    blurb: 'Wet runways and gusty winds cause windshear go-arounds. Expect an engine failure and a rejected takeoff.',
    arrivalRunway: '22',
    departureRunway: '13',
    departureHeading: 160,
    missedHeading: 190,
    goal: 14,
    arrivalEvery: [100, 135],
    departureEvery: [90, 125],
    heavyChance: 0,
    airlines: DOMESTIC_EAST,
    heavyAirlines: [],
    weather: { windDir: 210, windKt: 18, gustKt: 30, visibilitySm: 4, ceilingFt: 1800, wet: true, label: 'Rain, gusty winds' },
    windshearChance: 0.12,
    emergencies: [
      { at: 300, kind: 'engine' },
      { at: 520, kind: 'rejectedTakeoff' },
    ],
    seed: 404,
  },
  {
    id: 'lax-south',
    title: 'Los Angeles: south complex',
    airport: 'KLAX',
    difficulty: 'Hard',
    blurb: 'Close parallel runways: land 25L, depart 25R. Every arrival must cross the departure runway. Heavies need wake turbulence spacing.',
    arrivalRunway: '25L',
    departureRunway: '25R',
    departureHeading: 250,
    missedHeading: 250,
    goal: 16,
    arrivalEvery: [80, 115],
    departureEvery: [75, 110],
    heavyChance: 0.3,
    airlines: DOMESTIC_WEST,
    heavyAirlines: LONG_HAUL,
    weather: { windDir: 250, windKt: 11, visibilitySm: 10, wet: false, label: 'Clear, sea breeze' },
    seed: 505,
  },
  {
    id: 'lhr-westerly',
    title: 'Heathrow: westerly operations',
    airport: 'EGLL',
    difficulty: 'Hard',
    blurb: 'Land 27R, depart 27L. Terminal 4 traffic has to cross the departure runway both ways. Lots of heavies and a returning engine failure.',
    arrivalRunway: '27R',
    departureRunway: '27L',
    departureHeading: 250,
    missedHeading: 270,
    goal: 18,
    arrivalEvery: [80, 110],
    departureEvery: [75, 105],
    heavyChance: 0.4,
    airlines: LONDON_LHR,
    heavyAirlines: TRANSATLANTIC,
    weather: { windDir: 230, windKt: 14, gustKt: 24, visibilitySm: 7, ceilingFt: 2200, wet: true, label: 'Showers, gusty' },
    windshearChance: 0.04,
    emergencies: [
      { at: 360, kind: 'medical' },
      { at: 640, kind: 'departureEngine' },
    ],
    seed: 1201,
  },
  {
    id: 'cdg-west',
    title: 'Paris CDG: west flow',
    airport: 'LFPG',
    difficulty: 'Hard',
    blurb: 'Southern pair: land on the outer runway 26L, depart from the inner 26R. Every arrival has to cross the departure runway to reach Terminal 2.',
    arrivalRunway: '26L',
    departureRunway: '26R',
    departureHeading: 250,
    missedHeading: 262,
    goal: 16,
    arrivalEvery: [85, 115],
    departureEvery: [80, 110],
    heavyChance: 0.25,
    airlines: FRANCE,
    heavyAirlines: ['AFR', 'DAL', 'UAE', 'SIA', 'CPA'],
    weather: { windDir: 250, windKt: 12, visibilitySm: 8, ceilingFt: 3000, wet: false, label: 'Overcast' },
    emergencies: [{ at: 420, kind: 'rejectedTakeoff' }],
    seed: 1401,
  },
  {
    id: 'fra-west',
    title: 'Frankfurt: Startbahn West',
    airport: 'EDDF',
    difficulty: 'Hard',
    blurb: 'Land 25C, depart runway 18 West. Departures climb straight through the 25C missed-approach path: never launch one while an arrival might go around.',
    arrivalRunway: '25C',
    departureRunway: '18',
    departureHeading: 180,
    missedHeading: 249,
    goal: 16,
    arrivalEvery: [85, 115],
    departureEvery: [80, 110],
    heavyChance: 0.3,
    airlines: GERMANY,
    heavyAirlines: ['DLH', 'UAE', 'SIA', 'CPA', 'KAL'],
    weather: { windDir: 240, windKt: 15, gustKt: 25, visibilitySm: 6, ceilingFt: 1800, wet: true, label: 'Rain showers' },
    windshearChance: 0.06,
    emergencies: [{ at: 500, kind: 'fuel' }],
    seed: 1301,
  },
  {
    id: 'sin-monsoon',
    title: 'Singapore: monsoon squalls',
    airport: 'WSSS',
    difficulty: 'Hard',
    blurb: 'Land 20R, depart 20C at one of Asia\'s busiest hubs. Tropical squalls bring gusts, wet runways and windshear on short final.',
    arrivalRunway: '20R',
    departureRunway: '20C',
    departureHeading: 200,
    missedHeading: 200,
    goal: 16,
    arrivalEvery: [80, 105],
    departureEvery: [75, 100],
    heavyChance: 0.3,
    airlines: SINGAPORE,
    heavyAirlines: SINGAPORE_LONG,
    weather: { windDir: 210, windKt: 14, gustKt: 28, visibilitySm: 3, ceilingFt: 1200, wet: true, label: 'Thunderstorms, heavy rain' },
    windshearChance: 0.08,
    emergencies: [{ at: 300, kind: 'medical' }, { at: 660, kind: 'engine' }],
    seed: 1601,
  },
  {
    id: 'dxb-night',
    title: 'Dubai: midnight bank',
    airport: 'OMDB',
    difficulty: 'Hard',
    blurb: 'Close parallels, mostly heavies: land 30L, depart 30R. Every departure crosses 30L right by its threshold, so watch the final.',
    arrivalRunway: '30L',
    departureRunway: '30R',
    departureHeading: 300,
    missedHeading: 300,
    goal: 16,
    arrivalEvery: [85, 120],
    departureEvery: [80, 115],
    heavyChance: 0.55,
    airlines: GULF,
    heavyAirlines: GULF_LONG,
    weather: { windDir: 310, windKt: 9, visibilitySm: 6, wet: false, label: 'Clear night, dust haze' },
    seed: 808,
  },
  {
    id: 'lax-rush',
    title: 'Los Angeles: evening rush with emergencies',
    airport: 'KLAX',
    difficulty: 'Expert',
    blurb: 'Peak traffic. A departure loses an engine and returns, a fuel emergency and a medical diversion all arrive during the rush.',
    arrivalRunway: '25L',
    departureRunway: '25R',
    departureHeading: 250,
    missedHeading: 250,
    goal: 20,
    arrivalEvery: [70, 100],
    departureEvery: [65, 95],
    heavyChance: 0.35,
    airlines: DOMESTIC_WEST,
    heavyAirlines: LONG_HAUL,
    weather: { windDir: 240, windKt: 14, gustKt: 22, visibilitySm: 6, wet: false, label: 'Haze, breezy' },
    windshearChance: 0.05,
    emergencies: [
      { at: 260, kind: 'departureEngine' },
      { at: 560, kind: 'fuel' },
      { at: 820, kind: 'medical' },
    ],
    seed: 606,
  },
  {
    id: 'dxb-sandstorm',
    title: 'Dubai: sandstorm',
    airport: 'OMDB',
    difficulty: 'Expert',
    blurb: 'Low visibility and gusty shamal winds. A fuel emergency, an engine failure on departure and a rejected takeoff during the heavy bank.',
    arrivalRunway: '30L',
    departureRunway: '30R',
    departureHeading: 300,
    missedHeading: 300,
    goal: 20,
    arrivalEvery: [75, 105],
    departureEvery: [70, 100],
    heavyChance: 0.6,
    airlines: GULF,
    heavyAirlines: GULF_LONG,
    weather: { windDir: 320, windKt: 22, gustKt: 34, visibilitySm: 1.5, ceilingFt: 1200, wet: false, label: 'Blowing sand' },
    windshearChance: 0.08,
    emergencies: [
      { at: 300, kind: 'fuel' },
      { at: 540, kind: 'departureEngine' },
      { at: 800, kind: 'rejectedTakeoff' },
    ],
    seed: 909,
  },
];

export function levelById(id: string): LevelDef {
  const l = LEVELS.find((x) => x.id === id);
  if (!l) throw new Error(`unknown level ${id}`);
  return l;
}
