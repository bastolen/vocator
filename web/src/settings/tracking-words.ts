const en = {
  title: 'Website tracking',
  intro: 'See which pages of your websites people open.',
  code: 'Put this on every page',
  codeIntro: 'Paste it just before the end of the head.',
  codeOff: 'Website tracking is off, so nothing counts yet.',
  copyCode: 'Copy code',
  sameDomain:
    'Safari can forget visitors after 7 days. That does not happen when Vocator has an address under the domain of your website, such as vocator.example.com.',
  seen: 'Seen on',
  seenNone: 'No website has sent a view yet.',
  working: 'Working',
  settings: 'Settings',
  on: 'Website tracking',
  onHint: 'While this is off, the script does nothing on your websites and landing pages.',
  websites: 'Websites',
  websitesHint:
    'Only these websites can send views. example.com also allows www.example.com and shop.example.com.',
  noWebsites: 'None',
  automatic: 'Count page views automatically',
  automaticHint: 'Switch it off for a website that sends every view itself.',
  notAutomatic: 'No automatic page views',
  mode: 'When a page opens',
  modes: { count: 'Count right away', off: 'Wait for the website', follow: 'Follow everyone' },
  modeHints: {
    count:
      'You see views per page. Vocator only follows someone after your website says that they agree.',
    off: 'Nothing counts until the website allows it, for example from your cookie notice.',
    follow: 'Vocator sets a cookie and stores the visits of everyone, without asking.',
  },
  followWarning: 'In the EU, you have to ask people first',
  followWarningText:
    'Following people without their permission breaks the cookie rules there. Only choose this when other rules apply to you.',
  ignored: 'IP addresses to leave out',
  ignoredHint:
    'Views from these do not count, such as those of your office. Colleagues who are signed in to Vocator never count on your landing pages.',
  noIgnored: 'None',
  ignoredRow: (number: string) => `IP address ${number}`,
  addIgnored: 'Add an IP address',
  perAddress: 'Most views per minute from one IP address',
  perAddressHint: 'More than this does not count. Everyone in one office often shares an address.',
  perVisitor: 'Most views per minute of one visitor',
  perVisitorHint: 'Only for people whom Vocator follows.',
  visitDays: 'Days that visits stay',
  visitorDays: 'Days that anonymous visitors stay',
  visitorDaysHint:
    'Counted from their last visit. Whoever sent a form stays. The command visit:clean-up deletes both, on a schedule that you set up.',
  badNumber: (least: string, most: string) => `Fill in a number from ${least} to ${most}.`,
  views: 'Views of your websites',
  viewsIntro: 'One person can count more than once. Each landing page shows its own views.',
  noViews: 'There are no views in this period.',
  pages: 'Most viewed pages',
  count: (views: number, shown: string) => (views === 1 ? '1 view' : `${shown} views`),
};

const nl: typeof en = {
  title: 'Websitetracking',
  intro: 'Zie welke pagina’s van je websites mensen openen.',
  code: 'Zet dit op elke pagina',
  codeIntro: 'Plak het vlak voor het einde van de head.',
  codeOff: 'Websitetracking staat uit, dus er telt nog niets.',
  copyCode: 'Code kopiëren',
  sameDomain:
    'Safari kan bezoekers na 7 dagen vergeten. Dat gebeurt niet als Vocator een adres onder het domein van je website heeft, zoals vocator.example.com.',
  seen: 'Gezien op',
  seenNone: 'Nog geen website heeft een weergave gestuurd.',
  working: 'Werkt',
  settings: 'Instellingen',
  on: 'Websitetracking',
  onHint: 'Zolang dit uitstaat, doet het script niets op je websites en landingspagina’s.',
  websites: 'Websites',
  websitesHint:
    'Alleen deze websites kunnen weergaven sturen. Met voorbeeld.nl mogen www.voorbeeld.nl en shop.voorbeeld.nl het ook.',
  noWebsites: 'Geen',
  automatic: 'Paginaweergaven automatisch tellen',
  automaticHint: 'Zet het uit voor een website die elke weergave zelf stuurt.',
  notAutomatic: 'Geen automatische paginaweergaven',
  mode: 'Als een pagina opent',
  modes: { count: 'Meteen tellen', off: 'Wachten op de website', follow: 'Iedereen volgen' },
  modeHints: {
    count:
      'Je ziet weergaven per pagina. Vocator volgt iemand pas als je website zegt dat diegene het goedvindt.',
    off: 'Er telt niets tot de website het toestaat, bijvoorbeeld vanuit je cookiemelding.',
    follow: 'Vocator plaatst een cookie en bewaart de bezoeken van iedereen, zonder het te vragen.',
  },
  followWarning: 'In de EU moet je het mensen eerst vragen',
  followWarningText:
    'Mensen volgen zonder toestemming is daar tegen de cookieregels. Kies dit alleen als er voor jou andere regels gelden.',
  ignored: 'IP-adressen om over te slaan',
  ignoredHint:
    'Weergaven hiervandaan tellen niet, zoals die van je kantoor. Collega’s die zijn ingelogd bij Vocator tellen nooit op je landingspagina’s.',
  noIgnored: 'Geen',
  ignoredRow: (number) => `IP-adres ${number}`,
  addIgnored: 'IP-adres toevoegen',
  perAddress: 'Maximaal aantal weergaven per minuut vanaf één IP-adres',
  perAddressHint: 'Wat daarboven komt, telt niet. Iedereen in één kantoor deelt vaak een adres.',
  perVisitor: 'Maximaal aantal weergaven per minuut van één bezoeker',
  perVisitorHint: 'Alleen voor mensen die Vocator volgt.',
  visitDays: 'Dagen dat bezoeken blijven',
  visitorDays: 'Dagen dat anonieme bezoekers blijven',
  visitorDaysHint:
    'Geteld vanaf het laatste bezoek. Wie een formulier verstuurde, blijft. Het commando visit:clean-up verwijdert beide, op een schema dat je zelf instelt.',
  badNumber: (least, most) => `Vul een getal in van ${least} tot en met ${most}.`,
  views: 'Weergaven van je websites',
  viewsIntro:
    'Iemand kan meer dan één keer tellen. Bij elke landingspagina staan de weergaven van die pagina zelf.',
  noViews: 'Er zijn geen weergaven in deze periode.',
  pages: 'Meest bekeken pagina’s',
  count: (views, shown) => (views === 1 ? '1 weergave' : `${shown} weergaven`),
};

export const trackingWords = { en, nl };
