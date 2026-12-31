import { lookup } from 'node:dns';
import { request as requestHttp } from 'node:http';
import { request as requestHttps } from 'node:https';
import { BlockList, isIP, type LookupFunction } from 'node:net';

import { readHost } from './host-names.ts';
import { sure } from './sure.ts';
import type { TestMode } from './test-mode.ts';

/**
 * Requests to an address that someone filled in, such as in a campaign. They only go to the hosts that an
 * administrator allows, so nobody can send data somewhere else. The owner of a domain can also let it point
 * to what only this server can reach: the database, a router, or the metadata of a hosting company. So the
 * IP address that the connection really uses is checked too, and one in the own network has to be allowed.
 */

const longest = 10_000;
const mostAnswer = 1_000_000;

const closed = new BlockList();
for (const [net, bits] of [
  ...([
    ['0.0.0.0', 8],
    ['10.0.0.0', 8],
    ['100.64.0.0', 10],
    ['127.0.0.0', 8],
  ] as const),
  ...([
    ['169.254.0.0', 16],
    ['172.16.0.0', 12],
    ['192.0.0.0', 24],
    ['192.0.2.0', 24],
  ] as const),
  ...([
    ['192.88.99.0', 24],
    ['192.168.0.0', 16],
    ['198.18.0.0', 15],
  ] as const),
  ...([
    ['198.51.100.0', 24],
    ['203.0.113.0', 24],
    ['224.0.0.0', 4],
    ['240.0.0.0', 4],
  ] as const),
] as const) {
  closed.addSubnet(net, bits, 'ipv4');
}
// These can stand for an IPv4 address, or are only for documentation.
closed.addSubnet('2001::', 23, 'ipv6');
closed.addSubnet('2001:db8::', 32, 'ipv6');
closed.addSubnet('2002::', 16, 'ipv6');
closed.addSubnet('3fff::', 20, 'ipv6');
const publicSix = new BlockList();
publicSix.addSubnet('2000::', 3, 'ipv6');

/** Whether an IP address is on the public internet. */
export function isPublic(address: string) {
  const version = isIP(address);
  if (version === 4) {
    return !closed.check(address, 'ipv4');
  }
  return version === 6 && publicSix.check(address, 'ipv6') && !closed.check(address, 'ipv6');
}

export type OutgoingProblem =
  /** The address is not one, has a name and password in it, or is not encrypted. */
  | 'address'
  /** It is not one of the hosts that an administrator allows. */
  | 'host'
  /** The host is allowed, but it points into the own network, and that IP address is not allowed. */
  | 'private'
  /** Nothing answered, or not in time. */
  | 'offline'
  /** Test mode is on, so nothing goes to other systems. */
  | 'test-mode';

export class OutgoingError extends Error {
  problem: OutgoingProblem;

  constructor(problem: OutgoingProblem, message: string) {
    super(message);
    this.problem = problem;
  }
}

/** Whether test mode is why it did not work. A plugin can have put an error of its own around it. */
export function isStoppedByTest(error: unknown): boolean {
  if (error instanceof OutgoingError) {
    return error.problem === 'test-mode';
  }
  return error instanceof Error && error.cause !== undefined && isStoppedByTest(error.cause);
}

const portOf = ({ port, protocol }: URL) => port || (protocol === 'http:' ? '80' : '443');
const hostOf = ({ hostname }: URL) => hostname.replace(/^\[|\]$/g, '').replace(/\.$/, '');

const family = (address: string) => (isIP(address) === 6 ? 'ipv6' : 'ipv4');

/** Whether an administrator allowed this IP address, by itself or with its subnet. */
function allowsAddress(address: string, port: string, hosts: string[]) {
  return hosts.some((row) => {
    const { kind, host, bits, port: only } = readHost(row) ?? {};
    if (!host || (only && only !== port)) {
      return false;
    }
    if (kind === 'ip') {
      return host === address;
    }
    if (kind !== 'subnet' || family(host) !== family(address)) {
      return false;
    }
    const net = new BlockList();
    net.addSubnet(host, sure(bits), family(host));
    return net.check(address, family(address));
  });
}

/** Whether an administrator allowed this host. `*.example.com` is not for `example.com` itself. */
export function allows(url: URL, hosts: string[]) {
  const name = hostOf(url);
  const port = portOf(url);
  if (isIP(name)) {
    return allowsAddress(name, port, hosts);
  }
  return hosts.some((row) => {
    const { kind, host, port: only } = readHost(row) ?? {};
    if (only && only !== port) {
      return false;
    }
    return kind === 'name' ? host === name : kind === 'subdomains' && name.endsWith(`.${host}`);
  });
}

