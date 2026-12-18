import { type Airport, AirportBuilder } from '../airport';

/*
 * Simplified layouts of real airports. Distances are in metres in a local design frame
 * (x east, y north) that the builder rotates to the real runway headings. Taxiway names and
 * gate numbers are approximations chosen for gameplay, not an operational chart.
 */

// ---------------------------------------------------------------------------
// KSAN - San Diego International: single runway 09/27, parallel taxiway B.
// West flow (runway 27) is the normal configuration.
// ---------------------------------------------------------------------------
export function buildKSAN(): Airport {
  const b = new AirportBuilder(
    { icao: 'KSAN', name: 'San Diego International', city: 'San Diego, CA', elevationFt: 17 },
    5,
  );
  b.runway('09/27', [-1432, 0], [1432, 0], ['09', '27'], {
    width: 61,
    holding: ['H09', 'H27'],
    nodes: [
      { id: 'R_B2', at: 2432 },
      { id: 'R_B4', at: 1832 },
      { id: 'R_B5', at: 1232 },
      { id: 'R_B7', at: 632 },
    ],
  });
  b.runwayNodes();
  // Hold lines (south side).
  b.hold('H27', 1432, -80, '09/27')
    .hold('HB2', 1000, -80, '09/27')
    .hold('HB4', 400, -80, '09/27')
    .hold('HB5', -200, -80, '09/27')
    .hold('HB7', -800, -80, '09/27')
    .hold('H09', -1432, -80, '09/27');
  // Taxiway B (parallel, south). East of B3 it is one-way eastbound (departures only).
  b.node('B1', 1432, -190)
    .node('B2', 1000, -190)
    .node('B3', 650, -190)
    .node('B4', 400, -190)
    .node('B5', -200, -190)
    .node('BW', -550, -190)
    .node('B7', -800, -190)
    .node('B8', -1432, -190);
  b.taxi('B', ['B8', 'B7', 'BW', 'B5', 'B4', 'B3']);
  b.taxi('B', ['B3', 'B2', 'B1'], true);
  // Runway connectors.
  b.taxi('B1', ['09/27:27', 'H27', 'B1'])
    .taxi('B2', ['R_B2', 'HB2', 'B2'])
    .taxi('B4', ['R_B4', 'HB4', 'B4'])
    .taxi('B5', ['R_B5', 'HB5', 'B5'])
    .taxi('B7', ['R_B7', 'HB7', 'B7'])
    .taxi('B8', ['09/27:09', 'H09', 'B8']);
  // Apron taxilane, one-way eastbound; arrivals enter from BW, departures leave to B3.
  const laneX = [650, 500, 350, 200, 50, -100, -250, -400, -550];
  laneX.forEach((x, i) => b.node(`L${i}`, x, -310));
  b.taxi('apron', laneX.map((_, i) => `L${i}`).reverse(), true);
  b.taxi('B3', ['L0', 'B3'], true);
  b.taxi('BW', ['BW', `L${laneX.length - 1}`], true);
  const gates = ['20', '21', '22', '23', '24', '25', '26'];
  gates.forEach((g, i) => {
    const li = i + 1;
    b.stand(`G${g}`, laneX[li], -410, `Gate ${g}`);
    b.taxi('_stand', [`L${li}`, `G${g}`]);
  });
  b.poly('apron', [
    [720, -250],
    [-620, -250],
    [-620, -470],
    [720, -470],
  ]);
  b.poly('terminal', [
    [600, -470],
    [-480, -470],
    [-480, -560],
    [600, -560],
  ], 'Terminal 2');
  b.poly('water', [
    [-2600, -760],
    [2600, -760],
    [2600, -1600],
    [-2600, -1600],
  ], 'San Diego Bay');
  b.setTower(-150, 360);
  return b.build({ center: [0, -150], radius: 1700 });
}

// ---------------------------------------------------------------------------
// KLGA - LaGuardia: crossing runways 04/22 and 13/31.
// Configuration: land 22, depart 13. Departures must cross 04/22 on taxiway A.
// ---------------------------------------------------------------------------
export function buildKLGA(): Airport {
  // Design frame: 13/31 along +x (heading 134 after rotation), 04/22 along +y (heading 044).
  const b = new AirportBuilder(
    { icao: 'KLGA', name: 'LaGuardia', city: 'New York, NY', elevationFt: 21 },
    44,
  );
  b.runway('04/22', [0, -1684], [0, 450], ['04', '22'], {
    width: 45,
    holding: ['H04', 'H22'],
    nodes: [
      { id: 'INT', at: 1684 },
      { id: 'R_A', at: 1504 },
      { id: 'R_D2', at: 784 },
      { id: 'R_D3', at: 434 },
    ],
  });
  b.runway('13/31', [-550, 0], [1584, 0], ['13', '31'], {
    width: 45,
    holding: ['H13', 'H31'],
    nodes: [
      { id: 'INT', at: 550 },
      { id: 'R_A2', at: 1250 },
    ],
  });
  b.runwayNodes();
  b.hold('H04', 80, -1684, '04/22')
    .hold('H22', 80, 450, '04/22')
    .hold('HA_W', -80, -180, '04/22')
    .hold('HA_E', 80, -180, '04/22')
    .hold('HD2', 80, -900, '04/22')
    .hold('HD3', 80, -1250, '04/22')
    .hold('H13', -550, -80, '13/31')
    .hold('H31', 1584, -80, '13/31')
    .hold('HA2', 700, -80, '13/31');
  // Taxiway A (south of 13/31), westbound towards runway 13.
  b.node('AW', -550, -190).node('A0', 160, -190).node('A1', 420, -190).node('A2', 700, -190).node('A3', 1250, -190);
  b.taxi('A2', ['R_A2', 'HA2', 'A2']);
  b.taxi('A', ['A3', 'A2', 'A1', 'A0', 'HA_E', 'R_A', 'HA_W', 'AW', 'H13'], true);
  b.taxi('A', ['H13', '13/31:13']);
  b.taxi('_end', ['H31', '13/31:31']);
  // Taxiway D (east of 04/22), northbound.
  b.node('D4', 160, -1684).node('D3', 160, -1250).node('D2', 160, -900).node('D5', 160, -760);
  b.taxi('D', ['D4', 'D3', 'D2', 'D5', 'A0'], true);
  b.taxi('D2', ['R_D2', 'HD2', 'D2']).taxi('D3', ['R_D3', 'HD3', 'D3']).taxi('D4', ['04/22:04', 'H04', 'D4']);
  b.taxi('P', ['04/22:22', 'H22']);
  // Lane 2 (south apron), eastbound; then north on T to lane 1 (westbound) and out via A1.
  const l2x = [160, 350, 520, 690, 860, 1030, 1200];
  l2x.forEach((x, i) => {
    if (i > 0) b.node(`M${i}`, x, -760);
  });
  b.taxi('M', ['D5', ...l2x.slice(1).map((_, i) => `M${i + 1}`)], true);
  b.node('T1', 1320, -760).node('T2', 1320, -340);
  b.taxi('T', [`M${l2x.length - 1}`, 'T1', 'T2'], true);
  const l1x = [1200, 1030, 860, 690, 520, 420];
  l1x.forEach((x, i) => b.node(`N${i}`, x, -340));
  b.taxi('N', ['T2', ...l1x.map((_, i) => `N${i}`)], true);
  b.taxi('A1', [`N${l1x.length - 1}`, 'A1'], true);
  const gatesB = ['B2', 'B4', 'B6', 'B8'];
  gatesB.forEach((g, i) => {
    b.stand(`G${g}`, l1x[i + 1], -440, `Gate ${g}`);
    b.taxi('_stand', [`N${i + 1}`, `G${g}`]);
  });
  const gatesC = ['C30', 'C32', 'C34', 'C36', 'C38'];
  gatesC.forEach((g, i) => {
    b.stand(`G${g}`, l2x[i + 1], -860, `Gate ${g}`);
    b.taxi('_stand', [`M${i + 1}`, `G${g}`]);
  });
  b.poly('apron', [
    [300, -280],
    [1380, -280],
    [1380, -920],
    [300, -920],
  ]);
  b.poly('terminal', [
    [460, -500],
    [1260, -500],
    [1260, -700],
    [460, -700],
  ], 'Terminal B');
  b.poly('water', [
    [-1400, 700],
    [2400, 700],
    [2400, 1800],
    [-1400, 1800],
  ], 'Flushing Bay');
  b.setTower(700, -240);
  return b.build({ center: [300, -500], radius: 1500 });
}

