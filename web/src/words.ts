const en = {
  noPage: 'This page does not exist',
  screenFailed: (plugin: string) => `${plugin} could not be shown.`,
  screenFailedText: 'Reload the page, or ask the maker of this plugin for help.',

  plugins: 'Plugins',
  pluginsIntro: 'Plugins add screens and features to Vocator.',
  didNotStart: (plugin: string) => `${plugin} did not start.`,
  noPlugins: 'No plugins yet',
  noPluginsText: 'A plugin is ready to use as soon as you add it and restart Vocator.',
  stateBroken: 'Did not start',
  stateWorks: 'Works',
  addPlugin: 'Add a plugin',
  addPluginText: 'Run this on your server, with the name of the plugin.',
}

const nl: typeof en = {
  noPage: 'Deze pagina bestaat niet',
  screenFailed: (plugin) => `${plugin} kon niet worden getoond.`,
  screenFailedText: 'Herlaad de pagina, of vraag de maker van deze plugin om hulp.',

  plugins: 'Plugins',
  pluginsIntro: 'Plugins voegen schermen en functies toe aan Vocator.',
  didNotStart: (plugin) => `${plugin} is niet gestart.`,
  noPlugins: 'Nog geen plugins',
  noPluginsText: 'Je kunt een plugin gebruiken zodra je die toevoegt en Vocator herstart.',
  stateBroken: 'Niet gestart',
  stateWorks: 'Werkt',
  addPlugin: 'Een plugin toevoegen',
  addPluginText: 'Voer dit uit op je server, met de naam van de plugin.',
}

/** The words of Vocator's own screens. */
export const words = { en, nl }
