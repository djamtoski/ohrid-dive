// The Bay of Bones layout, traced by eye from a reference aerial photograph
// (used as a reference only; the picture is not part of the app). Points are written
// in that photo's pixels, 1500 x 1000. at() turns them into world metres using a fit
// of the traced huts to the huts on OpenStreetMap (24 of 25 matched, typical error
// about 1.4 m): the top of the photo faces west and a pixel is about 0.18 m.
import bay from './data/bay.json';

const U0 = 720, V0 = 560;
const { east: A, north: B } = bay.photoFit;
export const METRES_PER_PIXEL = Math.hypot(A, B);
/** how far the photo is turned from north-up, in radians anticlockwise */
export const PHOTO_TURN = Math.atan2(B, A);

export type XZ = [number, number];

/** photo pixel → world metres (x east, z south) */
export const at = (u: number, v: number): XZ => {
  const du = u - U0, dv = V0 - v;
  return [A * du - B * dv, -(B * du + A * dv)];
};
/** world metres → photo pixel */
export const toPhoto = (x: number, z: number): XZ => {
  const n = -z, k = A * A + B * B;
  return [U0 + (A * x + B * n) / k, V0 - (A * n - B * x) / k];
};
export const metres = (pixels: number) => pixels * METRES_PER_PIXEL;
export const path = (points: [number, number][]): XZ[] => points.map(([u, v]) => at(u, v));
/** a ridge direction measured on the photo (degrees clockwise) → turn about the world's up axis */
export const headingOf = (degrees: number) => PHOTO_TURN - (degrees * Math.PI) / 180;

/** the waterline as traced on the photo, north to south */
const TRACED = path([
  [1100, 75], [1060, 110], [1035, 160], [1020, 220], [1045, 250], [1075, 285], [1095, 320], [1095, 370], [1085, 420],
  [1070, 470], [1040, 520], [1000, 550], [965, 580], [950, 610], [945, 660], [935, 690], [915, 725], [895, 760],
  [875, 790], [890, 805], [870, 830], [830, 880], [790, 915], [750, 955], [710, 1000], [655, 1065],
]);

/**
 * The land: the mapped shoreline (north-east, round the Gradishte point, then south),
 * with the traced one spliced in where the photo shows finer detail, closed far inland.
 */
const MAPPED = bay.shore as XZ[];
const nearest = (u: number, v: number) => {
  const [x, z] = at(u, v);
  let best = 0;
  MAPPED.forEach((p, i) => { if (Math.hypot(p[0] - x, p[1] - z) < Math.hypot(MAPPED[best][0] - x, MAPPED[best][1] - z)) best = i; });
  return best;
};
export const LAND: XZ[] = [
  ...MAPPED.slice(0, nearest(1143, -28) + 1),
  ...TRACED,
  ...MAPPED.slice(nearest(14, 1041)),
  [760, 760], [760, -760], [MAPPED[0][0], -760],
];

/** where the shallow shelf falls away into deep water, south-west to north-east */
export const DROP_LINE = path([[-1200, 1250], [0, 640], [300, 430], [620, 190], [900, 80], [1080, -250], [1500, -900]]);

export const PLATFORM = path([
  [515, 617], [648, 475], [690, 484], [716, 448], [758, 430], [812, 382], [922, 450], [838, 556],
  [776, 640], [694, 735], [515, 628],
]);
export const DECK_HEIGHT = 1.45;

/** rectangular huts: centre u, v, length and width in pixels, direction of the ridge in degrees (clockwise from east) */
export const HUTS: [number, number, number, number, number][] = [
  [818, 401, 30, 24, 30], [783, 434, 52, 28, -40], [851, 426, 44, 28, 30], [887, 450, 34, 28, 30],
  [746, 465, 42, 28, 30], [826, 452, 34, 24, 30], [714, 483, 34, 26, 30], [856, 483, 50, 28, -48],
  [647, 503, 54, 30, -40], [613, 538, 34, 26, -45], [590, 567, 40, 28, 32], [667, 548, 48, 32, 30],
  [720, 560, 56, 28, -45], [760, 519, 32, 26, 25], [787, 573, 42, 32, -45], [562, 596, 52, 30, -38],
  [750, 598, 60, 28, 28], [673, 612, 62, 30, -45], [590, 625, 40, 28, 30], [625, 647, 50, 30, 32],
  [654, 666, 40, 30, 30], [695, 682, 42, 34, -40],
];
/** round huts: centre u, v, radius in pixels */
export const ROUND_HUTS: [number, number, number][] = [[695, 517, 21], [790, 486, 19], [726, 634, 23]];

