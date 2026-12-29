/* global settings -- The server puts it before this, see `writeScript`. */
// The function `vo` for websites.
const own = document.currentScript;
const before = window.vo;
const modes = ['off', 'count', 'follow'];
const year = 365 * 24 * 60 * 60;
/** What someone downloads, by the end of its address. */
const files =
  /\.(7z|avi|csv|dmg|docx?|epub|exe|gz|ics|key|m4a|mov|mp3|mp4|msi|numbers|od[pst]|pages|pdf|pkg|pptx?|rar|rtf|txt|wav|xlsx?|zip)$/i;
/** The domain with everything below it, such as `example.com` on `shop.example.com`. */
let domain;
// The script can be on a page twice, for example in the page itself and in a tag manager.
if (!before?.isVocator) {
  start(before?.q ?? []);
}

/** Does what the page already asked for, and then sends the view of the page itself. */
function start(asked) {
  /** What the website said, for a browser that keeps no cookies. */
  let said;
  /** What someone opened while nothing may be counted. It goes out as soon as that is allowed. */
  const waiting = [];
  /** Who signed in, with the signature of the website. */
  let person;
  /** The last view that says nothing about who it was. It joins the visit when someone agrees. */
  let anonymous;
  /** The server already counted this view, because it made the page. */
  let isCounted = own ? 'counted' in own.dataset : false;
  let lastPath = location.pathname;
  /** Where someone came from, for the view of the page itself and the first one of the website. */
  const origin = originOf();
  let hasSentOwn = false;
  /** Whether this page said already that someone came to the bottom, and what they searched for. */
  let wasAtBottom = false;
  let lastSearch;
  /** Done as soon as the last view arrived. */
  let lastView = Promise.resolve();
  /** From the link in an email or on another website. Vocator only gets it when it may know who this is. */
  let code = takeCode();

  /** The website can have said something in another tab too, so this looks each time. */
  const answer = () => {
    const saved = readCookie(settings.cookies.choice);
    return modes.includes(saved) ? saved : said;
  };
  const modeNow = () => {
    // A browser that says no is not followed, unless the person said yes to the website itself.
    const first = settings.mode === 'follow' && refuses() ? 'count' : settings.mode;
    return answer() ?? first;
  };

  const actions = {
    mode(wanted) {
      if (!modes.includes(wanted)) {
        warn(`There is no mode "${wanted}". Use "follow", "count" or "off".`);
        return;
      }
      said = wanted;
      writeCookie(settings.cookies.choice, wanted);
      if (wanted === 'follow') {
        const again = anonymous;
        anonymous = undefined;
        if (again) {
          deliver(again);
        }
        tellPerson();
      } else {
        stopFollowing();
      }
      if (wanted !== 'off') {
        waiting.splice(0).forEach(deliver);
      }
    },
    identify(text, signature) {
      if (typeof text !== 'string' || typeof signature !== 'string') {
        warn('"identify" needs the text that your server signed, and the signature.');
        return;
      }
      person = { person: text, signature };
      // The rest of this code can still say that someone agrees.
      Promise.resolve().then(tellPerson);
    },
    view({ address, title } = {}) {
      add({ address: pathOf(address), title });
    },
    event(name, values = {}) {
      const known = Object.entries(values).filter(
        ([, value]) => value !== undefined && value !== null,
      );
      const details = Object.fromEntries(known.map(([key, value]) => [key, String(value)]));
      // After the rest of this code, because that can still say that someone agrees.
      Promise.resolve().then(() => happened('event', { name: String(name ?? ''), details }));
    },
  };

  function vo(name, ...details) {
    if (!settings.on) {
      return;
    }
    if (!Object.hasOwn(actions, name)) {
      warn(`There is no "${name}".`);
      return;
    }
    // A mistake in here may never stop the script of the website that calls it.
    try {
      actions[name](...details);
    } catch (error) {
      warn(error);
    }
  }
  vo.isVocator = true;
  /** For the forms of Vocator. Nothing when it may not know who this is. */
  vo.visitor = () => (settings.on && modeNow() === 'follow' ? findVisitor() : undefined);
  window.vo = vo;
  if (!settings.on) {
    return;
  }

  for (const call of asked) {
    vo(...call);
  }
  if (modeNow() !== 'follow') {
    // From when Vocator still followed everyone.
    removeCookie(settings.cookies.visitor);
  }
  if (code && isVocator(location.origin) && answer() === undefined && modeNow() !== 'follow') {
    askWebsite();
  }
  whenShown(() => {
    add({ address: lastPath, automatic: true, ...(isCounted && { counted: true }) });
    isCounted = false;
    searched();
  });

  // Many websites show another page without loading one.
  for (const name of ['pushState', 'replaceState']) {
    const original = history[name];
    history[name] = function change(...details) {
      const result = original.apply(this, details);
      moved();
      return result;
    };
  }
  addEventListener('popstate', moved);
  addEventListener('scroll', scrolled, { passive: true });
  // Also with the middle button, which opens a new tab.
  addEventListener('click', clicked, true);
  addEventListener('auxclick', clicked, true);

  function moved() {
    const { pathname } = location;
    if (pathname === lastPath) {
      searched();
      return;
    }
    lastPath = pathname;
    wasAtBottom = false;
    // The website often changes the title just after the address.
    setTimeout(() => {
      add({ address: pathname, automatic: true });
      searched();
    }, 100);
  }

  /** Only for someone who is followed. Before that, nothing is kept. Tells whether it went out. */
  function happened(kind, more) {
    const visitor = modeNow() === 'follow' ? findVisitor() : undefined;
    if (!visitor) {
      return false;
    }
    const who = {
      visitor,
      agreed: answer() === 'follow',
      touch: navigator.maxTouchPoints > 1,
      domain,
    };
    send({ type: 'event', kind, address: location.pathname, ...more, ...who });
    return true;
  }

  /** Once for each page, and only when it may be known who this is. */
  function tellPerson() {
    const visitor = person && modeNow() === 'follow' ? findVisitor() : undefined;
    if (visitor) {
      send({ type: 'identify', ...person, visitor, agreed: answer() === 'follow' });
      person = undefined;
    }
  }

  /** The last part of a page is often only the footer. */
  function scrolled() {
    const isLow =
      scrollY > 0 && scrollY + innerHeight >= document.documentElement.scrollHeight * 0.9;
    if (settings.notices.bottom && isLow && !wasAtBottom) {
      wasAtBottom = happened('bottom');
    }
  }

  /** A landing page on another domain takes over what someone said on the website that they came from. */
  async function askWebsite() {
    const found = await send({ type: 'arrive', code });
    if (found?.agreed && answer() === undefined) {
      vo('mode', 'follow');
    }
  }

  /** Each domain has its own cookies, so the link says once that it is the same visitor. */
  function takeAlong(link) {
    const visitor = findVisitor();
    if (!visitor) {
      return;
    }
    const { href } = link;
    const random = String.fromCharCode(...crypto.getRandomValues(new Uint8Array(24)));
    const once = btoa(random).replaceAll('+', '-').replaceAll('/', '_');
    link.search += `${link.search ? '&' : '?'}${settings.code}=${once}`;
    send({ type: 'leave', visitor, code: once });
    // The browser reads the address just after this, and then the page is as it was.
    setTimeout(() => {
      link.href = href;
    });
  }

  /** Notices a download or a link to another website, and takes the visitor along to one of ours. */
  function clicked(event) {
    const link = event.composedPath().find(({ tagName }) => tagName === 'A' || tagName === 'AREA');
    // The right button only opens a menu.
    if (event.button === 2 || !/^https?:$/.test(link?.protocol) || modeNow() !== 'follow') {
      return;
    }
    const { links, downloads } = settings.notices;
    const name = link.host + link.pathname;
    if (!isOwnSite(link.hostname) && (isListed(link.hostname) || isVocator(link.origin))) {
      takeAlong(link);
    }
    if (downloads && (link.hasAttribute('download') || files.test(link.pathname))) {
      happened('download', { name });
    } else if (links && !isOwnSite(link.hostname)) {
      happened('link', { name });
    }
  }

  function searched() {
    const words = searchOf();
    if (words !== lastSearch) {
      lastSearch = words;
      if (words && settings.notices.searches) {
        // After its page, so they are in the right order.
        lastView.then(() =>
          happened('search', settings.notices.searchWords ? { name: words } : {}),
        );
      }
    }
  }

  function add(view) {
    whenShown(() => {
      const isFirst = view.automatic ? view.address === origin.path : !hasSentOwn;
      hasSentOwn ||= !view.automatic;
      const full = { title: document.title, ...withoutEmpty(view), ...(isFirst && { origin }) };
      if (modeNow() === 'off') {
        waiting.push(full);
      } else {
        deliver(full);
      }
    });
  }

  /** Only says which browser it is when that is allowed. */
  function deliver({ origin: from, ...view }) {
    const visitor = modeNow() === 'follow' ? findVisitor() : undefined;
    anonymous = visitor ? undefined : { ...view, origin: from, counted: true };
    if (visitor) {
      const agreed = answer() === 'follow';
      const more = {
        code,
        source: from?.source,
        utm: from?.utm,
        touch: navigator.maxTouchPoints > 1,
      };
      const who = { visitor, agreed, domain };
      const message = { ...view, title: String(view.title), ...withoutEmpty(more), ...who };
      lastView = send({ type: 'view', ...message });
      code = undefined;
    } else if (!view.counted) {
      send({ type: 'view', ...view, title: String(view.title) });
    }
  }
}

