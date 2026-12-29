import { Art, Block, Dots, iso, Layer, Wire } from './iso';

const Plate = ({ size = 120, z, h = 7, hasDots }) => (
  <>
    <Block x={-size} y={-size} z={z} w={size * 2} h={h} />
    {hasDots && <Dots size={size} z={z + h} />}
  </>
);

function Label({ at, children }) {
  const [x, y] = iso(...at);
  return (
    <g>
      <path d={`M${x + 6} ${y}h20`} stroke="var(--line-strong)" />
      <text x={x + 33} y={y + 5} className="art-label">
        {children}
      </text>
    </g>
  );
}

/** The canvas with a branch, and the versions that were published before it. */
export function WorkflowArt(props) {
  const z = 77;
  return (
    <Art {...props}>
      <Layer depth={-26}><Plate z={-90} /></Layer>
      <Layer depth={-8}><Plate z={-10} /></Layer>
      <Layer depth={14}>
        <Plate z={70} hasDots />
        <Wire points={[[-80, 0, z], [-10, 0, z]]} />
        <Wire points={[[10, 0, z], [30, 0, z], [30, -70, z], [80, -70, z]]} order={1} />
        <Wire points={[[10, 0, z], [30, 0, z], [30, 70, z], [80, 70, z]]} tone="plain" isLive={false} />
      </Layer>
      <Layer depth={26}>
        <Block x={-104} y={-18} z={z} w={36} h={20} tone="accent" />
        <Block x={-16} y={-18} z={z} w={36} h={20} />
        <Block x={66} y={-88} z={z} w={36} h={20} tone="accent" />
        <Block x={66} y={52} z={z} w={36} h={20} />
      </Layer>
    </Art>
  );
}

/** Different services, one core with the credentials and rules. */
export function IntegrationsArt(props) {
  const services = [[-130, -130, 46], [-20, -140, 26], [100, -130, 60], [-140, -10, 32], [-130, 100, 54], [105, 0, 24], [0, 110, 30], [100, 100, 42]];
  const wires = [
    [[-108, -108], [-60, -108], [-60, -20], [-30, -20]],
    [[0, -110], [0, -35]],
    [[110, -108], [60, -108], [60, -20], [35, -20]],
    [[-105, 10], [-35, 10]],
    [[-108, 115], [-60, 115], [-60, 25], [-35, 25]],
    [[105, 15], [35, 15]],
    [[15, 110], [15, 35]],
    [[115, 100], [115, 60], [25, 60], [25, 35]],
  ];
  const front = ([x, y]) => x + y > 0;
  const Service = ([x, y, h]) => <Block key={`${x} ${y}`} x={x} y={y} z={-33} w={36} h={h} />;
  return (
    <Art viewBox="-275 -245 550 490" {...props}>
      <Layer depth={-16}>
        <Plate size={155} z={-40} hasDots />
        {wires.map((points, index) => (
          <Wire key={index} points={points.map(([x, y]) => [x, y, -33])} order={index % 3} />
        ))}
      </Layer>
      <Layer depth={-4}>{services.filter((service) => !front(service)).map(Service)}</Layer>
      <Layer depth={8}><Block x={-38} y={-38} z={-33} w={76} h={50} /></Layer>
      <Layer depth={24}><Block x={-38} y={-38} z={24} w={76} h={14} tone="accent" /></Layer>
      <Layer depth={36}><Block x={-38} y={-38} z={46} w={76} h={22} /></Layer>
      <Layer depth={-4}>{services.filter(front).map(Service)}</Layer>
    </Art>
  );
}

/** Jobs stand in line on the stored record; the worker takes the first two. */
export function QueueArt(props) {
  return (
    <Art {...props}>
      <Layer depth={-28}><Block x={-150} y={-70} z={-105} w={300} d={140} h={24} /></Layer>
      <Layer depth={-14}><Block x={-150} y={-70} z={-68} w={300} d={140} h={24} /></Layer>
      <Layer depth={0}>
        <Block x={-150} y={-70} z={-31} w={300} d={140} h={24} />
        <Wire points={[[-150, 0, -7], [60, 0, -7]]} order={0} />
      </Layer>
      <Layer depth={16}>
        {[-138, -98, -58, -18].map((x) => (
          <Block key={x} x={x} y={-14} z={-6} w={28} h={28} />
        ))}
      </Layer>
      <Layer depth={6}>
        <Block x={50} y={-58} z={-7} w={14} h={92} />
        <Block x={120} y={-58} z={-7} w={14} h={92} />
        <Block x={50} y={44} z={-7} w={14} h={92} />
        <Block x={62} y={-14} z={-7} w={28} h={28} tone="accent" />
        <Block x={120} y={44} z={-7} w={14} h={92} />
      </Layer>
      <Layer depth={34}><Block x={42} y={-66} z={92} w={100} d={132} h={12} tone="accent" /></Layer>
    </Art>
  );
}

const RUNS = [
  [34, 52, 40, 62, 48],
  [50, 70, 58, 84, 60],
  [42, 64, 96, 72, 88],
  [30, 56, 74, 108, 66],
  [24, 40, 52, 46, 80],
];

/** Runs side by side. The one that failed is the one you see. */
export function MonitorArt(props) {
  return (
    <Art {...props}>
      <Layer depth={-14}><Plate size={140} z={-70} hasDots /></Layer>
      {RUNS.map((row, x) => (
        <Layer key={x} depth={-6 + x * 5}>
          {row.map((height, y) => {
            const isFailed = x === 2 && y === 2;
            return <Block key={y} x={-122 + x * 50} y={-122 + y * 50} z={-63} w={32} h={height} tone={isFailed ? 'danger' : 'plain'} />;
          })}
        </Layer>
      ))}
      <Layer depth={30}><Wire points={[[-6, -6, 36], [-6, -6, 130]]} tone="danger" /></Layer>
    </Art>
  );
}

