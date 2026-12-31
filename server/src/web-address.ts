/** Turns what someone filled in into the address of a website. Nothing when it is not a safe one. */
export function webAddress(text: string) {
  const typed = text.trim();
  if (!typed || /[\s\\]/.test(typed)) {
    return;
  }
  const isWhole = /^https?:\/\//i.test(typed);
  // Such as `shop.example` or `shop.example:8080`, but not `javascript:` or `/offer`.
  if (!isWhole && !/^[^/?#:@]+(:\d+)?([/?#]|$)/.test(typed)) {
    return;
  }
  const address = isWhole ? typed : `https://${typed}`;
  if (!URL.canParse(address)) {
    return;
  }
  const { href, hostname, username, password } = new URL(address);
  if (username || password) {
    return;
  }
  // Otherwise "none", "1.5" and "n.a." would be websites too.
  return isWhole || /\.(xn--[a-z\d-]+|[a-z]{2,})$/.test(hostname) ? href : undefined;
}

/**
 * Puts a path, a query or a place on the page behind an address that can have its own already. Those
 * of the address come first, and its place only stays when there is no other one.
 */
export function joinAddress(address: string, rest: string) {
  const one = split(address);
  const other = split(rest);
  const path = other.path ? one.path.replace(/\/$/, '') + other.path : one.path;
  const query = [one.query, other.query].filter(Boolean).join('&');
  return `${path}${query && `?${query}`}${other.hash || one.hash}`;
}

function split(address: string) {
  const [, path = '', query = '', hash = ''] =
    address.match(/^([^?#]*)(?:\?([^#]*))?(#.*)?$/s) ?? [];
  return { path, query: query.replace(/&$/, ''), hash };
}
