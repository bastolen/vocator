import { plural } from '@vocator/ui-kit';

import type { Kind } from '../../server/src/activity.ts';
import type { OpensWay } from '../../server/src/email-following.ts';
import { countKinds, theKind } from './bin/words.ts';

interface KindWords {
  /** In the filter. */
  label: string;
  /** What someone reads. `who` did it, and `what` is the person or thing it was about. */
  sentence: (who: string, what: string, details: Record<string, unknown>) => string;
}

/** The words of the activity log. Every kind of the server needs them. */
const countryIn = (language: string, code: string) =>
  new Intl.DisplayNames(language, { type: 'region' }).of(code);

const opens: Record<OpensWay, string> = {
  person: 'per person',
  totals: 'only totals',
  off: 'off',
};
const opensNl: typeof opens = { person: 'per persoon', totals: 'alleen totalen', off: 'uit' };

const en = {
  intro: (days: number) =>
    `Who signed in and who changed what. Vocator deletes this after ${plural('en', days, { one: '1 day', other: `${days} days` })}.`,
  person: 'Person',
  everyone: 'Everyone',
  deletedPerson: 'Deleted',
  kind: 'What',
  everything: 'Everything',
  period: 'When',
  periods: {
    all: 'The whole period',
    today: 'Today',
    week: 'The last 7 days',
    days: 'Choose the days',
  },
  from: 'From',
  until: 'Up to and including',
  nothingYet: 'Nothing has happened yet',
  nothingYetText: 'You will see here who signs in and who changes something.',
  nothingFound: 'Nothing found',
  nothingFoundText: 'Choose another person, period or kind of activity.',
  clearFilters: 'Show everything',
  showOlder: 'Show older activity',
  noOlder: 'There is nothing older.',
  shown: (count: number, shown: string) =>
    plural('en', count, { one: `${shown} line shown`, other: `${shown} lines shown` }),
  /** In the place of a name, for a command on the server. */
  onServer: 'Someone on the server',
  address: (address: string) => `IP address ${address}`,
  changed: (field: string, from: string, to: string) => `${field}: from ${from} to ${to}`,
  fact: (field: string, value: string) => `${field}: ${value}`,
  nothing: 'nothing',
  yes: 'yes',
  no: 'no',
  fields: {
    name: 'Name',
    email: 'Email',
    role: 'Role',
    description: 'What it is for',
    byEmail: 'Sent by email',
    version: 'Version',
    signedIn: 'By someone who was already signed in',
    step: 'Second step',
    passkey: 'Passkey',
    sessions: 'Devices',
    added: 'Added',
    removed: 'Removed',
    source: 'Read from',
    note: 'What is new',
    copyOf: 'Copy of',
    to: 'To',
    alt: 'Alt text',
    template: 'Template',
    synced: 'Synced',
    emails: 'Emails that changed',
    pages: 'Landing pages that changed',
    perMinute: 'Requests per minute',
    roles: 'Roles it may give',
    lastDay: 'Last day',
    addresses: 'Only from some IP addresses',
    oldKeyStays: 'The old key works for 24 more hours',
    access: 'Connects with',
    returnAddresses: 'Return addresses',
    link: 'Address',
    places: 'Places in the email',
    patterns: 'Synced patterns',
    items: 'Items',
    plugin: 'Plugin',
  } as Record<string, string>,
  /** What someone used besides their password. */
  steps: { app: 'authenticator app', email: 'code by email', backup: 'backup code' } as Record<
    string,
    string
  >,
  groups: {
    login: 'Signing in',
    password: 'Passwords',
    step: 'Second step',
    passkey: 'Passkeys',
    user: 'Users',
    request: 'Email change requests',
    role: 'Roles',
    access: 'IP addresses',
    email: 'Emails',
    picture: 'Pictures',
    theme: 'Themes',
    template: 'Templates',
    mail: 'Email',
    'test-mode': 'Test mode',
    general: 'General settings',
    pattern: 'Patterns',
    form: 'Forms',
    contact: 'Contacts',
    duplicates: 'Duplicate rules',
    field: 'Contact fields',
    score: 'Scores',
    segment: 'Segments',
    category: 'Categories',
    bin: 'Bin',
    app: 'API',
    plugin: 'Plugins',
  } as Record<string, string>,
  kinds: {
    'login.in': { label: 'Signed in', sentence: (who) => `${who} signed in` },
    'login.passkey': {
      label: 'Signed in with a passkey',
      sentence: (who) => `${who} signed in with a passkey`,
    },
    'login.failed': {
      label: 'Failed attempts',
      sentence: (_who, what, { attempts, signedIn }) =>
        signedIn
          ? `${attempts} wrong passwords or codes in a row for ${what}`
          : `${attempts} failed attempts to sign in as ${what}`,
    },
    'login.out': { label: 'Signed out', sentence: (who) => `${who} signed out` },
    'login.ended': {
      label: 'Signed out elsewhere',
      sentence: (who) => `${who} signed out on other devices`,
    },
    'password.changed': {
      label: 'Password changed',
      sentence: (who, what) =>
        what ? `${who} changed the password of ${what}` : `${who} changed their password`,
    },
    'password.asked': {
      label: 'Forgot a password',
      sentence: (_who, what) => `Someone asked for a new password for ${what}`,
    },
    'password.link': {
      label: 'Link made',
      sentence: (who, what) => `${who} made a link for ${what} to choose a password`,
    },
    'password.reset': {
      label: 'New password with a link',
      sentence: (who) => `${who} chose a new password with a link`,
    },
    'step.on': {
      label: 'Second step added',
      sentence: (who) => `${who} added a second step for signing in`,
    },
    'step.off': {
      label: 'Second step removed',
      sentence: (who) => `${who} removed a second step for signing in`,
    },
    'step.reset': {
      label: 'Second step reset',
      sentence: (who, what) => `${who} reset the second step of ${what}`,
    },
    'step.codes': {
      label: 'New backup codes',
      sentence: (who) => `${who} made new backup codes`,
    },
    'passkey.added': { label: 'Passkey added', sentence: (who) => `${who} added a passkey` },
    'passkey.renamed': {
      label: 'Passkey renamed',
      sentence: (who) => `${who} renamed a passkey`,
    },
    'passkey.removed': {
      label: 'Passkey removed',
      sentence: (who) => `${who} removed a passkey`,
    },
    'user.first': {
      label: 'First administrator',
      sentence: (who) => `${who} set up this Vocator and is the first administrator`,
    },
    'user.admin': {
      label: 'Administrator made on the server',
      sentence: (who, what) => `${who} made ${what} an administrator`,
    },
    'user.invited': {
      label: 'Invited',
      sentence: (who, what) => `${who} invited ${what}`,
    },
    'user.joined': {
      label: 'Accepted an invitation',
      sentence: (who) => `${who} accepted the invitation and chose a password`,
    },
    'user.changed': {
      label: 'Name or email changed',
      sentence: (who, what) =>
        what ? `${who} changed the details of ${what}` : `${who} changed their own details`,
    },
    'user.role': {
      label: 'Role given',
      sentence: (who, what) => `${who} changed the role of ${what}`,
    },
    'user.off': { label: 'Switched off', sentence: (who, what) => `${who} switched ${what} off` },
    'user.on': { label: 'Switched on', sentence: (who, what) => `${who} switched ${what} on` },
    'user.deleted': { label: 'User deleted', sentence: (who, what) => `${who} deleted ${what}` },
    'request.made': {
      label: 'Email change requested',
      sentence: (who) => `${who} requested an email change`,
    },
    'request.withdrawn': {
      label: 'Request withdrawn',
      sentence: (who) => `${who} withdrew their request for an email change`,
    },
    'request.approved': {
      label: 'Request approved',
      sentence: (who, what) =>
        what
          ? `${who} approved the email change of ${what}`
          : `${who} approved their own email change`,
    },
    'request.declined': {
      label: 'Request declined',
      sentence: (who, what) =>
        what
          ? `${who} declined the email change of ${what}`
          : `${who} declined their own email change`,
    },
    'role.made': {
      label: 'Role made',
      sentence: (who, what) => `${who} made the role ${what}`,
    },
    'role.changed': {
      label: 'Role changed',
      sentence: (who, what) => `${who} changed the role ${what}`,
    },
    'role.deleted': {
      label: 'Role deleted',
      sentence: (who, what) => `${who} deleted the role ${what}`,
    },
    'access.on': {
      label: 'List of IP addresses switched on',
      sentence: (who) => `${who} switched the list of IP addresses on`,
    },
    'access.off': {
      label: 'List of IP addresses switched off',
      sentence: (who) => `${who} switched the list of IP addresses off`,
    },
    'access.list': {
      label: 'List of IP addresses changed',
      sentence: (who) => `${who} changed which IP addresses can open Vocator`,
    },
    'access.source': {
      label: 'Source of IP addresses changed',
      sentence: (who) => `${who} changed where Vocator reads the IP address of visitors`,
    },
    'email.made': { label: 'Email made', sentence: (who, what) => `${who} made the email ${what}` },
    'email.copied': {
      label: 'Email copied',
      sentence: (who, what) => `${who} made the email ${what} as a copy`,
    },
    'email.published': {
      label: 'Email published',
      sentence: (who, what) => `${who} published a new version of the email ${what}`,
    },
    'email.restored': {
      label: 'Old version put back',
      sentence: (who, what) => `${who} put back an old version of the email ${what}`,
    },
    'email.tested': {
      label: 'Test sent',
      sentence: (who, what) => `${who} sent a test of the email ${what}`,
    },
    'email.sent': {
      label: 'Email sent to a contact',
      sentence: (who, what) => `${who} sent the email ${what} to a contact`,
    },
    'email.link-fixed': {
      label: 'Link in a sent email fixed',
      sentence: (who, what) => `${who} fixed a link in the sent email ${what}`,
    },
    'email.deleted': {
      label: 'Email deleted',
      sentence: (who, what) => `${who} deleted the email ${what}`,
    },
    'broadcast.sent': {
      label: 'Broadcast sent',
      sentence: (who, what) => `${who} started a broadcast of the email ${what}`,
    },
    'broadcast.planned': {
      label: 'Broadcast planned',
      sentence: (who, what) => `${who} planned a broadcast of the email ${what}`,
    },
    'broadcast.paused': {
      label: 'Broadcast paused',
      sentence: (who, what) => `${who} paused a broadcast of the email ${what}`,
    },
    'broadcast.continued': {
      label: 'Broadcast continued',
      sentence: (who, what) => `${who} continued a broadcast of the email ${what}`,
    },
    'broadcast.stopped': {
      label: 'Broadcast stopped',
      sentence: (who, what) => `${who} stopped a broadcast of the email ${what}`,
    },
    'picture.added': {
      label: 'Picture added',
      sentence: (who, what) => `${who} added the picture ${what}`,
    },
    'picture.changed': {
      label: 'Picture changed',
      sentence: (who, what) => `${who} changed the name or alt text of the picture ${what}`,
    },
    'picture.deleted': {
      label: 'Picture deleted',
      sentence: (who, what) => `${who} deleted the picture ${what}`,
    },
    'file.added': {
      label: 'File added to the library',
      sentence: (who, what) => `${who} added ${what} to the library`,
    },
    'file.changed': {
      label: 'File in the library changed',
      sentence: (who, what) => `${who} changed the name or alt text of ${what} in the library`,
    },
    'file.hidden': {
      label: 'Address of a file hidden',
      sentence: (who, what) => `${who} hid the address of ${what}`,
    },
    'file.shown': {
      label: 'Address of a file shown',
      sentence: (who, what) => `${who} gave ${what} an address with its name again`,
    },
    'file.deleted': {
      label: 'File in the library deleted',
      sentence: (who, what) => `${who} deleted ${what} from the library`,
    },
    'theme.added': {
      label: 'Theme uploaded',
      sentence: (who, what) => `${who} uploaded the theme ${what}`,
    },
    'theme.replaced': {
      label: 'Theme replaced',
      sentence: (who, what) => `${who} replaced the theme ${what} with a newer file`,
    },
    'theme.default': {
      label: 'Theme for everything new chosen',
      sentence: (who, what) => `${who} chose the theme ${what} for everything new`,
    },
    'theme.deleted': {
      label: 'Theme deleted',
      sentence: (who, what) => `${who} deleted the theme ${what}`,
    },
    'template.made': {
      label: 'Template saved',
      sentence: (who, what) => `${who} saved the template ${what}`,
    },
    'template.deleted': {
      label: 'Template deleted',
      sentence: (who, what) => `${who} deleted the template ${what}`,
    },
    'general.time-zone': {
      label: 'Time zone changed',
      sentence: (who, _, { from, to }) => `${who} changed the time zone from ${from} to ${to}`,
    },
    'general.country': {
      label: 'Default country changed',
      sentence: (who, _, { to }) =>
        to
          ? `${who} changed the default country for phone numbers to ${countryIn('en', String(to))}`
          : `${who} removed the default country for phone numbers`,
    },
    'general.form-websites': {
      label: 'Websites for forms changed',
      sentence: (who, _, { to }) =>
        to
          ? `${who} changed the websites that may show forms to ${to}`
          : `${who} let every website show forms`,
    },
    'general.allowed-hosts': {
      label: 'Allowed hosts changed',
      sentence: (who, _, { to }) =>
        to
          ? `${who} changed the hosts that Vocator may send data to: ${to}`
          : `${who} removed every host that Vocator may send data to`,
    },
    'tracking.on': {
      label: 'Website tracking switched on',
      sentence: (who) => `${who} switched on website tracking`,
    },
    'tracking.off': {
      label: 'Website tracking switched off',
      sentence: (who) => `${who} switched off website tracking`,
    },
    'tracking.websites': {
      label: 'Websites for tracking changed',
      sentence: (who, _, { to }) =>
        to
          ? `${who} changed the websites that may send views to ${to}`
          : `${who} removed every website that may send views`,
    },
    'tracking.own-views': {
      label: 'Automatic page views changed',
      sentence: (who, _, { to }) =>
        to
          ? `${who} switched off automatic page views for ${to}`
          : `${who} switched on automatic page views for every website`,
    },
    'tracking.mode': {
      label: 'Starting mode of website tracking changed',
      sentence: (who, _, { to }) =>
        to === 'off'
          ? `${who} let website tracking wait until a website allows it`
          : to === 'follow'
            ? `${who} let website tracking follow everyone without asking`
            : `${who} let website tracking count from the start`,
    },
    'tracking.ignored': {
      label: 'Left out IP addresses changed',
      sentence: (who) => `${who} changed the IP addresses that website tracking leaves out`,
    },
    'tracking.per-address': {
      label: 'Limit of website tracking changed',
      sentence: (who, _, { from, to }) =>
        `${who} changed the most views per minute from one IP address from ${from} to ${to}`,
    },
    'tracking.per-visitor': {
      label: 'Limit per visitor changed',
      sentence: (who, _, { from, to }) =>
        `${who} changed the most views per minute of one visitor from ${from} to ${to}`,
    },
    'tracking.visit-days': {
      label: 'How long visits stay changed',
      sentence: (who, _, { from, to }) =>
        `${who} changed how many days visits stay from ${from} to ${to}`,
    },
    'tracking.bottom': {
      label: 'Tracking of scrolling to the bottom of a page changed',
      sentence: (who, _, { to }) =>
        to === 'on'
          ? `${who} let website tracking store scrolling to the bottom of a page`
          : `${who} stopped website tracking from storing scrolling to the bottom of a page`,
    },
    'tracking.links': {
      label: 'Tracking of clicks on links to other websites changed',
      sentence: (who, _, { to }) =>
        to === 'on'
          ? `${who} let website tracking store clicks on links to other websites`
          : `${who} stopped website tracking from storing clicks on links to other websites`,
    },
    'tracking.downloads': {
      label: 'Tracking of downloads changed',
      sentence: (who, _, { to }) =>
        to === 'on'
          ? `${who} let website tracking store downloads`
          : `${who} stopped website tracking from storing downloads`,
    },
    'tracking.searches': {
      label: 'Tracking of searches on your websites changed',
      sentence: (who, _, { to }) =>
        to === 'on'
          ? `${who} let website tracking store searches on your websites`
          : `${who} stopped website tracking from storing searches on your websites`,
    },
    'tracking.search-words': {
      label: 'Tracking of what people search for changed',
      sentence: (who, _, { to }) =>
        to === 'on'
          ? `${who} let website tracking store what people search for`
          : `${who} stopped website tracking from storing what people search for`,
    },
    'tracking.key': {
      label: 'Key for signed-in customers made',
      sentence: (who) => `${who} made a new key for signed-in customers of websites`,
    },
    'tracking.key-deleted': {
      label: 'Key for signed-in customers deleted',
      sentence: (who) => `${who} deleted the key for signed-in customers of websites`,
    },
    'pages.address': {
      label: 'Address of landing pages changed',
      sentence: (who, _, { to }) =>
        to
          ? `${who} gave landing pages the address ${to}`
          : `${who} put landing pages back at the address of Vocator`,
    },
    'pages.tag-manager': {
      label: 'Tag manager on landing pages changed',
      sentence: (who) => `${who} changed the code of the tag manager on landing pages`,
    },
    'pages.tag-manager-deleted': {
      label: 'Tag manager on landing pages deleted',
      sentence: (who) => `${who} deleted the code of the tag manager on landing pages`,
    },
    'tracking.visitor-days': {
      label: 'How long anonymous contacts stay changed',
      sentence: (who, _, { from, to }) =>
        `${who} changed after how many days anonymous contacts go from ${from} to ${to}`,
    },
    'general.dot-on': {
      label: 'Dot turned on',
      sentence: (who) => `${who} turned Dot on`,
    },
    'general.dot-off': {
      label: 'Dot turned off for everyone',
      sentence: (who) => `${who} turned Dot off for everyone`,
    },
    'general.unsubscribe-line': {
      label: 'Line to unsubscribe changed',
      sentence: (who, _, { to }) =>
        to
          ? `${who} changed the line to unsubscribe to: ${to}`
          : `${who} put back the line to unsubscribe of Vocator`,
    },
    'mail.changed': {
      label: 'Email settings changed',
      sentence: (who) => `${who} changed how Vocator sends email`,
    },
    'mail.pace': {
      label: 'Sending speed changed',
      sentence: (who, _, { from, to }) =>
        `${who} changed the most emails per second from ${from} to ${to}`,
    },
    'mail.limit': {
      label: 'Frequency limit changed',
      sentence: (who, _, { emails, days }) =>
        emails === '0'
          ? `${who} turned the frequency limit off`
          : `${who} set the frequency limit to ${emails} marketing emails per person, days: ${days}`,
    },
    'test-mode.on': {
      label: 'Test mode turned on',
      sentence: (who, _, { allowed }) =>
        allowed
          ? `${who} turned on test mode. These can get email: ${allowed}`
          : `${who} turned on test mode, and nobody can get email`,
    },
    'test-mode.off': {
      label: 'Test mode turned off',
      sentence: (who, _, { campaigns, broadcasts }) =>
        campaigns === undefined
          ? `${who} turned off test mode`
          : `${who} turned off test mode. Paused campaigns: ${campaigns}. Paused broadcasts: ${broadcasts}`,
    },
    'test-mode.addresses': {
      label: 'Allowed addresses of test mode changed',
      sentence: (who, _, { to }) =>
        to
          ? `${who} changed who can get email in test mode: ${to}`
          : `${who} removed every address that can get email in test mode`,
    },
    'test-mode.data': {
      label: 'Data in test mode changed',
      sentence: (who, _, { to }) =>
        to === 'on'
          ? `${who} let test mode send data to other systems`
          : `${who} stopped data to other systems in test mode`,
    },
    'mail.following': {
      label: 'Opens and clicks changed',
      sentence: (who, _, { what, to }) =>
        what === 'clicks'
          ? `${who} turned following clicks in new emails ${to}`
          : `${who} set opens to ${opens[to as OpensWay] ?? to}`,
    },
    'mail.reports': {
      label: 'Reports of emails turned on',
      sentence: (who, what) => `${who} turned on the reports of ${what || 'the mail service'}`,
    },
    'mail.mailbox.changed': {
      label: 'Mailbox for bounces changed',
      sentence: (who, what, { address }) =>
        `${who} set the mailbox for bounces of ${what} to ${address}`,
    },
    'mail.mailbox.deleted': {
      label: 'Mailbox for bounces removed',
      sentence: (who, what) => `${who} removed the mailbox for bounces of ${what}`,
    },
    'mail.dkim': {
      label: 'Name of the DKIM record changed',
      sentence: (who, _, { to }) =>
        to
          ? `${who} changed the name of the DKIM record to ${to}`
          : `${who} removed the name of the DKIM record`,
    },
    'mail.warning': {
      label: 'Warning about the domain',
      sentence: (who, _, { part, domain, dismissed }) =>
        dismissed
          ? `${who} dismissed the warning about ${String(part).toUpperCase()} of ${domain}`
          : `${who} brought back the warning about ${String(part).toUpperCase()} of ${domain}`,
    },
    'mail.service.added': {
      label: 'Mail service added',
      sentence: (who, what) => `${who} added the mail service ${what}`,
    },
    'mail.service.changed': {
      label: 'Mail service changed',
      sentence: (who, what) => `${who} changed the mail service ${what}`,
    },
    'mail.service.deleted': {
      label: 'Mail service deleted',
      sentence: (who, what) => `${who} deleted the mail service ${what}`,
    },
    'mail.sender.added': {
      label: 'Sender added',
      sentence: (who, what) => `${who} added the sender ${what}`,
    },
    'mail.sender.changed': {
      label: 'Sender changed',
      sentence: (who, what) => `${who} changed the sender ${what}`,
    },
    'mail.sender.deleted': {
      label: 'Sender deleted',
      sentence: (who, what) => `${who} deleted the sender ${what}`,
    },
    'mail.sender.default': {
      label: 'Default sender changed',
      sentence: (who, what, { for: kind }) =>
        `${who} made ${what} the default for ${kind === 'marketing' ? 'marketing' : 'service emails'}`,
    },
    'pattern.made': {
      label: 'Pattern made',
      sentence: (who, what) => `${who} made the pattern ${what}`,
    },
    'pattern.renamed': {
      label: 'Pattern renamed',
      sentence: (who, what) => `${who} renamed the pattern ${what}`,
    },
    'pattern.published': {
      label: 'Pattern published',
      sentence: (who, what) => `${who} published the pattern ${what}`,
    },
    'pattern.link-fixed': {
      label: 'Link in a synced pattern fixed',
      sentence: (who, what) => `${who} fixed a link in the pattern ${what}`,
    },
    'pattern.discarded': {
      label: 'Changes to a pattern discarded',
      sentence: (who, what) => `${who} discarded the draft of the pattern ${what}`,
    },
    'pattern.deleted': {
      label: 'Pattern deleted',
      sentence: (who, what) => `${who} deleted the pattern ${what}`,
    },
    'form.made': {
      label: 'Form made',
      sentence: (who, what) => `${who} made the form ${what}`,
    },
    'form.copied': {
      label: 'Form copied',
      sentence: (who, what) => `${who} made the form ${what} as a copy`,
    },
    'form.renamed': {
      label: 'Form renamed',
      sentence: (who, what) => `${who} renamed the form ${what}`,
    },
    'form.described': {
      label: 'Description of a form changed',
      sentence: (who, what) => `${who} changed the description of the form ${what}`,
    },
    'form.published': {
      label: 'Form published',
      sentence: (who, what) => `${who} published the form ${what}`,
    },
    'form.own-html': {
      label: 'Own HTML for a form changed',
      sentence: (who, what, { ownHtml }) =>
        ownHtml
          ? `${who} turned on entries from own HTML for the form ${what}`
          : `${who} turned off entries from own HTML for the form ${what}`,
    },
    'form.discarded': {
      label: 'Changes to a form discarded',
      sentence: (who, what) => `${who} discarded the draft of the form ${what}`,
    },
    'form.deleted': {
      label: 'Form deleted',
      sentence: (who, what) => `${who} deleted the form ${what}`,
    },
    'entry.not-spam': {
      label: 'Entry is not spam',
      sentence: (who, what) => `${who} said that an entry of the form ${what} is not spam`,
    },
    'entry.deleted': {
      label: 'Entry deleted',
      sentence: (who, what) => `${who} deleted an entry of the form ${what}`,
    },
    'entry.exported': {
      label: 'Entries exported',
      sentence: (who, what, { entries }) =>
        `${who} exported ${plural('en', Number(entries), { one: '1 entry', other: `${Number(entries).toLocaleString('en')} entries` })} of the form ${what}`,
    },
    'entry.kept': {
      label: 'How long entries stay changed',
      sentence: (who, what, { days }) =>
        days
          ? `${who} chose that entries of the form ${what} are deleted after ${plural('en', Number(days), { one: '1 day', other: `${days} days` })}`
          : `${who} chose that entries of the form ${what} stay for good`,
    },
    'campaign.made': {
      label: 'Campaign made',
      sentence: (who, what) => `${who} made the campaign ${what}`,
    },
    'campaign.copied': {
      label: 'Campaign copied',
      sentence: (who, what) => `${who} made the campaign ${what} as a copy`,
    },
    'campaign.renamed': {
      label: 'Campaign renamed',
      sentence: (who, what) => `${who} renamed the campaign ${what}`,
    },
    'campaign.deleted': {
      label: 'Campaign deleted',
      sentence: (who, what) => `${who} deleted the campaign ${what}`,
    },
    'campaign.live': {
      label: 'Campaign put live',
      sentence: (who, what, { version }) =>
        `${who} put version ${version} of the campaign ${what} live`,
    },
    'campaign.stopped': {
      label: 'Campaign stopped',
      sentence: (who, what) => `${who} stopped the campaign ${what}`,
    },
    'campaign.planned': {
      label: 'Campaign planned',
      sentence: (who, what, { version }) =>
        `${who} planned when version ${version} of the campaign ${what} goes live`,
    },
    'campaign.unplanned': {
      label: 'Campaign not planned any more',
      sentence: (who, what, { version }) =>
        `${who} canceled that version ${version} of the campaign ${what} goes live`,
    },
    'campaign.live-planned': {
      label: 'Planned campaign put live',
      sentence: (_who, what, { version }) =>
        `Version ${version} of the campaign ${what} went live, as planned`,
    },
    'campaign.ended': {
      label: 'Campaign ended',
      sentence: (_who, what) => `The campaign ${what} stopped at its end date`,
    },
    'campaign.paused': {
      label: 'Campaign paused',
      sentence: (who, what) => `${who} paused the campaign ${what}`,
    },
    'campaign.paused-itself': {
      label: 'Campaign paused by itself',
      sentence: (_who, what, { failed }) =>
        `The campaign ${what} paused by itself, because a step did not work for ${failed} runs`,
    },
    'campaign.continued': {
      label: 'Campaign continued',
      sentence: (who, what) => `${who} continued the campaign ${what}`,
    },
    'campaign.failed-again': {
      label: 'Failed runs tried again',
      sentence: (who, what, { runs }) =>
        `${who} let ${runs === 1 ? '1 failed run' : `${runs} failed runs`} of the campaign ${what} try again`,
    },
    'campaign.failed-skipped': {
      label: 'Failed step skipped',
      sentence: (who, what, { runs }) =>
        `${who} skipped a failed step for ${runs === 1 ? '1 run' : `${runs} runs`} of the campaign ${what}`,
    },
    'campaign.failed-ended': {
      label: 'Failed runs ended',
      sentence: (who, what, { runs }) =>
        `${who} ended ${runs === 1 ? '1 failed run' : `${runs} failed runs`} of the campaign ${what}`,
    },
    'page.made': {
      label: 'Landing page made',
      sentence: (who, what) => `${who} made the landing page ${what}`,
    },
    'page.copied': {
      label: 'Landing page copied',
      sentence: (who, what) => `${who} made the landing page ${what} as a copy`,
    },
    'page.renamed': {
      label: 'Landing page renamed',
      sentence: (who, what) => `${who} renamed the landing page ${what}`,
    },
    'page.moved': {
      label: 'Address of a landing page changed',
      sentence: (who, what, { address }) =>
        `${who} changed the address of the landing page ${what} to /${(address as string[])[1]}`,
    },
    'page.published': {
      label: 'Landing page published',
      sentence: (who, what) => `${who} published the landing page ${what}`,
    },
    'page.unpublished': {
      label: 'Landing page unpublished',
      sentence: (who, what) => `${who} unpublished the landing page ${what}`,
    },
    'page.home': {
      label: 'Home page chosen',
      sentence: (who, what) => `${who} made the landing page ${what} the home page`,
    },
    'page.not-home': {
      label: 'Home page removed',
      sentence: (who, what) => `${who} stopped using the landing page ${what} as the home page`,
    },
    'page.discarded': {
      label: 'Changes to a landing page discarded',
      sentence: (who, what) => `${who} discarded the draft of the landing page ${what}`,
    },
    'page.deleted': {
      label: 'Landing page deleted',
      sentence: (who, what) => `${who} deleted the landing page ${what}`,
    },
    'contact.deleted': {
      label: 'Contacts deleted',
      sentence: (who, _what, { contacts }) =>
        `${who} deleted ${plural('en', Number(contacts), { one: '1 contact', other: `${contacts} contacts` })}`,
    },
    'contact.visits': {
      label: 'Visits of a contact deleted',
      sentence: (who) => `${who} deleted the website visits of a contact`,
    },
    'contact.blocked': {
      label: 'Contact blocked',
      sentence: (who) => `${who} put a contact on do not contact`,
    },
    'contact.unblocked': {
      label: 'Contact no longer blocked',
      sentence: (who) => `${who} took a contact off do not contact`,
    },
    'contact.merged': {
      label: 'Contacts merged',
      sentence: (who) => `${who} merged two contacts`,
    },
    'contact.imported': {
      label: 'Contacts imported',
      sentence: (who, _what, { contacts }) =>
        `${who} imported ${plural('en', Number(contacts), { one: '1 contact', other: `${Number(contacts).toLocaleString('en')} contacts` })}`,
    },
    'contact.exported': {
      label: 'Contacts exported',
      sentence: (who, _what, { contacts }) =>
        `${who} exported ${plural('en', Number(contacts), { one: '1 contact', other: `${Number(contacts).toLocaleString('en')} contacts` })}`,
    },
    'field.made': {
      label: 'Contact field added',
      sentence: (who, what) => `${who} added the contact field ${what}`,
    },
    'field.changed': {
      label: 'Contact field changed',
      sentence: (who, what) => `${who} changed the contact field ${what}`,
    },
    'field.deleted': {
      label: 'Contact field deleted',
      sentence: (who, what) => `${who} deleted the contact field ${what}`,
    },
    'field.restored': {
      label: 'Contact field restored',
      sentence: (who, what) => `${who} restored the contact field ${what}`,
    },
    'field.erased': {
      label: 'Contact field erased',
      sentence: (who, what) => `${who} erased the values of the contact field ${what}`,
    },
    'field.moved': {
      label: 'Contact field moved',
      sentence: (who, what, { group }) =>
        `${who} moved the contact field ${what} to the group “${group || 'Details'}”`,
    },
    'field-group.made': {
      label: 'Group of contact fields added',
      sentence: (who, what) => `${who} added the group of contact fields ${what}`,
    },
    'field-group.renamed': {
      label: 'Group of contact fields renamed',
      sentence: (who, what) => `${who} renamed a group of contact fields to ${what}`,
    },
    'field-group.deleted': {
      label: 'Group of contact fields deleted',
      sentence: (who, what) => `${who} deleted the group of contact fields ${what}`,
    },
    'duplicates.made': {
      label: 'Duplicate rule added',
      sentence: (who, what) => `${who} added the duplicate rule ${what}`,
    },
    'duplicates.changed': {
      label: 'Duplicate rule changed',
      sentence: (who, what) => `${who} changed the duplicate rule ${what}`,
    },
    'duplicates.deleted': {
      label: 'Duplicate rule deleted',
      sentence: (who, what) => `${who} deleted the duplicate rule ${what}`,
    },
    'score.made': {
      label: 'Score made',
      sentence: (who, what) => `${who} made the score ${what}`,
    },
    'score.changed': {
      label: 'Score changed',
      sentence: (who, what) => `${who} changed the score ${what}`,
    },
    'score.deleted': {
      label: 'Score deleted',
      sentence: (who, what) => `${who} deleted the score ${what}`,
    },
    'segment.made': {
      label: 'Segment made',
      sentence: (who, what) => `${who} made the segment ${what}`,
    },
    'segment.changed': {
      label: 'Segment changed',
      sentence: (who, what) => `${who} changed the segment ${what}`,
    },
    'segment.copied': {
      label: 'Segment copied',
      sentence: (who, what, { copyOf }) => `${who} made the segment ${what} as a copy of ${copyOf}`,
    },
    'segment.deleted': {
      label: 'Segment deleted',
      sentence: (who, what) => `${who} deleted the segment ${what}`,
    },
    'category.made': {
      label: 'Category made',
      sentence: (who, what) => `${who} made the category ${what}`,
    },
    'category.changed': {
      label: 'Category changed',
      sentence: (who, what) => `${who} changed the category ${what}`,
    },
    'category.deleted': {
      label: 'Category deleted',
      sentence: (who, what) => `${who} deleted the category ${what}`,
    },
    'category.added': {
      label: 'Items added to a category',
      sentence: (who, what) => `${who} added items to the category ${what}`,
    },
    'category.removed': {
      label: 'Items removed from a category',
      sentence: (who, what) => `${who} removed items from the category ${what}`,
    },
    'bin.restored': {
      label: 'Restored from the bin',
      sentence: (who, what, details) =>
        `${who} restored ${theKind('en', details)} ${what} from the bin`,
    },
    'bin.erased': {
      label: 'Deleted for good',
      sentence: (who, what, details) => `${who} deleted ${theKind('en', details)} ${what} for good`,
    },
    'bin.cleaned': {
      label: 'Bin cleaned up',
      sentence: (_who, _what, { counts }) =>
        `Deleted for good after 30 days in the bin: ${countKinds('en', counts)}`,
    },
    'app.made': {
      label: 'App made',
      sentence: (who, what) => `${who} made the app ${what} for the API`,
    },
    'app.changed': {
      label: 'App changed',
      sentence: (who, what) => `${who} changed the app ${what}`,
    },
    'app.key': {
      label: 'New API key',
      sentence: (who, what) => `${who} made a new key for the app ${what}`,
    },
    'app.deleted': {
      label: 'App deleted',
      sentence: (who, what) => `${who} deleted the app ${what}`,
    },
    'app.connected': {
      label: 'App connected',
      sentence: (who, what) => `${who} connected the app ${what}`,
    },
    'app.disconnected': {
      label: 'App disconnected',
      sentence: (who, what) => `${who} disconnected the app ${what}`,
    },
    'plugin.added': {
      label: 'Plugin added',
      sentence: (_who, what) => `The plugin ${what} was added`,
    },
    'plugin.updated': {
      label: 'Plugin updated',
      sentence: (_who, what) => `The plugin ${what} was updated`,
    },
    'plugin.removed': {
      label: 'Plugin removed',
      sentence: (_who, what) => `The plugin ${what} was removed`,
    },
  } satisfies Record<Kind, KindWords> as Record<string, KindWords>,
};

