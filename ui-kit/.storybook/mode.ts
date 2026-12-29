/** Makes the page light or dark. `device` leaves it to the device. */
export function showMode(mode: string) {
  if (mode === 'light' || mode === 'dark') {
    document.documentElement.dataset.mode = mode;
  } else {
    delete document.documentElement.dataset.mode;
  }
}
