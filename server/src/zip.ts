import { promisify } from 'node:util';
import { crc32, deflateRawSync, inflateRaw } from 'node:zlib';

import { sure } from './sure.ts';

/**
 * Reads and writes zip files, with only what a theme needs. Reading refuses everything unusual,
 * because the file comes from someone else. The list at the end of a zip says what is in it, and
 * only that list counts.
 */

export type ZipMistake =
  | 'not-zip'
  | 'damaged'
  | 'too-many-files'
  | 'file-too-large'
  | 'all-too-large'
  | 'bad-path'
  | 'link'
  | 'locked'
  | 'packed-otherwise'
  | 'file-twice';

export class ZipError extends Error {
  readonly mistake: ZipMistake;

  readonly file?: string;

  /** The limit it went over. */
  readonly limit?: number;

  constructor(mistake: ZipMistake, file?: string, limit?: number) {
    super(file ? `${file}: ${mistake}` : mistake);
    this.mistake = mistake;
    this.file = file;
    this.limit = limit;
  }
}

export interface ZipLimits {
  files: number;
  /** The unpacked size of one file, in bytes. */
  each: number;
  /** The unpacked size of everything. */
  together: number;
}

const endSize = 22;
const signatures = { file: 0x04034b50, listed: 0x02014b50, end: 0x06054b50 };
const inflate = promisify<Buffer, { maxOutputLength: number }, Buffer>(inflateRaw);

/** Unpacks in memory, never on the disk. The names are complete paths, such as `pictures/a.png`. */
export async function readZip(zip: Buffer, limits: ZipLimits) {
  const entries = readList(zip, limits);
  const files = new Map<string, Buffer>();
  let left = limits.together;
  for (const { name, method, packed, size, crc } of entries) {
    if (name.endsWith('/')) {
      continue;
    }
    // What the list says about the size can be a lie, so unpacking stops at the limit too.
    const most = Math.min(limits.each, left);
    let bytes = packed;
    if (method === 8) {
      try {
        // Node wants at least 1.
        bytes = await inflate(packed, { maxOutputLength: Math.max(most, 1) });
      } catch (error) {
        if ((error as { code?: string }).code !== 'ERR_BUFFER_TOO_LARGE') {
          throw new ZipError('damaged', name);
        }
        throw tooLarge(name, limits, left);
      }
    }
    if (bytes.length > most) {
      throw tooLarge(name, limits, left);
    }
    if (bytes.length !== size || crc32(bytes) !== crc) {
      throw new ZipError('damaged', name);
    }
    left -= bytes.length;
    files.set(name, bytes);
  }
  return files;
}

const tooLarge = (name: string, { each, together }: ZipLimits, left: number) =>
  left < each
    ? new ZipError('all-too-large', undefined, together)
    : new ZipError('file-too-large', name, each);

/**
 * Reads the list of files in the zip, and refuses everything that can be a trick or is too large.
 */
function readList(zip: Buffer, limits: ZipLimits) {
  const end = findEnd(zip);
  const count = zip.readUInt16LE(end + 10);
  const listSize = zip.readUInt32LE(end + 12);
  const listStart = zip.readUInt32LE(end + 16);
  if (count > limits.files) {
    throw new ZipError('too-many-files', undefined, limits.files);
  }
  // In one piece, and with nothing between the list and the end.
  const inOnePart = zip.readUInt32LE(end + 4) === 0 && zip.readUInt16LE(end + 8) === count;
  if (!inOnePart || listStart + listSize !== end) {
    throw new ZipError('damaged');
  }

  const seen = new Set<string>();
  const entries = [];
  let at = listStart;
  let together = 0;
  for (let index = 0; index < count; index++) {
    if (at + 46 > end || zip.readUInt32LE(at) !== signatures.listed) {
      throw new ZipError('damaged');
    }
    const flags = zip.readUInt16LE(at + 8);
    const method = zip.readUInt16LE(at + 10);
    const crc = zip.readUInt32LE(at + 16);
    const packedSize = zip.readUInt32LE(at + 20);
    const size = zip.readUInt32LE(at + 24);
    const nameEnd = at + 46 + zip.readUInt16LE(at + 28);
    const next = nameEnd + zip.readUInt16LE(at + 30) + zip.readUInt16LE(at + 32);
    if (next > end) {
      throw new ZipError('damaged');
    }
    const rawName = zip.subarray(at + 46, nameEnd);
    const name = readName(rawName);

    // Where the file system wrote down what kind of file it is: a normal one, a folder or nothing.
    const kind = (zip.readUInt32LE(at + 38) >>> 16) & 0o170000;
    if (![0, 0o100000, 0o040000].includes(kind)) {
      throw new ZipError('link', name);
    }
    // The bits for a password, for a stronger one and for a hidden list.
    if (flags & 0x2041) {
      throw new ZipError('locked', name);
    }
    if (method !== 0 && method !== 8) {
      throw new ZipError('packed-otherwise', name);
    }
    // A Mac and Windows see these as the same file.
    const same = name.toLowerCase();
    if (seen.has(same)) {
      throw new ZipError('file-twice', name);
    }
    seen.add(same);
    if (size > limits.each) {
      throw new ZipError('file-too-large', name, limits.each);
    }
    together += size;
    if (together > limits.together) {
      throw new ZipError('all-too-large', undefined, limits.together);
    }
    if (name.endsWith('/') && size) {
      throw new ZipError('damaged', name);
    }

    const start = zip.readUInt32LE(at + 42);
    if (start + 30 > listStart || zip.readUInt32LE(start) !== signatures.file) {
      throw new ZipError('damaged', name);
    }
    const localNameEnd = start + 30 + zip.readUInt16LE(start + 26);
    const dataStart = localNameEnd + zip.readUInt16LE(start + 28);
    const dataEnd = dataStart + packedSize;
    // The same things stand in front of the file. If they differ, someone plays a trick.
    const isSame =
      zip.readUInt16LE(start + 6) === flags &&
      zip.readUInt16LE(start + 8) === method &&
      zip.subarray(start + 30, localNameEnd).equals(rawName);
    if (!isSame || dataEnd > listStart) {
      throw new ZipError('damaged', name);
    }
    entries.push({
      name,
      method,
      size,
      crc,
      start,
      dataEnd,
      packed: zip.subarray(dataStart, dataEnd),
    });
    at = next;
  }
  if (at !== end) {
    throw new ZipError('damaged');
  }

  // Files that share the same bytes make a small zip unpack to something huge.
  const inOrder = entries.toSorted((a, b) => a.start - b.start);
  if (inOrder.length && sure(inOrder[0]).start !== 0) {
    throw new ZipError('damaged');
  }
  inOrder.forEach(({ name, start }, index) => {
    if (index && start < sure(inOrder[index - 1]).dataEnd) {
      throw new ZipError('damaged', name);
    }
  });
  return entries;
}