// ---------------------------------------------------------------------------
// KLAX - Los Angeles International, south complex: close parallels 25L/25R.
// Configuration: land 25L (outer), depart 25R (inner). Arrivals cross 25R to reach gates.
// ---------------------------------------------------------------------------
export function buildKLAX(): Airport {
  const b = new AirportBuilder(
    { icao: 'KLAX', name: 'Los Angeles International', city: 'Los Angeles, CA', elevationFt: 128 },
    -7,
  );
  b.runway('07L/25R', [-1567, 0], [1567, 0], ['07L', '25R'], {
    width: 45,
    holding: ['H07L', 'H25R'],
    nodes: [
      { id: 'X1R', at: 1567 + 200 },
      { id: 'X2R', at: 1567 - 400 },
      { id: 'X3R', at: 1567 - 1000 },
      { id: 'X4R', at: 1567 - 1450 },
    ],
  });
  b.runway('07R/25L', [-1691, -213], [1691, -213], ['07R', '25L'], {
    width: 61,
    holding: ['H07R', 'H25L'],
    nodes: [
      { id: 'E1L', at: 1691 + 400 },
      { id: 'E2L', at: 1691 - 200 },
      { id: 'E3L', at: 1691 - 800 },
    ],
  });
  b.runwayNodes();
  // Exits from 25L north to centre taxiway C.
  const exits: [string, number, string][] = [
    ['E1L', 400, 'AA'],
    ['E2L', -200, 'Z'],
    ['E3L', -800, 'Y'],
    ['07R/25L:07R', -1691, 'W'],
  ];
  for (const [rn, x, name] of exits) {
    b.hold(`HE_${name}`, x, -140, '07R/25L');
    b.node(`C_${name}`, x, -106);
    b.taxi(name, [rn, `HE_${name}`, `C_${name}`]);
  }
  b.hold('H25L', 1691, -140, '07R/25L');
  b.taxi('_end', ['07R/25L:25L', 'H25L']);
  // Crossings of 25R from C to B.
  const crossings: [string, number, string][] = [
    ['X1R', 200, 'AC'],
    ['X2R', -400, 'AB'],
    ['X3R', -1000, 'V'],
    ['X4R', -1450, 'U'],
  ];
  for (const [rn, x, name] of crossings) {
    b.node(`C_${name}`, x, -106);
    b.hold(`HS_${name}`, x, -72, '07L/25R');
    b.hold(`HN_${name}`, x, 75, '07L/25R');
    b.node(`B_${name}`, x, 160);
    b.node(`D_${name}`, x, 250);
    b.taxi(name, [`C_${name}`, `HS_${name}`, rn, `HN_${name}`, `B_${name}`, `D_${name}`]);
  }
  // Centre taxiway C (two-way), sorted east to west.
  b.taxi('C', ['C_AA', 'C_AC', 'C_Z', 'C_AB', 'C_Y', 'C_V', 'C_U', 'C_W']);
  // Taxiway D (westbound) to the west apron entrance, taxiway B (eastbound) to runway 25R.
  b.node('D_W', -1300, 250).node('D_E', 1200, 250);
  b.taxi('D', ['D_E', 'D_AC', 'D_AB', 'D_V', 'D_W'], true);
  b.taxi('D', ['D_U', 'D_W']);
  b.node('B_E', 1300, 160).node('B1', 1567, 160);
  b.taxi('B', ['B_U', 'B_V', 'B_AB', 'B_AC', 'B_E', 'B1'], true);
  b.hold('H25R', 1567, 75, '07L/25R');
  b.taxi('B1', ['B1', 'H25R', '07L/25R:25R']);
  b.hold('H07L', -1567, 75, '07L/25R');
  b.taxi('_end', ['07L/25R:07L', 'H07L']);
  // Apron lane (eastbound) along the terminals.
  const lx = [-1300, -1100, -900, -700, -500, -300, -100, 100, 300, 500, 700, 900, 1100, 1300];
  lx.forEach((x, i) => b.node(`L${i}`, x, 360));
  b.taxi('S', ['D_W', 'L0'], true);
  b.taxi('S', lx.map((_, i) => `L${i}`), true);
  b.taxi('E', [`L${lx.length - 1}`, 'B_E'], true);
  const gates = ['21', '23', '25', '31', '33', '35', '130', '132', '134', '136', '148', '150'];
  gates.forEach((g, i) => {
    b.stand(`G${g}`, lx[i + 1], 470, `Gate ${g}`);
    b.taxi('_stand', [`L${i + 1}`, `G${g}`]);
  });
  b.poly('apron', [
    [-1400, 300],
    [1400, 300],
    [1400, 540],
    [-1400, 540],
  ]);
  b.poly('terminal', [
    [-1250, 540],
    [-200, 540],
    [-200, 660],
    [-1250, 660],
  ], 'Terminals 1-3');
  b.poly('terminal', [
    [-100, 540],
    [1250, 540],
    [1250, 720],
    [-100, 720],
  ], 'Tom Bradley Intl');
  b.poly('water', [
    [-6000, -3000],
    [-3200, -3000],
    [-3200, 3000],
    [-6000, 3000],
  ], 'Pacific Ocean');
  b.setTower(0, 820);
  return b.build({ center: [0, 150], radius: 1900 });
}


