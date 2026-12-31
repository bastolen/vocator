import { readHost, writeHost } from './host-names.ts';

/**
 * Who can get email in test mode, as someone types it. The screen uses this too, so nothing in here needs
 * the server.
 */

/** How many rows can be in the list. */
export const mostTestAddresses = 200;

/** Nothing that a mail server could read as a second address. */
const oneAddress = /^[^\s@,;:<>()[\]\\"]+@[^\s@,;:<>()[\]\\"]+$/;

/** A domain as a mail server sees it, so in the ASCII form when it has other letters. */
function readDomain(typed: string) {
  const host = /^[^/:]+$/.test(typed) ? readHost(typed) : undefined;
  // Without a dot, it is more likely half an address than a domain.
  return host && ['name', 'subdomains'].includes(host.kind) && host.host.includes('.')
    ? writeHost(host)
    : undefined;
}

/**
 * Reads one row: an email address, a domain such as `example.com`, or `*.example.com` for its subdomains.
 * Nothing when it is something else.
 */
export function readTestAddress(typed: string) {
  const text = typed.trim().toLowerCase();
  if (!text.includes('@')) {
    return readDomain(text);
  }
  const [name, domain = ''] = text.split('@');
  const host = oneAddress.test(text) && !domain.startsWith('*') && readDomain(domain);
  return host ? `${name}@${host}` : undefined;
}

/** Whether this address is in the list. An empty list allows nobody. */
export function isTestAddress(address: string, list: string[]) {
  const known = readTestAddress(address);
  if (!known?.includes('@')) {
    return false;
  }
  const domain = known.slice(known.indexOf('@') + 1);
  return list.some((row) =>
    row.startsWith('*.') ? domain.endsWith(row.slice(1)) : row === known || row === domain,
  );
}
