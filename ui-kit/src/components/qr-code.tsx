import { encode } from 'uqr';

export interface QrCodeProps {
  /** What the phone reads. */
  value: string;
  /** What it is for, for someone who cannot see it. */
  label: string;
  size?: number;
}

/** A square that a phone reads with its camera. */
export function QrCode({ value, label, size = 184 }: QrCodeProps) {
  const { data, size: cells } = encode(value, { ecc: 'M', border: 3 });
  const path = data
    .flatMap((row, y) => row.map((dark, x) => (dark ? `M${x} ${y}h1v1h-1z` : '')))
    .join('');
  return (
    <svg
      role="img"
      aria-label={label}
      width={size}
      height={size}
      viewBox={`0 0 ${cells} ${cells}`}
      shapeRendering="crispEdges"
      className="shrink-0 rounded-card border border-line"
    >
      {/* Also black on white in the dark, because many apps cannot read it the other way round. */}
      <path fill="#fff" d={`M0 0h${cells}v${cells}H0z`} />
      <path fill="#000" d={path} />
    </svg>
  );
}