// ---------------------------------------------------------------------------
// OMDB - Dubai International: close parallels 12L/30R (north) and 12R/30L (south).
// West flow per local procedures: land 30L (vacate left/south onto K), depart 30R.
// Departures from Terminal 3 (south) must cross 30L near its threshold; taxiway M lies
// between the runways. Lengths from the AIP: 30L 4447 m, 30R 4351 m.
// ---------------------------------------------------------------------------
export function buildOMDB(): Airport {
  // Design frame: +x is heading 120 (towards the 12 ends' far side, i.e. south-east).
  const b = new AirportBuilder(
    { icao: 'OMDB', name: 'Dubai International', city: 'Dubai, UAE', elevationFt: 62, region: 'ICAO' },
    30,
  );
  b.runway('12L/30R', [-2175, 0], [2175, 0], ['12L', '30R'], {
    width: 60,
    holding: ['H12L', 'H30R'],
    nodes: [],
  });
  const S = -385; // 30L centreline
  b.runway('12R/30L', [-2223, S], [2223, S], ['12R', '30L'], {
    width: 60,
    holding: ['H12R', 'H30L'],
    nodes: [
      { id: 'X_M19', at: 2223 + 2100 },
      { id: 'E_K13', at: 2223 + 500 },
      { id: 'E_K12', at: 2223 - 100 },
      { id: 'E_K11', at: 2223 - 800 },
      { id: 'E_K10', at: 2223 - 1500 },
    ],
  });
  b.runwayNodes();
  const K = S - 190;
  const M = -190;
  const lane = K - 150;
  // Rapid exits from 30L to the south onto K, then straight down to the apron lane.
  const exits: [string, number, string][] = [
    ['E_K13', 500, 'K13'],
    ['E_K12', -100, 'K12'],
    ['E_K11', -800, 'K11'],
    ['E_K10', -1500, 'K10'],
  ];
  for (const [rn, x, name] of exits) {
    b.hold(`HX_${name}`, x, S - 75, '12R/30L');
    b.node(`K_${name}`, x, K);
    b.node(`L_${name}`, x, lane);
    b.taxi(name, [rn, `HX_${name}`, `K_${name}`]);
    b.taxi(name, [`K_${name}`, `L_${name}`], true);
  }
  b.hold('H12R', -2223, S - 75, '12R/30L').hold('H30L', 2223, S - 75, '12R/30L');
  b.taxi('_end', ['12R/30L:12R', 'H12R']).taxi('_end', ['12R/30L:30L', 'H30L']);
  // Crossing of 30L near its threshold (M19), into M, to the 30R holding point.
  b.node('K_M19', 2100, K).hold('HS_M19', 2100, S - 75, '12R/30L').hold('HN_M19', 2100, S + 75, '12R/30L');
  b.node('M_M19', 2100, M).node('M_E', 2175, M);
  b.taxi('M19', ['K_M19', 'HS_M19', 'X_M19', 'HN_M19', 'M_M19'], true);
  b.taxi('M', ['M_M19', 'M_E'], true);
  b.hold('H30R', 2175, -75, '12L/30R').hold('H12L', -2175, -75, '12L/30R');
  b.taxi('M1', ['M_E', 'H30R', '12L/30R:30R']);
  b.taxi('_end', ['12L/30R:12L', 'H12L']);
  // K: one-way eastbound south parallel. Apron lane: one-way westbound. They form a loop.
  b.node('K_W', -1900, K).node('K_UP1', -1100, K).node('K_UP2', 300, K).node('K_UP3', 1200, K).node('K_E', 1800, K);
  b.taxi('K', ['K_W', 'K_K10', 'K_UP1', 'K_K11', 'K_K12', 'K_UP2', 'K_K13', 'K_UP3', 'K_E', 'K_M19'], true);
  const lx = [1800, 1500, 1200, 900, 500, 300, -100, -400, -800, -1100, -1500, -1900];
  // Lane nodes (exit positions reuse the exit's lane node), sorted east to west.
  const allLane = [...new Set([...lx, ...exits.map((e) => e[1])])].sort((p, q) => q - p);
  const ids = allLane.map((x) => {
    const ex = exits.find((e) => e[1] === x);
    if (ex) return `L_${ex[2]}`;
    b.node(`L${x}`, x, lane);
    return `L${x}`;
  });
  b.taxi('K', ['K_E', 'L1800'], true);
  b.taxi('L', ids, true);
  b.taxi('K', ['L-1900', 'K_W'], true);
  b.taxi('K', ['L-1100', 'K_UP1'], true).taxi('K', ['L300', 'K_UP2'], true).taxi('K', ['L1200', 'K_UP3'], true);
  const gates = ['A1', 'A3', 'A5', 'B7', 'B9', 'B11', 'B13', 'B15', 'B17', 'B19'];
  const standX = [1650, 1350, 1050, 750, 150, -250, -650, -950, -1300, -1700];
  standX.forEach((x, i) => {
    const near = ids.reduce((best, _id, j) => (Math.abs(allLane[j] - x) < Math.abs(allLane[best] - x) ? j : best), 0);
    const sid = `G${gates[i]}`;
    b.stand(sid, x, lane - 110, `Gate ${gates[i]}`);
    b.taxi('_stand', [ids[near], sid]);
  });
  b.poly('apron', [
    [-2000, lane + 60],
    [1950, lane + 60],
    [1950, lane - 180],
    [-2000, lane - 180],
  ]);
  b.poly('terminal', [
    [-1900, lane - 180],
    [1900, lane - 180],
    [1900, lane - 300],
    [-1900, lane - 300],
  ], 'Terminal 3 · Concourses A/B');
  b.setTower(-2250, -700);
  return b.build({ center: [0, -450], radius: 2300 });
}

// ---------------------------------------------------------------------------
// VOBL - Bengaluru Kempegowda: widely spaced parallels 09L/27R (north) and 09R/27L
// (south), both 4000 m, terminals between them. Configuration used here: land 27R,
// depart 27L. Departures use the eastern cross-field taxiway to reach 27L.
// Separation (~1.5 km) and taxiway names are approximate.
// ---------------------------------------------------------------------------
export function buildVOBL(): Airport {
  const b = new AirportBuilder(
    { icao: 'VOBL', name: 'Bengaluru Kempegowda International', city: 'Bengaluru, India', elevationFt: 3002, region: 'ICAO' },
    0,
  );
  const SOUTH = -1500;
  b.runway('09L/27R', [-2000, 0], [2000, 0], ['09L', '27R'], {
    width: 45,
    holding: ['H09L', 'H27R'],
    nodes: [
      { id: 'E_A5', at: 2000 + 600 },
      { id: 'E_A4', at: 2000 },
      { id: 'E_A3', at: 2000 - 600 },
      { id: 'E_A2', at: 2000 - 1300 },
    ],
  });
  b.runway('09R/27L', [-2000, SOUTH], [2000, SOUTH], ['09R', '27L'], {
    width: 45,
    holding: ['H09R', 'H27L'],
    nodes: [],
  });
  b.runwayNodes();
  const A = -190;
  b.node('A_W', -2000, A);
  const exits: [string, number, string][] = [
    ['E_A5', 600, 'A5'],
    ['E_A4', 0, 'A4'],
    ['E_A3', -600, 'A3'],
    ['E_A2', -1300, 'A2'],
    ['09L/27R:09L', -2000, 'A1'],
  ];
  for (const [rn, x, name] of exits) {
    b.hold(`HX_${name}`, x, -80, '09L/27R');
    if (name !== 'A1') b.node(`A_${name}`, x, A);
    b.taxi(name, [rn, `HX_${name}`, name === 'A1' ? 'A_W' : `A_${name}`]);
  }
  b.hold('H27R', 2000, -80, '09L/27R');
  b.taxi('_end', ['09L/27R:27R', 'H27R']);
  // Taxiway A (south of 27R) one-way westbound for arrivals, to the apron entrance at the west.
  b.node('A_E', 1300, A);
  b.taxi('A', ['A_E', 'A_A5', 'A_A4', 'A_A3', 'A_A2', 'A_W'], true);
  // Apron lane (eastbound) along Terminals 1 and 2.
  const ly = -420;
  const lx = [-2000, -1500, -1100, -700, -300, 100, 500, 900, 1300];
  lx.forEach((x, i) => b.node(`L${i}`, x, ly));
  b.taxi('B', ['A_W', 'L0'], true);
  b.taxi('B', lx.map((_, i) => `L${i}`), true);
  // Eastern cross-field taxiway down to the 27L holding point.
  b.node('E_N', 2300, ly).node('E_S', 2300, SOUTH + 190).node('C_E', 2000, SOUTH + 190);
  b.taxi('E', [`L${lx.length - 1}`, 'E_N', 'E_S', 'C_E'], true);
  b.hold('H27L', 2000, SOUTH + 80, '09R/27L');
  b.taxi('C1', ['C_E', 'H27L', '09R/27L:27L']);
  b.hold('H09R', -2000, SOUTH + 80, '09R/27L').hold('H09L', -2000, -80, '09L/27R');
  b.taxi('_end', ['09R/27L:09R', 'H09R']);
  const gates = ['1', '3', '5', '7', '9', '22', '24', '26', '28', '30', '32', '34'];
  gates.forEach((g, i) => {
    const li = 1 + Math.floor(i * (lx.length - 2) / gates.length);
    const side = i % 2 === 0 ? -1 : 1;
    const x = lx[li] + side * 90;
    b.stand(`G${g}`, x, ly - 110, `Gate ${g}`);
    b.taxi('_stand', [`L${li}`, `G${g}`]);
  });
  b.poly('apron', [
    [-2100, ly + 70],
    [1450, ly + 70],
    [1450, ly - 170],
    [-2100, ly - 170],
  ]);
  b.poly('terminal', [
    [-1700, ly - 170],
    [-300, ly - 170],
    [-300, ly - 330],
    [-1700, ly - 330],
  ], 'Terminal 1');
  b.poly('terminal', [
    [-100, ly - 170],
    [1300, ly - 170],
    [1300, ly - 360],
    [-100, ly - 360],
  ], 'Terminal 2');
  b.setTower(1700, -700);
  return b.build({ center: [200, -750], radius: 2300 });
}

