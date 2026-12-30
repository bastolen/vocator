/**
 * Makes a form work that is in the page: on its own page, and on a website with the script. Without it,
 * the form on its own page works too: the browser then sends it by itself.
 * `canFetch` is false in a frame that may not keep anything. Then the browser has to send the form.
 * `read` makes the parts of a new page, `onNew` runs when they are there, `leave` goes to another page,
 * and `goUp` shows the start of the form.
 */
function runForm(main, { canFetch, read, onNew, leave, goUp }) {
  const find = (id) => main.querySelector(`#${CSS.escape(id)}`);
  let proof;
  let busy = false;
  let started = false;

  const constants = [];
  const start = [];
  for (let number = 2; constants.length < 64; number++) {
    let isPrime = true;
    for (let part = 2; part * part <= number; part++) {
      if (number % part === 0) {
        isPrime = false;
      }
    }
    if (!isPrime) {
      continue;
    }
    const fraction = (power) => ((number ** power % 1) * 2 ** 32) | 0;
    if (start.length < 8) {
      start.push(fraction(1 / 2));
    }
    constants.push(fraction(1 / 3));
  }

  /** The first 32 bits of the SHA-256 of a short text. The one of the browser only works with https. */
  function hash(text) {
    const blocks = ((text.length + 8) >> 6) + 1;
    const words = new Int32Array(blocks * 16);
    for (let at = 0; at < text.length; at++) {
      words[at >> 2] |= text.charCodeAt(at) << (24 - (at % 4) * 8);
    }
    words[text.length >> 2] |= 0x80 << (24 - (text.length % 4) * 8);
    words[blocks * 16 - 1] = text.length * 8;
    let state = start.slice();
    const turn = (word, by) => (word >>> by) | (word << (32 - by));
    const all = new Int32Array(64);
    for (let block = 0; block < blocks; block++) {
      let [a, b, c, d, e, f, g, h] = state;
      for (let at = 0; at < 64; at++) {
        if (at < 16) {
          all[at] = words[block * 16 + at];
        } else {
          const [x, y] = [all[at - 15], all[at - 2]];
          all[at] =
            all[at - 16] +
            (turn(x, 7) ^ turn(x, 18) ^ (x >>> 3)) +
            all[at - 7] +
            (turn(y, 17) ^ turn(y, 19) ^ (y >>> 10));
        }
        const one =
          (h +
            (turn(e, 6) ^ turn(e, 11) ^ turn(e, 25)) +
            ((e & f) ^ (~e & g)) +
            constants[at] +
            all[at]) |
          0;
        const two = ((turn(a, 2) ^ turn(a, 13) ^ turn(a, 22)) + ((a & b) ^ (a & c) ^ (b & c))) | 0;
        [h, g, f, e, d, c, b, a] = [g, f, e, (d + one) | 0, c, b, a, (one + two) | 0];
      }
      state = [a, b, c, d, e, f, g, h].map((word, at) => (word + state[at]) | 0);
    }
    return state[0] >>> 0;
  }

  /** Does a small sum that costs a spammer time. It pauses, so typing never waits for it. */
  async function solve(puzzle) {
    for (let number = 0; ; number++) {
      if (hash(`${puzzle}.${number}`) >>> 16 === 0) {
        return String(number);
      }
      if (number % 2000 === 1999) {
        await new Promise((resolve) => setTimeout(resolve));
      }
    }
  }

  const prove = () => {
    const form = main.querySelector('form');
    if (form) {
      proof ??= solve(form.dataset.puzzle);
    }
    return proof;
  };

  /** Which step someone is at. The steps that are not there because of a condition count too. */
  let at = 0;
  const stepsIn = (form) => [...form.querySelectorAll('.vf-step')];
  /** A step that is there, with something in it to see. */
  const isThere = (step) =>
    [...step.querySelectorAll('.vf-block')].some((block) => !block.closest(':disabled'));

  /** Shows what fits the answers, and only the step where someone is. */
  function update() {
    const form = main.querySelector('form');
    if (!form) {
      return;
    }
    // From top to bottom, because an answer that is not there does not count for what comes after it.
    for (const part of form.querySelectorAll('[data-if]')) {
      const sent = Object.create(null);
      for (const [name, value] of new FormData(form)) {
        (sent[name] ??= []).push(value);
      }
      part.disabled = part.hidden = !isMatch(JSON.parse(part.dataset.if), sent);
    }
    const progress = form.querySelector('.vf-progress');
    // Without fetch, nobody can check one step. Then all of them are below each other.
    if (!progress || !canFetch) {
      return;
    }
    const all = stepsIn(form);
    const there = all.filter(isThere);
    if (!there.includes(all[at])) {
      at = Math.max(0, all.indexOf(there.findLast((step) => all.indexOf(step) < at) ?? there[0]));
    }
    const place = there.indexOf(all[at]) + 1;
    all.forEach((step, index) => (step.hidden = index !== at));
    progress.hidden = there.length < 2;
    const numbers = { step: place, steps: there.length };
    progress.querySelector('p').textContent = progress.dataset.text.replace(
      /\{(steps?)\}/g,
      (_, word) => numbers[word],
    );
    Object.assign(progress.querySelector('progress'), { max: there.length, value: place });
    form.querySelector('.vf-back').hidden = place < 2;
    const button = form.querySelector('.vf-send');
    button.dataset.send ??= button.textContent;
    button.textContent = place < there.length ? button.dataset.next : button.dataset.send;
  }

  /** The step after or before this one that is there. */
  function beside(form, by) {
    const all = stepsIn(form);
    for (let index = at + by; all[index]; index += by) {
      if (isThere(all[index])) {
        return index;
      }
    }
  }

  function go(form, to) {
    at = to;
    update();
    form.querySelector('.vf-progress').focus();
    goUp();
  }

  /** For a new form, or one that came back with what is not right. */
  function begin() {
    const form = main.querySelector('form');
    if (!form) {
      return;
    }
    for (const field of form.querySelectorAll('[data-required]')) {
      field.required = true;
    }
    for (const star of form.querySelectorAll('.vf-star')) {
      star.hidden = false;
    }
    const wrong = stepsIn(form).findIndex((step) => step.querySelector('.vf-error'));
    if (wrong >= 0) {
      at = wrong;
    }
    update();
  }

  function showValue({ target }) {
    const output = target.type === 'range' && find(`${target.id}-value`);
    if (output) {
      output.textContent = target.value;
    }
  }

  /** Without this script the number would not change, so it is not there then. */
  const showNumbers = () => {
    for (const output of main.querySelectorAll('output')) {
      output.hidden = false;
    }
  };
  showNumbers();
  begin();

  main.addEventListener('input', update);
  main.addEventListener('click', (event) => {
    const { target } = event;
    const form = target.closest('form');
    if (target.closest('.vf-back') && !busy) {
      return go(form, beside(form, -1) ?? 0);
    }
    // From the list with what is not right, to a question that can be in another step.
    const link = target.closest('.vf-wrong a');
    const field = link && find(link.hash.slice(1));
    if (!field) {
      return;
    }
    event.preventDefault();
    const step = field.closest('.vf-step');
    if (step) {
      at = stepsIn(form).indexOf(step);
    }
    update();
    field.focus();
  });

  /** Says once that someone began, without anything that they filled in. */
  function sayStarted() {
    const form = main.querySelector('form');
    // The preview has no token, because nobody counts there.
    if (started || !form?.elements._token?.value) {
      return;
    }
    started = true;
    const body = new URLSearchParams({ _token: form.elements._token.value });
    fetch(`${form.action}/started`, { method: 'POST', body, keepalive: true }).catch(() => {});
  }

  for (const kind of ['focusin', 'pointerdown', 'input']) {
    main.addEventListener(kind, prove);
  }
  main.addEventListener('input', showValue);
  main.addEventListener('input', sayStarted);

  /** What someone sees while the form is on its way. The styles are in form-layout.css. */
  function showSending(form, isSending) {
    main.toggleAttribute('data-sending', isSending);
    const text = main.querySelector('.vf-sending p');
    if (text) {
      text.textContent = isSending ? (text.dataset.text ?? '') : '';
    }
    if (!isSending) {
      form.querySelector('.vf-send').removeAttribute('aria-disabled');
    }
  }

  const stateOf = (field) =>
    ['checkbox', 'radio'].includes(field.type) ? field.checked : field.value;

  /** Puts back what someone changed while the form was on its way, in the form that came back. */
  function putBack(before) {
    for (const [field, old] of before) {
      const now = field.id && stateOf(field) !== old && find(field.id);
      if (now) {
        now[typeof old === 'boolean' ? 'checked' : 'value'] = stateOf(field);
        showValue({ target: now });
      }
    }
  }

  // Someone who comes back from the page after it finds the form as it was when they left.
  window.addEventListener('pageshow', ({ persisted }) => {
    const form = main.querySelector('form');
    if (persisted && form) {
      busy = false;
      showSending(form, false);
    }
  });

  main.addEventListener('submit', async (event) => {
    event.preventDefault();
    if (busy) {
      return;
    }
    busy = true;
    const form = event.target;
    const button = form.querySelector('.vf-send');
    button.setAttribute('aria-disabled', 'true');
    // Someone can still change an answer while it is on its way, so this is what they see now.
    const next = canFetch && form.querySelector('.vf-progress') ? beside(form, 1) : undefined;
    // This goes along. Someone can still go back to a field, but nothing of that is sent.
    const body = new URLSearchParams(new FormData(form));
    const before = [...form.elements].map((field) => [field, stateOf(field)]);
    if (next === undefined) {
      showSending(form, true);
      // The keyboard of a phone closes, so it covers nothing, and typing on does not go into the form.
      const { activeElement } = main.getRootNode();
      if (activeElement?.matches('.vf-field') && form.contains(activeElement)) {
        activeElement.blur();
      }
      form.elements._proof.value = await prove();
      body.set('_proof', form.elements._proof.value);
    }
    if (!canFetch) {
      return form.submit();
    }
    try {
      // Only when the script for websites is there, and may know who this is.
      const visitor = window.vo?.visitor?.();
      if (visitor && next === undefined) {
        body.set('_visitor', visitor);
      }
      if (next !== undefined) {
        body.set('_step', at);
      }
      const response = await fetch(form.action, {
        ...{ method: 'POST', body },
        headers: { 'Vocator-Form': next === undefined ? 'script' : 'step' },
      });
      const { html, page, isRight } = await response.json();
      if (isRight) {
        for (const old of form.querySelectorAll('.vf-error, .vf-wrong:not([data-failed])')) {
          old.remove();
        }
        for (const field of form.querySelectorAll('[aria-invalid]')) {
          field.removeAttribute('aria-invalid');
        }
        form.querySelector('[data-failed]').hidden = true;
        showSending(form, false);
        busy = false;
        return go(form, next);
      }
      if (page) {
        return leave(page);
      }
      main.replaceChildren(...read(html).childNodes);
      onNew?.();
      proof = undefined;
      main.removeAttribute('data-sending');
      putBack(before);
      showNumbers();
      begin();
      main.querySelector('[autofocus]')?.focus();
      goUp();
    } catch {
      showSending(form, false);
      const failed = form.querySelector('[data-failed]');
      failed.textContent = form.dataset.failed;
      failed.hidden = false;
      failed.focus();
    }
    busy = false;
  });
}
