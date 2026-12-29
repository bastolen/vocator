import { sure } from './sure.ts';

/**
 * The hosts that Vocator may send data to, as someone types them. The screen uses this too, so nothing in
 * here needs the server.
 */

/** How many hosts can be in the list. */
export const mostHosts = 200;

const four = /^\d+\.\d+\.\d+\.\d+$/;

/** A host as a browser reads it: without capitals, and an IP address in its shortest form. */
const nameOf = (text: string) => {
  const isSix = (text.match(/:/g)?.length ?? 0) > 1;
  const address = `http://${isSix && !text.startsWith('[') ? `[${text}]` : text}`;
  if (/[/?#@\\%\s]/.test(text) || !URL.canParse(address)) {
    return;
  }
  return new URL(address).hostname.replace(/^\[|\]$/g, '').replace(/\.$/, '');
};

export interface Host {
  kind: 'name' | 'subdomains' | 'ip' | 'subnet';
  /** Without the `*.` of subdomains and the size of a subnet. */
  host: string;
  /** Only for this port. Without one, it is for every port. */
  port?: string;
  bits?: number;
}

/** Reads one row, such as `*.example.com` or `10.0.0.0/24`. Nothing when it is something else. */
export function readHost(typed: string): Host | undefined {
  let text = typed.trim();
  // Someone who pastes the address of a page means its host.
  if (/^https?:\/\//i.test(text)) {
    if (!URL.canParse(text)) {
      return;
    }
    text = new URL(text).host;
  }
  const [, net, size] = text.match(/^(.+)\/(\d{1,3})$/) ?? [];
  if (net && size) {
    const host = nameOf(net);
    const bits = Number(size);
    if (!host || !bits || bits > (host.includes(':') ? 128 : 32)) {
      return;
    }
    return four.test(host) || host.includes(':') ? { kind: 'subnet', host, bits } : undefined;
  }
  const [, six, other, port] = text.match(/^(?:\[([^\]]+)\]|([^:]+))(?::(\d{1,5}))?$/) ?? [];
  if (port && (!Number(port) || Number(port) > 65_535)) {
    return;
  }
  const own = { ...(port && { port: String(Number(port)) }) };
  const all = other?.startsWith('*.');
  const host = nameOf(six ?? (all ? sure(other).slice(2) : (other ?? text)));
  if (!host) {
    return;
  }
  if (four.test(host) || host.includes(':')) {
    return all ? undefined : { kind: 'ip', host, ...own };
  }
  if (!/^[a-z\d_]([a-z\d_-]*[a-z\d])?(\.[a-z\d_]([a-z\d_-]*[a-z\d])?)*$/.test(host)) {
    return;
  }
  return { kind: all ? 'subdomains' : 'name', host, ...own };
}

/** How a host stands in the list. */
export function writeHost({ kind, host, port, bits }: Host) {
  if (kind === 'subnet') {
    return `${host}/${bits}`;
  }
  const name = host.includes(':') && port ? `[${host}]` : host;
  return `${kind === 'subdomains' ? '*.' : ''}${name}${port ? `:${port}` : ''}`;
}