/** The product, taken apart. */
export function StackArt(props) {
  const size = 105;
  return (
    <Art viewBox="-190 -245 500 490" {...props}>
      <Layer depth={-36}>
        <Plate size={size} z={-140} />
        {[-80, -40, 0, 40].map((x, index) => <Block key={x} x={x} y={40} z={-133} w={26} h={[16, 30, 22, 38][index]} />)}
        <Label at={[size, -size, -136]}>Monitoring</Label>
      </Layer>
      <Layer depth={-14}>
        <Plate size={size} z={-60} />
        {[-80, -40, 0, 40].map((x) => <Block key={x} x={x} y={50} z={-53} w={24} h={14} tone={x === 40 ? 'accent' : 'plain'} />)}
        <Label at={[size, -size, -56]}>Jobs</Label>
      </Layer>
      <Layer depth={10}>
        <Plate size={size} z={20} />
        <Wire points={[[-90, 85, 27], [85, 85, 27], [85, -90, 27]]} />
        <Label at={[size, -size, 24]}>Integrations</Label>
      </Layer>
      <Layer depth={34}>
        <Plate size={size} z={100} hasDots />
        <Wire points={[[-60, 0, 107], [0, 0, 107], [0, -50, 107], [55, -50, 107]]} order={1} />
        <Wire points={[[0, 0, 107], [0, 50, 107], [55, 50, 107]]} tone="plain" isLive={false} />
        <Block x={-85} y={-15} z={107} w={30} h={16} tone="accent" />
        <Block x={45} y={-65} z={107} w={30} h={16} />
        <Block x={45} y={35} z={107} w={30} h={16} />
        <Label at={[size, -size, 104]}>Workflows</Label>
      </Layer>
    </Art>
  );
}

/** Every part is included. */
export function CompleteArt(props) {
  const cells = [-117, -57, 3, 63];
  return (
    <Art {...props}>
      <Layer depth={-20}><Plate size={135} z={-70} hasDots /></Layer>
      {cells.map((x, row) => (
        <Layer key={x} depth={4 + row * 7}>
          {cells.map((y, column) => <Block key={y} x={x} y={y} z={-50} w={54} h={34 + ((row + column) % 2) * 16} tone="accent" />)}
        </Layer>
      ))}
    </Art>
  );
}

/** Two systems, and the piece between them. */
export function BridgeArt(props) {
  const floors = [-90, -50, -10, 30, 70];
  const tower = (x, y) => floors.map((z) => <Block key={z} x={x} y={y} z={z} w={84} h={30} />);
  return (
    <Art {...props}>
      <Layer depth={-14}>{tower(-190, -42)}</Layer>
      <Layer depth={26}>
        <Block x={-98} y={-24} z={18} w={196} d={48} h={12} tone="accent" />
        <Block x={-66} y={-14} z={30} w={28} h={28} />
        <Block x={-14} y={-14} z={30} w={28} h={28} />
        <Block x={38} y={-14} z={30} w={28} h={28} />
      </Layer>
      <Layer depth={-14}>{tower(106, -42)}</Layer>
    </Art>
  );
}

/** What a request has to pass before it reaches the data. */
export function VaultArt(props) {
  const frame = (size, z, tone) => (
    <>
      <Block x={-size} y={-size} z={z} w={size * 2} d={12} h={26} tone={tone} />
      <Block x={-size} y={-size + 12} z={z} w={12} d={size * 2 - 24} h={26} tone={tone} />
      <Block x={size - 12} y={-size + 12} z={z} w={12} d={size * 2 - 24} h={26} tone={tone} />
      <Block x={-size} y={size - 12} z={z} w={size * 2} d={12} h={26} tone={tone} />
    </>
  );
  return (
    <Art {...props}>
      <Layer depth={-22}><Plate size={140} z={-80} hasDots /></Layer>
      <Layer depth={-10}>{frame(125, -73)}</Layer>
      <Layer depth={14}>{frame(85, -5)}</Layer>
      <Layer depth={34}><Block x={-32} y={-32} z={62} w={64} h={52} tone="accent" /></Layer>
    </Art>
  );
}

const TRACES = Array.from({ length: 11 }, (_, index) => {
  const start = 20 + index * 46;
  const end = 214 + index * 7;
  const bend = 560 + Math.abs(index - 5) * -38;
  return `M0 ${start}H${bend}L${bend + Math.abs(end - start)} ${end}H1440`;
});

/** Events from many places on their way to one. Behind the last call to action. */
export function TracesArt() {
  return (
    <div aria-hidden className="art pointer-events-none absolute inset-0 overflow-hidden max-lg:hidden">
      <svg viewBox="0 0 1440 500" preserveAspectRatio="xMaxYMid slice" className="traces size-full" fill="none">
        {TRACES.map((d, index) => (
          <g key={d} className="art-layer" style={{ '--depth': (5 - index) * 5 }}>
            <path d={d} stroke="var(--line-strong)" strokeOpacity="0.4" strokeWidth="1.25" />
            {index % 3 === 1 && <path d={d} pathLength="100" stroke="var(--accent)" strokeWidth="2.5" strokeLinecap="round" className="art-signal" style={{ '--start': `${10 + index * 6}%` }} />}
          </g>
        ))}
      </svg>
    </div>
  );
}
