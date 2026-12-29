/**
 * Browsers load this on a landing page with a block that has `"script": true`. There is one script
 * for the whole plugin, so it looks for the blocks itself. It cannot use React or the screens of
 * Vocator.
 */
for (const time of document.querySelectorAll<HTMLTimeElement>(
  '[data-block="hello/countdown"] time',
)) {
  const { lang } = document.documentElement;
  const [year = 0, month = 1, day = 1] = time.dateTime.split('-').map(Number);
  const now = new Date();
  const today = Date.UTC(now.getFullYear(), now.getMonth(), now.getDate());
  const days = Math.round((Date.UTC(year, month - 1, day) - today) / 86_400_000);
  // Such as "in 12 days", in the language of the page.
  if (days >= 0) {
    time.textContent = new Intl.RelativeTimeFormat(lang, { numeric: 'auto' }).format(days, 'day');
  }
}
