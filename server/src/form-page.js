// Runs on the page of a form. Without it, the form works too: the browser then sends it by itself.
'use strict'
{
  const main = document.querySelector('main')
  /** Not there in a frame that may not keep anything. Then the browser has to send the form itself. */
  const canFetch = self.origin !== 'null'
  let proof

  const constants = []
  const start = []
  for (let number = 2; constants.length < 64; number++) {
    let isPrime = true
    for (let part = 2; part * part <= number; part++) if (number % part === 0) isPrime = false
    if (!isPrime) continue
    const fraction = (power) => ((number ** power % 1) * 2 ** 32) | 0
    if (start.length < 8) start.push(fraction(1 / 2))
    constants.push(fraction(1 / 3))
  }

  /** The first 32 bits of the SHA-256 of a short text. The one of the browser only works with https. */
  function hash(text) {
    const blocks = ((text.length + 8) >> 6) + 1
    const words = new Int32Array(blocks * 16)
    for (let at = 0; at < text.length; at++) {
      words[at >> 2] |= text.charCodeAt(at) << (24 - (at % 4) * 8)
    }
    words[text.length >> 2] |= 0x80 << (24 - (text.length % 4) * 8)
    words[blocks * 16 - 1] = text.length * 8
    let state = start.slice()
    const turn = (word, by) => (word >>> by) | (word << (32 - by))
    const all = new Int32Array(64)
    for (let block = 0; block < blocks; block++) {
      let [a, b, c, d, e, f, g, h] = state
      for (let at = 0; at < 64; at++) {
        if (at < 16) all[at] = words[block * 16 + at]
        else {
          const [x, y] = [all[at - 15], all[at - 2]]
          all[at] =
            all[at - 16] +
            (turn(x, 7) ^ turn(x, 18) ^ (x >>> 3)) +
            all[at - 7] +
            (turn(y, 17) ^ turn(y, 19) ^ (y >>> 10))
        }
        const one =
          (h + (turn(e, 6) ^ turn(e, 11) ^ turn(e, 25)) + ((e & f) ^ (~e & g)) + constants[at] + all[at]) | 0
        const two = ((turn(a, 2) ^ turn(a, 13) ^ turn(a, 22)) + ((a & b) ^ (a & c) ^ (b & c))) | 0
        ;[h, g, f, e, d, c, b, a] = [g, f, e, (d + one) | 0, c, b, a, (one + two) | 0]
      }
      state = [a, b, c, d, e, f, g, h].map((word, at) => (word + state[at]) | 0)
    }
    return state[0] >>> 0
  }

  /** Does a small sum that costs a spammer time. It pauses, so typing never waits for it. */
  async function solve(puzzle) {
    for (let number = 0; ; number++) {
      if (hash(`${puzzle}.${number}`) >>> 16 === 0) return String(number)
      if (number % 2000 === 1999) await new Promise((resolve) => setTimeout(resolve))
    }
  }

  const prove = () => {
    const form = main.querySelector('form')
    if (form) proof ??= solve(form.dataset.puzzle)
    return proof
  }

  function showValue({ target }) {
    const output = target.type === 'range' && document.getElementById(`${target.id}-value`)
    if (output) output.textContent = target.value
  }

  /** Without this script the number would not change, so it is not there then. */
  const showNumbers = () => {
    for (const output of main.querySelectorAll('output')) output.hidden = false
  }
  showNumbers()

  for (const kind of ['focusin', 'pointerdown', 'input']) main.addEventListener(kind, prove)
  main.addEventListener('input', showValue)

  let busy = false
  main.addEventListener('submit', async (event) => {
    event.preventDefault()
    if (busy) return
    busy = true
    const form = event.target
    const button = form.querySelector('.send')
    button.setAttribute('aria-disabled', 'true')
    form.elements._proof.value = await prove()
    if (!canFetch) return form.submit()
    try {
      const response = await fetch(form.action, {
        method: 'POST',
        body: new URLSearchParams(new FormData(form)),
        headers: { 'Vocator-Form': 'script' },
      })
      const { html, page } = await response.json()
      if (page) {
        // The website itself goes there, and not only the frame with the form.
        try {
          top.location.href = page
        } catch {
          location.href = page
        }
        return
      }
      const next = new DOMParser().parseFromString(html, 'text/html').querySelector('main')
      main.replaceChildren(...next.childNodes)
      proof = undefined
      showNumbers()
      main.querySelector('[autofocus]')?.focus()
      scrollTo({ top: 0 })
    } catch {
      const failed = form.querySelector('[data-failed]')
      failed.textContent = form.dataset.failed
      failed.hidden = false
      failed.focus()
      button.removeAttribute('aria-disabled')
    }
    busy = false
  })
}
