import type { Bounce } from '@vocator/plugin-kit/server';

import { addressProblem, idHeader } from './smtp.ts';

type Fields = Map<string, string>;

const isUuid = /^[\da-f]{8}(-[\da-f]{4}){3}-[\da-f]{12}$/;

/**
 * Reads an email that says that another one did not arrive (RFC 3464), and gives the id of that one.
 * Anything else gives nothing, such as a delay or an answer of a person. Everyone can send one, so
 * only the id proves that it is about an email of Vocator. The end can be cut off.
 */
export function readBounce(message: Buffer): { id: string; bounce: Bounce } | undefined {
  // One byte for each character, so no part of it can be lost.
  const { fields, body } = split(message.toString('latin1').replace(/\r\n?/g, '\n'));
  const [type, options] = readType(fields);
  if (type !== 'multipart/report' || !options.boundary) {
    return;
  }
  const reportType = options['report-type']?.toLowerCase();
  if (reportType && reportType !== 'delivery-status') {
    return;
  }
  const parts = readParts(body, options.boundary);

  const status = parts.find(({ type }) => /^message\/(global-)?delivery-status$/.test(type));
  const original = parts.find(({ type }) =>
    /^(message\/(rfc822|global|global-headers)|text\/rfc822-headers)$/.test(type),
  );
  if (!status || !original) {
    return;
  }
  const id = idOf(split(original.body).fields);
  const failed = status.body
    .split(/\n[ \t]*\n/)
    .map(readFields)
    .find((recipient) => recipient.get('action')?.toLowerCase() === 'failed');
  if (!id || !failed) {
    return;
  }
  return { id, bounce: bounceOf(failed) };
}

function idOf(original: Fields) {
  const [, inMessageId] = original.get('message-id')?.match(/^<([^<>@\s]+)@/) ?? [];
  return [original.get(idHeader.toLowerCase()), inMessageId].find((id) => id && isUuid.test(id));
}

/** Why an email did not arrive, from the codes and the words in the report of a mail server. */
function bounceOf(recipient: Fields): Bounce {
  // Such as `smtp; 550 5.1.1 No such user`.
  const answer = recipient.get('diagnostic-code')?.replace(/^[\w-]+\s*;\s*/, '') ?? '';
  const [, inAnswer] = answer.match(/^\d{3}[ -]([45]\.\d{1,3}\.\d{1,3})\b/) ?? [];
  const [status = ''] = recipient.get('status')?.match(/^[45]\.\d{1,3}\.\d{1,3}/) ?? [];
  // Servers write x.0.0 when they do not know more, and the answer often does.
  const code = (/\.0\.0$/.test(status) ? inAnswer : status) || inAnswer || status;
  const said = answer && { answer: toText(answer) };
  // This is about who sends it, or about what is in it.
  if (/^5\.[67]\./.test(code)) {
    return { reason: 'refused', permanent: false, ...said };
  }
  if (['5.2.3', '5.3.4'].includes(code)) {
    return { reason: 'too-large', permanent: false, ...said };
  }
  if (code === '4.2.2') {
    return { reason: 'full', permanent: false, ...said };
  }
  // The server tried for days, and may reach it next week.
  if (code.startsWith('4.')) {
    return { reason: 'unknown', permanent: false, ...said };
  }
  const reason = addressProblem(code, answer);
  if (reason) {
    return { reason, permanent: reason !== 'full', ...said };
  }
  return { reason: 'refused', permanent: false, ...said };
}

/** What came in as bytes can be UTF-8. */
const toText = (bytes: string) =>
  Buffer.from(bytes, 'latin1')
    .toString()
    .replace(/\p{Cc}/gu, ' ');

function split(text: string) {
  if (text.startsWith('\n')) {
    return { fields: readFields(''), body: text.slice(1) };
  }
  const end = text.indexOf('\n\n');
  if (end < 0) {
    return { fields: readFields(text), body: '' };
  }
  return { fields: readFields(text.slice(0, end)), body: text.slice(end + 2) };
}

/** The first one of each name. A line that starts with a space goes on with the one before it. */
function readFields(text: string): Fields {
  const fields: Fields = new Map();
  let last = '';
  for (const row of text.split('\n')) {
    if (/^[ \t]/.test(row)) {
      if (last) {
        fields.set(last, `${fields.get(last)} ${row.trim()}`);
      }
      continue;
    }
    const at = row.indexOf(':');
    const name = row.slice(0, Math.max(at, 0)).trim().toLowerCase();
    last = name && !fields.has(name) ? name : '';
    if (last) {
      fields.set(last, row.slice(at + 1).trim());
    }
  }
  return fields;
}

/** Such as `multipart/report; report-type=delivery-status; boundary="a"`. */
function readType(fields: Fields): [string, Record<string, string>] {
  // Longer ones are not real, and would take long to read.
  const value = (fields.get('content-type') ?? '').slice(0, 1000);
  const [type = '', ...rest] = value.split(/;(?=(?:[^"]*"[^"]*")*[^"]*$)/);
  const options = rest.map((option) => {
    const at = option.indexOf('=');
    return [
      option.slice(0, at).trim().toLowerCase(),
      option
        .slice(at + 1)
        .trim()
        .replace(/^"(.*)"$/, '$1'),
    ];
  });
  return [type.trim().toLowerCase(), Object.fromEntries(options)];
}

function readParts(body: string, boundary: string) {
  const parts: string[][] = [];
  for (const row of body.split('\n')) {
    if (row.trimEnd() === `--${boundary}--`) {
      break;
    }
    if (row.trimEnd() === `--${boundary}`) {
      parts.push([]);
    } else {
      parts.at(-1)?.push(row);
    }
  }
  return parts.map((rows) => {
    const { fields, body } = split(rows.join('\n'));
    const way = fields.get('content-transfer-encoding')?.toLowerCase();
    return { type: readType(fields)[0] || 'text/plain', body: decode(body, way) };
  });
}

function decode(body: string, way?: string) {
  if (way === 'base64') {
    return Buffer.from(body, 'base64').toString('latin1');
  }
  if (way !== 'quoted-printable') {
    return body;
  }
  return body
    .replace(/=[ \t]*\n/g, '')
    .replace(/=([\da-f]{2})/gi, (_, code) => String.fromCharCode(parseInt(code, 16)));
}
