import type { IncomingMessage } from 'node:http';
import { BlockList, isIP } from 'node:net';

import type { Request } from 'express';

import { sure } from './sure.ts';

/** This computer and the network it is in, where a proxy such as Caddy runs. */
const nearby = new BlockList();
nearby.addSubnet('127.0.0.0', 8);
nearby.addSubnet('10.0.0.0', 8);
nearby.addSubnet('172.16.0.0', 12);
nearby.addSubnet('192.168.0.0', 16);
nearby.addSubnet('169.254.0.0', 16);
nearby.addAddress('::1', 'ipv6');
nearby.addSubnet('fc00::', 7, 'ipv6');
nearby.addSubnet('fe80::', 10, 'ipv6');

/** Tells Better Auth the address. Vocator fills it in itself, also when a visitor sends one. */
export const addressHeader = 'vocator-visitor';

/**
 * Tells Express which proxy to believe, for example about https. Only the one that connects to
 * Vocator counts. `hop` 0 is the connection itself.
 */
export function trustProxy(address: string | undefined, hop: number) {
  // There is no address anymore when the visitor has already gone.
  if (!address || hop !== 0) {
    return false;
  }
  return nearby.check(address, isIP(address) === 6 ? 'ipv6' : 'ipv4');
}

/** The address that connects to Vocator, which is the one of a proxy when there is one. */
export const connectionOf = ({ socket }: IncomingMessage) =>
  normalAddress(socket.remoteAddress ?? '');

/**
 * The address in a header, if a proxy sent it. Only the last value counts, because that is the one
 * the proxy adds. Everything before it can be made up by the visitor.
 */
export function addressInHeader(request: IncomingMessage, name: string) {
  const value = request.headers[name];
  if (typeof value !== 'string' || !trustProxy(connectionOf(request), 0)) {
    return undefined;
  }
  return normalAddress(sure(value.split(',').at(-1)).trim());
}

/**
 * Whether nobody can read along with a request of an app. On this computer or in this network, the web
 * server in front of Vocator can be left out. That is only for an address with http, such as during
 * development.
 */
export const isSafe = (request: Request, publicUrl: string) =>
  request.secure ||
  (!publicUrl.startsWith('https:') &&
    trustProxy(request.socket.remoteAddress, 0) &&
    !request.get('X-Forwarded-Proto'));

/** The visitor's address. `source` is the name of a header, or `connection`. */
export const addressOfVisitor = (request: IncomingMessage, source: string) =>
  (source !== 'connection' && addressInHeader(request, source)) || connectionOf(request);

/** One way to write each address, with IPv4 inside IPv6 as IPv4. Empty when it is not an address. */
export function normalAddress(text: string) {
  if (isIP(text) !== 6) {
    return isIP(text) ? text : undefined;
  }
  // The part after a % is the network card.
  const address = new URL(`http://[${text.split('%')[0]}]`).hostname.slice(1, -1);
  const [, high, low] = address.match(/^::ffff:([\da-f]+):([\da-f]+)$/) ?? [];
  if (!high || !low) {
    return address;
  }
  return [high, low]
    .map((part) => parseInt(part, 16))
    .flatMap((part) => [part >> 8, part & 255])
    .join('.');
}