const nl: typeof en = {
  intro: (days) =>
    `Wie er inlogde en wie wat wijzigde. Vocator verwijdert dit na ${plural('nl', days, { one: '1 dag', other: `${days} dagen` })}.`,
  person: 'Persoon',
  everyone: 'Iedereen',
  deletedPerson: 'Verwijderd',
  kind: 'Wat',
  everything: 'Alles',
  period: 'Wanneer',
  periods: {
    all: 'De hele periode',
    today: 'Vandaag',
    week: 'De laatste 7 dagen',
    days: 'Dagen kiezen',
  },
  from: 'Vanaf',
  until: 'Tot en met',
  nothingYet: 'Er is nog niets gebeurd',
  nothingYetText: 'Je ziet hier wie er inlogt en wie iets wijzigt.',
  nothingFound: 'Niets gevonden',
  nothingFoundText: 'Kies een andere persoon, periode of soort activiteit.',
  clearFilters: 'Alles tonen',
  showOlder: 'Oudere activiteit tonen',
  noOlder: 'Er is niets ouders.',
  shown: (count, shown) =>
    plural('nl', count, { one: `${shown} regel getoond`, other: `${shown} regels getoond` }),
  onServer: 'Iemand op de server',
  address: (address) => `IP-adres ${address}`,
  changed: (field, from, to) => `${field}: van ${from} naar ${to}`,
  fact: (field, value) => `${field}: ${value}`,
  nothing: 'niets',
  yes: 'ja',
  no: 'nee',
  fields: {
    name: 'Naam',
    email: 'E-mail',
    role: 'Rol',
    description: 'Waar de rol voor is',
    byEmail: 'Per e-mail gestuurd',
    version: 'Versie',
    signedIn: 'Door iemand die al was ingelogd',
    step: 'Tweede stap',
    passkey: 'Passkey',
    sessions: 'Apparaten',
    added: 'Toegevoegd',
    removed: 'Verwijderd',
    source: 'Gelezen uit',
    note: 'Wat er nieuw is',
    copyOf: 'Kopie van',
    to: 'Aan',
    alt: 'Alt-tekst',
    template: 'Template',
    synced: 'Gesynchroniseerd',
    emails: 'E-mails die zijn gewijzigd',
    pages: 'Landingspagina’s die zijn gewijzigd',
    perMinute: 'Verzoeken per minuut',
    roles: 'Rollen die de app mag geven',
    lastDay: 'Laatste dag',
    addresses: 'Alleen vanaf bepaalde IP-adressen',
    oldKeyStays: 'De oude sleutel werkt nog 24 uur',
    access: 'Koppelt met',
    returnAddresses: 'Adressen om naar terug te gaan',
    link: 'Adres',
    places: 'Plekken in de e-mail',
    patterns: 'Gesynchroniseerde patronen',
    items: 'Items',
    plugin: 'Plugin',
  },
  steps: { app: 'authenticator-app', email: 'code per e-mail', backup: 'back-upcode' },
  groups: {
    login: 'Inloggen',
    password: 'Wachtwoorden',
    step: 'Tweede stap',
    passkey: 'Passkeys',
    user: 'Gebruikers',
    request: 'Aanvragen voor een ander e-mailadres',
    role: 'Rollen',
    access: 'IP-adressen',
    email: 'E-mails',
    picture: 'Afbeeldingen',
    theme: 'Thema’s',
    template: 'Templates',
    mail: 'E-mail',
    'test-mode': 'Testmodus',
    general: 'Algemene instellingen',
    pattern: 'Patronen',
    form: 'Formulieren',
    contact: 'Contacten',
    duplicates: 'Dubbele contacten',
    field: 'Contactvelden',
    score: 'Scores',
    segment: 'Segmenten',
    category: 'Categorieën',
    bin: 'Prullenbak',
    app: 'API',
    plugin: 'Plugins',
  },
  kinds: {
    'login.in': { label: 'Ingelogd', sentence: (who) => `${who} heeft ingelogd` },
    'login.passkey': {
      label: 'Ingelogd met een passkey',
      sentence: (who) => `${who} heeft ingelogd met een passkey`,
    },
    'login.failed': {
      label: 'Mislukte pogingen',
      sentence: (_who, what, { attempts, signedIn }) =>
        signedIn
          ? `${attempts} verkeerde wachtwoorden of codes achter elkaar voor ${what}`
          : `${attempts} mislukte pogingen om in te loggen als ${what}`,
    },
    'login.out': { label: 'Uitgelogd', sentence: (who) => `${who} heeft uitgelogd` },
    'login.ended': {
      label: 'Elders uitgelogd',
      sentence: (who) => `${who} heeft uitgelogd op andere apparaten`,
    },
    'password.changed': {
      label: 'Wachtwoord gewijzigd',
      sentence: (who, what) =>
        what
          ? `${who} heeft het wachtwoord van ${what} gewijzigd`
          : `${who} heeft het eigen wachtwoord gewijzigd`,
    },
    'password.asked': {
      label: 'Wachtwoord vergeten',
      sentence: (_who, what) => `Iemand vroeg om een nieuw wachtwoord voor ${what}`,
    },
    'password.link': {
      label: 'Link gemaakt',
      sentence: (who, what) =>
        `${who} heeft een link gemaakt waarmee ${what} een wachtwoord kan kiezen`,
    },
    'password.reset': {
      label: 'Nieuw wachtwoord met een link',
      sentence: (who) => `${who} heeft met een link een nieuw wachtwoord gekozen`,
    },
    'step.on': {
      label: 'Tweede stap toegevoegd',
      sentence: (who) => `${who} heeft een tweede stap voor het inloggen toegevoegd`,
    },
    'step.off': {
      label: 'Tweede stap verwijderd',
      sentence: (who) => `${who} heeft een tweede stap voor het inloggen verwijderd`,
    },
    'step.reset': {
      label: 'Tweede stap gereset',
      sentence: (who, what) => `${who} heeft de tweede stap van ${what} gereset`,
    },
    'step.codes': {
      label: 'Nieuwe back-upcodes',
      sentence: (who) => `${who} heeft nieuwe back-upcodes gemaakt`,
    },
    'passkey.added': {
      label: 'Passkey toegevoegd',
      sentence: (who) => `${who} heeft een passkey toegevoegd`,
    },
    'passkey.renamed': {
      label: 'Passkey hernoemd',
      sentence: (who) => `${who} heeft een passkey hernoemd`,
    },
    'passkey.removed': {
      label: 'Passkey verwijderd',
      sentence: (who) => `${who} heeft een passkey verwijderd`,
    },
    'user.first': {
      label: 'Eerste beheerder',
      sentence: (who) => `${who} heeft deze Vocator ingesteld en is de eerste beheerder`,
    },
    'user.admin': {
      label: 'Beheerder gemaakt op de server',
      sentence: (who, what) => `${who} heeft ${what} beheerder gemaakt`,
    },
    'user.invited': {
      label: 'Uitgenodigd',
      sentence: (who, what) => `${who} heeft ${what} uitgenodigd`,
    },
    'user.joined': {
      label: 'Uitnodiging gebruikt',
      sentence: (who) => `${who} heeft de uitnodiging gebruikt en een wachtwoord gekozen`,
    },
    'user.changed': {
      label: 'Naam of e-mail gewijzigd',
      sentence: (who, what) =>
        what
          ? `${who} heeft de gegevens van ${what} gewijzigd`
          : `${who} heeft de eigen gegevens gewijzigd`,
    },
    'user.role': {
      label: 'Rol gegeven',
      sentence: (who, what) => `${who} heeft de rol van ${what} gewijzigd`,
    },
    'user.off': {
      label: 'Uitgeschakeld',
      sentence: (who, what) => `${who} heeft ${what} uitgeschakeld`,
    },
    'user.on': {
      label: 'Ingeschakeld',
      sentence: (who, what) => `${who} heeft ${what} ingeschakeld`,
    },
    'user.deleted': {
      label: 'Gebruiker verwijderd',
      sentence: (who, what) => `${who} heeft ${what} verwijderd`,
    },
    'request.made': {
      label: 'Ander e-mailadres aangevraagd',
      sentence: (who) => `${who} heeft een ander e-mailadres aangevraagd`,
    },
    'request.withdrawn': {
      label: 'Aanvraag ingetrokken',
      sentence: (who) => `${who} heeft de aanvraag voor een ander e-mailadres ingetrokken`,
    },
    'request.approved': {
      label: 'Aanvraag goedgekeurd',
      sentence: (who, what) =>
        what
          ? `${who} heeft het nieuwe e-mailadres van ${what} goedgekeurd`
          : `${who} heeft het eigen nieuwe e-mailadres goedgekeurd`,
    },
    'request.declined': {
      label: 'Aanvraag afgewezen',
      sentence: (who, what) =>
        what
          ? `${who} heeft het nieuwe e-mailadres van ${what} afgewezen`
          : `${who} heeft het eigen nieuwe e-mailadres afgewezen`,
    },
    'role.made': {
      label: 'Rol gemaakt',
      sentence: (who, what) => `${who} heeft de rol ${what} gemaakt`,
    },
    'role.changed': {
      label: 'Rol gewijzigd',
      sentence: (who, what) => `${who} heeft de rol ${what} gewijzigd`,
    },
    'role.deleted': {
      label: 'Rol verwijderd',
      sentence: (who, what) => `${who} heeft de rol ${what} verwijderd`,
    },
    'access.on': {
      label: 'Lijst met IP-adressen ingeschakeld',
      sentence: (who) => `${who} heeft de lijst met IP-adressen ingeschakeld`,
    },
    'access.off': {
      label: 'Lijst met IP-adressen uitgeschakeld',
      sentence: (who) => `${who} heeft de lijst met IP-adressen uitgeschakeld`,
    },
    'access.list': {
      label: 'Lijst met IP-adressen gewijzigd',
      sentence: (who) => `${who} heeft gewijzigd welke IP-adressen Vocator kunnen openen`,
    },
    'access.source': {
      label: 'Bron van IP-adressen gewijzigd',
      sentence: (who) => `${who} heeft gewijzigd waar Vocator het IP-adres van bezoekers leest`,
    },
    'email.made': {
      label: 'E-mail gemaakt',
      sentence: (who, what) => `${who} heeft de e-mail ${what} gemaakt`,
    },
    'email.copied': {
      label: 'E-mail gekopieerd',
      sentence: (who, what) => `${who} heeft de e-mail ${what} gemaakt als kopie`,
    },
    'email.published': {
      label: 'E-mail gepubliceerd',
      sentence: (who, what) => `${who} heeft een nieuwe versie van de e-mail ${what} gepubliceerd`,
    },
    'email.restored': {
      label: 'Oude versie teruggezet',
      sentence: (who, what) => `${who} heeft een oude versie van de e-mail ${what} teruggezet`,
    },
    'email.tested': {
      label: 'Test gestuurd',
      sentence: (who, what) => `${who} heeft een test van de e-mail ${what} gestuurd`,
    },
    'email.sent': {
      label: 'E-mail verstuurd naar een contact',
      sentence: (who, what) => `${who} heeft de e-mail ${what} naar een contact verstuurd`,
    },
    'email.link-fixed': {
      label: 'Link in een verstuurde e-mail hersteld',
      sentence: (who, what) => `${who} heeft een link in de verstuurde e-mail ${what} hersteld`,
    },
    'email.deleted': {
      label: 'E-mail verwijderd',
      sentence: (who, what) => `${who} heeft de e-mail ${what} verwijderd`,
    },
    'broadcast.sent': {
      label: 'Broadcast verstuurd',
      sentence: (who, what) => `${who} is een broadcast van de e-mail ${what} begonnen`,
    },
    'broadcast.planned': {
      label: 'Broadcast gepland',
      sentence: (who, what) => `${who} heeft een broadcast van de e-mail ${what} gepland`,
    },
    'broadcast.paused': {
      label: 'Broadcast gepauzeerd',
      sentence: (who, what) => `${who} heeft een broadcast van de e-mail ${what} gepauzeerd`,
    },
    'broadcast.continued': {
      label: 'Broadcast hervat',
      sentence: (who, what) => `${who} heeft een broadcast van de e-mail ${what} hervat`,
    },
    'broadcast.stopped': {
      label: 'Broadcast gestopt',
      sentence: (who, what) => `${who} heeft een broadcast van de e-mail ${what} gestopt`,
    },
    'picture.added': {
      label: 'Afbeelding toegevoegd',
      sentence: (who, what) => `${who} heeft de afbeelding ${what} toegevoegd`,
    },
    'picture.changed': {
      label: 'Afbeelding gewijzigd',
      sentence: (who, what) =>
        `${who} heeft de naam of alt-tekst van de afbeelding ${what} gewijzigd`,
    },
    'picture.deleted': {
      label: 'Afbeelding verwijderd',
      sentence: (who, what) => `${who} heeft de afbeelding ${what} verwijderd`,
    },
    'file.added': {
      label: 'Bestand aan de bibliotheek toegevoegd',
      sentence: (who, what) => `${who} heeft ${what} aan de bibliotheek toegevoegd`,
    },
    'file.changed': {
      label: 'Bestand in de bibliotheek gewijzigd',
      sentence: (who, what) =>
        `${who} heeft de naam of alt-tekst van ${what} in de bibliotheek gewijzigd`,
    },
    'file.hidden': {
      label: 'Adres van een bestand verborgen',
      sentence: (who, what) => `${who} heeft het adres van ${what} verborgen`,
    },
    'file.shown': {
      label: 'Adres van een bestand getoond',
      sentence: (who, what) => `${who} heeft ${what} weer een adres met de naam erin gegeven`,
    },
    'file.deleted': {
      label: 'Bestand uit de bibliotheek verwijderd',
      sentence: (who, what) => `${who} heeft ${what} uit de bibliotheek verwijderd`,
    },
    'theme.added': {
      label: 'Thema geüpload',
      sentence: (who, what) => `${who} heeft het thema ${what} geüpload`,
    },
    'theme.replaced': {
      label: 'Thema vervangen',
      sentence: (who, what) => `${who} heeft het thema ${what} vervangen door een nieuwer bestand`,
    },
    'theme.default': {
      label: 'Thema voor alles wat nieuw is gekozen',
      sentence: (who, what) => `${who} heeft het thema ${what} gekozen voor alles wat nieuw is`,
    },
    'theme.deleted': {
      label: 'Thema verwijderd',
      sentence: (who, what) => `${who} heeft het thema ${what} verwijderd`,
    },
    'template.made': {
      label: 'Template opgeslagen',
      sentence: (who, what) => `${who} heeft de template ${what} opgeslagen`,
    },
    'template.deleted': {
      label: 'Template verwijderd',
      sentence: (who, what) => `${who} heeft de template ${what} verwijderd`,
    },
    'general.time-zone': {
      label: 'Tijdzone gewijzigd',
      sentence: (who, _, { from, to }) =>
        `${who} heeft de tijdzone gewijzigd van ${from} naar ${to}`,
    },
    'general.country': {
      label: 'Standaardland gewijzigd',
      sentence: (who, _, { to }) =>
        to
          ? `${who} heeft het standaardland voor telefoonnummers gewijzigd naar ${countryIn('nl', String(to))}`
          : `${who} heeft het standaardland voor telefoonnummers verwijderd`,
    },
    'general.form-websites': {
      label: 'Websites voor formulieren gewijzigd',
      sentence: (who, _, { to }) =>
        to
          ? `${who} heeft de websites die formulieren mogen tonen gewijzigd naar ${to}`
          : `${who} heeft elke website toegestaan om formulieren te tonen`,
    },
    'general.allowed-hosts': {
      label: 'Toegestane hosts gewijzigd',
      sentence: (who, _, { to }) =>
        to
          ? `${who} heeft gewijzigd naar welke hosts Vocator gegevens mag sturen: ${to}`
          : `${who} heeft alle hosts verwijderd waar Vocator gegevens naar mag sturen`,
    },
    'tracking.on': {
      label: 'Websitetracking aangezet',
      sentence: (who) => `${who} heeft websitetracking aangezet`,
    },
    'tracking.off': {
      label: 'Websitetracking uitgezet',
      sentence: (who) => `${who} heeft websitetracking uitgezet`,
    },
    'tracking.websites': {
      label: 'Websites voor tracking gewijzigd',
      sentence: (who, _, { to }) =>
        to
          ? `${who} heeft de websites die weergaven mogen sturen gewijzigd naar ${to}`
          : `${who} heeft alle websites verwijderd die weergaven mogen sturen`,
    },
    'tracking.own-views': {
      label: 'Automatische paginaweergaven gewijzigd',
      sentence: (who, _, { to }) =>
        to
          ? `${who} heeft automatische paginaweergaven uitgezet voor ${to}`
          : `${who} heeft automatische paginaweergaven aangezet voor elke website`,
    },
    'tracking.mode': {
      label: 'Beginstand van websitetracking gewijzigd',
      sentence: (who, _, { to }) =>
        to === 'off'
          ? `${who} laat websitetracking wachten tot een website het toestaat`
          : to === 'follow'
            ? `${who} laat websitetracking iedereen volgen zonder het te vragen`
            : `${who} laat websitetracking meteen tellen`,
    },
    'tracking.ignored': {
      label: 'Overgeslagen IP-adressen gewijzigd',
      sentence: (who) => `${who} heeft gewijzigd welke IP-adressen websitetracking overslaat`,
    },
    'tracking.per-address': {
      label: 'Limiet van websitetracking gewijzigd',
      sentence: (who, _, { from, to }) =>
        `${who} heeft het maximale aantal weergaven per minuut vanaf één IP-adres gewijzigd van ${from} naar ${to}`,
    },
    'tracking.per-visitor': {
      label: 'Limiet per bezoeker gewijzigd',
      sentence: (who, _, { from, to }) =>
        `${who} heeft het maximale aantal weergaven per minuut van één bezoeker gewijzigd van ${from} naar ${to}`,
    },
    'tracking.visit-days': {
      label: 'Bewaartijd van bezoeken gewijzigd',
      sentence: (who, _, { from, to }) =>
        `${who} heeft het aantal dagen dat bezoeken blijven gewijzigd van ${from} naar ${to}`,
    },
    'tracking.bottom': {
      label: 'Tracking van het scrollen tot onderaan een pagina gewijzigd',
      sentence: (who, _, { to }) =>
        to === 'on'
          ? `${who} laat websitetracking het scrollen tot onderaan een pagina opslaan`
          : `${who} laat websitetracking het scrollen tot onderaan een pagina niet meer opslaan`,
    },
    'tracking.links': {
      label: 'Tracking van klikken op links naar andere websites gewijzigd',
      sentence: (who, _, { to }) =>
        to === 'on'
          ? `${who} laat websitetracking klikken op links naar andere websites opslaan`
          : `${who} laat websitetracking klikken op links naar andere websites niet meer opslaan`,
    },
    'tracking.downloads': {
      label: 'Tracking van downloads gewijzigd',
      sentence: (who, _, { to }) =>
        to === 'on'
          ? `${who} laat websitetracking downloads opslaan`
          : `${who} laat websitetracking downloads niet meer opslaan`,
    },
    'tracking.searches': {
      label: 'Tracking van zoekopdrachten op je websites gewijzigd',
      sentence: (who, _, { to }) =>
        to === 'on'
          ? `${who} laat websitetracking zoekopdrachten op je websites opslaan`
          : `${who} laat websitetracking zoekopdrachten op je websites niet meer opslaan`,
    },
    'tracking.search-words': {
      label: 'Tracking van waar mensen op zoeken gewijzigd',
      sentence: (who, _, { to }) =>
        to === 'on'
          ? `${who} laat websitetracking waar mensen op zoeken opslaan`
          : `${who} laat websitetracking waar mensen op zoeken niet meer opslaan`,
    },
    'tracking.key': {
      label: 'Sleutel voor ingelogde klanten gemaakt',
      sentence: (who) =>
        `${who} heeft een nieuwe sleutel gemaakt voor ingelogde klanten van websites`,
    },
    'tracking.key-deleted': {
      label: 'Sleutel voor ingelogde klanten verwijderd',
      sentence: (who) => `${who} heeft de sleutel voor ingelogde klanten van websites verwijderd`,
    },
    'pages.address': {
      label: 'Adres van landingspagina’s gewijzigd',
      sentence: (who, _, { to }) =>
        to
          ? `${who} heeft landingspagina’s het adres ${to} gegeven`
          : `${who} heeft landingspagina’s teruggezet op het adres van Vocator`,
    },
    'pages.tag-manager': {
      label: 'Tagmanager op landingspagina’s gewijzigd',
      sentence: (who) => `${who} heeft de code van de tagmanager op landingspagina’s gewijzigd`,
    },
    'pages.tag-manager-deleted': {
      label: 'Tagmanager op landingspagina’s verwijderd',
      sentence: (who) => `${who} heeft de code van de tagmanager op landingspagina’s verwijderd`,
    },
    'tracking.visitor-days': {
      label: 'Bewaartijd van anonieme contacten gewijzigd',
      sentence: (who, _, { from, to }) =>
        `${who} heeft gewijzigd na hoeveel dagen anonieme contacten weggaan, van ${from} naar ${to}`,
    },
    'general.dot-on': {
      label: 'Dot aangezet',
      sentence: (who) => `${who} heeft Dot aangezet`,
    },
    'general.dot-off': {
      label: 'Dot voor iedereen uitgezet',
      sentence: (who) => `${who} heeft Dot voor iedereen uitgezet`,
    },
    'general.unsubscribe-line': {
      label: 'Regel om uit te schrijven gewijzigd',
      sentence: (who, _, { to }) =>
        to
          ? `${who} heeft de regel om uit te schrijven gewijzigd in: ${to}`
          : `${who} heeft de regel om uit te schrijven van Vocator teruggezet`,
    },
    'mail.changed': {
      label: 'E-mailinstellingen gewijzigd',
      sentence: (who) => `${who} heeft gewijzigd hoe Vocator e-mail verstuurt`,
    },
    'mail.pace': {
      label: 'Verzendsnelheid gewijzigd',
      sentence: (who, _, { from, to }) =>
        `${who} heeft het maximale aantal e-mails per seconde gewijzigd van ${from} naar ${to}`,
    },
    'mail.limit': {
      label: 'Frequentielimiet gewijzigd',
      sentence: (who, _, { emails, days }) =>
        emails === '0'
          ? `${who} heeft de frequentielimiet uitgezet`
          : `${who} heeft de frequentielimiet ingesteld op ${emails} marketingmails per persoon, dagen: ${days}`,
    },
    'test-mode.on': {
      label: 'Testmodus aangezet',
      sentence: (who, _, { allowed }) =>
        allowed
          ? `${who} heeft de testmodus aangezet. Deze kunnen e-mail krijgen: ${allowed}`
          : `${who} heeft de testmodus aangezet, en niemand kan e-mail krijgen`,
    },
    'test-mode.off': {
      label: 'Testmodus uitgezet',
      sentence: (who, _, { campaigns, broadcasts }) =>
        campaigns === undefined
          ? `${who} heeft de testmodus uitgezet`
          : `${who} heeft de testmodus uitgezet. Gepauzeerde campagnes: ${campaigns}. Gepauzeerde broadcasts: ${broadcasts}`,
    },
    'test-mode.addresses': {
      label: 'Toegestane adressen van de testmodus gewijzigd',
      sentence: (who, _, { to }) =>
        to
          ? `${who} heeft gewijzigd wie in de testmodus e-mail kan krijgen: ${to}`
          : `${who} heeft elk adres verwijderd dat in de testmodus e-mail kan krijgen`,
    },
    'test-mode.data': {
      label: 'Gegevens in de testmodus gewijzigd',
      sentence: (who, _, { to }) =>
        to === 'on'
          ? `${who} laat de testmodus gegevens naar andere systemen sturen`
          : `${who} heeft gegevens naar andere systemen in de testmodus gestopt`,
    },
    'mail.following': {
      label: 'Openingen en klikken gewijzigd',
      sentence: (who, _, { what, to }) =>
        what === 'clicks'
          ? `${who} heeft klikken volgen in nieuwe e-mails ${to === 'on' ? 'aangezet' : 'uitgezet'}`
          : `${who} heeft openingen ingesteld op ${opensNl[to as OpensWay] ?? to}`,
    },
    'mail.reports': {
      label: 'Rapporten van e-mails aangezet',
      sentence: (who, what) => `${who} heeft de rapporten van ${what || 'de maildienst'} aangezet`,
    },
    'mail.mailbox.changed': {
      label: 'Mailbox voor bounces gewijzigd',
      sentence: (who, what, { address }) =>
        `${who} stelde de mailbox voor bounces van ${what} in op ${address}`,
    },
    'mail.mailbox.deleted': {
      label: 'Mailbox voor bounces verwijderd',
      sentence: (who, what) => `${who} verwijderde de mailbox voor bounces van ${what}`,
    },
    'mail.dkim': {
      label: 'Naam van DKIM-record gewijzigd',
      sentence: (who, _, { to }) =>
        to
          ? `${who} wijzigde de naam van het DKIM-record in ${to}`
          : `${who} haalde de naam van het DKIM-record weg`,
    },
    'mail.warning': {
      label: 'Waarschuwing over het domein',
      sentence: (who, _, { part, domain, dismissed }) =>
        dismissed
          ? `${who} negeerde de waarschuwing over ${String(part).toUpperCase()} van ${domain}`
          : `${who} zette de waarschuwing over ${String(part).toUpperCase()} van ${domain} terug`,
    },
    'mail.service.added': {
      label: 'Maildienst toegevoegd',
      sentence: (who, what) => `${who} voegde de maildienst ${what} toe`,
    },
    'mail.service.changed': {
      label: 'Maildienst gewijzigd',
      sentence: (who, what) => `${who} wijzigde de maildienst ${what}`,
    },
    'mail.service.deleted': {
      label: 'Maildienst verwijderd',
      sentence: (who, what) => `${who} verwijderde de maildienst ${what}`,
    },
    'mail.sender.added': {
      label: 'Afzender toegevoegd',
      sentence: (who, what) => `${who} voegde de afzender ${what} toe`,
    },
    'mail.sender.changed': {
      label: 'Afzender gewijzigd',
      sentence: (who, what) => `${who} wijzigde de afzender ${what}`,
    },
    'mail.sender.deleted': {
      label: 'Afzender verwijderd',
      sentence: (who, what) => `${who} verwijderde de afzender ${what}`,
    },
    'mail.sender.default': {
      label: 'Standaardafzender gewijzigd',
      sentence: (who, what, { for: kind }) =>
        `${who} maakte ${what} de standaard voor ${kind === 'marketing' ? 'marketing' : 'service-e-mails'}`,
    },
    'pattern.made': {
      label: 'Patroon gemaakt',
      sentence: (who, what) => `${who} heeft het patroon ${what} gemaakt`,
    },
    'pattern.renamed': {
      label: 'Patroon hernoemd',
      sentence: (who, what) => `${who} heeft het patroon ${what} hernoemd`,
    },
    'pattern.published': {
      label: 'Patroon gepubliceerd',
      sentence: (who, what) => `${who} heeft het patroon ${what} gepubliceerd`,
    },
    'pattern.link-fixed': {
      label: 'Link in een gesynchroniseerd patroon hersteld',
      sentence: (who, what) => `${who} heeft een link in het patroon ${what} hersteld`,
    },
    'pattern.discarded': {
      label: 'Wijzigingen in een patroon weggegooid',
      sentence: (who, what) => `${who} heeft het concept van het patroon ${what} weggegooid`,
    },
    'pattern.deleted': {
      label: 'Patroon verwijderd',
      sentence: (who, what) => `${who} heeft het patroon ${what} verwijderd`,
    },
    'form.made': {
      label: 'Formulier gemaakt',
      sentence: (who, what) => `${who} heeft het formulier ${what} gemaakt`,
    },
    'form.copied': {
      label: 'Formulier gekopieerd',
      sentence: (who, what) => `${who} heeft het formulier ${what} gemaakt als kopie`,
    },
    'form.renamed': {
      label: 'Formulier hernoemd',
      sentence: (who, what) => `${who} heeft het formulier ${what} hernoemd`,
    },
    'form.described': {
      label: 'Omschrijving van een formulier gewijzigd',
      sentence: (who, what) => `${who} heeft de omschrijving van het formulier ${what} gewijzigd`,
    },
    'form.published': {
      label: 'Formulier gepubliceerd',
      sentence: (who, what) => `${who} heeft het formulier ${what} gepubliceerd`,
    },
    'form.own-html': {
      label: 'Eigen HTML voor een formulier gewijzigd',
      sentence: (who, what, { ownHtml }) =>
        ownHtml
          ? `${who} heeft inzendingen uit eigen HTML aangezet voor het formulier ${what}`
          : `${who} heeft inzendingen uit eigen HTML uitgezet voor het formulier ${what}`,
    },
    'form.discarded': {
      label: 'Wijzigingen in een formulier weggegooid',
      sentence: (who, what) => `${who} heeft het concept van het formulier ${what} weggegooid`,
    },
    'form.deleted': {
      label: 'Formulier verwijderd',
      sentence: (who, what) => `${who} heeft het formulier ${what} verwijderd`,
    },
    'entry.not-spam': {
      label: 'Inzending is geen spam',
      sentence: (who, what) =>
        `${who} heeft aangegeven dat een inzending van het formulier ${what} geen spam is`,
    },
    'entry.deleted': {
      label: 'Inzending verwijderd',
      sentence: (who, what) => `${who} heeft een inzending van het formulier ${what} verwijderd`,
    },
    'entry.exported': {
      label: 'Inzendingen geëxporteerd',
      sentence: (who, what, { entries }) =>
        `${who} heeft ${plural('nl', Number(entries), { one: '1 inzending', other: `${Number(entries).toLocaleString('nl')} inzendingen` })} van het formulier ${what} geëxporteerd`,
    },
    'entry.kept': {
      label: 'Bewaartijd van inzendingen gewijzigd',
      sentence: (who, what, { days }) =>
        days
          ? `${who} koos dat inzendingen van het formulier ${what} na ${plural('nl', Number(days), { one: '1 dag', other: `${days} dagen` })} worden verwijderd`
          : `${who} koos dat inzendingen van het formulier ${what} altijd blijven`,
    },
    'campaign.made': {
      label: 'Campagne gemaakt',
      sentence: (who, what) => `${who} heeft de campagne ${what} gemaakt`,
    },
    'campaign.copied': {
      label: 'Campagne gekopieerd',
      sentence: (who, what) => `${who} heeft de campagne ${what} als kopie gemaakt`,
    },
    'campaign.renamed': {
      label: 'Campagne hernoemd',
      sentence: (who, what) => `${who} heeft de campagne ${what} hernoemd`,
    },
    'campaign.deleted': {
      label: 'Campagne verwijderd',
      sentence: (who, what) => `${who} heeft de campagne ${what} verwijderd`,
    },
    'campaign.live': {
      label: 'Campagne live gezet',
      sentence: (who, what, { version }) =>
        `${who} heeft versie ${version} van de campagne ${what} live gezet`,
    },
    'campaign.stopped': {
      label: 'Campagne gestopt',
      sentence: (who, what) => `${who} heeft de campagne ${what} gestopt`,
    },
    'campaign.planned': {
      label: 'Campagne gepland',
      sentence: (who, what, { version }) =>
        `${who} heeft gepland wanneer versie ${version} van de campagne ${what} live gaat`,
    },
    'campaign.unplanned': {
      label: 'Campagne niet meer gepland',
      sentence: (who, what, { version }) =>
        `${who} heeft geannuleerd dat versie ${version} van de campagne ${what} live gaat`,
    },
    'campaign.live-planned': {
      label: 'Geplande campagne live gezet',
      sentence: (_who, what, { version }) =>
        `Versie ${version} van de campagne ${what} ging live, zoals gepland`,
    },
    'campaign.ended': {
      label: 'Campagne afgelopen',
      sentence: (_who, what) => `De campagne ${what} is gestopt op de einddatum`,
    },
    'campaign.paused': {
      label: 'Campagne gepauzeerd',
      sentence: (who, what) => `${who} heeft de campagne ${what} gepauzeerd`,
    },
    'campaign.paused-itself': {
      label: 'Campagne vanzelf gepauzeerd',
      sentence: (_who, what, { failed }) =>
        `De campagne ${what} pauzeerde vanzelf, omdat een stap bij ${failed} doorlopen niet werkte`,
    },
    'campaign.continued': {
      label: 'Campagne hervat',
      sentence: (who, what) => `${who} heeft de campagne ${what} hervat`,
    },
    'campaign.failed-again': {
      label: 'Mislukte doorlopen opnieuw geprobeerd',
      sentence: (who, what, { runs }) =>
        `${who} heeft ${runs === 1 ? '1 mislukte doorloop' : `${runs} mislukte doorlopen`} van de campagne ${what} opnieuw laten proberen`,
    },
    'campaign.failed-skipped': {
      label: 'Mislukte stap overgeslagen',
      sentence: (who, what, { runs }) =>
        `${who} heeft een mislukte stap overgeslagen voor ${runs === 1 ? '1 doorloop' : `${runs} doorlopen`} van de campagne ${what}`,
    },
    'campaign.failed-ended': {
      label: 'Mislukte doorlopen beëindigd',
      sentence: (who, what, { runs }) =>
        `${who} heeft ${runs === 1 ? '1 mislukte doorloop' : `${runs} mislukte doorlopen`} van de campagne ${what} beëindigd`,
    },
    'page.made': {
      label: 'Landingspagina gemaakt',
      sentence: (who, what) => `${who} heeft de landingspagina ${what} gemaakt`,
    },
    'page.copied': {
      label: 'Landingspagina gekopieerd',
      sentence: (who, what) => `${who} heeft de landingspagina ${what} gemaakt als kopie`,
    },
    'page.renamed': {
      label: 'Landingspagina hernoemd',
      sentence: (who, what) => `${who} heeft de landingspagina ${what} hernoemd`,
    },
    'page.moved': {
      label: 'Adres van landingspagina gewijzigd',
      sentence: (who, what, { address }) =>
        `${who} heeft het adres van de landingspagina ${what} gewijzigd naar /${(address as string[])[1]}`,
    },
    'page.published': {
      label: 'Landingspagina gepubliceerd',
      sentence: (who, what) => `${who} heeft de landingspagina ${what} gepubliceerd`,
    },
    'page.unpublished': {
      label: 'Landingspagina offline gehaald',
      sentence: (who, what) => `${who} heeft de landingspagina ${what} offline gehaald`,
    },
    'page.home': {
      label: 'Homepage gekozen',
      sentence: (who, what) => `${who} heeft van de landingspagina ${what} de homepage gemaakt`,
    },
    'page.not-home': {
      label: 'Homepage weggehaald',
      sentence: (who, what) => `${who} gebruikt de landingspagina ${what} niet meer als homepage`,
    },
    'page.discarded': {
      label: 'Wijzigingen van landingspagina weggegooid',
      sentence: (who, what) => `${who} heeft het concept van de landingspagina ${what} weggegooid`,
    },
    'page.deleted': {
      label: 'Landingspagina verwijderd',
      sentence: (who, what) => `${who} heeft de landingspagina ${what} verwijderd`,
    },
    'contact.deleted': {
      label: 'Contacten verwijderd',
      sentence: (who, _what, { contacts }) =>
        `${who} heeft ${plural('nl', Number(contacts), { one: '1 contact', other: `${contacts} contacten` })} verwijderd`,
    },
    'contact.visits': {
      label: 'Bezoeken van een contact verwijderd',
      sentence: (who) => `${who} heeft de websitebezoeken van een contact verwijderd`,
    },
    'contact.blocked': {
      label: 'Contact geblokkeerd',
      sentence: (who) => `${who} heeft een contact op niet contacteren gezet`,
    },
    'contact.unblocked': {
      label: 'Contact niet meer geblokkeerd',
      sentence: (who) => `${who} heeft een contact van niet contacteren gehaald`,
    },
    'contact.merged': {
      label: 'Contacten samengevoegd',
      sentence: (who) => `${who} heeft twee contacten samengevoegd`,
    },
    'contact.imported': {
      label: 'Contacten geïmporteerd',
      sentence: (who, _what, { contacts }) =>
        `${who} heeft ${plural('nl', Number(contacts), { one: '1 contact', other: `${Number(contacts).toLocaleString('nl')} contacten` })} geïmporteerd`,
    },
    'contact.exported': {
      label: 'Contacten geëxporteerd',
      sentence: (who, _what, { contacts }) =>
        `${who} heeft ${plural('nl', Number(contacts), { one: '1 contact', other: `${Number(contacts).toLocaleString('nl')} contacten` })} geëxporteerd`,
    },
    'field.made': {
      label: 'Contactveld toegevoegd',
      sentence: (who, what) => `${who} heeft het contactveld ${what} toegevoegd`,
    },
    'field.changed': {
      label: 'Contactveld gewijzigd',
      sentence: (who, what) => `${who} heeft het contactveld ${what} gewijzigd`,
    },
    'field.deleted': {
      label: 'Contactveld verwijderd',
      sentence: (who, what) => `${who} heeft het contactveld ${what} verwijderd`,
    },
    'field.restored': {
      label: 'Contactveld teruggezet',
      sentence: (who, what) => `${who} heeft het contactveld ${what} teruggezet`,
    },
    'field.erased': {
      label: 'Contactveld gewist',
      sentence: (who, what) => `${who} heeft de waarden van het contactveld ${what} gewist`,
    },
    'field.moved': {
      label: 'Contactveld verplaatst',
      sentence: (who, what, { group }) =>
        `${who} heeft het contactveld ${what} verplaatst naar de groep “${group || 'Gegevens'}”`,
    },
    'field-group.made': {
      label: 'Groep contactvelden toegevoegd',
      sentence: (who, what) => `${who} heeft de groep contactvelden ${what} toegevoegd`,
    },
    'field-group.renamed': {
      label: 'Naam van groep contactvelden gewijzigd',
      sentence: (who, what) => `${who} heeft een groep contactvelden hernoemd naar ${what}`,
    },
    'field-group.deleted': {
      label: 'Groep contactvelden verwijderd',
      sentence: (who, what) => `${who} heeft de groep contactvelden ${what} verwijderd`,
    },
    'duplicates.made': {
      label: 'Regel voor dubbele contacten toegevoegd',
      sentence: (who, what) => `${who} heeft de regel voor dubbele contacten ${what} toegevoegd`,
    },
    'duplicates.changed': {
      label: 'Regel voor dubbele contacten gewijzigd',
      sentence: (who, what) => `${who} heeft de regel voor dubbele contacten ${what} gewijzigd`,
    },
    'duplicates.deleted': {
      label: 'Regel voor dubbele contacten verwijderd',
      sentence: (who, what) => `${who} heeft de regel voor dubbele contacten ${what} verwijderd`,
    },
    'score.made': {
      label: 'Score gemaakt',
      sentence: (who, what) => `${who} heeft de score ${what} gemaakt`,
    },
    'score.changed': {
      label: 'Score gewijzigd',
      sentence: (who, what) => `${who} heeft de score ${what} gewijzigd`,
    },
    'score.deleted': {
      label: 'Score verwijderd',
      sentence: (who, what) => `${who} heeft de score ${what} verwijderd`,
    },
    'segment.made': {
      label: 'Segment gemaakt',
      sentence: (who, what) => `${who} heeft het segment ${what} gemaakt`,
    },
    'segment.changed': {
      label: 'Segment gewijzigd',
      sentence: (who, what) => `${who} heeft het segment ${what} gewijzigd`,
    },
    'segment.copied': {
      label: 'Segment gekopieerd',
      sentence: (who, what, { copyOf }) =>
        `${who} heeft het segment ${what} gemaakt als kopie van ${copyOf}`,
    },
    'segment.deleted': {
      label: 'Segment verwijderd',
      sentence: (who, what) => `${who} heeft het segment ${what} verwijderd`,
    },
    'category.made': {
      label: 'Categorie gemaakt',
      sentence: (who, what) => `${who} heeft de categorie ${what} gemaakt`,
    },
    'category.changed': {
      label: 'Categorie gewijzigd',
      sentence: (who, what) => `${who} heeft de categorie ${what} gewijzigd`,
    },
    'category.deleted': {
      label: 'Categorie verwijderd',
      sentence: (who, what) => `${who} heeft de categorie ${what} verwijderd`,
    },
    'category.added': {
      label: 'Items aan een categorie toegevoegd',
      sentence: (who, what) => `${who} heeft items toegevoegd aan de categorie ${what}`,
    },
    'category.removed': {
      label: 'Items uit een categorie gehaald',
      sentence: (who, what) => `${who} heeft items uit de categorie ${what} gehaald`,
    },
    'bin.restored': {
      label: 'Teruggezet uit de prullenbak',
      sentence: (who, what, details) =>
        `${who} heeft ${theKind('nl', details)} ${what} teruggezet uit de prullenbak`,
    },
    'bin.erased': {
      label: 'Definitief verwijderd',
      sentence: (who, what, details) =>
        `${who} heeft ${theKind('nl', details)} ${what} definitief verwijderd`,
    },
    'bin.cleaned': {
      label: 'Prullenbak opgeruimd',
      sentence: (_who, _what, { counts }) =>
        `Definitief verwijderd na 30 dagen in de prullenbak: ${countKinds('nl', counts)}`,
    },
    'app.made': {
      label: 'App gemaakt',
      sentence: (who, what) => `${who} heeft de app ${what} gemaakt voor de API`,
    },
    'app.changed': {
      label: 'App gewijzigd',
      sentence: (who, what) => `${who} heeft de app ${what} gewijzigd`,
    },
    'app.key': {
      label: 'Nieuwe API-sleutel',
      sentence: (who, what) => `${who} heeft een nieuwe sleutel gemaakt voor de app ${what}`,
    },
    'app.deleted': {
      label: 'App verwijderd',
      sentence: (who, what) => `${who} heeft de app ${what} verwijderd`,
    },
    'app.connected': {
      label: 'App gekoppeld',
      sentence: (who, what) => `${who} heeft de app ${what} gekoppeld`,
    },
    'app.disconnected': {
      label: 'App ontkoppeld',
      sentence: (who, what) => `${who} heeft de app ${what} ontkoppeld`,
    },
    'plugin.added': {
      label: 'Plugin toegevoegd',
      sentence: (_who, what) => `De plugin ${what} is toegevoegd`,
    },
    'plugin.updated': {
      label: 'Plugin bijgewerkt',
      sentence: (_who, what) => `De plugin ${what} is bijgewerkt`,
    },
    'plugin.removed': {
      label: 'Plugin verwijderd',
      sentence: (_who, what) => `De plugin ${what} is verwijderd`,
    },
  },
};

export const activityWords = { en, nl };
