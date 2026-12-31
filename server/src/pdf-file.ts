import { inflateSync } from 'node:zlib';

import { fail } from './errors.ts';
import { pdfBytes } from './picture-limits.ts';

/** How much can come out of the packed parts of a PDF. A small file can turn into gigabytes. */
const mostUnpacked = 100 * 1024 * 1024;

/** Whether a file says that it is a PDF. A browser goes by the first characters too. */
export const isPdf = (file: Buffer) => file.toString('latin1', 0, 5) === '%PDF-';

/** What runs by itself or starts a program. A PDF to read or to print needs none of it. */
const runs = /\/(?:JavaScript|JS|Launch)(?![\w-])/;

/** A name can have its letters as numbers, such as `/J#61vaScript`. */
const plainNames = (text: string) =>
  text.replace(/#([\da-f]{2})/gi, (_, code: string) => String.fromCharCode(parseInt(code, 16)));

/**
 * Refuses what is no whole PDF, and one with a script in it. Browsers keep such a script away from
 * Vocator, but other programs run it on the computer of who opens the file. Objects can be packed
 * together in a stream, so this looks in those too.
 */
export function checkPdf(file: Buffer) {
  if (file.length > pdfBytes) {
    throw fail(413, 'This file is too large.', 'pdf-too-large');
  }
  if (!file.subarray(-2048).includes('%%EOF')) {
    throw fail(400, 'This file is damaged or not complete.', 'broken-file');
  }
  let left = mostUnpacked;
  let at = 0;
  const outside: string[] = [];
  for (;;) {
    const start = file.indexOf('stream', at);
    const about = file.toString('latin1', at, start < 0 ? file.length : start);
    outside.push(about);
    if (start < 0) {
      break;
    }
    const end = file.indexOf('endstream', start);
    if (end < 0) {
      throw fail(400, 'This file is damaged or not complete.', 'broken-file');
    }
    const dictionary = plainNames(about.slice(about.lastIndexOf('obj')));
    if (/\/ObjStm(?![\w-])/.test(dictionary)) {
      const inside = unpack(file, start, end, dictionary, left);
      left -= inside.length;
      refuseScript(inside.toString('latin1'));
    }
    at = end + 'endstream'.length;
  }
  refuseScript(outside.join(' '));
  return { type: 'pdf' as const, data: file };
}

function unpack(file: Buffer, start: number, end: number, about: string, most: number) {
  // After the word comes the end of a line.
  const from = start + 'stream'.length + (file[start + 'stream'.length] === 0x0d ? 2 : 1);
  const packed = file.subarray(from, end);
  if (!about.includes('/Filter')) {
    return packed;
  }
  try {
    return inflateSync(packed, { maxOutputLength: Math.max(1, most) });
  } catch {
    // With a password, or packed in a way that hardly any program uses.
    throw fail(400, 'Vocator cannot look inside this PDF.', 'pdf-locked');
  }
}

function refuseScript(text: string) {
  if (runs.test(plainNames(text))) {
    throw fail(400, 'This PDF has a script in it.', 'pdf-script');
  }
}
