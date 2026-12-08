/** ICAO wake turbulence category: M medium, H heavy, J super (A380). */
export type Wake = 'M' | 'H' | 'J';

export interface AircraftType {
  icao: string;
  wake: Wake;
  /** Final approach speed, m/s. */
  vApp: number;
  /** Rotation speed, m/s. */
  vR: number;
  /** Takeoff acceleration, m/s^2. */
  accel: number;
  /** Landing deceleration on a dry runway, m/s^2. */
  decel: number;
  /** Initial climb rate, m/s. */
  climb: number;
  /** Wingspan in metres, used for drawing. */
  span: number;
}

const T = (icao: string, wake: Wake, appKt: number, vrKt: number, accel: number, decel: number, climbFpm: number, span: number): AircraftType => ({
  icao,
  wake,
  vApp: appKt / 1.94384,
  vR: vrKt / 1.94384,
  accel,
  decel,
  climb: climbFpm / 196.85,
  span,
});

export const TYPES: Record<string, AircraftType> = {
  A320: T('A320', 'M', 136, 145, 2.0, 2.1, 2500, 36),
  A321: T('A321', 'M', 140, 150, 1.9, 2.0, 2300, 36),
  B737: T('B737', 'M', 135, 145, 2.0, 2.1, 2500, 34),
  B738: T('B738', 'M', 142, 150, 1.9, 2.0, 2400, 36),
  B739: T('B739', 'M', 145, 152, 1.9, 2.0, 2300, 36),
  E175: T('E175', 'M', 128, 135, 2.1, 2.2, 2600, 26),
  CRJ9: T('CRJ9', 'M', 135, 140, 2.0, 2.1, 2500, 25),
  B77W: T('B77W', 'H', 149, 165, 1.6, 1.8, 2000, 65),
  B789: T('B789', 'H', 145, 160, 1.7, 1.8, 2100, 60),
  A359: T('A359', 'H', 141, 155, 1.7, 1.8, 2100, 65),
  A388: T('A388', 'J', 140, 160, 1.5, 1.7, 1800, 80),
  B744: T('B744', 'H', 150, 165, 1.5, 1.7, 1800, 64),
};

export interface Airline {
  icao: string;
  /** Radio telephony callsign. */
  tel: string;
  fleet: string[];
  /** Typical flight number range. */
  numbers: [number, number];
}

