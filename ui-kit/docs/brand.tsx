import { Frame } from './tokens.tsx';

const heavyStroke = 'M4 10H35L53.75 60 61 40H82L64 90H34Z';
const letters =
  'M110.42 91.65Q102.51 91.65 96.37 88.35Q90.24 85.04 86.76 79.2Q83.28 73.36 83.28 65.93Q83.28 57.79 87.17 51.59Q91.06 45.4 97.73 41.86Q104.4 38.32 112.89 38.32Q120.68 38.32 126.76 41.56Q132.84 44.81 136.38 50.59Q139.92 56.37 139.92 63.92Q139.92 71.83 136.08 78.14Q132.25 84.45 125.64 88.05Q119.03 91.65 110.42 91.65ZM112.42 80.56Q115.84 80.56 117.97 78.55Q120.09 76.55 121.04 73.13Q121.98 69.7 121.98 65.46Q121.98 60.03 120.56 56.49Q119.15 52.95 116.73 51.24Q114.31 49.53 111.12 49.53Q107.7 49.53 105.52 51.41Q103.34 53.3 102.39 56.61Q101.45 59.91 101.45 64.51Q101.45 69.94 102.86 73.48Q104.28 77.02 106.76 78.79Q109.24 80.56 112.42 80.56ZM173.66 91.65Q165.76 91.65 159.74 88.35Q153.72 85.04 150.36 79.26Q147 73.48 147 66.05Q147 57.9 150.89 51.65Q154.78 45.4 161.51 41.86Q168.24 38.32 176.73 38.32Q181.92 38.32 186.11 39.73Q190.3 41.15 193.84 43.86L187.59 56.37Q184.99 53.54 181.98 51.71Q178.97 49.88 175.43 49.88Q172.01 49.88 169.59 51.71Q167.17 53.54 165.99 56.72Q164.81 59.91 164.81 63.92Q164.81 68.52 166.52 72Q168.24 75.49 171.42 77.37Q174.61 79.26 178.74 79.26Q181.69 79.26 184.46 78.14Q187.23 77.02 189.95 74.9L194.43 83.39Q191.01 86.7 187.29 88.47Q183.58 90.24 180.15 90.94Q176.73 91.65 173.66 91.65ZM241.16 91.3Q235.02 91.3 232.01 87.17Q229.01 83.04 229.12 75.49L229.24 56.61Q229.36 54.13 228.95 52.36Q228.53 50.59 227.47 49.59Q226.41 48.58 224.64 48.58Q222.87 48.58 221.16 49.41Q219.45 50.23 218.21 52.18Q216.97 54.13 216.62 57.08L201.39 55.43Q202.22 51.53 204.64 48.41Q207.06 45.28 210.66 43.04Q214.26 40.79 218.56 39.61Q222.87 38.43 227.35 38.43Q236.56 38.43 240.63 42.68Q244.7 46.93 244.58 54.13L244.46 77.73Q244.46 79.14 245.11 79.91Q245.76 80.68 246.71 80.68Q247.65 80.68 248.53 80.38Q249.42 80.09 250.36 79.5L253.79 86.46Q251.66 88.47 248.42 89.88Q245.17 91.3 241.16 91.3ZM214.49 91.3Q207.88 91.3 204.05 87.82Q200.21 84.34 200.21 78.67Q200.21 74.9 201.93 72.06Q203.64 69.23 207.35 67.23Q211.07 65.22 216.97 63.92L236.32 59.2L236.91 66.05L221.57 71Q218.74 71.83 217.5 73.24Q216.26 74.66 216.26 76.31Q216.26 78.08 217.5 79.14Q218.74 80.21 220.86 80.21Q223.46 80.21 227.06 78.5Q230.66 76.78 235.02 74.42L236.09 79.73Q230.89 84.93 225.58 88.11Q220.27 91.3 214.49 91.3ZM281.04 90.94Q275.73 90.94 271.72 89.06Q267.71 87.17 265.47 83.39Q263.23 79.62 263.23 74.19V42.45L269.01 29.11L279.98 27.11V70.77Q279.98 74.9 281.81 76.78Q283.64 78.67 286.59 78.67Q288.36 78.67 290.54 78.08Q292.73 77.49 294.61 76.31L298.63 83.39Q295.09 87.29 290.48 89.12Q285.88 90.94 281.04 90.94ZM294.97 51.53 254.97 50.94 255.91 41.03 296.03 39.97ZM330.25 91.65Q322.34 91.65 316.21 88.35Q310.07 85.04 306.59 79.2Q303.11 73.36 303.11 65.93Q303.11 57.79 307 51.59Q310.9 45.4 317.57 41.86Q324.23 38.32 332.73 38.32Q340.52 38.32 346.59 41.56Q352.67 44.81 356.21 50.59Q359.75 56.37 359.75 63.92Q359.75 71.83 355.91 78.14Q352.08 84.45 345.47 88.05Q338.86 91.65 330.25 91.65ZM332.26 80.56Q335.68 80.56 337.8 78.55Q339.93 76.55 340.87 73.13Q341.81 69.7 341.81 65.46Q341.81 60.03 340.4 56.49Q338.98 52.95 336.56 51.24Q334.14 49.53 330.96 49.53Q327.54 49.53 325.35 51.41Q323.17 53.3 322.23 56.61Q321.28 59.91 321.28 64.51Q321.28 69.94 322.7 73.48Q324.11 77.02 326.59 78.79Q329.07 80.56 332.26 80.56ZM369.66 90V41.27L383.47 38.55L386.65 48.7V90ZM383.23 59.91 380.4 56.25Q384.29 48.23 389.31 43.57Q394.32 38.91 400.7 38.91Q403.29 38.91 405.59 39.56Q407.89 40.2 409.66 41.5L403.88 55.9Q402.35 54.72 400.34 54.07Q398.34 53.42 396.09 53.42Q392.32 53.42 388.9 55.01Q385.47 56.61 383.23 59.91Z';

