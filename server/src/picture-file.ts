import sharp from 'sharp';

import { fail } from './errors.ts';
import { pictureLimits } from './picture-limits.ts';
import { sure } from './sure.ts';

export const pictureTypes = { jpg: 'image/jpeg', png: 'image/png', gif: 'image/gif' };
export type PictureType = keyof typeof pictureTypes;

// sharp can also read formats such as SVG and TIFF. Those stay off, whatever is in a file.
sharp.block({ operation: ['VipsForeignLoad'] });
sharp.unblock({
  operation: ['Jpeg', 'Png', 'Webp', 'Nsgif'].map((name) => `VipsForeignLoad${name}Buffer`),
});
// Every picture is different, so there is nothing to remember.
sharp.cache(false);

/**
 * Reads a file that someone uploaded and makes a new picture of it. Only what you can see comes
 * along, so not where a photo was taken, and nothing else that was hidden in the file.
 */
export async function remakePicture(file: Buffer) {
  const kind = kindOf(file);
  if (!kind) {
    throw fail(400, 'This is not a JPEG, PNG, GIF or WebP file.', 'no-picture-file');
  }
  if (kind === 'gif') {
    checkGif(file);
  }
  const { width, height, pages, hasAlpha } = await readSize(file);
  // This only read the beginning of the file. A small file can turn into gigabytes after this.
  if (width * height > pictureLimits.pixels || (pages ?? 1) > pictureLimits.frames) {
    throw tooMany();
  }

  const animated = (pages ?? 1) > 1;
  // Many inboxes do not show WebP.
  const type: PictureType = kind !== 'webp' ? kind : animated ? 'gif' : hasAlpha ? 'png' : 'jpg';
  const picture = sharp(file, { animated, failOn: 'error', limitInputPixels: pictureLimits.pixels })
    .timeout({ seconds: 30 })
    .resize({ width: pictureLimits.width, withoutEnlargement: true });
  // A photo of a phone often lies on its side, with a note that says how to turn it.
  if (!animated) {
    picture.autoOrient();
  }
  if (type === 'jpg') {
    picture.jpeg({ quality: 85 });
  } else if (type === 'png') {
    picture.png();
  } else {
    picture.gif();
  }

  const { data, info } = await picture.toBuffer({ resolveWithObject: true }).catch((error) => {
    // Only for a picture that is almost too large, on a slow computer.
    if (/^timeout/.test(error.message)) {
      throw tooMany();
    }
    return broken();
  });
  if (data.length > pictureLimits.bytes) {
    throw fail(400, 'This picture is still too large after resizing it.', 'picture-too-heavy');
  }
  return { type, data, width: info.width, height: info.pageHeight ?? info.height };
}

/** How large the play button is, before it gets the size of the picture. */
const playSize = 480;
/** A white triangle in a dark circle with a white edge, so it shows on every picture. */
function drawPlay() {
  const pixels = Buffer.alloc(playSize * playSize * 4);
  const half = playSize / 2;
  for (let at = 0; at < playSize * playSize; at++) {
    const x = ((at % playSize) + 0.5) / half - 1;
    const y = (Math.floor(at / playSize) + 0.5) / half - 1;
    const far = Math.hypot(x, y);
    if (far > 1) {
      continue;
    }
    const white = far > 0.93 || (x > -0.28 && Math.abs(y) < (0.5 - x) * 0.58);
    pixels.set(white ? [255, 255, 255, 255] : [20, 20, 20, 217], at * 4);
  }
  return sharp(pixels, { raw: { width: playSize, height: playSize, channels: 4 } });
}

/** Draws a play button in a picture, because an email cannot play the video itself. */
export function addPlayButton(file: Buffer): Promise<Buffer> {
  return inTurn(async () => {
    const { data, info } = await sharp(file)
      .resize({ width: 1200, withoutEnlargement: true })
      .flatten({ background: '#ffffff' })
      .toBuffer({ resolveWithObject: true });
    // A strip has less room above and below than at the sides.
    const size = Math.max(1, Math.round(Math.min(info.width * 0.18, info.height * 0.5)));
    const button = await drawPlay().resize(size).png().toBuffer();
    return sharp(data)
      .composite([{ input: button }])
      .jpeg({ quality: 85 })
      .toBuffer();
  });
}

export type Remade = Awaited<ReturnType<typeof remakePicture>>;

let last: Promise<unknown> = Promise.resolve();

/** Makes one picture at a time, because one can need 500 MB of memory. */
export const remakeInTurn = (file: Buffer): Promise<Remade> => inTurn(() => remakePicture(file));

function inTurn<T>(work: () => Promise<T>): Promise<T> {
  const mine = last.then(work);
  last = mine.catch(() => {});
  return mine;
}

/** Looks at how the file begins. Its name and what the browser says can be anything. */
export function kindOf(file: Buffer): PictureType | 'webp' | undefined {
  const start = file.toString('latin1', 0, 12);
  if (start.startsWith('\xff\xd8\xff')) {
    return 'jpg';
  }
  if (start.startsWith('\x89PNG\r\n\x1a\n')) {
    return 'png';
  }
  if (/^GIF8[79]a/.test(start)) {
    return 'gif';
  }
  if (/^RIFF[^]{4}WEBP$/.test(start)) {
    return 'webp';
  }
}

/** The height is that of all frames of an animation together. */
const readSize = (file: Buffer) =>
  sharp(file, { animated: true, limitInputPixels: false }).metadata().catch(broken);

const tooMany = () => fail(400, 'This picture has too many pixels or frames.', 'too-many-pixels');

function broken(): never {
  throw fail(400, 'This file is damaged or not complete.', 'broken-picture');
}

/**
 * Goes through the parts of a GIF. sharp takes one that was cut off as an animation with fewer
 * frames, and is slow to find out that there are very many.
 */
function checkGif(file: Buffer) {
  /** The size of a list of colours, which is there when the first bit is on. */
  const colours = (flags = 0) => (flags & 0x80 ? 3 * 2 ** ((flags & 7) + 1) : 0);
  let frames = 0;
  let at = 13 + colours(file[10]);
  while (at < file.length) {
    const part = file[at];
    if (part === 0x3b && frames) {
      return;
    }
    if (part === 0x21) {
      at += 2;
    } else if (part === 0x2c) {
      at += 11 + colours(file[at + 9]);
      if (++frames > pictureLimits.frames) {
        throw tooMany();
      }
    } else {
      break;
    }
    // Pieces that each begin with their length, until an empty one.
    while (file[at]) {
      at += sure(file[at]) + 1;
    }
    at++;
  }
  broken();
}
