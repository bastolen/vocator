/**
 * What the address of landing pages and the code of a tag manager can be. The screen uses this too, so
 * nothing in here needs the server.
 */

/** How long the code of a tag manager can be. */
export const mostTagCode = 20_000;

export type AddressProblem = 'not-address' | 'same-address' | 'needs-https';

/**
 * The address in what someone typed or pasted, such as `https://pages.example.com`. It needs a domain
 * of its own, because two addresses with the same domain share their cookies, whatever their port is.
 */
export function readPagesAddress(
  typed: string,
  publicUrl: string,
): { address: string; problem?: undefined } | { problem: AddressProblem } {
  const own = new URL(publicUrl);
  const text = typed.trim();
  const full = /^https?:\/\//i.test(text) ? text : `${own.protocol}//${text}`;
  if (!text || /\s/.test(text) || !URL.canParse(full)) {
    return { problem: 'not-address' };
  }
  const { hostname, pathname, search, hash, username, origin, protocol } = new URL(full);
  const isName = /^[a-z0-9-]+(\.[a-z0-9-]+)+$/.test(hostname) || hostname === 'localhost';
  if (!isName || pathname !== '/' || search || hash || username) {
    return { problem: 'not-address' };
  }
  if (hostname === own.hostname) {
    return { problem: 'same-address' };
  }
  if (own.protocol === 'https:' && protocol !== 'https:') {
    return { problem: 'needs-https' };
  }
  return { address: origin };
}

export type TagCodeProblem = 'no-script' | 'body-code' | 'too-long';

/**
 * What is wrong with the code of a tag manager. It goes in the head of a page, where the part with
 * `<noscript>` would end the head too early.
 */
export function tagCodeProblem(code: string): TagCodeProblem | undefined {
  if (code.length > mostTagCode) {
    return 'too-long';
  }
  if (!/<script[\s>]/i.test(code) || !/<\/script\s*>/i.test(code)) {
    return 'no-script';
  }
  return /<(noscript|iframe|body|\/head)[\s>]/i.test(code) ? 'body-code' : undefined;
}
