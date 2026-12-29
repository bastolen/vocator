import { readFile } from 'node:fs/promises';

import type { RequestHandler } from 'express';
import sharp from 'sharp';

import { networks } from './email-content.ts';
import { contrast } from './email-style.ts';
import { mediaHeaders } from './headers.ts';
import { sure } from './sure.ts';

/**
 * The icons of social networks in emails, at `/media/icons/<network>-<colour>.png`. They are PNG,
 * because Gmail and Outlook do not show SVG. The files in `social-icons/` have the icon in white on
 * a black circle. In the finished picture both have their colour, so an email program with a dark
 * mode cannot change one and not the other.
 */

const fileName = new RegExp(`^(${networks.join('|')})-([\\da-f]{6})\\.png$`);
const made = new Map<string, Promise<Buffer>>();
/** Anyone can ask for any colour, so it does not keep them all. */
const most = 200;

const channels = (colour: string) =>
  [1, 3, 5].map((at) => parseInt(colour.slice(at, at + 2), 16)) as [number, number, number];

/** White where that is clear enough, or else dark. Always at least 3 to 1. */
export const iconColour = (circle: string) =>
  contrast('#ffffff', circle) >= 3 ? '#ffffff' : '#1f1f1f';

async function make(network: string, circle: string) {
  const file = await readFile(new URL(`social-icons/${network}.png`, import.meta.url));
  const { data, info } = await sharp(file)
    .ensureAlpha()
    .toColourspace('srgb')
    .raw()
    .toBuffer({ resolveWithObject: true });
  const [behind, front] = [channels(circle), channels(iconColour(circle))];
  for (let at = 0; at < data.length; at += 4) {
    const share = sure(data[at]) / 255;
    for (const channel of [0, 1, 2] as const) {
      data[at + channel] = Math.round(behind[channel] + (front[channel] - behind[channel]) * share);
    }
  }
  const { width, height } = info;
  return sharp(data, { raw: { width, height, channels: 4 } })
    .png()
    .toBuffer();
}

export const sendSocialIcon: RequestHandler<{ file: string }> = async (request, response, next) => {
  const { file } = request.params;
  const [, network, colour] = file.match(fileName) ?? [];
  if (!network || !colour) {
    return next();
  }
  let picture = made.get(file);
  if (!picture) {
    picture = make(network, `#${colour}`);
    if (made.size >= most) {
      made.delete(sure(made.keys().next().value));
    }
    made.set(file, picture);
    picture.catch(() => made.delete(file));
  }
  response
    .set(mediaHeaders)
    // Not forever, so a network with a new logo gets it in emails that are there already.
    .set('Cache-Control', 'public, max-age=2592000')
    .type('png')
    .send(await picture);
};
