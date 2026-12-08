import { Airport, AirportBuilder } from '../airport';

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
    { icao: 'OMDB', name: 'Dubai International', city: 'Dubai, UAE', elevationFt: 62 },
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
    { icao: 'VOBL', name: 'Bengaluru Kempegowda International', city: 'Bengaluru, India', elevationFt: 3002 },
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

export const AIRPORTS: Record<string, () => Airport> = {
  KSAN: buildKSAN,
  KLGA: buildKLGA,
  KLAX: buildKLAX,
  OMDB: buildOMDB,
  VOBL: buildVOBL,
};
