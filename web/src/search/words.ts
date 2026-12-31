const en = {
  goTo: 'Go to',
  doSomething: 'Do something',
  /** With the page of the settings that something is on. */
  inSettings: (page: string) => `Settings, ${page}`,
  named: (title: string, name: string) => `${title} “${name}”`,
  startsEmpty: 'Starts empty',
  withName: 'With this name',
  withEmail: 'With this email address',
  notSearched: (groups: string) => `These could not be searched: ${groups}. Try again in a moment.`,
  onlyScreens: 'The search does not work now, so only screens and settings are here.',
};

const nl: typeof en = {
  goTo: 'Ga naar',
  doSomething: 'Iets doen',
  inSettings: (page) => `Instellingen, ${page}`,
  named: (title, name) => `${title} “${name}”`,
  startsEmpty: 'Begint leeg',
  withName: 'Met deze naam',
  withEmail: 'Met dit e-mailadres',
  notSearched: (groups) => `Hierin zoeken lukte niet: ${groups}. Probeer het zo nog eens.`,
  onlyScreens: 'Zoeken werkt nu niet, dus hier staan alleen schermen en instellingen.',
};

export const findWords = { en, nl };
