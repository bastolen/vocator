/* global settings -- The server puts it before this, see `writeScript`. */
// The function `vo` for websites.
const own = document.currentScript;
const before = window.vo;
// The script can be on a page twice, for example in the page itself and in a tag manager.
if (!before?.isVocator) {
  start(before?.q ?? []);
}

/** Does what the page already asked for, and then sends the view of the page itself. */
function start(asked) {
  let { mode } = settings;
  /** What someone opened while nothing may be counted. It goes out as soon as that is allowed. */
  const waiting = [];
  /** The server already counted this view, because it made the page. */
  let isCounted = own ? 'counted' in own.dataset : false;
  let lastPath = location.pathname;

  const actions = {
    /** `follow` only counts for now. */
    mode(wanted) {
      if (!['off', 'count', 'follow'].includes(wanted)) {
        warn(`There is no mode "${wanted}". Use "count" or "off".`);
        return;
      }
      mode = wanted;
      if (mode !== 'off') {
        waiting.splice(0).forEach(send);
      }
    },
    view({ address, title } = {}) {
      add({ address: pathOf(address), title });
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
  window.vo = vo;
  if (!settings.on) {
    return;
  }

  for (const call of asked) {
    vo(...call);
  }
  whenShown(() => {
    if (!isCounted) {
      add({ address: lastPath, automatic: true });
    }
    isCounted = false;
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

  function moved() {
    const { pathname } = location;
    if (pathname === lastPath) {
      return;
    }
    lastPath = pathname;
    // The website often changes the title just after the address.
    setTimeout(() => add({ address: pathname, automatic: true }), 100);
  }

  function add(view) {
    whenShown(() => {
      const full = { title: document.title, ...withoutEmpty(view) };
      if (mode === 'off') {
        waiting.push(full);
      } else {
        send(full);
      }
    });
  }
}

/** Without a question mark and what follows, because that can be about a person. */
function pathOf(address) {
  return address === undefined
    ? location.pathname
    : new URL(String(address), location.href).pathname;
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

/** Also works when someone already leaves the page. When it fails, the website goes on without it. */
async function send(view) {
  try {
    const response = await fetch(settings.address, {
      method: 'POST',
      body: JSON.stringify({ type: 'view', ...view, title: String(view.title) }),
      keepalive: true,
      // Vocator does not count colleagues who are signed in.
      credentials: 'include',
    });
    if (!response.ok) {
      const { error } = await response.json();
      warn(error);
    }
  } catch {
    // Vocator is down, or a browser extension stopped it.
  }
}

/** For whoever makes the website, so it is in English. */
function warn(problem) {
  console.warn('Vocator:', problem);
}
