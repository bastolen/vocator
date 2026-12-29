import type { Network, Social } from '../email-content.ts';

/** The editor uses this too, so nothing in here needs the server. */

/** In pixels. With names, there has to be more space between two than between an icon and its name. */
export const sizesOf = ({ named, size = 32, gap = named ? 20 : 12 }: Social) => ({
  size,
  gap,
  /** Between an icon and its name. */
  toName: Math.max(8, gap / 2),
});

/** Where the icon is, in a circle of this colour, which is `#rrggbb`. */
export const iconPath = (network: Network, colour: string) =>
  `/media/icons/${network}-${colour.slice(1)}.png`;