/** A name that only means something in the own network, so it cannot point there by surprise. */
const isOwnName = (host: string) =>
  !isIP(host) && (!host.includes('.') || /\.(local|localhost|internal|lan|home\.arpa)$/.test(host));

/** Here a hosting company tells a server about itself, often with keys. */
const metadata = new BlockList();
metadata.addSubnet('169.254.0.0', 16, 'ipv4');
metadata.addSubnet('fe80::', 10, 'ipv6');
metadata.addSubnet('fd00:ec2::', 32, 'ipv6');

/** Reads the address of a system, and says what is wrong with it before anything goes out. */
export function readAddress(address: string, hosts: string[]): URL {
  const url = URL.canParse(address) ? new URL(address) : undefined;
  if (!url || !['http:', 'https:'].includes(url.protocol) || url.username || url.password) {
    throw new OutgoingError('address', 'This is not a web address that Vocator can use.');
  }
  const host = hostOf(url);
  // On the internet, others could read what goes over http.
  if (url.protocol === 'http:' && (isIP(host) ? isPublic(host) : !isOwnName(host))) {
    throw new OutgoingError('address', 'The address has to start with https://.');
  }
  if (!allows(url, hosts)) {
    throw new OutgoingError('host', `${host} is not one of the allowed hosts.`);
  }
  return url;
}

/** Looks a name up, and gives an IP address in the own network only when that is allowed. */
const safeLookup =
  (url: URL, hosts: string[]): LookupFunction =>
  (name, options, callback) => {
    const isFine = (address: string) => {
      if (isPublic(address)) {
        return url.protocol === 'https:';
      }
      if (allowsAddress(address, portOf(url), hosts)) {
        return true;
      }
      return isOwnName(hostOf(url)) && !metadata.check(address, family(address));
    };
    lookup(name, { ...options, all: true }, (error, found) => {
      if (error) {
        return callback(error, '');
      }
      // One that is not allowed among them is a reason for doubt about all of them.
      const wrong = found.find(({ address }) => !isFine(address));
      if (wrong || !found.length) {
        const message = `${name} points to ${wrong?.address ?? 'nothing'}, which is not allowed.`;
        return callback(new OutgoingError('private', message), '');
      }
      if (options.all) {
        return callback(null, found);
      }
      callback(null, sure(found[0]).address, sure(found[0]).family);
    });
  };

export interface OutgoingRequest {
  address: string;
  method: string;
  headers?: Record<string, string>;
  content?: string;
}

/** Sends one request, and gives back what the system answers. It never follows a redirect. */
export async function sendOutgoing(
  { address, method, headers = {}, content }: OutgoingRequest,
  hosts: string[],
): Promise<{ status: number; content: string }> {
  const url = readAddress(address, hosts);
  const request = url.protocol === 'http:' ? requestHttp : requestHttps;
  const signal = AbortSignal.timeout(longest);
  const { promise, resolve, reject } = Promise.withResolvers<{ status: number; content: string }>();
  const fail = (error: Error) =>
    reject(
      error instanceof OutgoingError
        ? error
        : new OutgoingError(
            'offline',
            `${url.host} cannot be reached: ${signal.aborted ? 'it took too long' : ((error as { code?: string }).code ?? error.message)}.`,
          ),
    );
  const sent = request(
    url,
    {
      ...{ method, signal, agent: false },
      lookup: safeLookup(url, hosts),
      headers: {
        'user-agent': 'Vocator',
        ...headers,
        ...(content !== undefined && { 'content-length': Buffer.byteLength(content) }),
      },
    },
    (response) => {
      const parts: Buffer[] = [];
      let size = 0;
      const done = () =>
        resolve({ status: sure(response.statusCode), content: Buffer.concat(parts).toString() });
      response.on('data', (part: Buffer) => {
        size += part.length;
        if (size <= mostAnswer) {
          return void parts.push(part);
        }
        // It got the request, and the rest of a very long answer is of no use.
        done();
        response.destroy();
      });
      response.on('end', done);
      response.on('error', fail);
    },
  );
  sent.on('error', fail);
  sent.end(content);
  return promise;
}

/** Sends the requests of campaigns and plugins to the hosts that are allowed, unless test mode is on. */
export const createCallSystem =
  (hosts: () => Promise<string[]>, testMode: Pick<TestMode, 'current'>) =>
  async (request: OutgoingRequest) => {
    const allowed = await hosts();
    // What is wrong with the address counts in test mode too.
    readAddress(request.address, allowed);
    const { isOn, sendsData } = await testMode.current();
    if (isOn && !sendsData) {
      throw new OutgoingError(
        'test-mode',
        'Test mode is on, so Vocator sends nothing to other systems.',
      );
    }
    return sendOutgoing(request, allowed);
  };
export type CallSystem = ReturnType<typeof createCallSystem>;