/** The end is 22 bytes, and a comment can come after it. */
function findEnd(zip: Buffer) {
  const first = Math.max(0, zip.length - endSize - 0xffff);
  for (let at = zip.length - endSize; at >= first; at--) {
    if (
      zip.readUInt32LE(at) === signatures.end &&
      at + endSize + zip.readUInt16LE(at + 20) === zip.length
    ) {
      return at;
    }
  }
  throw new ZipError('not-zip');
}

function readName(bytes: Buffer) {
  let name;
  try {
    // A Mac can write é as two characters.
    name = new TextDecoder('utf-8', { fatal: true, ignoreBOM: true })
      .decode(bytes)
      .normalize('NFC');
  } catch {
    throw new ZipError(
      'bad-path',
      bytes
        .toString('latin1')
        .replace(/[^\x20-\x7e]/g, '?')
        .slice(0, 100),
    );
  }
  const steps = name.replace(/\/$/, '').split('/');
  const isGood =
    name.length <= 200 &&
    !/[\p{C}\\:]/u.test(name) &&
    steps.every((step) => step && step !== '.' && step !== '..');
  if (!isGood) {
    throw new ZipError('bad-path', name.replace(/\p{C}/gu, '?').slice(0, 100));
  }
  return name;
}

/** Packs files. The keys are their paths. */
export function writeZip(files: Record<string, string | Uint8Array>) {
  const parts: Buffer[] = [];
  const list: Buffer[] = [];
  let start = 0;
  for (const [path, content] of Object.entries(files)) {
    const name = Buffer.from(path);
    const bytes = Buffer.from(content as Uint8Array);
    const packed = deflateRawSync(bytes);
    // From the version to the length of the name, which stands in both places. Bit 11 says that the
    // name is UTF-8, and 0x21 is 1 January 1980, because a time would make every file different.
    const facts = Buffer.alloc(24);
    facts.writeUInt16LE(20, 0);
    facts.writeUInt16LE(0x800, 2);
    facts.writeUInt16LE(8, 4);
    facts.writeUInt16LE(0x21, 8);
    facts.writeUInt32LE(crc32(bytes), 10);
    facts.writeUInt32LE(packed.length, 14);
    facts.writeUInt32LE(bytes.length, 18);
    facts.writeUInt16LE(name.length, 22);
    const before = Buffer.alloc(4);
    before.writeUInt32LE(signatures.file);
    const local = Buffer.concat([before, facts, Buffer.alloc(2), name, packed]);

    const listed = Buffer.alloc(6);
    listed.writeUInt32LE(signatures.listed);
    listed.writeUInt16LE(20, 4);
    const after = Buffer.alloc(16);
    after.writeUInt32LE(start, 12);
    list.push(listed, facts, after, name);
    parts.push(local);
    start += local.length;
  }
  const listed = Buffer.concat(list);
  const end = Buffer.alloc(endSize);
  const count = Object.keys(files).length;
  end.writeUInt32LE(signatures.end);
  end.writeUInt16LE(count, 8);
  end.writeUInt16LE(count, 10);
  end.writeUInt32LE(listed.length, 12);
  end.writeUInt32LE(start, 16);
  return Buffer.concat([...parts, listed, end]);
}
