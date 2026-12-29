// Shows forms on a website, where the script itself is: `<script src="…/e/form.js" data-vocator-form="…">`.
for (const script of document.querySelectorAll('script[data-vocator-form]')) {
  // With several forms, this runs several times.
  if (script.isVocatorForm) {
    continue;
  }
  script.isVocatorForm = true;
  show(script).catch((error) => console.error('Vocator could not show the form.', error));
}

/** Gets the form from Vocator and puts it in the place of the script. */
async function show(script) {
  const address = new URL(
    `forms/${encodeURIComponent(script.dataset.vocatorForm)}/script`,
    script.src,
  );
  // Answers that the website already knows, such as `course=pottery`.
  address.search = script.dataset.answers ?? '';
  const response = await fetch(address, {
    credentials: 'omit',
    // Only in the preview of a landing page, where nothing is saved.
    headers: 'preview' in script.dataset ? { 'Vocator-Form': 'preview' } : {},
    // The entry says which page the form was on, also when the website tells that to nobody else.
    referrerPolicy: 'no-referrer-when-downgrade',
  });
  const made = await response.json();
  if (!made.html) {
    throw new Error(made.error);
  }

  const host = document.createElement('div');
  host.className = 'vocator-room';
  // Also next to something else, where it would be as small as it can.
  host.style.width = '100%';
  script.after(host);
  const sheet = new CSSStyleSheet();
  sheet.replaceSync(made.css);
  // With a theme, nothing of the website can reach the form. With its own style, everything can.
  const root = made.look === 'website' ? document : host.attachShadow({ mode: 'open' });
  if (root !== document || !document.isVocatorStyled) {
    root.adoptedStyleSheets.push(sheet);
  }
  if (root === document) {
    document.isVocatorStyled = true;
  }
  const room = root === document ? host : document.createElement('div');
  if (room !== host) {
    room.className = 'vocator-room';
    root.append(room);
  }
  const main = document.createElement('div');
  main.className = 'vocator-form';
  Object.assign(main, { lang: made.language, dir: made.direction });
  room.append(main);

  /** Addresses are those of Vocator, and a website can refuse styles that are in the HTML. */
  function prepare(part) {
    for (const name of ['src', 'action']) {
      for (const element of part.querySelectorAll(`[${name}]`)) {
        element.setAttribute(name, new URL(element.getAttribute(name), script.src));
      }
    }
    return part;
  }
  const setShares = () => {
    for (const column of main.querySelectorAll('[data-share]')) {
      column.style.setProperty('--share', column.dataset.share);
    }
  };
  const read = (html) =>
    prepare(new DOMParser().parseFromString(html, 'text/html').querySelector('main'));
  main.replaceChildren(...read(made.html).childNodes);
  setShares();
  runForm(main, {
    canFetch: true,
    read,
    onNew: setShares,
    leave(page) {
      if (/^https?:/i.test(page)) {
        location.href = page;
      }
    },
    goUp: () => main.getBoundingClientRect().top < 0 && main.scrollIntoView(),
  });
}