/** The number of this browser, or a new one. Nothing when the browser does not keep it. */
function findVisitor() {
  const { visitor } = settings.cookies;
  const found = readCookie(visitor);
  const bytes = crypto.getRandomValues(new Uint8Array(16));
  const code = /^[\da-f]{32}$/.test(found)
    ? found
    : [...bytes].map((byte) => byte.toString(16).padStart(2, '0')).join('');
  // Again each time, so it stays for a year after the last page.
  writeCookie(visitor, code);
  return readCookie(visitor) === code ? code : undefined;
}

function stopFollowing() {
  const visitor = readCookie(settings.cookies.visitor);
  if (visitor) {
    removeCookie(settings.cookies.visitor);
    send({ type: 'withdraw', visitor });
  }
}

function refuses() {
  return navigator.globalPrivacyControl === true || navigator.doNotTrack === '1';
}

/** A browser refuses a cookie for a whole ending such as `.co.uk`, so the first that it keeps is right. */
function findDomain() {
  const names = location.hostname.split('.');
  const isNumber = /^[\d.]+$|:/.test(location.hostname);
  for (let count = 2; count <= names.length && !isNumber; count += 1) {
    const name = names.slice(-count).join('.');
    document.cookie = `vocator_test=1; path=/; samesite=lax; domain=${name}`;
    const isKept = readCookie('vocator_test') === '1';
    document.cookie = `vocator_test=; path=/; max-age=0; domain=${name}`;
    if (isKept) {
      return name;
    }
  }
  return '';
}