// ---------------------------------------------------------------------------
// EGLL - London Heathrow: parallels 09L/27R (north, 3902 m) and 09R/27L (south, 3660 m),
// ~1.4 km apart, Terminals 2, 3 and 5 between them and Terminal 4 south of 27L.
// Westerly segregated mode used here: land 27R, depart 27L. Arrivals for T4 and T4
// departures must cross 27L. Taxiway names simplified (A/B around the central area).
// ---------------------------------------------------------------------------
export function buildEGLL(): Airport {
  const b = new AirportBuilder(
    { icao: 'EGLL', name: 'London Heathrow', city: 'London, UK', elevationFt: 83, region: 'ICAO' },
    0,
  );
  const S = -1415;
  b.runway('09L/27R', [-1951, 0], [1951, 0], ['09L', '27R'], {
    width: 50,
    holding: ['H09L', 'H27R'],
    nodes: [
      { id: 'E_B9', at: 1951 + 900 },
      { id: 'E_B7', at: 1951 + 300 },
      { id: 'E_B5', at: 1951 - 400 },
      { id: 'E_B3', at: 1951 - 1100 },
    ],
  });
  b.runway('09R/27L', [-1830, S], [1830, S], ['09R', '27L'], {
    width: 50,
    holding: ['H09R', 'H27L'],
    nodes: [
      { id: 'X_T4IN', at: 1830 + 600 },
      { id: 'X_T4OUT', at: 1830 + 1300 },
    ],
  });
  b.runwayNodes();
  const B = -190;
  const exits: [string, number, string][] = [
    ['E_B9', 900, 'B9'],
    ['E_B7', 300, 'B7'],
    ['E_B5', -400, 'B5'],
    ['E_B3', -1100, 'B3'],
    ['09L/27R:09L', -1951, 'B1'],
  ];
  for (const [rn, x, name] of exits) {
    b.hold(`HX_${name}`, x, -80, '09L/27R');
    b.node(`B_${name}`, x, B);
    b.taxi(name, [rn, `HX_${name}`, `B_${name}`]);
  }
  b.hold('H27R', 1951, -80, '09L/27R');
  b.taxi('_end', ['09L/27R:27R', 'H27R']);
  b.node('B_E', 1600, B);
  b.taxi('B', ['B_E', 'B_B9', 'B_B7', 'B_B5', 'B_B3', 'B_B1'], true);
  // Central area lane (Alpha), eastbound, from the west end of B.
  const ly = -420;
  const lx = [-1951, -1600, -1300, -1000, -700, -400, -100, 200, 600, 900, 1200, 1700];
  lx.forEach((x, i) => b.node(`L${i}`, x, ly));
  b.taxi('A', ['B_B1', 'L0'], true);
  b.taxi('A', lx.map((_, i) => `L${i}`), true);
  // South-east: down to the 27L holding point.
  const sy = S + 190;
  b.node('S_T4', 600, sy).node('S_X', 1300, sy).node('S_D', 1700, sy).node('S_E', 1830, sy);
  b.taxi('S', ['L11', 'S_D'], true);
  b.taxi('S', ['S_X', 'S_D', 'S_E'], true);
  b.hold('H27L', 1830, S + 80, '09R/27L');
  b.taxi('S', ['S_E', 'H27L', '09R/27L:27L']);
  // Terminal 4 (south of 27L): in via a crossing at the T4 link, out via a crossing near the threshold.
  b.hold('HN_T4IN', 600, S + 80, '09R/27L').hold('HS_T4IN', 600, S - 80, '09R/27L');
  b.hold('HS_T4OUT', 1300, S - 80, '09R/27L').hold('HN_T4OUT', 1300, S + 80, '09R/27L');
  const ty = S - 200;
  const tx = [600, 800, 1000, 1200, 1300];
  tx.forEach((x, i) => b.node(`T4_${i}`, x, ty));
  b.taxi('L', ['L8', 'S_T4', 'HN_T4IN', 'X_T4IN', 'HS_T4IN', 'T4_0'], true);
  b.taxi('T4', tx.map((_, i) => `T4_${i}`), true);
  b.taxi('K', ['T4_4', 'HS_T4OUT', 'X_T4OUT', 'HN_T4OUT', 'S_X'], true);
  b.hold('H09R', -1830, S + 80, '09R/27L').hold('H09L', -1951, -80, '09L/27R');
  b.taxi('_end', ['09R/27L:09R', 'H09R']);
  const gates: [string, number][] = [
    ['A10', 1], ['A18', 2], ['A22', 3], ['B32', 4], ['B36', 5], ['B42', 6], ['C54', 7], ['C64', 8], ['B30', 9], ['B34', 10],
  ];
  gates.forEach(([g, li]) => {
    // C64 hangs off L8, where the Terminal 4 link leaves the lane southbound: set it to the west of the link.
    b.stand(`G${g}`, g === 'C64' ? lx[li] - 150 : lx[li], ly - 110, `Stand ${g}`);
    b.taxi('_stand', [`L${li}`, `G${g}`]);
  });
  ['401', '403', '405'].forEach((g, i) => {
    b.stand(`G${g}`, tx[i + 1], ty - 110, `Stand ${g}`);
    b.taxi('_stand', [`T4_${i + 1}`, `G${g}`]);
  });
  b.poly('apron', [[-2000, ly + 70], [1800, ly + 70], [1800, ly - 170], [-2000, ly - 170]]);
  b.poly('terminal', [[-1750, ly - 170], [-900, ly - 170], [-900, ly - 400], [-1750, ly - 400]], 'Terminal 5');
  b.poly('terminal', [[-200, ly - 170], [1300, ly - 170], [1300, ly - 420], [-200, ly - 420]], 'Terminals 2 & 3');
  b.poly('apron', [[520, ty + 50], [1380, ty + 50], [1380, ty - 170], [520, ty - 170]]);
  b.poly('terminal', [[650, ty - 170], [1350, ty - 170], [1350, ty - 300], [650, ty - 300]], 'Terminal 4');
  b.setTower(300, -1000);
  return b.build({ center: [0, -750], radius: 2200 });
}

