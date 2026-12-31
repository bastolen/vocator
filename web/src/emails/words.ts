import type { LinkProblem, Network, Problem, utmTags } from '../../../server/src/email-content.ts';

type UtmTag = (typeof utmTags)[number];

const en = {
  intro: 'Write an email once, and publish a new version when something changes.',
  newEmail: 'New email',
  makeEmail: 'Make email',
  name: 'Name',
  nameHint: 'Only people who work in this Vocator see it.',
  nameEmpty: 'Give the email a name.',
  kind: 'Kind',
  kindHint: 'You cannot change this later.',
  emailKinds: { marketing: 'Marketing email', service: 'Service email' },
  kindDetails: {
    marketing:
      'News and offers. It always has a link to unsubscribe, and people who unsubscribed do not get it.',
    service:
      'About something that someone did, such as an order. People who unsubscribed get it too.',
  },
  startWith: 'Start with',
  emptyEmail: 'Empty',
  themeHint: 'The colors and fonts of the email. You can change it later in the editor.',
  fromTheme: 'From the theme',
  savedBy: (maker?: string) => (maker ? `Saved by ${maker}` : 'Saved from an email'),
  templatesFailed: 'The templates could not be loaded. You can still make an empty email.',
  loadAgain: 'Load again',
  noEmails: 'No emails yet',
  noEmailsText: 'You will see your emails here.',
  state: 'State',
  lastChanged: 'Last changed',
  by: (moment: string, name: string) => `${moment}, by ${name}`,
  copy: 'Make a copy',
  copyOf: (name: string) => `Copy of ${name}`,
  copied: (name: string) => `${name} is ready to change`,
  saveTemplate: 'Save as template',
  saveTemplateText:
    'A new email can start with everything that is in this one now. What you change here later does not reach the template.',
  templateNameHint: 'Everyone who makes an email sees it.',
  templateSaved: (name: string) => `${name} is saved as a template`,
  deleteEmail: 'Delete email',
  deleteText: 'You can restore it from the bin for 30 days, with all versions and results.',

  // The draft and its versions
  parts: 'Parts of this email',
  details: 'Details',
  editor: 'Editor',
  preview: 'Preview',
  versions: 'Versions',
  draft: 'Draft',
  version: (number: string) => `Version ${number}`,
  notPublished: 'Not published yet',
  isPublished: (number: string) => `Version ${number} is published`,
  changedSince: (number: string) => `Changed since version ${number}`,

  // Saving
  saved: 'The draft is saved',
  saving: 'Saving the draft',
  notSaved: 'The draft is not saved.',
  noConnection: 'Vocator cannot be reached. We keep trying, so leave this page open.',
  otherChange: 'This draft was changed somewhere else.',
  changedByOther: (name: string) =>
    `${name} changed it while you were writing. Your last changes are not saved. Which one do you want to keep?`,
  changedByYou:
    'You changed it in another tab or on another device. The last changes here are not saved. Which one do you want to keep?',
  someone: 'Someone',
  keepMine: 'Keep what is here',
  takeTheirs: 'Use the other one',
  leftUnsaved: (name: string) => `Your last changes to ${name} are not saved`,
  goBack: 'Go back to it',

  // Writing
  subject: 'Subject',
  previewLine: 'Preview text',
  previewLineHint: 'The inbox shows it after the subject.',
  message: 'Message',
  sender: 'Sender',
  senderDetail: (address: string, service: string) => `${address}, through ${service}`,
  noSender: 'No sender yet',
  noSenderHint: 'An administrator adds it in the settings, under Email.',
  rename: 'Rename',
  inTheInbox: 'In the inbox',
  now: 'Now',
  shownWith: 'Shown with',
  tagsOnly: 'Merge tags',
  inboxFailed: 'The details of this contact could not be loaded.',
  replyTo: 'Reply-to address',
  replyToHint: 'Without it, answers go to the sender.',
  advanced: 'Advanced',
  advancedNow: (opens: string, clicks: boolean) =>
    `Opens: ${opens.toLowerCase()} · Clicks: ${clicks ? 'followed' : 'not followed'}`,
  usual: (way: string) => `${way} (default)`,
  opens: 'Opens',
  opensWays: { person: 'Per person', totals: 'Only totals', off: 'Off' },
  opensHints: {
    person: 'The timeline of a contact says when they opened this email.',
    totals: 'You see how many people opened this email, but not who.',
    off: 'This email has nothing in it that counts opens.',
  },
  followClicks: 'Follow clicks',
  followClicksHint:
    'Links go through this Vocator, so you see who clicked. Links to unsubscribe and to view the email online never count.',
  utm: 'UTM tags',
  utmIntro: 'The statistics of your website then show which email a visitor came from.',
  utmTags: {
    source: ['Source', 'Where the visit comes from'],
    medium: ['Medium', 'The channel'],
    campaign: ['Campaign', 'Follows the name of the email'],
    term: ['Term', 'The keyword of an advertisement'],
    content: ['Content', 'Tells versions of an email apart'],
  } satisfies Record<UtmTag, [string, string]> as Record<UtmTag, [string, string]>,
  ownCampaign: 'Does not follow the name of the email',
  followName: 'Follow the name',
  addTermOrContent: 'Add term or content',
  linkBecomes: 'A link in this email becomes',
  exampleBecomes: 'A link then becomes, for example',
  linkStays: 'Without UTM tags, a link stays as it is',
  extraData: 'Extra data',
  extraDataIntro:
    'What an app sends along with this email through the API, such as an order number. You can choose it as a merge tag.',
  extraDataName: 'Name',
  extraDataExample: 'Example',
  newExtraData: 'New extra data',
  addExtraData: 'Add extra data',
  deleteExtraData: (name: string) => (name ? `Delete ${name}` : 'Delete this row'),
  extraDataTwice: 'There is already extra data with this name.',
  blocks: 'Content',
  blocksEmpty: 'There is nothing in this email yet.',
  addBlock: 'Add a block',
  search: 'Search',
  searchEmails: 'Search emails',
  notFound: 'No emails found',
  notFoundText: 'Try another word or category.',
  found: (count: number, shown: string) => (count === 1 ? '1 email' : `${shown} emails`),
  searchAll: 'Search blocks and patterns',
  searchBlocks: 'Search blocks',
  noBlockFound: 'No block has this name',
  showFound: (kind: 'blocks' | 'patterns', count: number, shown: string): string =>
    kind === 'blocks'
      ? count === 1
        ? 'Show 1 block'
        : `Show ${shown} blocks`
      : count === 1
        ? 'Show 1 pattern'
        : `Show ${shown} patterns`,
  whatToAdd: 'What to add',
  kindsOfBlocks: 'Blocks',
  kindGroups: { text: 'Text', media: 'Media', design: 'Design' },
  kinds: {
    heading: 'Heading',
    text: 'Text',
    list: 'List',
    quote: 'Quote',
    pullQuote: 'Pull quote',
    button: 'Button',
    table: 'Table',
    details: 'Details',
    preformatted: 'Preformatted',
    social: 'Social icons',
    menu: 'Menu',
    form: 'Form',
    columns: 'Columns',
    line: 'Divider',
    spacer: 'Spacer',
    section: 'Group',
    image: 'Image',
    gallery: 'Gallery',
    cover: 'Cover',
    video: 'Video',
    pattern: 'Synced pattern',
    plugin: 'Block of a plugin',
  },
  pluginGone: (plugin: string) =>
    `This block is from the plugin ${plugin}, which is not installed or did not start.`,
  pluginLoading: 'Loading…',
  pluginFailed: (plugin: string) => `The plugin ${plugin} cannot show this block.`,
  addHere: 'Add',
  howToMove:
    'Drag a block to move it, also next to another block. With the keyboard, use Alt and the arrow keys. Type {{ in a text to add a merge tag.',
  newColumn: 'new column',
  writeHere: {
    heading: 'Write a heading',
    text: 'Write your text',
    list: 'Write the first item',
    quote: 'Write the quote',
    button: 'Button',
    preformatted: 'Write or paste text that keeps its spaces',
    header: 'Header',
    caption: 'Write a caption',
    summary: 'Write a summary',
    details: 'Write the text that folds',
  },
  turnInto: 'Turn into',
  tableRow: (place: string) => `Row ${place}`,
  cellAt: (row: string, column: string) => `Row ${row}, column ${column}`,
  rowAbove: 'Insert row above',
  rowBelow: 'Insert row below',
  rowUp: 'Move row up',
  rowDown: 'Move row down',
  deleteRow: 'Delete row',
  addColumnBefore: 'Insert column before',
  addColumnAfter: 'Insert column after',
  moveColumnBefore: 'Move column before',
  moveColumnAfter: 'Move column after',
  deleteColumn: 'Delete column',
  headerRow: 'Header row',
  headerColumn: 'Header column',
  striped: 'Striped rows',
  caption: 'Caption',
  alignColumn: (place: string) => `Text align of column ${place}`,
  tableKeys:
    'Press Tab for the next cell. In the last cell, Tab adds a row. Press Escape to leave the table. You can paste cells from a spreadsheet.',
  manyColumns:
    'On a phone, a table with more than four columns can be wider than the screen. People then have to scroll sideways.',
  notAllPasted: 'Not everything fits',
  notAllPastedText: (rows: string, columns: string) =>
    `A table has at most ${rows} rows and ${columns} columns. The rest is left out.`,
  summary: 'Summary',
  detailsText: 'Text that folds',
  openAtStart: 'Open at the start',
  detailsLimit:
    'Only some email programs, such as Apple Mail, can fold the text. In all others, such as Gmail and Outlook, people always see all of it.',
  networks: {
    facebook: 'Facebook',
    instagram: 'Instagram',
    linkedin: 'LinkedIn',
    x: 'X',
    youtube: 'YouTube',
    tiktok: 'TikTok',
    threads: 'Threads',
    whatsapp: 'WhatsApp',
    pinterest: 'Pinterest',
    snapchat: 'Snapchat',
    telegram: 'Telegram',
    mastodon: 'Mastodon',
    discord: 'Discord',
    reddit: 'Reddit',
    github: 'GitHub',
    website: 'Website',
    email: 'Email',
  } satisfies Record<Network, string> as Record<Network, string>,
  addNetwork: 'Add a network',
  noNetworks: 'There are no icons yet.',
  networkName: 'Name (optional)',
  networkNameHint: 'A screen reader says it, and it shows when pictures are off.',
  showNames: 'Show names',
  iconSize: 'Icon size',
  iconGap: 'Space between',
  addMenuLink: 'Add a link',
  form: 'Form',
  formHint: 'When you publish a change of the form, this page has it right away.',
  chooseForm: 'Choose a form',
  formEmpty: 'There is no form here yet.',
  formNotLive: 'not published yet',
  formIsDraft: (name: string) => `${name} is not published yet, so visitors cannot get it.`,
  formGone: 'This form was deleted.',
  formHidden: 'There is a form here. You do not have permission to see forms.',
  noForms: 'There are no forms yet.',
  makeForm: 'Make a form',
  openForm: 'Open the form',
  newTab: 'opens in a new tab',
  menuEmpty: 'There are no links yet.',
  menuLink: 'Link',
  menuText: 'Text',
  menuTextMissing: 'Write a text.',
  menuStacked: 'Links below each other',
  menuFolds: 'Fold on a phone',
  menuFoldsHint: 'The links are then behind a button.',
  menuTitle: 'Name of the menu',
  menuTitleHint: 'It is on that button, and a screen reader says it.',
  badPixels: (least: string, most: string) => `Choose from ${least} to ${most} px.`,
  toolsOf: (block: string) => `Tools: ${block}`,
  settings: 'Settings',
  email: 'Email',
  block: 'Block',
  settingsFor: 'Settings for',
  emailSettings: 'Email settings',
  path: 'Path',
  columnAt: (place: string) => `Column ${place}`,
  widthHint: 'Most emails are 600 px wide.',
  badWidth: 'Choose a width from 320 to 900 px.',
  noSettings: 'This block has no settings.',
  enterTo: {
    type: 'to type',
    inside: 'to go inside',
    picture: 'to choose a picture',
    height: 'to change the height',
    network: 'to add a network',
    menu: 'to add a link',
    form: 'to choose a form',
  },
  toToolbar: 'for the toolbar',
  pressEnter: (what: string) => `Press Enter ${what}.`,
  pressForToolbar: 'Press Alt+F10 for the toolbar.',
  typeSlash: 'or type / to add a block',
  move: 'Move',
  up: 'Move up',
  down: 'Move down',
  columnBefore: 'Move to the previous column',
  columnAfter: 'Move to the next column',
  outOfColumns: 'Move out of the columns',
  intoGroup: 'Move into the group',
  outOfGroup: 'Move out of the group',
  putInGroup: 'Put in a group',
  ungroup: 'Ungroup',
  inGroup: 'in the group',
  intoCover: 'Move into the cover',
  outOfCover: 'Move out of the cover',
  inCover: 'in the cover',
  height: 'Height',
  badHeight: 'Choose a height from 4 to 200 px.',
  copyBlock: 'Duplicate',
  remove: 'Delete',
  bold: 'Bold',
  italic: 'Italic',
  underline: 'Underline',
  strike: 'Strikethrough',
  textColor: 'Text color',
  removeColor: 'Remove color',
  listKind: 'List type',
  bullets: 'Bullets',
  numbers: 'Numbers',
  startAt: 'Start number',
  badStart: 'Choose a number from 0 to 9999.',
  countDown: 'Reverse order',
  indent: 'Indent',
  outdent: 'Outdent',
  listKeys:
    'Press Tab to indent an item and Shift+Tab to outdent it. Press Escape to leave the text.',
  quoteLook: 'Quote style',
  quoteBy: 'Name',
  quoteByHint: 'Who said it. You can leave it empty.',
  linkInText: 'Link',
  linkTo: 'URL',
  wrongLink: (problem: LinkProblem): string =>
    problem === 'tag'
      ? 'Something between {{ and }} is not a merge tag. Choose one from the list.'
      : problem === 'link'
        ? 'Give a full address, such as https://example.com'
        : problem === 'link-default'
          ? 'Write a default web address after the |, as in {{contact:website|https://example.com}}'
          : 'A merge tag cannot be a part of the domain. Put it at the very start, or after the domain, as in https://example.com/?name=',
  saveLink: 'Save link',
  removeLink: 'Remove link',
  addField: 'Add a merge tag',
  personalFields: 'Merge tags',
  unknownTag: (tag: string) =>
    `There is no merge tag ${tag}. Choose one from the list, or delete it.`,
  headingLevel: 'Heading level',
  heading: (level: number) => `Heading ${level}`,
  howMany: 'Number of columns',
  widths: 'Column widths',
  equal: 'Equal',
  column: (place: string, count: string) => `Column ${place} of ${count}`,
  inColumn: (place: string) => `in column ${place}`,

  // Code
  toCode: 'Edit code',
  toCodeTitle: 'Edit the code?',
  toCodeText:
    'You then write the email in MJML. You can go back to the blocks as they are now, but what you change in the code does not come along.',
  toParts: 'Back to blocks',
  toPartsTitle: 'Back to blocks?',
  toPartsText: 'The email is then as it was before you edited the code. The code is lost.',
  code: 'MJML',
  codeHint: 'A merge tag is {{contact:first_name|friend}}, with the word for when it is empty.',
  link: 'Link',
  linkHint: 'Starts with https://, mailto:, tel: or a merge tag',
  blockAt: (kind: string, place: string) => `${place}. ${kind}`,
  movedTo: (kind: string, place: string, count: string) => `${kind}, now ${place} of ${count}`,
  blockRemoved: (kind: string) => `${kind} is deleted`,
  blocksRemoved: (count: string) => `${count} blocks are deleted`,
  undo: 'Undo',
  redo: 'Redo',
  undone: 'The last change is undone',
  redone: 'The change is back',
  /** The value of an option, instead of what people read. */
  valueOf: (field: string) => `${field} (value)`,

  // What has to change before publishing
  /** Says one problem in words, with the name of the block that it is in. */
  problem: ({ at, problem, detail, place }: Problem, block?: string) =>
    problem === 'tag'
      ? `${block ?? { subject: 'Subject', mjml: 'MJML' }[at] ?? 'Preview text'}: ${detail ?? 'something between {{ and }}'} is not a merge tag. Choose one from the list, or delete it.`
      : at === 'mjml'
        ? problem === 'link-default'
          ? `MJML: the link ${detail} has no default web address. Write one after the |, as in {{contact:website|https://example.com}}`
          : problem === 'link-field'
            ? `MJML: a merge tag cannot be a part of the domain, as in ${detail}. Put it at the very start, or after the domain.`
            : (detail ?? 'Write some MJML.')
        : at === 'subject'
          ? 'Write a subject.'
          : at === 'replyTo'
            ? 'Give a full reply-to address, such as name@example.com'
            : at === 'blocks'
              ? 'Add at least one block.'
              : problem === 'plugin'
                ? `${block}: the plugin ${detail} is not installed or did not start. Install it again, or delete the block.`
                : problem === 'broken'
                  ? `${block}: the plugin made a mistake. ${detail}`
                  : problem === 'own'
                    ? `${block}: ${detail}`
                    : problem === 'pattern'
                      ? `${block}: this pattern was deleted. Delete the block too.`
                      : problem === 'only-pages'
                        ? `${block}: only a landing page can have this. Delete the block.`
                        : problem === 'only-emails'
                          ? `${block}: only an email can have this, or one of its merge tags. Delete the block.`
                          : problem === 'picture'
                            ? `${block}: choose a picture, or delete it.`
                            : problem === 'file-gone'
                              ? `${block}: a link goes to a file that was deleted. Choose another one.`
                              : problem === 'gone'
                                ? `${block}: ${place ? `picture ${place}` : 'the picture'} was deleted. Choose another one.`
                                : problem === 'summary'
                                  ? `${block}: write both the summary and the text.`
                                  : problem === 'network'
                                    ? `${block}: add a network, or delete the block.`
                                    : problem === 'form'
                                      ? `${block}: choose a form, or delete the block.`
                                      : problem === 'form-gone'
                                        ? `${block}: this form was deleted. Choose another one.`
                                        : problem === 'form-draft'
                                          ? `${block}: publish the form first.`
                                          : problem === 'menu'
                                            ? `${block}: add a link, or delete the block.`
                                            : problem === 'menu-text'
                                              ? `${block}: give every link a text.`
                                              : problem === 'link'
                                                ? `${block}${place ? `, picture ${place}` : ''}: give a full address, such as https://example.com`
                                                : problem === 'link-field'
                                                  ? `${block}${place ? `, picture ${place}` : ''}: a merge tag in a link cannot be a part of the domain. Put it at the very start, or after the domain.`
                                                  : problem === 'link-default'
                                                    ? `${block}${place ? `, picture ${place}` : ''}: write a default web address after the | in the link, as in {{contact:website|https://example.com}}`
                                                    : `${block}: write something, or delete it.`,

  nothingInside: (block: string) => `${block}: add a block to it, or delete it.`,

  // Publishing
  publish: 'Publish',
  publishTitle: (number: string) => `Publish version ${number}`,
  publishText: 'You can go on with the draft after this. It does not change what you publish now.',
  warningsTitle: (number: string) => `Publish version ${number} with warnings?`,
  warningsText: 'Nothing is published yet. Go back to change the email, or publish it as it is.',
  backToEmail: 'Go back',
  publishAnyway: 'Publish anyway',
  noDefault: (fields: string, count: number) =>
    count === 1
      ? `${fields} has no default text. Whoever has no ${fields} gets an empty space there.`
      : `${fields} have no default text. Whoever has nothing filled in there gets an empty space.`,
  tooLargeForGmail: (size: string, isMarketing: boolean) =>
    `This email is ${size} KB. Gmail cuts off the end above about 102 KB, so people may not see ${isMarketing ? 'the unsubscribe link' : 'all of it'}.`,
  openLink: (field: string, forms: string, count: number) =>
    count === 1
      ? `${field} says where a link goes, and anyone can fill it in with the form ${forms}. So someone can make the link open a website of their choice.`
      : `${field} says where a link goes, and anyone can fill it in with the forms ${forms}. So someone can make the link open a website of their choice.`,
  goToPlace: (place: string) => `Go to ${place}`,
  whatIsNew: 'What is new',
  whatIsNewHint: 'If you want to, for whoever looks at the versions later.',
  published: (number: string) => `Version ${number} is published`,
  nothingNew: 'Nothing has changed since the last version',

  // Versions
  noVersions: 'No versions yet',
  noVersionsText: 'Publish the draft to make the first one.',
  open: 'Open',
  compare: 'Compare',
  compareTitle: 'Compare versions',
  compareWithDraft: 'Compare with the draft',
  one: 'One version',
  other: 'The other version',
  putBack: 'Put back as the draft',
  putBackTitle: (number: string) => `Put back version ${number}?`,
  putBackText: (number: string) =>
    `The draft becomes the same as version ${number}. What you changed in the draft since the last version is lost. All versions stay.`,
  putBackDone: (number: string) => `The draft is now the same as version ${number}`,

  // The preview
  shown: 'Which one',
  shownFor: 'Filled in for',
  sample: (name: string) => `${name}, an example`,
  nobody: 'Someone you know nothing about',
  mergeTags: 'Nobody, show the merge tags',
  aContact: 'A contact',
  contact: 'Contact',
  findContact: 'Find a contact',
  width: 'Width',
  computer: 'Computer',
  phone: 'Phone',
  previewOf: (what: string) => `Preview of ${what.toLowerCase()}`,
  copyHtml: 'Copy the HTML',
  htmlCopied: 'The HTML is copied',
  htmlCopiedText: 'Merge tags have the words for when they are empty.',
  htmlOf: 'The finished HTML',

  // A test
  sendTest: 'Send a test',
  testText: (name: string) =>
    `The email is filled in for ${name}, who is not a real person. The subject starts with [Test].`,
  sendTo: 'Send it to',
  sendIt: 'Send',
  testSent: (email: string) => `The test is sent to ${email}`,
  cannotTest:
    'Vocator cannot send email yet. An administrator can set that up under Settings, Email.',

  /** Instead of the words above, for the editor of a landing page. */
  inPage: {
    email: 'Page',
    howToMove:
      'Drag a block to move it, also next to another block. With the keyboard, use Alt and the arrow keys.',
    emailSettings: 'Page style',
    blocksEmpty: 'There is nothing on this page yet.',
    detailsLimit: '',
    unknownTag: (tag: string) =>
      `${tag} does not work on a page. Choose another merge tag, or delete it.`,
    widthHint: 'How wide the content gets at most. On a phone it is as wide as the screen.',
    badWidth: 'Choose a width from 320 to 1600 px.',
  },
};

