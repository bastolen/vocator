import { plural } from '@vocator/ui-kit';

import type { ThemeProblem } from '../../../server/src/theme-file.ts';

/** `value` is what was wrong, or what it should be. */
type Problem = (value: string) => string;

/** What a key in a file can be, for "This has to be …". */
const types: Record<'en' | 'nl', Record<string, string>> = {
  en: {
    string: 'text between quotes',
    number: 'a number',
    boolean: 'true or false',
    array: 'a list between [ and ]',
    object: 'a group between { and }',
    record: 'a group between { and }',
  },
  nl: {
    string: 'tekst tussen aanhalingstekens',
    number: 'een getal',
    boolean: 'true of false',
    array: 'een lijst tussen [ en ]',
    object: 'een groep tussen { en }',
    record: 'een groep tussen { en }',
  },
};

/** The words of the page for themes. Every problem of the server needs them. */
const en = {
  intro:
    'A theme gives emails, landing pages and forms the colours, fonts and templates of your brand.',
  upload: 'Upload a theme',
  uploadIntro: 'You get a theme as one zip file. Vocator checks it before you can use it.',
  file: 'Theme file',
  fileHint: 'A zip file, up to 20 MB.',
  chooseFile: 'Choose a file first.',
  fileTooLarge: 'This file is larger than 20 MB.',
  fileChanged: 'This file has changed or is gone. Choose it again.',
  uploaded: 'The theme is uploaded',
  /** For the theme that is always there. */
  builtIn: 'Part of Vocator',
  fromPlugin: (name: string) => `From the plugin ${name}`,
  changed: (when: string, who: string) => `${when}, by ${who}`,
  someone: 'someone who is deleted',
  forNew: 'For everything new',
  useForNew: 'Use for everything new',
  nowForNew: (name: string) => `New emails, landing pages and forms now start with ${name}`,
  emails: (count: number, shown: string) =>
    plural('en', count, { one: `${shown} email`, other: `${shown} emails` }),
  pages: (count: number, shown: string) =>
    plural('en', count, { one: `${shown} landing page`, other: `${shown} landing pages` }),
  forms: (count: number, shown: string) =>
    plural('en', count, { one: `${shown} form`, other: `${shown} forms` }),
  colors: 'Colours',
  templates: 'Templates',
  noTemplates: 'No templates',
  replace: 'Replace with a newer file',
  replaceTitle: (name: string) => `Replace ${name}`,
  replaceIntro:
    'Drafts with this theme follow the new file. Published versions and emails made from its templates keep what they have.',
  replaceButton: 'Replace theme',
  replaced: 'The theme is replaced',
  download: 'Download the file',
  deleteTheme: 'Delete theme',
  deleteUnused: 'No email, landing page or form uses this theme.',
  deleteUsed: (count: number, shown: string) =>
    plural('en', count, {
      one: `${shown} email uses this theme. It keeps its look, and you can go on with it.`,
      other: `${shown} emails use this theme. They keep their look, and you can go on with them.`,
    }),
  deleteUsedPages: (count: number, shown: string) =>
    plural('en', count, {
      one: `${shown} landing page uses this theme, and keeps its look too.`,
      other: `${shown} landing pages use this theme, and keep their look too.`,
    }),
  deleteUsedForms: (count: number, shown: string) =>
    plural('en', count, {
      one: `${shown} form uses this theme, and keeps its look too.`,
      other: `${shown} forms use this theme, and keep their look too.`,
    }),
  deleteText:
    'Nobody can choose this theme or its templates any more. Published versions stay as they are.',
  deleteDefault: 'New emails, landing pages and forms get the look of Vocator again.',
  deleteLast: 'You can restore it from the bin for 30 days, with its templates and patterns.',
  noOwn: 'No theme of your own yet',
  noOwnText: 'Until you upload one, emails have the plain look of Vocator.',
  saved: 'Templates from your emails',
  savedIntro: 'People saved these from an email, to start other emails from.',
  noSaved: 'Nobody has saved a template yet.',
  savedDetail: (theme: string, maker?: string) => (maker ? `${theme}, saved by ${maker}` : theme),
  deleteThis: (name: string) => `Delete ${name}`,
  deleteTemplate: 'Delete template',
  deleteTemplateText:
    'Emails made from this template stay as they are. You can restore it from the bin for 30 days.',

  notRight: 'This theme is not right yet.',
  notRightText: 'Nothing has changed in Vocator. Change this in the theme and try again.',
  /** A place in a list, from 1. */
  item: (number: number) => `item ${number}`,
  problems: {
    'not-zip': () => 'This is not a zip file, or it is not complete.',
    damaged: () => 'The zip file is damaged. Pack the theme again.',
    'too-many-files': (most) => `A theme can have at most ${most} files.`,
    'file-too-large': (most) => `This file is larger than ${most} MB.`,
    'all-too-large': (most) => `Everything together is larger than ${most} MB when it is unpacked.`,
    'bad-path': () => 'This name cannot be used for a file. Use letters, numbers and dashes.',
    link: () => 'This is a link to another file. Put the file itself in the zip.',
    locked: () => 'This file has a password. Pack the theme without one.',
    'packed-otherwise': () =>
      'This file is packed in a way that Vocator cannot read. Make a normal zip.',
    'file-twice': () => 'This file is in the zip twice. Capitals make no difference.',
    'no-theme': () => 'There is no theme.json in the zip.',
    'unknown-file': () =>
      'This does not belong in a theme. Only theme.json, theme.css, templates/*.json, patterns/*.json and pictures/* in JPG, PNG or GIF do.',
    'text-too-large': (most) => `This file is larger than ${most} MB.`,
    'not-text': () => 'This file is not saved as UTF-8 text.',
    'not-json': (line) =>
      line ? `This is not valid JSON. Look at line ${line}.` : 'This is not valid JSON.',
    missing: () => 'This is missing.',
    type: (type) => `This has to be ${types.en[type] ?? type}.`,
    'unknown-key': () => 'Vocator does not know this. Is it a typing mistake?',
    'too-small': (least) => `This has to be ${least} or more.`,
    'too-large': (most) => `This has to be ${most} or less.`,
    choice: (choices) => `This has to be one of these: ${choices}.`,
    'not-color': () =>
      'This is not a colour. Write it as # with six numbers or letters, such as #1f5c45.',
    'not-key': () => 'Use small letters, numbers and dashes, and start with a letter.',
    wrong: () => 'This value is not possible here.',
    'too-deep': () => 'There are too many groups inside each other.',
    twice: (key) => `“${key}” is already used above.`,
    'standard-font': (key) => `“${key}” is the name of a standard font. Choose another key.`,
    'needs-color': (key) => `Every theme needs the colour “${key}”.`,
    'no-color': (key) => `The theme has no colour “${key}”.`,
    'no-font': (key) => `The theme has no font “${key}”.`,
    'no-picture': (path) => `“${path}” is not in the zip.`,
    'not-picture': () => 'This is not a JPG, PNG or GIF picture.',
    css: (mistake) => `The CSS is not right. ${mistake}`,
    'bad-link': (link) => `“${link}” is not a full address, such as https://example.com.`,
    code: () => 'A template cannot be written in MJML. Use blocks.',
  } satisfies Record<ThemeProblem['problem'], Problem> as Record<string, Problem>,
};

