/**
 * Which websites may show the forms. The screen uses this too, so nothing in here needs the server.
 */

/** How many websites can be in the list. */
export const mostWebsites = 50;

/**
 * The website in what someone typed or pasted, such as `https://www.example.com/contact`. Only the name
 * counts, and a port when there is one. Nothing when it is not a website.
 */
export function readWebsite(typed: string): string | undefined {
  const text = typed.trim();
  if (!text || /\s/.test(text)) {
    return;
  }
  const address = /^https?:\/\//i.test(text) ? text : `https://${text}`;
  if (!URL.canParse(address)) {
    return;
  }
  const { hostname, port, username } = new URL(address);
  // A name without a dot is almost always a mistake, but someone can try a form on their own computer.
  const isName = /^[a-z0-9-]+(\.[a-z0-9-]+)+$/.test(hostname) || hostname === 'localhost';
  if (!isName || username) {
    return;
  }
  // Almost every website has both, and the name without it allows both.
  const name = hostname.replace(/^www\.(?=.+\.)/, '');
  return port ? `${name}:${port}` : name;
}

/** `example.com` also allows `www.example.com`. Without a list, every website may show the form. */
export function isAllowed(websites: readonly string[], origin?: string) {
  if (!websites.length) {
    return true;
  }
  if (!origin || !URL.canParse(origin)) {
    return false;
  }
  const { host } = new URL(origin);
  return websites.some((website) => host === website || host.endsWith(`.${website}`));
}

/** The same for a browser, which decides who can put the form in a frame. Vocator itself always can. */
export function frameAncestors(websites: readonly string[]) {
  if (!websites.length) {
    return '*';
  }
  const places = websites.flatMap((website) => {
    // An address of numbers and `localhost` have nothing below them.
    const names = /^(localhost|[\d.]+)(:|$)/.test(website) ? [website] : [website, `*.${website}`];
    return names.flatMap((name) => [`https://${name}`, `http://${name}`]);
  });
  return ["'self'", ...places].join(' ');
}