// ---------------------------------------------------------------------------
// EIDW - Dublin: main runway 10R/28L (2637 m), north runway 10L/28R (3110 m, ~1.7 km
// north) and crosswind runway 16/34. Terminals 1 and 2 lie between the parallels.
// West flow used here: land 28L, depart 28R.
// ---------------------------------------------------------------------------
export function buildEIDW(): Airport {
  const b = new AirportBuilder(
    { icao: 'EIDW', name: 'Dublin', city: 'Dublin, Ireland', elevationFt: 242, region: 'ICAO' },
    10,
  );
  const N = 1690;
  b.runway('10R/28L', [-1318, 0], [1318, 0], ['10R', '28L'], {
    width: 45,
    holding: ['H10R', 'H28L'],
    nodes: [
      { id: 'INT', at: 1318 - 500 },
      { id: 'E_E5', at: 1318 + 700 },
      { id: 'E_E3', at: 1318 + 150 },
      { id: 'E_E2', at: 1318 - 250 },
      { id: 'X_S', at: 1318 + 1150 },
    ],
  });
  // 16/34 crosses the main runway west of the terminals (heading ~160).
  b.runway('16/34', [-950, 779], [86, -1015], ['16', '34'], {
    width: 45,
    holding: ['H16', 'H34'],
    nodes: [
      { id: 'E_N4', at: 450 },
      { id: 'INT', at: 900 },
    ],
  });
  b.runway('10L/28R', [-1700, N], [1410, N], ['10L', '28R'], { width: 75, holding: ['H10L', 'H28R'], nodes: [] });
  b.runwayNodes();
  const E = 190;
  const exits: [string, number, string][] = [
    ['E_E5', 700, 'E5'],
    ['E_E3', 150, 'E3'],
    ['E_E2', -250, 'E2'],
  ];
  for (const [rn, x, name] of exits) {
    b.hold(`HX_${name}`, x, 80, '10R/28L');
    b.node(`E_${name}N`, x, E);
    b.taxi(name, [rn, `HX_${name}`, `E_${name}N`]);
  }
  b.hold('H28L', 1318, 80, '10R/28L').hold('H10R', -1318, 80, '10R/28L');
  b.taxi('_end', ['10R/28L:28L', 'H28L']).taxi('_end', ['10R/28L:10R', 'H10R']);
  b.hold('H16', -881, 819, '16/34').hold('H34', 140, -1050, '16/34');
  b.taxi('_end', ['16/34:16', 'H16']).taxi('_end', ['16/34:34', 'H34']);
  // Taxiway E (north of 28L) westbound to the apron entrance; apron lane eastbound; then
  // north on the eastern link to the 28R holding point.
  b.node('E_W', -350, E).node('E_E', 1000, E);
  b.taxi('E', ['E_E', 'E_E5N', 'E_E3N', 'E_E2N', 'E_W'], true);
  const ly = 420;
  const lx = [-350, -100, 150, 400, 650, 900, 1150];
  lx.forEach((x, i) => b.node(`L${i}`, x, ly));
  b.taxi('B', ['E_W', 'L0'], true);
  b.taxi('B', lx.map((_, i) => `L${i}`), true);
  b.node('F_S', 1500, ly).node('F_N', 1500, N - 190).node('F_E', 1410, N - 190);
  b.taxi('F', [`L${lx.length - 1}`, 'F_S', 'F_N', 'F_E'], true);
  // Crosswind runway 16/34 (used only in strong crosswinds, AIP EI AD 2.21): departures from 16 enter at
  // N4 or N (AIP AD 2.13); N4 and N join taxiway E at the apron entrance. The 34 end is reached by S, which
  // crosses 10R/28L near the 28L threshold (S is the game's own link). All two-way: the game only uses
  // 16/34 for emergencies.
  b.hold('HX_N4', -656, 429, '16/34');
  b.node('NJ', -560, 300).node('N_1', -700, 640);
  b.taxi('N4', ['E_N4', 'HX_N4', 'NJ', 'E_W']);
  b.taxi('N', ['NJ', 'N_1', 'H16']);
  b.hold('HN_S', 1150, 80, '10R/28L').hold('HS_S', 1150, -80, '10R/28L');
  b.node('S_N', 1150, E).node('S_1', 1150, -700);
  b.taxi('S', [`L${lx.length - 1}`, 'S_N', 'HN_S', 'X_S', 'HS_S', 'S_1', 'H34']);
  b.taxi('E', ['S_N', 'E_E'], true);
  b.hold('H28R', 1410, N - 80, '10L/28R').hold('H10L', -1700, N - 80, '10L/28R');
  b.taxi('F1', ['F_E', 'H28R', '10L/28R:28R']);
  b.taxi('_end', ['10L/28R:10L', 'H10L']);
  const gates = ['101', '103', '105', '107', '201', '203', '205', '207', '209', '211'];
  gates.forEach((g, i) => {
    const li = 1 + Math.floor((i * (lx.length - 1)) / gates.length);
    const x = lx[li] + (i % 2 ? 60 : -60);
    b.stand(`G${g}`, x, ly + 110, `Stand ${g}`);
    b.taxi('_stand', [`L${li}`, `G${g}`]);
  });
  b.poly('apron', [[-450, ly - 70], [1250, ly - 70], [1250, ly + 170], [-450, ly + 170]]);
  b.poly('terminal', [[-400, ly + 170], [350, ly + 170], [350, ly + 330], [-400, ly + 330]], 'Terminal 1');
  b.poly('terminal', [[500, ly + 170], [1200, ly + 170], [1200, ly + 360], [500, ly + 360]], 'Terminal 2');
  b.setTower(1300, 900);
  return b.build({ center: [100, 800], radius: 1900 });
}