const nl: typeof en = {
  intro: 'Schrijf een e-mail één keer, en publiceer een nieuwe versie als er iets verandert.',
  newEmail: 'Nieuwe e-mail',
  makeEmail: 'E-mail maken',
  name: 'Naam',
  nameHint: 'Alleen mensen die in deze Vocator werken zien deze naam.',
  nameEmpty: 'Geef de e-mail een naam.',
  kind: 'Soort',
  kindHint: 'Je kunt dit later niet wijzigen.',
  emailKinds: { marketing: 'Marketingmail', service: 'Servicemail' },
  kindDetails: {
    marketing:
      'Nieuws en aanbiedingen. Er staat altijd een link in om uit te schrijven, en mensen die zich hebben uitgeschreven krijgen hem niet.',
    service:
      'Over iets wat iemand deed, zoals een bestelling. Mensen die zich hebben uitgeschreven krijgen hem ook.',
  },
  startWith: 'Beginnen met',
  emptyEmail: 'Leeg',
  themeHint: 'De kleuren en lettertypen van de e-mail. Je kunt dit later wijzigen in de editor.',
  fromTheme: 'Uit het thema',
  savedBy: (maker) => (maker ? `Opgeslagen door ${maker}` : 'Opgeslagen vanuit een e-mail'),
  templatesFailed: 'De templates konden niet worden geladen. Je kunt wel een lege e-mail maken.',
  loadAgain: 'Opnieuw laden',
  noEmails: 'Nog geen e-mails',
  noEmailsText: 'Je ziet je e-mails hier.',
  state: 'Status',
  lastChanged: 'Laatst gewijzigd',
  by: (moment, name) => `${moment}, door ${name}`,
  copy: 'Kopie maken',
  copyOf: (name) => `Kopie van ${name}`,
  copied: (name) => `Je kunt ${name} nu wijzigen`,
  saveTemplate: 'Opslaan als template',
  saveTemplateText:
    'Een nieuwe e-mail kan beginnen met alles wat nu in deze staat. Wat je hier later wijzigt, komt niet in de template.',
  templateNameHint: 'Iedereen die een e-mail maakt, ziet deze naam.',
  templateSaved: (name) => `${name} is opgeslagen als template`,
  deleteEmail: 'E-mail verwijderen',
  deleteText:
    'Je kunt de e-mail 30 dagen terugzetten uit de prullenbak, met alle versies en resultaten.',

  parts: 'Onderdelen van deze e-mail',
  details: 'Gegevens',
  editor: 'Editor',
  preview: 'Voorbeeld',
  versions: 'Versies',
  draft: 'Concept',
  version: (number) => `Versie ${number}`,
  notPublished: 'Nog niet gepubliceerd',
  isPublished: (number) => `Versie ${number} is gepubliceerd`,
  changedSince: (number) => `Gewijzigd sinds versie ${number}`,

  saved: 'Het concept is opgeslagen',
  saving: 'Het concept wordt opgeslagen',
  notSaved: 'Het concept is niet opgeslagen.',
  noConnection:
    'Vocator is niet bereikbaar. We blijven het proberen, dus laat deze pagina open staan.',
  otherChange: 'Dit concept is ergens anders gewijzigd.',
  changedByOther: (name) =>
    `${name} heeft het gewijzigd terwijl jij aan het schrijven was. Jouw laatste wijzigingen zijn niet opgeslagen. Wat wil je houden?`,
  changedByYou:
    'Je hebt het gewijzigd in een ander tabblad of op een ander apparaat. De laatste wijzigingen hier zijn niet opgeslagen. Wat wil je houden?',
  someone: 'Iemand',
  keepMine: 'Houden wat hier staat',
  takeTheirs: 'De andere gebruiken',
  leftUnsaved: (name) => `Je laatste wijzigingen in ${name} zijn niet opgeslagen`,
  goBack: 'Ga terug',

  subject: 'Onderwerp',
  previewLine: 'Voorbeeldtekst',
  previewLineHint: 'De inbox toont deze tekst na het onderwerp.',
  message: 'Bericht',
  sender: 'Afzender',
  senderDetail: (address, service) => `${address}, via ${service}`,
  noSender: 'Nog geen afzender',
  noSenderHint: 'Een beheerder voegt die toe in de instellingen, onder E-mail.',
  rename: 'Naam wijzigen',
  inTheInbox: 'In de inbox',
  now: 'Nu',
  shownWith: 'Getoond met',
  tagsOnly: 'Merge tags',
  inboxFailed: 'De gegevens van dit contact konden niet worden geladen.',
  replyTo: 'Antwoordadres',
  replyToHint: 'Zonder dit adres gaan antwoorden naar de afzender.',
  advanced: 'Geavanceerd',
  advancedNow: (opens, clicks) =>
    `Openingen: ${opens.toLowerCase()} · Klikken: ${clicks ? 'gevolgd' : 'niet gevolgd'}`,
  usual: (way) => `${way} (standaard)`,
  opens: 'Openingen',
  opensWays: { person: 'Per persoon', totals: 'Alleen totalen', off: 'Uit' },
  opensHints: {
    person: 'De tijdlijn van een contact zegt wanneer die deze e-mail opende.',
    totals: 'Je ziet hoeveel mensen deze e-mail openden, maar niet wie.',
    off: 'In deze e-mail zit niets dat openingen telt.',
  },
  followClicks: 'Klikken volgen',
  followClicksHint:
    'Links gaan via deze Vocator, zodat je ziet wie er klikte. Links om uit te schrijven en om de e-mail online te bekijken tellen nooit.',
  utm: 'UTM-tags',
  utmIntro: 'De statistieken van je website laten dan zien uit welke e-mail een bezoeker komt.',
  utmTags: {
    source: ['Bron', 'Waar het bezoek vandaan komt'],
    medium: ['Medium', 'Het kanaal'],
    campaign: ['Campagne', 'Volgt de naam van de e-mail'],
    term: ['Zoekwoord', 'Het zoekwoord van een advertentie'],
    content: ['Inhoud', 'Houdt versies van een e-mail uit elkaar'],
  },
  ownCampaign: 'Volgt de naam van de e-mail niet',
  followName: 'Naam volgen',
  addTermOrContent: 'Zoekwoord of inhoud toevoegen',
  linkBecomes: 'Een link in deze e-mail wordt',
  exampleBecomes: 'Een link wordt bijvoorbeeld',
  linkStays: 'Zonder UTM-tags blijft een link zoals hij is',
  extraData: 'Extra gegevens',
  extraDataIntro:
    'Wat een app via de API meestuurt met deze e-mail, zoals een bestelnummer. Je kunt het kiezen als merge tag.',
  extraDataName: 'Naam',
  extraDataExample: 'Voorbeeld',
  newExtraData: 'Nieuw extra gegeven',
  addExtraData: 'Extra gegeven toevoegen',
  deleteExtraData: (name) => (name ? `${name} verwijderen` : 'Deze rij verwijderen'),
  extraDataTwice: 'Er is al een extra gegeven met deze naam.',
  blocks: 'Inhoud',
  blocksEmpty: 'Er staat nog niets in deze e-mail.',
  addBlock: 'Blok toevoegen',
  search: 'Zoeken',
  searchEmails: 'E-mails zoeken',
  notFound: 'Geen e-mails gevonden',
  notFoundText: 'Probeer een ander woord of een andere categorie.',
  found: (count, shown) => (count === 1 ? '1 e-mail' : `${shown} e-mails`),
  searchAll: 'Blokken en patronen zoeken',
  searchBlocks: 'Blokken zoeken',
  noBlockFound: 'Geen blok heeft deze naam',
  showFound: (kind, count, shown) =>
    kind === 'blocks'
      ? count === 1
        ? '1 blok tonen'
        : `${shown} blokken tonen`
      : count === 1
        ? '1 patroon tonen'
        : `${shown} patronen tonen`,
  whatToAdd: 'Wat je toevoegt',
  kindsOfBlocks: 'Blokken',
  kindGroups: { text: 'Tekst', media: 'Media', design: 'Vormgeving' },
  kinds: {
    heading: 'Kop',
    text: 'Tekst',
    list: 'Lijst',
    quote: 'Citaat',
    pullQuote: 'Uitgelicht citaat',
    button: 'Knop',
    table: 'Tabel',
    details: 'Details',
    preformatted: 'Voorgeformatteerd',
    social: 'Socialmedia-iconen',
    menu: 'Menu',
    form: 'Formulier',
    columns: 'Kolommen',
    line: 'Scheidingslijn',
    spacer: 'Witruimte',
    section: 'Groep',
    image: 'Afbeelding',
    gallery: 'Galerij',
    cover: 'Omslag',
    video: 'Video',
    pattern: 'Gesynchroniseerd patroon',
    plugin: 'Blok van een plugin',
  },
  pluginGone: (plugin) =>
    `Dit blok komt van de plugin ${plugin}, die niet geïnstalleerd is of niet gestart is.`,
  pluginLoading: 'Laden…',
  pluginFailed: (plugin) => `De plugin ${plugin} kan dit blok niet laten zien.`,
  addHere: 'Toevoegen',
  howToMove:
    'Sleep een blok om het te verplaatsen, ook naast een ander blok. Met het toetsenbord gebruik je Alt en de pijltjestoetsen. Typ {{ in een tekst om een merge tag toe te voegen.',
  newColumn: 'nieuwe kolom',
  writeHere: {
    heading: 'Schrijf een kop',
    text: 'Schrijf je tekst',
    list: 'Schrijf het eerste item',
    quote: 'Schrijf het citaat',
    button: 'Knop',
    preformatted: 'Schrijf of plak tekst die de spaties houdt',
    header: 'Kop',
    caption: 'Schrijf een bijschrift',
    summary: 'Schrijf een samenvatting',
    details: 'Schrijf de tekst die inklapt',
  },
  turnInto: 'Omzetten naar',
  tableRow: (place) => `Rij ${place}`,
  cellAt: (row, column) => `Rij ${row}, kolom ${column}`,
  rowAbove: 'Rij erboven invoegen',
  rowBelow: 'Rij eronder invoegen',
  rowUp: 'Rij omhoog verplaatsen',
  rowDown: 'Rij omlaag verplaatsen',
  deleteRow: 'Rij verwijderen',
  addColumnBefore: 'Kolom ervoor invoegen',
  addColumnAfter: 'Kolom erna invoegen',
  moveColumnBefore: 'Kolom naar voren verplaatsen',
  moveColumnAfter: 'Kolom naar achteren verplaatsen',
  deleteColumn: 'Kolom verwijderen',
  headerRow: 'Koprij',
  headerColumn: 'Kopkolom',
  striped: 'Gestreepte rijen',
  caption: 'Bijschrift',
  alignColumn: (place) => `Tekst uitlijnen in kolom ${place}`,
  tableKeys:
    'Druk op Tab voor de volgende cel. In de laatste cel voegt Tab een rij toe. Druk op Escape om uit de tabel te gaan. Je kunt cellen uit een spreadsheet plakken.',
  manyColumns:
    'Op een telefoon kan een tabel met meer dan vier kolommen breder zijn dan het scherm. Mensen moeten dan opzij scrollen.',
  notAllPasted: 'Niet alles past',
  notAllPastedText: (rows, columns) =>
    `Een tabel heeft hoogstens ${rows} rijen en ${columns} kolommen. De rest is weggelaten.`,
  summary: 'Samenvatting',
  detailsText: 'Tekst die inklapt',
  openAtStart: 'Open aan het begin',
  detailsLimit:
    'Alleen sommige e-mailprogramma’s, zoals Apple Mail, kunnen de tekst inklappen. In alle andere, zoals Gmail en Outlook, zien mensen altijd alles.',
  networks: { ...en.networks, email: 'E-mail' },
  addNetwork: 'Netwerk toevoegen',
  noNetworks: 'Er zijn nog geen iconen.',
  networkName: 'Naam (optioneel)',
  networkNameHint: 'Een schermlezer leest de naam voor, en je ziet hem als afbeeldingen uit staan.',
  showNames: 'Namen tonen',
  iconSize: 'Grootte van de iconen',
  iconGap: 'Ruimte ertussen',
  addMenuLink: 'Link toevoegen',
  form: 'Formulier',
  formHint: 'Publiceer je een wijziging van het formulier, dan staat die meteen op deze pagina.',
  chooseForm: 'Formulier kiezen',
  formEmpty: 'Hier staat nog geen formulier.',
  formNotLive: 'nog niet gepubliceerd',
  formIsDraft: (name) => `${name} is nog niet gepubliceerd, dus bezoekers krijgen het niet.`,
  formGone: 'Dit formulier is verwijderd.',
  formHidden: 'Hier staat een formulier. Je hebt geen recht om formulieren te bekijken.',
  noForms: 'Er zijn nog geen formulieren.',
  makeForm: 'Formulier maken',
  openForm: 'Formulier openen',
  newTab: 'opent in een nieuw tabblad',
  menuEmpty: 'Er zijn nog geen links.',
  menuLink: 'Link',
  menuText: 'Tekst',
  menuTextMissing: 'Schrijf een tekst.',
  menuStacked: 'Links onder elkaar',
  menuFolds: 'Inklappen op een telefoon',
  menuFoldsHint: 'De links staan dan achter een knop.',
  menuTitle: 'Naam van het menu',
  menuTitleHint: 'Die staat op die knop, en een schermlezer leest hem voor.',
  badPixels: (least, most) => `Kies van ${least} tot en met ${most} px.`,
  toolsOf: (block) => `Gereedschap: ${block}`,
  settings: 'Instellingen',
  email: 'E-mail',
  block: 'Blok',
  settingsFor: 'Instellingen voor',
  emailSettings: 'E-mailinstellingen',
  path: 'Pad',
  columnAt: (place) => `Kolom ${place}`,
  widthHint: 'De meeste e-mails zijn 600 px breed.',
  badWidth: 'Kies een breedte van 320 tot 900 px.',
  noSettings: 'Dit blok heeft geen instellingen.',
  enterTo: {
    type: 'om te typen',
    inside: 'om erin te gaan',
    picture: 'om een afbeelding te kiezen',
    height: 'om de hoogte te veranderen',
    network: 'om een netwerk toe te voegen',
    menu: 'om een link toe te voegen',
    form: 'om een formulier te kiezen',
  },
  toToolbar: 'voor de werkbalk',
  pressEnter: (what) => `Druk op Enter ${what}.`,
  pressForToolbar: 'Druk op Alt+F10 voor de werkbalk.',
  typeSlash: 'of typ / om een blok toe te voegen',
  move: 'Verplaatsen',
  up: 'Omhoog verplaatsen',
  down: 'Omlaag verplaatsen',
  columnBefore: 'Naar de vorige kolom',
  columnAfter: 'Naar de volgende kolom',
  outOfColumns: 'Uit de kolommen',
  intoGroup: 'Naar de groep',
  outOfGroup: 'Uit de groep',
  putInGroup: 'In een groep zetten',
  ungroup: 'Groep opheffen',
  inGroup: 'in de groep',
  intoCover: 'Naar de omslag',
  outOfCover: 'Uit de omslag',
  inCover: 'in de omslag',
  height: 'Hoogte',
  badHeight: 'Kies een hoogte van 4 tot en met 200 px.',
  copyBlock: 'Dupliceren',
  remove: 'Verwijderen',
  bold: 'Vet',
  italic: 'Cursief',
  underline: 'Onderstrepen',
  strike: 'Doorhalen',
  textColor: 'Tekstkleur',
  removeColor: 'Kleur verwijderen',
  listKind: 'Soort lijst',
  bullets: 'Bullets',
  numbers: 'Nummers',
  startAt: 'Beginnummer',
  badStart: 'Kies een nummer van 0 tot en met 9999.',
  countDown: 'Omgekeerde volgorde',
  indent: 'Inspringen',
  outdent: 'Uitspringen',
  listKeys:
    'Druk op Tab om een item te laten inspringen en op Shift+Tab om dat terug te draaien. Druk op Escape om uit de tekst te gaan.',
  quoteLook: 'Stijl van het citaat',
  quoteBy: 'Naam',
  quoteByHint: 'Wie het zei. Je mag dit leeg laten.',
  linkInText: 'Link',
  linkTo: 'URL',
  wrongLink: (problem) =>
    problem === 'tag'
      ? 'Iets tussen {{ en }} is geen merge tag. Kies er een uit de lijst.'
      : problem === 'link'
        ? 'Geef een volledig adres, zoals https://example.com'
        : problem === 'link-default'
          ? 'Schrijf een standaard webadres na de |, zoals in {{contact:website|https://example.com}}'
          : 'Een merge tag kan geen deel van het domein zijn. Zet hem helemaal vooraan, of na het domein, zoals in https://example.com/?naam=',
  saveLink: 'Link opslaan',
  removeLink: 'Link verwijderen',
  addField: 'Merge tag toevoegen',
  personalFields: 'Merge tags',
  unknownTag: (tag) => `Er is geen merge tag ${tag}. Kies er een uit de lijst, of verwijder het.`,
  headingLevel: 'Kopniveau',
  heading: (level) => `Kop ${level}`,
  howMany: 'Aantal kolommen',
  widths: 'Kolombreedtes',
  equal: 'Gelijk',
  column: (place, count) => `Kolom ${place} van ${count}`,
  inColumn: (place) => `in kolom ${place}`,

  toCode: 'Code bewerken',
  toCodeTitle: 'De code bewerken?',
  toCodeText:
    'Je schrijft de e-mail dan in MJML. Je kunt terug naar de blokken zoals ze nu zijn, maar wat je in de code verandert gaat niet mee.',
  toParts: 'Terug naar blokken',
  toPartsTitle: 'Terug naar blokken?',
  toPartsText: 'De e-mail is dan zoals voordat je de code bewerkte. De code gaat verloren.',
  code: 'MJML',
  codeHint: 'Een merge tag is {{contact:first_name|vriend}}, met het woord voor als het leeg is.',
  link: 'Link',
  linkHint: 'Begint met https://, mailto:, tel: of een merge tag',
  blockAt: (kind, place) => `${place}. ${kind}`,
  movedTo: (kind, place, count) => `${kind}, nu ${place} van ${count}`,
  blockRemoved: (kind) => `${kind} is verwijderd`,
  blocksRemoved: (count) => `${count} blokken zijn verwijderd`,
  undo: 'Ongedaan maken',
  redo: 'Opnieuw doen',
  undone: 'De laatste wijziging is ongedaan gemaakt',
  redone: 'De wijziging is terug',
  valueOf: (field) => `${field} (waarde)`,

  /** Says one problem in words, with the name of the block that it is in. */
  problem: ({ at, problem, detail, place }, block) =>
    problem === 'tag'
      ? `${block ?? { subject: 'Onderwerp', mjml: 'MJML' }[at] ?? 'Voorbeeldtekst'}: ${detail ?? 'iets tussen {{ en }}'} is geen merge tag. Kies er een uit de lijst, of verwijder het.`
      : at === 'mjml'
        ? problem === 'link-default'
          ? `MJML: de link ${detail} heeft geen standaard webadres. Schrijf er een na de |, zoals in {{contact:website|https://example.com}}`
          : problem === 'link-field'
            ? `MJML: een merge tag kan geen deel van het domein zijn, zoals in ${detail}. Zet hem helemaal vooraan, of na het domein.`
            : (detail ?? 'Schrijf MJML.')
        : at === 'subject'
          ? 'Schrijf een onderwerp.'
          : at === 'replyTo'
            ? 'Geef een volledig antwoordadres, zoals naam@example.com'
            : at === 'blocks'
              ? 'Voeg minstens één blok toe.'
              : problem === 'plugin'
                ? `${block}: de plugin ${detail} is niet geïnstalleerd of niet gestart. Installeer hem opnieuw, of verwijder het blok.`
                : problem === 'broken'
                  ? `${block}: de plugin heeft een fout gemaakt. ${detail}`
                  : problem === 'own'
                    ? `${block}: ${detail}`
                    : problem === 'pattern'
                      ? `${block}: dit patroon is verwijderd. Verwijder het blok ook.`
                      : problem === 'only-pages'
                        ? `${block}: dit kan alleen op een landingspagina. Verwijder het blok.`
                        : problem === 'only-emails'
                          ? `${block}: dit kan alleen in een e-mail, of dat geldt voor een merge tag erin. Verwijder het blok.`
                          : problem === 'picture'
                            ? `${block}: kies een afbeelding, of verwijder dit blok.`
                            : problem === 'file-gone'
                              ? `${block}: een link gaat naar een bestand dat is verwijderd. Kies een ander.`
                              : problem === 'gone'
                                ? `${block}: ${place ? `afbeelding ${place}` : 'de afbeelding'} is verwijderd. Kies een andere.`
                                : problem === 'summary'
                                  ? `${block}: schrijf de samenvatting en de tekst.`
                                  : problem === 'network'
                                    ? `${block}: voeg een netwerk toe, of verwijder dit blok.`
                                    : problem === 'form'
                                      ? `${block}: kies een formulier, of verwijder het blok.`
                                      : problem === 'form-gone'
                                        ? `${block}: dit formulier is verwijderd. Kies een ander.`
                                        : problem === 'form-draft'
                                          ? `${block}: publiceer eerst het formulier.`
                                          : problem === 'menu'
                                            ? `${block}: voeg een link toe, of verwijder dit blok.`
                                            : problem === 'menu-text'
                                              ? `${block}: geef elke link een tekst.`
                                              : problem === 'link'
                                                ? `${block}${place ? `, afbeelding ${place}` : ''}: geef een volledig adres, zoals https://example.com`
                                                : problem === 'link-field'
                                                  ? `${block}${place ? `, afbeelding ${place}` : ''}: een merge tag in een link kan geen deel van het domein zijn. Zet hem helemaal vooraan, of na het domein.`
                                                  : problem === 'link-default'
                                                    ? `${block}${place ? `, afbeelding ${place}` : ''}: schrijf een standaard webadres na de | in de link, zoals in {{contact:website|https://example.com}}`
                                                    : `${block}: schrijf iets, of verwijder dit blok.`,

  nothingInside: (block) => `${block}: voeg er een blok aan toe, of verwijder dit blok.`,

  publish: 'Publiceren',
  publishTitle: (number) => `Versie ${number} publiceren`,
  publishText:
    'Je kunt daarna verder met het concept. Wat je nu publiceert, verandert daar niet door.',
  warningsTitle: (number) => `Versie ${number} publiceren met waarschuwingen?`,
  warningsText:
    'Er is nog niets gepubliceerd. Ga terug om de e-mail te wijzigen, of publiceer hem zoals hij is.',
  backToEmail: 'Terug',
  publishAnyway: 'Toch publiceren',
  noDefault: (fields, count) =>
    count === 1
      ? `${fields} heeft geen standaardtekst. Wie geen ${fields} heeft, krijgt daar een lege plek.`
      : `${fields} hebben geen standaardtekst. Wie daar niets heeft ingevuld, krijgt een lege plek.`,
  tooLargeForGmail: (size, isMarketing) =>
    `Deze e-mail is ${size} KB. Gmail kapt het einde af boven ongeveer 102 KB, dus misschien zien mensen ${isMarketing ? 'de link om uit te schrijven niet' : 'niet alles'}.`,
  openLink: (field, forms, count) =>
    count === 1
      ? `${field} bepaalt waar een link heen gaat, en iedereen kan dat invullen met het formulier ${forms}. Iemand kan de link dus een zelfgekozen website laten openen.`
      : `${field} bepaalt waar een link heen gaat, en iedereen kan dat invullen met de formulieren ${forms}. Iemand kan de link dus een zelfgekozen website laten openen.`,
  goToPlace: (place) => `Ga naar ${place}`,
  whatIsNew: 'Wat er nieuw is',
  whatIsNewHint: 'Als je wilt, voor wie later naar de versies kijkt.',
  published: (number) => `Versie ${number} is gepubliceerd`,
  nothingNew: 'Er is niets gewijzigd sinds de laatste versie',

  noVersions: 'Nog geen versies',
  noVersionsText: 'Publiceer het concept om de eerste te maken.',
  open: 'Openen',
  compare: 'Vergelijken',
  compareTitle: 'Versies vergelijken',
  compareWithDraft: 'Vergelijken met het concept',
  one: 'De ene versie',
  other: 'De andere versie',
  putBack: 'Terugzetten als concept',
  putBackTitle: (number) => `Versie ${number} terugzetten?`,
  putBackText: (number) =>
    `Het concept wordt hetzelfde als versie ${number}. Wat je sinds de laatste versie in het concept hebt gewijzigd, ben je kwijt. Alle versies blijven.`,
  putBackDone: (number) => `Het concept is nu hetzelfde als versie ${number}`,

  shown: 'Welke',
  shownFor: 'Ingevuld voor',
  sample: (name) => `${name}, een voorbeeld`,
  nobody: 'Iemand van wie je niets weet',
  mergeTags: 'Niemand, toon de merge tags',
  aContact: 'Een contact',
  contact: 'Contact',
  findContact: 'Contact zoeken',
  width: 'Breedte',
  computer: 'Computer',
  phone: 'Telefoon',
  previewOf: (what) => `Voorbeeld van ${what.toLowerCase()}`,
  copyHtml: 'HTML kopiëren',
  htmlCopied: 'De HTML is gekopieerd',
  htmlCopiedText: 'In de merge tags staat de tekst voor als ze leeg zijn.',
  htmlOf: 'De HTML van deze e-mail',

  sendTest: 'Test sturen',
  testText: (name) =>
    `De e-mail is ingevuld voor ${name}, een verzonnen persoon. Het onderwerp begint met [Test].`,
  sendTo: 'Sturen naar',
  sendIt: 'Sturen',
  testSent: (email) => `De test is naar ${email} gestuurd`,
  cannotTest:
    'Vocator kan nog geen e-mail versturen. Een beheerder stelt dat in onder Instellingen, E-mail.',

  inPage: {
    howToMove:
      'Sleep een blok om het te verplaatsen, ook naast een ander blok. Met het toetsenbord gebruik je Alt en de pijltjestoetsen.',
    email: 'Pagina',
    emailSettings: 'Stijl van de pagina',
    blocksEmpty: 'Er staat nog niets op deze pagina.',
    detailsLimit: '',
    unknownTag: (tag) =>
      `${tag} werkt niet op een pagina. Kies een andere merge tag, of verwijder deze.`,
    widthHint:
      'Hoe breed de inhoud hoogstens wordt. Op een telefoon is die zo breed als het scherm.',
    badWidth: 'Kies een breedte van 320 tot 1600 px.',
  },
};

export const emailWords = { en, nl };