export const WALKWAY = path([[836, 560], [892, 589], [950, 612]]);
export const JETTY = path([[466, 870], [520, 940], [578, 1010], [630, 1072]]);
export const JETTY_HEIGHT = 0.75;
export const WALKWAY_WIDTH = 2.3;
export const JETTY_WIDTH = 2.2;
/** gaps in the platform railing with a ladder down to the water (photo pixels, on the platform's edge) */
export const LADDERS = path([[605, 682], [735, 688], [885, 497], [563, 566]]);

export const MUSEUM = path([[1047, 546], [1098, 556], [1086, 600], [1090, 625], [1050, 721], [1008, 710], [1026, 655], [1040, 598]]);
export const LOOKOUT = path([[1113, 290], [1137, 284], [1166, 327], [1161, 369], [1126, 372], [1121, 322]]);
/** the restored Roman fort on Gradishte, from its OpenStreetMap outline */
export const FORT = bay.fort as XZ[];

export const PAVED: XZ[][] = [
  path([[962, 592], [1028, 545], [1052, 545], [1030, 615], [1012, 712], [1048, 727], [1030, 742], [975, 718], [948, 690]]),
  path([[1085, 640], [1160, 660], [1150, 692], [1072, 680]]),
  path([[1150, 668], [1228, 588], [1312, 622], [1262, 700], [1182, 728], [1148, 702]]),
];

/** [points, width in pixels, kind] */
export const TRACKS: [XZ[], number, 'road' | 'walk' | 'dirt'][] = [
  [path([[1760, 40], [1495, 75], [1420, 74], [1368, 96], [1328, 142], [1300, 212], [1273, 268], [1243, 322], [1214, 372], [1198, 420], [1210, 466], [1238, 522], [1252, 574], [1232, 612], [1200, 645]]), 15, 'road'],
  [path([[1172, 706], [1100, 755], [1058, 800], [1010, 878], [968, 955], [935, 1010], [880, 1100]]), 14, 'road'],
  [path([[955, 640], [938, 700], [912, 760], [905, 800], [870, 845], [800, 915], [722, 998], [640, 1090]]), 16, 'walk'],
  [path([[960, 590], [1010, 545], [1060, 500], [1090, 440], [1108, 380], [1104, 330]]), 15, 'walk'],
  [path([[1112, 383], [1160, 392], [1198, 392]]), 8, 'walk'],
  [path([[815, 925], [865, 962], [900, 995]]), 9, 'walk'],
  [path([[1140, 900], [1180, 955], [1275, 975], [1380, 962], [1520, 955]]), 14, 'dirt'],
  [path([[1142, 905], [1170, 835], [1198, 795], [1232, 850], [1300, 848], [1400, 815], [1452, 755], [1460, 690], [1440, 600], [1400, 540], [1330, 470], [1262, 395]]), 14, 'dirt'],
];