const nl: typeof en = {
  intro:
    'Een thema geeft e-mails, landingspagina’s en formulieren de kleuren, lettertypen en templates van je merk.',
  upload: 'Thema uploaden',
  uploadIntro:
    'Een thema is één zipbestand. Vocator controleert het voordat je het kunt gebruiken.',
  file: 'Themabestand',
  fileHint: 'Een zipbestand van hoogstens 20 MB.',
  chooseFile: 'Kies eerst een bestand.',
  fileTooLarge: 'Dit bestand is groter dan 20 MB.',
  fileChanged: 'Dit bestand is gewijzigd of bestaat niet meer. Kies het opnieuw.',
  uploaded: 'Het thema is geüpload',
  builtIn: 'Onderdeel van Vocator',
  fromPlugin: (name: string) => `Van de plugin ${name}`,
  changed: (when, who) => `${when}, door ${who}`,
  someone: 'iemand die is verwijderd',
  forNew: 'Voor alles wat nieuw is',
  useForNew: 'Gebruiken voor alles wat nieuw is',
  nowForNew: (name) => `Nieuwe e-mails, landingspagina’s en formulieren beginnen nu met ${name}`,
  emails: (count, shown) =>
    plural('nl', count, { one: `${shown} e-mail`, other: `${shown} e-mails` }),
  pages: (count, shown) =>
    plural('nl', count, { one: `${shown} landingspagina`, other: `${shown} landingspagina’s` }),
  forms: (count, shown) =>
    plural('nl', count, { one: `${shown} formulier`, other: `${shown} formulieren` }),
  colors: 'Kleuren',
  templates: 'Templates',
  noTemplates: 'Geen templates',
  replace: 'Vervangen door een nieuwer bestand',
  replaceTitle: (name) => `${name} vervangen`,
  replaceIntro:
    'Concepten met dit thema volgen het nieuwe bestand. Gepubliceerde versies en e-mails die met de templates zijn gemaakt, houden wat ze hebben.',
  replaceButton: 'Thema vervangen',
  replaced: 'Het thema is vervangen',
  download: 'Bestand downloaden',
  deleteTheme: 'Thema verwijderen',
  deleteUnused: 'Geen enkele e-mail, landingspagina of formulier gebruikt dit thema.',
  deleteUsed: (count, shown) =>
    plural('nl', count, {
      one: `${shown} e-mail gebruikt dit thema. Die houdt dezelfde opmaak, en je kunt eraan verder werken.`,
      other: `${shown} e-mails gebruiken dit thema. Die houden dezelfde opmaak, en je kunt eraan verder werken.`,
    }),
  deleteUsedPages: (count, shown) =>
    plural('nl', count, {
      one: `${shown} landingspagina gebruikt dit thema, en houdt ook dezelfde opmaak.`,
      other: `${shown} landingspagina’s gebruiken dit thema, en houden ook dezelfde opmaak.`,
    }),
  deleteUsedForms: (count, shown) =>
    plural('nl', count, {
      one: `${shown} formulier gebruikt dit thema, en houdt ook dezelfde opmaak.`,
      other: `${shown} formulieren gebruiken dit thema, en houden ook dezelfde opmaak.`,
    }),
  deleteText:
    'Niemand kan dit thema of de templates ervan nog kiezen. Gepubliceerde versies blijven zoals ze zijn.',
  deleteDefault:
    'Nieuwe e-mails, landingspagina’s en formulieren krijgen weer de opmaak van Vocator.',
  deleteLast:
    'Je kunt het 30 dagen lang terugzetten uit de prullenbak, met de templates en patronen.',
  noOwn: 'Nog geen eigen thema',
  noOwnText: 'Tot je er een uploadt, hebben e-mails de eenvoudige opmaak van Vocator.',
  saved: 'Templates van je e-mails',
  savedIntro: 'Deze zijn opgeslagen vanuit een e-mail, om andere e-mails mee te beginnen.',
  noSaved: 'Er is nog geen template opgeslagen.',
  savedDetail: (theme, maker) => (maker ? `${theme}, opgeslagen door ${maker}` : theme),
  deleteThis: (name) => `${name} verwijderen`,
  deleteTemplate: 'Template verwijderen',
  deleteTemplateText:
    'E-mails die met deze template zijn gemaakt, blijven zoals ze zijn. Je kunt de template 30 dagen terugzetten uit de prullenbak.',

  notRight: 'Dit thema klopt nog niet.',
  notRightText:
    'Er is niets gewijzigd in Vocator. Pas dit aan in het thema en probeer het opnieuw.',
  item: (number) => `onderdeel ${number}`,
  problems: {
    'not-zip': () => 'Dit is geen zipbestand, of het is niet compleet.',
    damaged: () => 'Het zipbestand is beschadigd. Pak het thema opnieuw in.',
    'too-many-files': (most) => `Een thema kan hoogstens ${most} bestanden hebben.`,
    'file-too-large': (most) => `Dit bestand is groter dan ${most} MB.`,
    'all-too-large': (most) => `Alles samen is uitgepakt groter dan ${most} MB.`,
    'bad-path': () => 'Deze naam kan niet voor een bestand. Gebruik letters, cijfers en streepjes.',
    link: () => 'Dit is een link naar een ander bestand. Zet het bestand zelf in de zip.',
    locked: () => 'Dit bestand heeft een wachtwoord. Pak het thema in zonder wachtwoord.',
    'packed-otherwise': () =>
      'Dit bestand is ingepakt op een manier die Vocator niet kan lezen. Maak een gewone zip.',
    'file-twice': () => 'Dit bestand zit twee keer in de zip. Hoofdletters maken geen verschil.',
    'no-theme': () => 'Er zit geen theme.json in de zip.',
    'unknown-file': () =>
      'Dit hoort niet in een thema. Alleen theme.json, theme.css, templates/*.json, patterns/*.json en pictures/* in JPG, PNG of GIF horen erin.',
    'text-too-large': (most) => `Dit bestand is groter dan ${most} MB.`,
    'not-text': () => 'Dit bestand is niet opgeslagen als UTF-8-tekst.',
    'not-json': (line) =>
      line ? `Dit is geen geldige JSON. Kijk op regel ${line}.` : 'Dit is geen geldige JSON.',
    missing: () => 'Dit ontbreekt.',
    type: (type) => `Dit moet ${types.nl[type] ?? type} zijn.`,
    'unknown-key': () => 'Vocator kent dit niet. Is het een typefout?',
    'too-small': (least) => `Dit moet ${least} of meer zijn.`,
    'too-large': (most) => `Dit moet ${most} of minder zijn.`,
    choice: (choices) => `Dit moet een van deze zijn: ${choices}.`,
    'not-color': () => 'Dit is geen kleur. Schrijf # met zes cijfers of letters, zoals #1f5c45.',
    'not-key': () => 'Gebruik kleine letters, cijfers en streepjes, en begin met een letter.',
    wrong: () => 'Deze waarde kan hier niet.',
    'too-deep': () => 'Er zitten te veel groepen in elkaar.',
    twice: (key) => `“${key}” wordt hierboven al gebruikt.`,
    'standard-font': (key) =>
      `“${key}” is de naam van een standaardlettertype. Kies een andere key.`,
    'needs-color': (key) => `Elk thema heeft de kleur “${key}” nodig.`,
    'no-color': (key) => `Het thema heeft geen kleur “${key}”.`,
    'no-font': (key) => `Het thema heeft geen lettertype “${key}”.`,
    'no-picture': (path) => `“${path}” zit niet in de zip.`,
    'not-picture': () => 'Dit is geen afbeelding in JPG, PNG of GIF.',
    css: (mistake) => `De CSS klopt niet. ${mistake}`,
    'bad-link': (link) => `“${link}” is geen volledig adres, zoals https://example.com.`,
    code: () => 'Een template kan niet in MJML zijn geschreven. Gebruik blokken.',
  },
};

export const themeWords = { en, nl };