// ---------------------------------------------------------------------------
// EGKK - London Gatwick: the world's busiest single runway, 08R/26L (3316 m), with
// the standby runway 08L/26R used as a taxiway. Terminals north of the runway.
// West flow: land and depart 26L (mixed mode).
// ---------------------------------------------------------------------------
export function buildEGKK(): Airport {
  const b = new AirportBuilder(
    { icao: 'EGKK', name: 'London Gatwick', city: 'London, UK', elevationFt: 202, region: 'ICAO' },
    -13,
  );
  b.runway('08R/26L', [-1658, 0], [1658, 0], ['08R', '26L'], {
    width: 45,
    holding: ['H08R', 'H26L'],
    nodes: [
      { id: 'E_FR', at: 1658 + 500 },
      { id: 'E_HR', at: 1658 - 100 },
      { id: 'E_JR', at: 1658 - 700 },
    ],
  });
  b.runwayNodes();
  const J = 190;
  const exits: [string, number, string][] = [
    ['E_FR', 500, 'FR'],
    ['E_HR', -100, 'HR'],
    ['E_JR', -700, 'JR'],
    ['08R/26L:08R', -1658, 'A'],
  ];
  for (const [rn, x, name] of exits) {
    b.hold(`HX_${name}`, x, 80, '08R/26L');
    b.node(`J_${name}`, x, J);
    b.taxi(name, [rn, `HX_${name}`, `J_${name}`]);
  }
  b.hold('H26L', 1658, 80, '08R/26L');
  // Juliet (old 08L/26R) westbound for arrivals.
  b.node('J_E', 1300, J);
  b.taxi('J', ['J_E', 'J_FR', 'J_HR', 'J_JR', 'J_A'], true);
  // Apron lane (Kilo), eastbound past South and North terminals, then down to the 26L hold.
  const ly = 400;
  const lx = [-1658, -1300, -900, -500, -100, 300, 700, 1100, 1500];
  lx.forEach((x, i) => b.node(`L${i}`, x, ly));
  b.taxi('K', ['J_A', 'L0'], true);
  b.taxi('K', lx.map((_, i) => `L${i}`), true);
  b.node('Z_N', 1750, ly).node('Z_S', 1750, J);
  b.taxi('Z', [`L${lx.length - 1}`, 'Z_N', 'Z_S', 'H26L', '08R/26L:26L'], true);
  b.hold('H08R', -1658, 80, '08R/26L');
  const gates = ['1', '3', '5', '7', '9', '45', '47', '49', '51', '53', '55', '57'];
  gates.forEach((g, i) => {
    const li = 1 + Math.floor((i * (lx.length - 2)) / gates.length);
    const x = lx[li] + (i % 2 ? 80 : -80);
    b.stand(`G${g}`, x, ly + 110, `Stand ${g}`);
    b.taxi('_stand', [`L${li}`, `G${g}`]);
  });
  b.poly('apron', [[-1750, ly - 70], [1600, ly - 70], [1600, ly + 170], [-1750, ly + 170]]);
  b.poly('terminal', [[-1400, ly + 170], [-200, ly + 170], [-200, ly + 330], [-1400, ly + 330]], 'North Terminal');
  b.poly('terminal', [[100, ly + 170], [1400, ly + 170], [1400, ly + 330], [100, ly + 330]], 'South Terminal');
  b.setTower(0, 650);
  return b.build({ center: [0, 250], radius: 1800 });
}

// ---------------------------------------------------------------------------
// EDDF - Frankfurt: parallels 07C/25C and 07R/25L (4000 m, 518 m apart) with the
// terminals to the north, and the departure-only Startbahn West 18 (4000 m) to the west.
// Configuration used here: land 25C, depart 18. Departures climb south straight through
// the 25C missed-approach path, so go-arounds and departures must be timed.
// ---------------------------------------------------------------------------
export function buildEDDF(): Airport {
  const b = new AirportBuilder(
    { icao: 'EDDF', name: 'Frankfurt am Main', city: 'Frankfurt, Germany', elevationFt: 364, region: 'ICAO' },
    -21,
  );
  b.runway('07C/25C', [-2000, 0], [2000, 0], ['07C', '25C'], {
    width: 60,
    holding: ['H07C', 'H25C'],
    nodes: [
      { id: 'E_N9', at: 2000 + 200 },
      { id: 'E_N7', at: 2000 - 500 },
      { id: 'E_N5', at: 2000 - 1200 },
      { id: 'X_M8', at: 2000 - 1450 },
      { id: 'E_N3', at: 2000 - 1700 },
    ],
  });
  b.runway('07R/25L', [-2000, -518], [2000, -518], ['07R', '25L'], {
    width: 60,
    holding: ['H07R', 'H25L'],
    nodes: [
      { id: 'E_M2', at: 2000 + 1200 },
      { id: 'E_M4', at: 2000 + 200 },
      { id: 'E_M6', at: 2000 - 800 },
    ],
  });
  // Startbahn West: heading 180 true = 201 in this rotated design frame.
  const d = { x: Math.sin((201 * Math.PI) / 180), y: Math.cos((201 * Math.PI) / 180) };
  const t18: [number, number] = [-3300, 800];
  b.runway('18/36', t18, [t18[0] + d.x * 4000, t18[1] + d.y * 4000], ['18', '36'], { width: 45, holding: ['H18', 'H36'], nodes: [] });
  b.runwayNodes();
  const P = 190;
  const exits: [string, number, string][] = [
    ['E_N9', 200, 'N9'],
    ['E_N7', -500, 'N7'],
    ['E_N5', -1200, 'N5'],
    ['E_N3', -1700, 'N3'],
    ['07C/25C:07C', -2000, 'N1'],
  ];
  for (const [rn, x, name] of exits) {
    b.hold(`HX_${name}`, x, 80, '07C/25C');
    b.node(`P_${name}`, x, P);
    b.taxi(name, [rn, `HX_${name}`, `P_${name}`]);
  }
  b.hold('H25C', 2000, 80, '07C/25C').hold('H07R', -2000, -438, '07R/25L').hold('H25L', 2000, -438, '07R/25L');
  b.taxi('_end', ['07C/25C:25C', 'H25C']).taxi('_end', ['07R/25L:07R', 'H07R']).taxi('_end', ['07R/25L:25L', 'H25L']);
  // Taxiway N (north of 25C) eastbound to the apron entrance; apron lane westbound;
  // then west on taxiway S to Startbahn West.
  b.node('P_E', 1500, P);
  b.node('P_M8', -1450, P);
  b.taxi('N', ['P_N1', 'P_N3', 'P_M8', 'P_N5', 'P_N7', 'P_N9', 'P_E'], true);
  // 07R/25L, the southern parallel: taxiway M runs between it and 25C (two-way: the game only uses this
  // runway for emergencies), and M8 crosses 25C to the apron. Arrivals on 25L cross 25C at M8 (BA Virtual
  // EDDF briefing); the M2/M4/M6 exit names are the game's own.
  const MY = -259;
  const mx: [string, number][] = [['M_W', -2000], ['M_M8', -1450], ['M_M6', -800], ['M_M4', 200], ['M_M2', 1200], ['M_E', 2000]];
  for (const [id, x] of mx) b.node(id, x, MY);
  b.taxi('M', mx.map(([id]) => id));
  b.taxi('M', ['H07R', 'M_W']).taxi('M', ['H25L', 'M_E']);
  for (const [name, x] of [['M2', 1200], ['M4', 200], ['M6', -800]] as [string, number][]) {
    b.hold(`HX_${name}`, x, -438, '07R/25L');
    b.taxi(name, [`E_${name}`, `HX_${name}`, `M_${name}`]);
  }
  const ly = 450;
  const lx = [1500, 1150, 800, 450, 100, -250, -600, -950, -1300, -1650];
  lx.forEach((x, i) => b.node(`L${i}`, x, ly));
  b.taxi('L', ['P_E', 'L0'], true);
  b.taxi('L', lx.map((_, i) => `L${i}`), true);
  const n = { x: -d.y, y: d.x }; // east side of runway 18 (left of its direction, rotated frame)
  const side = n.x > 0 ? 1 : -1;
  const hold18: [number, number] = [t18[0] + n.x * 80 * side, t18[1] + n.y * 80 * side];
  b.node('S_W', -2900, ly).node('S_N', -3000, hold18[1] + 120);
  b.taxi('S', [`L${lx.length - 1}`, 'S_W', 'S_N'], true);
  b.hold('H18', hold18[0], hold18[1], '18/36');
  b.taxi('S1', ['S_N', 'H18', '18/36:18']);
  // M8 crossing of 25C, between the west end of the apron lane and taxiway M (two-way).
  b.hold('HN_M8', -1450, 80, '07C/25C').hold('HS_M8', -1450, -80, '07C/25C');
  b.node('M8_A', -1450, 330);
  b.taxi('M8', [`L${lx.length - 1}`, 'M8_A', 'P_M8', 'HN_M8', 'X_M8', 'HS_M8', 'M_M8']);
  b.hold('H36', t18[0] + d.x * 4000 + 80, t18[1] + d.y * 4000, '18/36');
  b.taxi('_end', ['18/36:36', 'H36']);
  b.hold('H07C', -2000, 80, '07C/25C');
  const gates = ['A12', 'A16', 'A22', 'A26', 'B20', 'B24', 'B44', 'C4', 'C14', 'D2', 'E2', 'E8'];
  gates.forEach((g, i) => {
    const li = 1 + Math.floor((i * (lx.length - 2)) / gates.length);
    const x = lx[li] + (i % 2 ? 70 : -70);
    b.stand(`G${g}`, x, ly + 110, `Stand ${g}`);
    b.taxi('_stand', [`L${li}`, `G${g}`]);
  });
  b.poly('apron', [[-1800, ly - 70], [1650, ly - 70], [1650, ly + 170], [-1800, ly + 170]]);
  b.poly('terminal', [[-1700, ly + 170], [-100, ly + 170], [-100, ly + 400], [-1700, ly + 400]], 'Terminal 1');
  b.poly('terminal', [[200, ly + 170], [1500, ly + 170], [1500, ly + 360], [200, ly + 360]], 'Terminal 2');
  b.setTower(-200, 250);
  return b.build({ center: [-1300, -200], radius: 2700 });
}

