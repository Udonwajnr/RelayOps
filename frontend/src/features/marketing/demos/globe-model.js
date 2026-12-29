/**
 * Geometry of the globe, without any drawing library.
 *
 * LAND holds one row per 3.2 degrees of latitude, from 78 north to 56 south: how
 * many points are water, land, water and so on, from west to east. It was made
 * from Natural Earth's land-110m, which is in the public domain.
 */
const STEP = 3.2;
const TOP = 78;
const LAND = [
  '7 4 2 1 9',
  '8 1 1 3 6 1 2 2 5',
  '7 1 1 2 2 3 9 6 1 2 2',
  '0 1 1 6 2 2 3 3 5 2 2 14',
  '0 1 1 11 1 1 2 2 2 1 3 22',
  '3 10 7 1 7 25',
  '3 2 2 7 3 1 12 2 1 19 3 1 2',
  '9 8 2 3 12 1 1 21 3 1 3',
  '10 9 1 4 9 2 1 26 7',
  '12 11 3 1 10 29 8',
  '13 14 12 7 2 2 1 18 9',
  '13 13 14 3 1 1 1 2 4 1 1 18 2 1 8',
  '14 12 16 2 5 7 1 18 12',
  '15 12 17 1 1 3 4 24 1 1 1 2 9',
  '17 10 18 5 7 22 2 1 12',
  '19 6 1 1 19 16 1 19 15',
  '20 3 24 13 1 3 1 19 16',
  '20 4 23 15 1 6 3 15 16',
  '22 3 2 1 20 16 1 5 4 4 2 4 21',
  '24 4 21 17 1 3 6 3 3 4 21',
  '27 3 20 20 8 1 6 3 21',
  '33 2 16 18 1 2 7 2 5 1 1 1 5 1 16',
  '31 7 15 19 9 1 5 1 6 2 16',
  '32 8 18 13 15 1 1 1 3 1 19',
  '32 9 18 11 17 1 2 3 3 1 15',
  '31 12 16 10 19 1 2 2 6 1 12',
  '31 14 15 9 30 3 1 1 8',
  '32 13 15 8 23 2 5 2 1 1 9',
  '32 12 16 8 42',
  '32 11 16 8 2 1 23 3 2 1 6 1 3',
  '33 9 16 7 2 2 21 7 10',
  '33 8 16 6 3 1 20 10 8',
  '32 6 18 5 3 1 19 11 7',
  '31 6 18 5 22 11 7',
  '30 5 19 3 23 10 7',
  '28 5 19 1 24 1 5 3 7',
  '27 4 49 3 7',
  '26 3 56 1',
  '25 1 53 1 1',
  '23 2 52',
  '21 2 49',
  '20 1 46',
];

export const RADIUS = 280;
const TILT = (20 * Math.PI) / 180;
const LIFT = 0.32;
const ARC_POINTS = 40;

const toVector = (latitude, longitude) => {
  const [lat, lon] = [latitude, longitude].map((degrees) => (degrees * Math.PI) / 180);
  return [Math.cos(lat) * Math.sin(lon), Math.sin(lat), Math.cos(lat) * Math.cos(lon)];
};

export const POINTS = LAND.flatMap((row, index) => {
  const runs = row.split(' ').map(Number);
  const count = runs.reduce((sum, length) => sum + length, 0);
  const latitude = TOP - index * STEP;
  const points = [];
  let at = 0;
  runs.forEach((length, run) => {
    if (run % 2 === 1) for (let i = at; i < at + length; i += 1) points.push(toVector(latitude, -180 + (360 * i) / count));
    at += length;
  });
  return points;
});

/** Kinds of services, not places where RelayOps runs. */
export const PLACES = [
  { name: 'Shop', vector: toVector(-27, 25), side: 'start' },
  { name: 'Billing', vector: toVector(-9, -42), side: 'start' },
  { name: 'CRM', vector: toVector(57, 15), side: 'end' },
  { name: 'Warehouse', vector: toVector(26, 45), side: 'end' },
  { name: 'Support', vector: toVector(11, -2), side: 'end' },
];

/** From each place to the next, and back to the first. */
const ARCS = PLACES.map(({ vector: from }, index) => {
  const to = PLACES[(index + 1) % PLACES.length].vector;
  const angle = Math.acos(from.reduce((sum, value, axis) => sum + value * to[axis], 0));
  return Array.from({ length: ARC_POINTS + 1 }, (_, step) => {
    const part = step / ARC_POINTS;
    const height = 1 + LIFT * Math.sin(Math.PI * part) * Math.min(1, angle);
    const [a, b] = [Math.sin((1 - part) * angle), Math.sin(part * angle)].map((value) => (value / Math.sin(angle)) * height);
    return from.map((value, axis) => value * a + to[axis] * b);
  });
});

/** Turns a point around the axis, tilts it towards the viewer and drops the depth. */
export function project([x, y, z], rotation) {
  const turnedX = x * Math.cos(rotation) + z * Math.sin(rotation);
  const turnedZ = z * Math.cos(rotation) - x * Math.sin(rotation);
  const depth = turnedZ * Math.cos(TILT) + y * Math.sin(TILT);
  return { x: turnedX * RADIUS, y: -(y * Math.cos(TILT) - turnedZ * Math.sin(TILT)) * RADIUS, depth };
}

const round = (value) => Math.round(value * 10) / 10;
const isHidden = ({ x, y, depth }) => depth < 0 && Math.hypot(x, y) < RADIUS;

function pathOf(points) {
  let isDrawing = false;
  return points
    .map((point) => {
      if (isHidden(point)) {
        isDrawing = false;
        return '';
      }
      const command = `${isDrawing ? 'L' : 'M'}${round(point.x)} ${round(point.y)}`;
      isDrawing = true;
      return command;
    })
    .join('');
}

/**
 * Everything that changes with time. `rotation` is in degrees. `progress` counts
 * arcs: 2.5 means that the event is halfway along the third one.
 */
export function frameOf(rotation, progress) {
  const angle = (rotation * Math.PI) / 180;
  const layers = ['', '', ''];
  for (const point of POINTS) {
    const { x, y, depth } = project(point, angle);
    // A line without length and with round ends is a dot.
    if (depth > 0.02) layers[depth > 0.66 ? 0 : depth > 0.33 ? 1 : 2] += `M${round(x)} ${round(y)}h0`;
  }
  const arcs = ARCS.map((arc) => arc.map((point) => project(point, angle)));
  const active = Math.floor(progress) % ARCS.length;
  const head = Math.round((progress % 1) * ARC_POINTS);
  return {
    layers,
    arcs: arcs.map(pathOf),
    trail: pathOf(arcs[active].slice(Math.max(0, head - 14), head + 1)),
    head: arcs[active][head],
    active,
    places: PLACES.map(({ vector }) => project(vector, angle)).map((place) => ({ ...place, isVisible: place.depth > 0.08 })),
  };
}
