/** Shows on a landing page that the script of the plugin runs. */
for (const line of document.querySelectorAll<HTMLElement>(
  '[data-block="test-plugin/live"] .test-plugin-live',
)) {
  line.textContent = line.dataset.works ?? '';
}

type Vo = ((...call: unknown[]) => void) & { q?: unknown[]; visitor?(): string | undefined };
const page = window as unknown as { vo?: Vo };

/** Says that Vocator may follow this visitor, and shows the number of the browser then. */
for (const button of document.querySelectorAll<HTMLElement>('.test-plugin-follow')) {
  const isDutch = document.documentElement.lang.startsWith('nl');
  button.textContent = isDutch ? 'Volg mij' : 'Follow me';
  button.hidden = false;
  button.addEventListener('click', () => {
    // The script of Vocator can still be on its way. It then does what is waiting in `q`.
    const vo: Vo = page.vo ?? ((...call) => (vo.q ??= []).push(call));
    page.vo = vo;
    vo('mode', 'follow');
    button.textContent = vo.visitor?.() ?? (isDutch ? 'Volgen staat uit' : 'Tracking is off');
  });
}