// ---------------------------------------------------------------------------
// LFPG - Paris Charles de Gaulle, southern pair: 08R/26L (outer, 2700 m, landings) and
// 08L/26R (inner, 4200 m, take-offs), 384 m apart, Terminal 2 to the north. West flow:
// land 26L, depart 26R. Every arrival crosses the departure runway.
// ---------------------------------------------------------------------------
export function buildLFPG(): Airport {
  const b = new AirportBuilder(
    { icao: 'LFPG', name: 'Paris Charles de Gaulle', city: 'Paris, France', elevationFt: 392, region: 'ICAO' },
    -4,
  );
  const S = -384;
  b.runway('08L/26R', [-2100, 0], [2100, 0], ['08L', '26R'], {
    width: 45,
    holding: ['H08L', 'H26R'],
    nodes: [
      { id: 'X_W40', at: 2100 + 700 },
      { id: 'X_W30', at: 2100 + 100 },
      { id: 'X_W20', at: 2100 - 600 },
    ],
  });
  b.runway('08R/26L', [-1600, S], [1100, S], ['08R', '26L'], {
    width: 60,
    holding: ['H08R', 'H26L'],
    nodes: [
      { id: 'E_V5', at: 1600 + 500 },
      { id: 'E_V4', at: 1600 },
      { id: 'E_V3', at: 1600 - 500 },
    ],
  });
  b.runwayNodes();
  const M = S / 2;
  const exits: [string, number, string][] = [
    ['E_V5', 500, 'V5'],
    ['E_V4', 0, 'V4'],
    ['E_V3', -500, 'V3'],
    ['08R/26L:08R', -1600, 'V1'],
  ];
  for (const [rn, x, name] of exits) {
    b.hold(`HX_${name}`, x, S + 80, '08R/26L');
    b.node(`M_${name}`, x, M);
    b.taxi(name, [rn, `HX_${name}`, `M_${name}`]);
  }
  b.hold('H26L', 1100, S + 80, '08R/26L');
  b.taxi('_end', ['08R/26L:26L', 'H26L']);
  // Crossings of 26R from the centre taxiway to the north.
  const crossings: [string, number, string][] = [
    ['X_W40', 700, 'W40'],
    ['X_W30', 100, 'W30'],
    ['X_W20', -600, 'W20'],
  ];
  for (const [rn, x, name] of crossings) {
    b.node(`M_${name}`, x, M);
    b.hold(`HS_${name}`, x, -80, '08L/26R');
    b.hold(`HN_${name}`, x, 80, '08L/26R');
    b.node(`R_${name}`, x, 190);
    b.taxi(name, [`M_${name}`, `HS_${name}`, rn, `HN_${name}`, `R_${name}`], true);
  }
  b.taxi('M', ['M_V5', 'M_W40', 'M_V4', 'M_W30', 'M_V3', 'M_W20', 'M_V1']);
  // Roule (north parallel) westbound to the apron lane; lane eastbound; then to 26R.
  b.node('R_W', -1000, 190);
  b.taxi('R', ['R_W40', 'R_W30', 'R_W20', 'R_W'], true);
  const ly = 420;
  const lx = [-1000, -650, -300, 50, 400, 750, 1100, 1450];
  lx.forEach((x, i) => b.node(`L${i}`, x, ly));
  b.taxi('B', ['R_W', 'L0'], true);
  b.taxi('B', lx.map((_, i) => `L${i}`), true);
  b.node('Q_N', 1900, ly).node('Q_S', 1900, 190).node('Q_E', 2100, 190);
  b.taxi('Q', [`L${lx.length - 1}`, 'Q_N', 'Q_S', 'Q_E'], true);
  b.hold('H26R', 2100, 80, '08L/26R');
  b.taxi('Q1', ['Q_E', 'H26R', '08L/26R:26R']);
  b.hold('H08L', -2100, 80, '08L/26R').hold('H08R', -1600, S + 80, '08R/26L');
  b.taxi('_end', ['08L/26R:08L', 'H08L']).taxi('_end', ['08R/26L:08R', 'H08R']);
  const gates = ['E20', 'E24', 'E30', 'E36', 'F21', 'F25', 'F33', 'F41', 'C82', 'C86'];
  gates.forEach((g, i) => {
    const li = 1 + Math.floor((i * (lx.length - 2)) / gates.length);
    const x = lx[li] + (i % 2 ? 70 : -70);
    b.stand(`G${g}`, x, ly + 110, `Stand ${g}`);
    b.taxi('_stand', [`L${li}`, `G${g}`]);
  });
  b.poly('apron', [[-1100, ly - 70], [1550, ly - 70], [1550, ly + 170], [-1100, ly + 170]]);
  b.poly('terminal', [[-900, ly + 170], [1400, ly + 170], [1400, ly + 380], [-900, ly + 380]], 'Terminal 2 (E/F/C)');
  b.setTower(1700, 650);
  return b.build({ center: [200, 50], radius: 2100 });
}

// ---------------------------------------------------------------------------
// Shared layout for airports with two widely spaced parallel runways and the terminals
// between them: land on the "upper" runway (y = 0 in the design frame), depart from the
// "lower" one. Arrivals exit to a one-way parallel, join an eastbound apron lane and park;
// departures leave the lane on a cross-field taxiway to the far end of the lower runway.
// ---------------------------------------------------------------------------
interface ParallelPairSpec {
  /** Upper (landing) runway: id, names [west end, east end] and x extent. */
  upper: { id: string; names: [string, string]; from: number; to: number; width?: number };
  /** Lower (departure) runway, `spacing` metres south of the upper one. */
  lower: { id: string; names: [string, string]; from: number; to: number; width?: number };
  spacing: number;
  /** Rapid / standard exits off the upper runway, by x position and name (arrivals land westbound). */
  exits: [number, string][];
  /** Name of the arrivals parallel, apron lane and cross-field taxiway. */
  names: { parallel: string; lane: string; cross: string; entry: string };
  gates: string[];
  gateLabel: string;
  terminals: { label: string; from: number; to: number }[];
  tower: [number, number];
  view: { center: [number, number]; radius: number };
}