/** The logo as drawn. `mark` leaves out the letters after the V. */
function Logo({
  height = 44,
  ink = 'var(--color-wine)',
  dot = 'var(--color-call)',
  mark,
  dotAt = 78.5,
  label = 'Vocator',
  ...props
}: {
  height?: number;
  ink?: string;
  dot?: string;
  mark?: boolean;
  dotAt?: number;
  label?: string;
} & Omit<React.ComponentProps<'svg'>, 'mask'>) {
  return (
    <svg
      viewBox={mark ? '4 7 88.5 83' : '4 7 405.7 84.6'}
      height={height}
      role="img"
      aria-label={label}
      className="max-w-full overflow-visible"
      {...props}
    >
      <path fill={ink} d={heavyStroke} />
      <circle fill={dot} cx={dotAt} cy="21" r="14" />
      {!mark && <path fill={ink} d={letters} />}
    </svg>
  );
}

const plaster = 'var(--color-plaster)';
const wine = 'var(--color-wine)';

export function Versions() {
  const versions = [
    { on: '#ffffff', use: 'On white: wine letters and the coral dot.', logo: <Logo height={56} /> },
    {
      on: wine,
      use: 'On wine or a dark photo: plaster letters and the coral dot.',
      logo: <Logo height={56} ink={plaster} />,
    },
    {
      on: 'var(--color-petal)',
      use: 'On petal: one colour, all wine.',
      logo: <Logo height={56} dot={wine} />,
    },
    {
      on: 'var(--color-call)',
      use: 'On coral or a mid tone: one colour, all wine.',
      logo: <Logo height={56} dot={wine} />,
    },
    {
      on: wine,
      use: 'The mark alone, only where the name is already nearby.',
      logo: <Logo height={88} mark ink={plaster} label="Vocator mark" />,
    },
    {
      on: '#ffffff',
      use: 'The mark on white. Never in place of the V in a sentence.',
      logo: <Logo height={88} mark label="Vocator mark" />,
    },
  ];
  return (
    <Frame>
      <div className="grid gap-5 sm:grid-cols-2">
        {versions.map(({ on, use, logo }) => (
          <Picture key={use} on={on} caption={use}>
            {logo}
          </Picture>
        ))}
      </div>
    </Frame>
  );
}