export const AIRLINES: Record<string, Airline> = {
  SWA: { icao: 'SWA', tel: 'Southwest', fleet: ['B737', 'B738'], numbers: [100, 4999] },
  ASA: { icao: 'ASA', tel: 'Alaska', fleet: ['B738', 'B739', 'E175'], numbers: [100, 1999] },
  AAL: { icao: 'AAL', tel: 'American', fleet: ['A321', 'B738', 'A320'], numbers: [100, 2999] },
  UAL: { icao: 'UAL', tel: 'United', fleet: ['A320', 'B739', 'B738'], numbers: [200, 2999] },
  DAL: { icao: 'DAL', tel: 'Delta', fleet: ['A321', 'B739', 'A320'], numbers: [300, 2999] },
  JBU: { icao: 'JBU', tel: 'JetBlue', fleet: ['A320', 'A321'], numbers: [100, 2999] },
  SKW: { icao: 'SKW', tel: 'SkyWest', fleet: ['E175', 'CRJ9'], numbers: [3000, 5999] },
  RPA: { icao: 'RPA', tel: 'Brickyard', fleet: ['E175'], numbers: [3400, 4999] },
  EDV: { icao: 'EDV', tel: 'Endeavor', fleet: ['CRJ9'], numbers: [4800, 5499] },
  QFA: { icao: 'QFA', tel: 'Qantas', fleet: ['A388', 'B789'], numbers: [1, 99] },
  BAW: { icao: 'BAW', tel: 'Speedbird', fleet: ['A388', 'B77W'], numbers: [200, 299] },
  KAL: { icao: 'KAL', tel: 'Korean Air', fleet: ['B77W', 'A388'], numbers: [11, 99] },
  CPA: { icao: 'CPA', tel: 'Cathay', fleet: ['B77W', 'A359'], numbers: [880, 889] },
  UAE: { icao: 'UAE', tel: 'Emirates', fleet: ['A388', 'B77W', 'B789'], numbers: [1, 999] },
  DLH: { icao: 'DLH', tel: 'Lufthansa', fleet: ['A359', 'B744'], numbers: [450, 459] },
  FDB: { icao: 'FDB', tel: 'Skydubai', fleet: ['B738', 'B737'], numbers: [1, 1999] },
  AIC: { icao: 'AIC', tel: 'Air India', fleet: ['A320', 'A321', 'B789'], numbers: [100, 999] },
  IGO: { icao: 'IGO', tel: 'Ifly', fleet: ['A320', 'A321'], numbers: [100, 6999] },
  AKJ: { icao: 'AKJ', tel: 'Akasa Air', fleet: ['B738'], numbers: [1000, 1999] },
  AXB: { icao: 'AXB', tel: 'Express India', fleet: ['B738', 'A320'], numbers: [1000, 2999] },
  SVA: { icao: 'SVA', tel: 'Saudia', fleet: ['A320', 'B789'], numbers: [500, 599] },
  ETD: { icao: 'ETD', tel: 'Etihad', fleet: ['B789', 'A320'], numbers: [1, 999] },
  BAWS: { icao: 'BAW', tel: 'Speedbird', fleet: ['A320', 'A321', 'A320'], numbers: [300, 999] },
  EIN: { icao: 'EIN', tel: 'Shamrock', fleet: ['A320', 'A321'], numbers: [100, 999] },
  RYR: { icao: 'RYR', tel: 'Ryanair', fleet: ['B738'], numbers: [1000, 9999] },
  EZY: { icao: 'EZY', tel: 'Easy', fleet: ['A320', 'A321'], numbers: [10, 9999] },
  VIR: { icao: 'VIR', tel: 'Virgin', fleet: ['B789', 'A359'], numbers: [1, 499] },
  AFR: { icao: 'AFR', tel: 'Airfrance', fleet: ['A320', 'A321'], numbers: [1000, 1999] },
  KLM: { icao: 'KLM', tel: 'KLM', fleet: ['B737', 'E175'], numbers: [1000, 1999] },
  IBE: { icao: 'IBE', tel: 'Iberia', fleet: ['A320', 'A321'], numbers: [3000, 3999] },
  SAS: { icao: 'SAS', tel: 'Scandinavian', fleet: ['A320', 'CRJ9'], numbers: [500, 1599] },
  WZZ: { icao: 'WZZ', tel: 'Wizz Air', fleet: ['A321', 'A320'], numbers: [1000, 9999] },
  TOM: { icao: 'TOM', tel: 'Tomjet', fleet: ['B738', 'B789'], numbers: [1, 999] },
  DLHS: { icao: 'DLH', tel: 'Lufthansa', fleet: ['A320', 'A321'], numbers: [900, 999] },
  SIA: { icao: 'SIA', tel: 'Singapore', fleet: ['A359', 'B77W'], numbers: [500, 509] },
  SIAS: { icao: 'SIA', tel: 'Singapore', fleet: ['A359', 'B738'], numbers: [100, 499] },
  TGW: { icao: 'TGW', tel: 'Scooter', fleet: ['A320', 'A321', 'B789'], numbers: [100, 999] },
  JSA: { icao: 'JSA', tel: 'Jetstar Asia', fleet: ['A320'], numbers: [100, 899] },
  AXM: { icao: 'AXM', tel: 'Red Cap', fleet: ['A320', 'A321'], numbers: [600, 799] },
  MAS: { icao: 'MAS', tel: 'Malaysian', fleet: ['B738', 'A359'], numbers: [600, 699] },
  GIA: { icao: 'GIA', tel: 'Indonesia', fleet: ['B738', 'A359'], numbers: [820, 899] },
  THA: { icao: 'THA', tel: 'Thai', fleet: ['B77W', 'A359'], numbers: [400, 499] },
  EWG: { icao: 'EWG', tel: 'Eurowings', fleet: ['A320', 'A321'], numbers: [1, 9999] },
  CFG: { icao: 'CFG', tel: 'Condor', fleet: ['A321', 'B789'], numbers: [1000, 1999] },
};

const DIGIT_WORDS = ['zero', 'one', 'two', 'three', 'four', 'five', 'six', 'seven', 'eight', 'niner'];

/** "27" -> "two seven" style, used for flavour in radio text. */
export function spellDigits(s: string): string {
  return s
    .split('')
    .map((c) => (c >= '0' && c <= '9' ? DIGIT_WORDS[+c] : c === 'L' ? 'left' : c === 'R' ? 'right' : c === 'C' ? 'center' : c))
    .join(' ');
}