function readCookie(name) {
  const found = document.cookie.split('; ').find((cookie) => cookie.startsWith(`${name}=`));
  return found?.slice(name.length + 1);
}
function writeCookie(name, value, seconds = year) {
  domain ??= findDomain();
  const place = domain && `; domain=${domain}`;
  const secure = location.protocol === 'https:' ? '; secure' : '';
  document.cookie = `${name}=${value}; path=/; max-age=${seconds}; samesite=lax${place}${secure}`;
}
function removeCookie(name) {
  if (readCookie(name) !== undefined) {
    writeCookie(name, '', 0);
  }
}

/** Without a question mark and what follows, because that can be about a person. */
function pathOf(address) {
  return address === undefined
    ? location.pathname
    : new URL(String(address), location.href).pathname;
}

/** Whether it is this website, or another part of the same domain. */
function isOwnSite(host) {
  domain ??= findDomain();
  const isBelow = domain && (host === domain || host.endsWith(`.${domain}`));
  return host === location.hostname || Boolean(isBelow);
}

/** Whether it is another website of the settings. */
function isListed(host) {
  return settings.websites.some((name) => host === name || host.endsWith(`.${name}`));
}

/** Landing pages have the same address as this script, or one of their own. */
function isVocator(origin) {
  return [settings.address, settings.pages].some((address) => origin === new URL(address).origin);
}

/** What someone searched for on the website, when its address has that in one of the usual names. */
function searchOf() {
  const query = new URLSearchParams(location.search);
  const words = ['q', 's', 'search', 'query', 'keyword'].map((name) => query.get(name)?.trim());
  return words.find(Boolean)?.slice(0, 500);
}

/** Takes it out of the address, so nobody shares it and other scripts do not see it. */
function takeCode() {
  const found = new URLSearchParams(location.search).get(settings.code);
  if (!/^[\w-]{32}$/.test(found)) {
    return undefined;
  }
  // The rest of the address stays exactly as the website wrote it.
  const rest = location.search
    .slice(1)
    .split('&')
    .filter((part) => part !== `${settings.code}=${found}`)
    .join('&');
  const search = rest && `?${rest}`;
  history.replaceState(history.state, '', location.pathname + search + location.hash);
  return found;
}

/** The name of the other website, and the values for campaigns. Never the rest of an address. */
function originOf() {
  const utm = {};
  for (const [name, value] of new URLSearchParams(location.search)) {
    if (/^utm_(source|medium|campaign|term|content|id)$/.test(name) && value.trim()) {
      utm[name] = value.trim().slice(0, 200);
    }
  }
  const source = URL.canParse(document.referrer) ? new URL(document.referrer).host : undefined;
  return { path: location.pathname, source, utm: Object.keys(utm).length ? utm : undefined };
}

function withoutEmpty(view) {
  return Object.fromEntries(Object.entries(view).filter(([, value]) => value !== undefined));
}

/** Before that there can be no title yet, or a browser only loads the page ahead. */
function whenShown(work) {
  if (document.prerendering) {
    document.addEventListener('prerenderingchange', () => whenShown(work), { once: true });
  } else if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', work, { once: true });
  } else {
    work();
  }
}

/**
 * Also works when someone already leaves the page. When it fails, the website goes on without it. Gives the
 * answer, when there is one.
 */
async function send(message) {
  try {
    const response = await fetch(settings.address, {
      method: 'POST',
      body: JSON.stringify(message),
      keepalive: true,
      // Vocator does not count colleagues who are signed in.
      credentials: 'include',
    });
    const answer = response.status === 204 ? undefined : await response.json();
    if (response.ok) {
      return answer;
    }
    warn(answer.error);
  } catch {
    // Vocator is down, or a browser extension stopped it.
  }
  return undefined;
}

/** For whoever makes the website, so it is in English. */
function warn(problem) {
  console.warn('Vocator:', problem);
}