export type RoofName = 'red' | 'rust' | 'blue' | 'grey' | 'green';
/** holiday cabins: u, v, length, width (pixels), direction, roof */
export const CABINS: [number, number, number, number, number, RoofName][] = [
  [1362, 348, 56, 22, 25, 'red'], [1278, 372, 26, 16, -20, 'grey'], [1322, 418, 40, 34, 30, 'red'], [1272, 440, 30, 22, -25, 'green'],
  [1460, 436, 38, 24, 35, 'blue'], [1486, 464, 30, 26, 60, 'red'], [1372, 483, 44, 22, 40, 'red'], [1406, 516, 44, 24, 30, 'rust'],
  [1434, 548, 38, 22, 35, 'rust'], [1466, 574, 36, 24, 40, 'blue'], [1424, 645, 36, 44, 10, 'grey'], [1428, 692, 30, 40, 20, 'rust'],
  [1405, 732, 55, 34, -35, 'rust'], [1382, 766, 40, 26, 30, 'rust'], [1241, 809, 58, 34, -3, 'green'], [1294, 801, 52, 34, -8, 'grey'],
  [1343, 788, 44, 34, -25, 'grey'], [1108, 905, 52, 40, 5, 'blue'], [1112, 958, 44, 40, 10, 'rust'], [1249, 933, 48, 30, -5, 'grey'],
  [1299, 925, 42, 36, -8, 'blue'], [1351, 920, 50, 38, -3, 'blue'], [1453, 919, 44, 28, 8, 'blue'], [1124, 838, 40, 30, 5, 'rust'],
  [1197, 1000, 70, 24, -5, 'grey'], [1385, 985, 60, 28, -4, 'grey'],
];

/** conifer groves: u, v, radius (pixels), number of trees */
export const CONIFERS: [number, number, number, number][] = [
  [1290, 515, 52, 24], [1355, 590, 52, 28], [1362, 658, 48, 24], [1328, 710, 58, 30], [1262, 745, 52, 22], [1192, 757, 40, 16],
  [1112, 748, 40, 18], [1070, 830, 34, 9], [1035, 915, 36, 10], [1038, 975, 34, 9], [1455, 782, 50, 16], [1478, 618, 24, 6],
  [1180, 705, 12, 2], [1330, 318, 15, 4], [1475, 360, 22, 6],
];
/** broadleaf trees: u, v, radius, number */
export const BROADLEAF: [number, number, number, number][] = [
  [1385, 868, 55, 16], [1262, 880, 28, 7], [1470, 868, 36, 9], [1215, 835, 18, 3], [1358, 378, 22, 5], [1408, 330, 16, 4],
  [1243, 420, 13, 3], [1478, 100, 14, 2], [1135, 430, 22, 4], [1200, 555, 20, 3], [1115, 515, 22, 3], [1470, 505, 24, 5],
  [1060, 760, 14, 2], [955, 800, 18, 3], [1500, 700, 40, 8],
];
/** clipped garden shrubs */
export const GARDENS: [number, number, number, number][] = [
  [1135, 615, 38, 22], [1100, 718, 28, 14], [1205, 580, 22, 10], [1180, 495, 30, 9], [975, 790, 40, 12],
  [990, 870, 55, 18], [940, 950, 45, 12], [880, 975, 40, 9],
];
export const REEDS: [number, number, number, number][] = [
  [1040, 308, 34, 130], [1064, 325, 20, 50], [872, 662, 24, 80], [903, 660, 26, 100], [918, 636, 12, 24],
];
export const UMBRELLAS: [number, number][] = [[1003, 640], [985, 662], [975, 692]];
export const GAZEBO: [number, number] = [1307, 650];
export const AMPHITHEATRE = { centre: [1070, 505] as [number, number], radii: [58, 70, 82, 94], from: -48, to: 50 };

// ---- small geometry helpers on the plan ----

export function distanceToLine([x, z]: XZ, line: XZ[], closed = false): number {
  let best = Infinity;
  const count = closed ? line.length : line.length - 1;
  for (let i = 0; i < count; i++) {
    const [ax, az] = line[i], [bx, bz] = line[(i + 1) % line.length];
    const dx = bx - ax, dz = bz - az;
    const t = Math.min(1, Math.max(0, ((x - ax) * dx + (z - az) * dz) / (dx * dx + dz * dz || 1)));
    best = Math.min(best, (x - ax - dx * t) ** 2 + (z - az - dz * t) ** 2);
  }
  return Math.sqrt(best);
}

export function inside([x, z]: XZ, polygon: XZ[]): boolean {
  let odd = false;
  for (let i = 0, j = polygon.length - 1; i < polygon.length; j = i++) {
    const [ax, az] = polygon[i], [bx, bz] = polygon[j];
    if (az > z !== bz > z && x < ((bx - ax) * (z - az)) / (bz - az) + ax) odd = !odd;
  }
  return odd;
}