export function Mistakes() {
  return (
    <Frame>
      <div className="grid gap-5 sm:grid-cols-2 lg:grid-cols-3">
        <Picture caption="Do not move the dot">
          <Logo dotAt={230} label="Logo with the dot moved" />
        </Picture>
        <Picture caption="Do not recolour the dot">
          <Logo dot="#1d6a5c" label="Logo with a green dot" />
        </Picture>
        <Picture caption="Do not stretch">
          <Logo
            preserveAspectRatio="none"
            style={{ width: 240, height: 30 }}
            label="Logo stretched"
          />
        </Picture>
        <Picture caption="Do not use light letters on white">
          <Logo ink={plaster} label="Logo with light letters" />
        </Picture>
        <Picture caption="Do not tilt">
          <Logo style={{ rotate: '-8deg' }} label="Logo tilted" />
        </Picture>
        <Picture caption="Do not retype the name">
          <span style={{ font: '400 48px/1 Georgia, serif', color: wine }}>Vocator</span>
        </Picture>
      </div>
    </Frame>
  );
}

function Picture({
  on = '#ffffff',
  caption,
  children,
}: {
  on?: string;
  caption: string;
  children: React.ReactNode;
}) {
  return (
    <figure className="m-0">
      <div
        className="grid h-36 place-items-center rounded-card border border-line p-4"
        style={{ background: on }}
      >
        {children}
      </div>
      <figcaption className="mt-2 text-small">{caption}</figcaption>
    </figure>
  );
}

export function ClearSpace() {
  return (
    <Frame>
      <svg
        viewBox="-30 -27 474 151"
        className="mx-auto block w-full max-w-160"
        role="img"
        aria-label="The logo with one dot of empty space on every side"
      >
        <g fill="none" stroke="var(--color-control-border)" strokeWidth=".8">
          <rect x="-24" y="-21" width="461.7" height="140.6" strokeDasharray="3 3" />
          <rect x="4" y="7" width="405.7" height="84.6" />
        </g>
        <g fill="none" stroke="var(--color-action)">
          <circle cx="-10" cy="49" r="14" />
          <circle cx="423.7" cy="49" r="14" />
          <circle cx="206.8" cy="-7" r="14" />
          <circle cx="206.8" cy="105.6" r="14" />
        </g>
        <path className="fill-[light-dark(#4a0d2b,#fbefec)]" d={heavyStroke} />
        <circle fill="var(--color-call)" cx="78.5" cy="21" r="14" />
        <path className="fill-[light-dark(#4a0d2b,#fbefec)]" d={letters} />
      </svg>
    </Frame>
  );
}

export function GuestList() {
  const columns = 20;
  const rows = 7;
  const called = 73;
  return (
    <Frame>
      <svg viewBox="0 0 800 280" className="block w-full rounded-card" aria-hidden="true">
        <rect width="800" height="280" fill={wine} />
        {Array.from({ length: columns * rows }, (_, i) => (
          <circle
            key={i}
            cx={20 + (i % columns) * 40}
            cy={20 + Math.floor(i / columns) * 40}
            r={i === called ? 13.5 : 9}
            fill={i === called ? 'var(--color-call)' : 'var(--color-mulberry)'}
          />
        ))}
      </svg>
    </Frame>
  );
}

export function WebsiteHero() {
  return (
    <Frame>
      <div
        data-surface="wine"
        className="relative min-h-120 overflow-hidden rounded-card px-6 py-6 text-plaster sm:px-12"
      >
        <Logo height={34} ink={plaster} />
        <div className="relative z-1 mt-16 max-w-120">
          <div className="font-display text-[clamp(40px,7vw,60px)] leading-none font-extrabold text-balance">
            Invite the right people at the right moment
          </div>
          <p className="mt-5 mb-7 max-w-105 text-[20px] leading-[30px] text-petal">
            Vocator watches for the moment someone is ready, then sends the message you wrote for
            it.
          </p>
          <span className="inline-block rounded-control bg-call px-5 py-3 font-semibold text-ink">
            Start a journey
          </span>
        </div>
        <Logo
          mark
          height={390}
          ink="var(--color-mulberry)"
          aria-hidden="true"
          className="absolute right-7 -bottom-[70px] overflow-visible max-md:h-56"
        />
      </div>
    </Frame>
  );
}