function buildParallelPair(b: AirportBuilder, spec: ParallelPairSpec): Airport {
  const { upper: U, lower: L, spacing } = spec;
  const S = -spacing;
  const [uw, ue] = U.names;
  const [lw, le] = L.names;
  b.runway(U.id, [U.from, 0], [U.to, 0], U.names, {
    width: U.width ?? 60,
    holding: [`H${uw}`, `H${ue}`],
    // `at` is the distance from the runway's first end (U.from), so the exit meets the runway beside its hold line.
    nodes: spec.exits.map(([x, name]) => ({ id: `E_${name}`, at: x - U.from })),
  });
  b.runway(L.id, [L.from, S], [L.to, S], L.names, { width: L.width ?? 60, holding: [`H${lw}`, `H${le}`], nodes: [] });
  b.runwayNodes();
  const P = -190;
  const P_W = `${spec.names.parallel}_W`;
  b.node(P_W, U.from, P);
  const parallel: string[] = [];
  for (const [x, name] of spec.exits) {
    b.hold(`HX_${name}`, x, -80, U.id);
    b.node(`P_${name}`, x, P);
    b.taxi(name, [`E_${name}`, `HX_${name}`, `P_${name}`]);
    parallel.push(`P_${name}`);
  }
  const endName = `${spec.names.parallel}1`;
  b.hold(`HX_${endName}`, U.from, -80, U.id);
  b.taxi(endName, [`${U.id}:${uw}`, `HX_${endName}`, P_W]);
  b.hold(`H${ue}`, U.to, -80, U.id);
  b.taxi('_end', [`${U.id}:${ue}`, `H${ue}`]);
  b.taxi(spec.names.parallel, [...parallel, P_W], true);
  // Apron lane, eastbound along the terminals.
  const ly = -420;
  const lx: number[] = [];
  const laneEnd = Math.min(U.to, L.to) - 600;
  for (let x = U.from; x <= laneEnd; x += 400) lx.push(x);
  lx.forEach((x, i) => b.node(`L${i}`, x, ly));
  b.taxi(spec.names.lane, [P_W, 'L0'], true);
  b.taxi(spec.names.lane, lx.map((_, i) => `L${i}`), true);
  // Cross-field taxiway east of the terminals down to the lower runway's far end.
  const cx = Math.max(U.to, L.to) + 300;
  b.node('X_N', cx, ly).node('X_S', cx, S + 190).node('X_E', L.to, S + 190);
  b.taxi(spec.names.cross, [`L${lx.length - 1}`, 'X_N', 'X_S', 'X_E'], true);
  b.hold(`H${le}`, L.to, S + 80, L.id);
  b.taxi(spec.names.entry, ['X_E', `H${le}`, `${L.id}:${le}`]);
  b.hold(`H${lw}`, L.from, S + 80, L.id).hold(`H${uw}`, U.from, -80, U.id);
  b.taxi('_end', [`${L.id}:${lw}`, `H${lw}`]);
  spec.gates.forEach((g, i) => {
    const li = 1 + Math.floor((i * (lx.length - 2)) / spec.gates.length);
    const x = lx[li] + (i % 2 === 0 ? -90 : 90);
    b.stand(`G${g}`, x, ly - 110, `${spec.gateLabel} ${g}`);
    b.taxi('_stand', [`L${li}`, `G${g}`]);
  });
  b.poly('apron', [[U.from - 100, ly + 70], [lx[lx.length - 1] + 150, ly + 70], [lx[lx.length - 1] + 150, ly - 170], [U.from - 100, ly - 170]]);
  for (const t of spec.terminals) {
    b.poly('terminal', [[t.from, ly - 170], [t.to, ly - 170], [t.to, ly - 340], [t.from, ly - 340]], t.label);
  }
  b.setTower(...spec.tower);
  return b.build(spec.view);
}

// ---------------------------------------------------------------------------
// EDDM - Munich: two 4000 m parallels 2300 m apart and staggered by ~1.5 km, Terminals 1
// and 2 between them. West flow, segregated: land 26R (north), depart 26L (south).
// Exit and taxiway names approximate the real B (north) / lane / cross-field layout.
// ---------------------------------------------------------------------------
export function buildEDDM(): Airport {
  const b = new AirportBuilder(
    { icao: 'EDDM', name: 'Munich', city: 'Munich, Germany', elevationFt: 1487, region: 'ICAO' },
    -8,
  );
  return buildParallelPair(b, {
    upper: { id: '08L/26R', names: ['08L', '26R'], from: -2600, to: 1400 },
    lower: { id: '08R/26L', names: ['08R', '26L'], from: -1100, to: 2900 },
    spacing: 2300,
    exits: [[700, 'B6'], [0, 'B5'], [-700, 'B4'], [-1400, 'B3']],
    names: { parallel: 'B', lane: 'T', cross: 'Z', entry: 'S1' },
    gates: ['G21', 'G27', 'G33', 'G39', 'H32', 'H38', 'H44', 'H50', 'K02', 'K08', 'K12', 'K16'],
    gateLabel: 'Stand',
    terminals: [
      { label: 'Terminal 1', from: -2400, to: -900 },
      { label: 'Terminal 2', from: -600, to: 600 },
    ],
    tower: [-300, -1300],
    view: { center: [300, -1150], radius: 3100 },
  });
}

// ---------------------------------------------------------------------------
// WSSS - Singapore Changi: parallels 02L/20R (4000 m) and 02C/20C (4000 m) ~1.6 km apart
// with Terminals 1-3 between them. Southerly flow: land 20R, depart 20C. (The third
// runway, 02R/20L, is the old military runway further east and is not simulated.)
// ---------------------------------------------------------------------------
export function buildWSSS(): Airport {
  const b = new AirportBuilder(
    { icao: 'WSSS', name: 'Singapore Changi', city: 'Singapore', elevationFt: 22, region: 'ICAO' },
    -70,
  );
  return buildParallelPair(b, {
    upper: { id: '02L/20R', names: ['02L', '20R'], from: -2000, to: 2000 },
    lower: { id: '02C/20C', names: ['02C', '20C'], from: -2000, to: 2000 },
    spacing: 1640,
    exits: [[600, 'W6'], [0, 'W5'], [-600, 'W4'], [-1200, 'W3']],
    names: { parallel: 'WA', lane: 'NC', cross: 'EP', entry: 'E1' },
    gates: ['A13', 'A19', 'B4', 'B8', 'C19', 'C23', 'D36', 'D42', 'E5', 'E11', 'F42', 'F50'],
    gateLabel: 'Gate',
    terminals: [
      { label: 'Terminal 3', from: -1900, to: -900 },
      { label: 'Terminal 1', from: -700, to: 200 },
      { label: 'Terminal 2', from: 400, to: 1300 },
    ],
    tower: [-100, -1200],
    view: { center: [200, -820], radius: 2400 },
  });
}

export const AIRPORTS: Record<string, () => Airport> = {
  KSAN: buildKSAN,
  KLGA: buildKLGA,
  KLAX: buildKLAX,
  OMDB: buildOMDB,
  VOBL: buildVOBL,
  EGLL: buildEGLL,
  EIDW: buildEIDW,
  EGKK: buildEGKK,
  EDDF: buildEDDF,
  LFPG: buildLFPG,
  EDDM: buildEDDM,
  WSSS: buildWSSS,
};
