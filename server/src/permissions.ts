import { sql, type Kysely, type SqlBool } from 'kysely';

import type { Database, Permissions, PluginContext, Reach, User } from '@vocator/plugin-kit/server';

import { fail } from './errors.ts';
import { guard, markReached } from './guards.ts';

/** The title can be in other languages too, such as `{ nl: 'Hallo' }`. */
interface Titled {
  title: string;
  titles: Record<string, string>;
}

export interface Permission extends Titled {
  /** The id, for example `contacts.view`. Only code uses it, people see the title. */
  key: string;
  /** What someone can do with it, in one short line. */
  description: string;
  descriptions: Record<string, string>;
  /** Whether a role can have this only for its own items. */
  owned: boolean;
  /** Another permission that a role gets with this one, because it is of no use without it. */
  needs?: string;
  /** Whether an app can have it too, for the API. */
  api?: boolean;
  /** The plugin that added it to a category of Vocator, so nobody takes it for one of Vocator. */
  plugin?: Titled;
}

/** A category of permissions, with its own part of the screen. */
export interface PermissionGroup extends Titled {
  /** For example `users`. The keys of the permissions of Vocator start with it. */
  id: string;
  /** Whether a plugin added it. */
  plugin: boolean;
  permissions: Permission[];
}

/** The titles that most categories need. */
const usual = {
  view: { title: 'View', titles: { nl: 'Bekijken' } },
  edit: { title: 'Edit', titles: { nl: 'Bewerken' } },
  delete: { title: 'Delete', titles: { nl: 'Verwijderen' } },
} satisfies Record<string, Titled>;

/** A plugin can leave out the titles for these keys. */
export const usualTitles: Record<string, Titled> = usual;

/** The permissions of Vocator itself. Each feature adds its category here. */
export const corePermissions: PermissionGroup[] = [
  {
    ...{ id: 'contacts', title: 'Contacts', titles: { nl: 'Contacten' }, plugin: false },
    permissions: [
      {
        ...{ key: 'contacts.view', api: true, ...usual.view, owned: true },
        description: 'See contacts with their details, tags, owner, notes and timeline.',
        descriptions: {
          nl: 'Contacten zien, met hun gegevens, tags, eigenaar, notities en tijdlijn.',
        },
      },
      {
        ...{
          key: 'contacts.edit',
          api: true,
          ...usual.edit,
          owned: true,
          needs: 'contacts.view',
        },
        description: 'Add contacts, change their details, tags and owner, and write notes.',
        descriptions: {
          nl: 'Contacten toevoegen, hun gegevens, tags en eigenaar wijzigen, en notities schrijven.',
        },
      },
      {
        ...{
          key: 'contacts.delete',
          api: true,
          ...usual.delete,
          owned: true,
          needs: 'contacts.view',
        },
        description: 'Delete contacts for good.',
        descriptions: { nl: 'Contacten definitief verwijderen.' },
      },
      {
        ...{ key: 'contacts.export', title: 'Export', titles: { nl: 'Exporteren' } },
        ...{ owned: true, needs: 'contacts.view' },
        description: 'Download contacts as a file. Vocator asks for the password.',
        descriptions: { nl: 'Contacten downloaden als bestand. Vocator vraagt om het wachtwoord.' },
      },
      {
        ...{ key: 'contacts.sensitive', api: true, title: 'See sensitive fields' },
        ...{ titles: { nl: 'Gevoelige velden zien' }, owned: false, needs: 'contacts.view' },
        description: 'See and change the values of fields that are marked as sensitive.',
        descriptions: {
          nl: 'De waarden zien en wijzigen van velden die als gevoelig zijn gemarkeerd.',
        },
      },
      {
        ...{ key: 'contacts.visits', api: true, title: 'See website visits through the API' },
        ...{ titles: { nl: 'Websitebezoeken zien via de API' }, owned: false },
        needs: 'contacts.view',
        description:
          'Read with an app which pages contacts visited. In Vocator, everyone who can see a contact sees this.',
        descriptions: {
          nl: 'Met een app lezen welke pagina’s contacten bezochten. In Vocator ziet iedereen die een contact kan zien dit.',
        },
      },
    ],
  },
  {
    ...{ id: 'fields', title: 'Contact fields', titles: { nl: 'Contactvelden' }, plugin: false },
    permissions: [
      {
        ...{ key: 'fields.view', api: true, ...usual.view, owned: false },
        description: 'See the settings of contact fields.',
        descriptions: { nl: 'De instellingen van contactvelden zien.' },
      },
      {
        ...{
          key: 'fields.edit',
          api: true,
          ...usual.edit,
          owned: false,
          needs: 'fields.view',
        },
        description: 'Add, change and order contact fields.',
        descriptions: { nl: 'Contactvelden toevoegen, wijzigen en ordenen.' },
      },
      {
        ...{
          key: 'fields.delete',
          api: true,
          ...usual.delete,
          owned: false,
          needs: 'fields.view',
        },
        description: 'Delete contact fields, bring them back and erase their values.',
        descriptions: {
          nl: 'Contactvelden verwijderen, terugzetten en hun waarden wissen.',
        },
      },
    ],
  },
  {
    ...{
      id: 'duplicates',
      title: 'Duplicate rules',
      titles: { nl: 'Regels voor dubbele contacten' },
    },
    plugin: false,
    permissions: [
      {
        ...{ key: 'duplicates.view', api: true, ...usual.view, owned: false },
        description: 'See the rules that say when two contacts are the same person.',
        descriptions: { nl: 'De regels zien die bepalen wanneer twee contacten dezelfde zijn.' },
      },
      {
        ...{
          key: 'duplicates.edit',
          api: true,
          ...usual.edit,
          owned: false,
          needs: 'duplicates.view',
        },
        description:
          'Add, change and order duplicate rules. A rule can let new details change contacts, also those of others.',
        descriptions: {
          nl: 'Deze regels toevoegen, wijzigen en ordenen. Een regel kan contacten laten wijzigen door nieuwe gegevens, ook die van anderen.',
        },
      },
      {
        ...{ key: 'duplicates.delete', api: true, ...usual.delete },
        ...{ owned: false, needs: 'duplicates.view' },
        description: 'Delete duplicate rules.',
        descriptions: { nl: 'Deze regels verwijderen.' },
      },
    ],
  },
  {
    ...{ id: 'segments', title: 'Segments', titles: { nl: 'Segmenten' }, plugin: false },
    permissions: [
      {
        ...{ key: 'segments.view', api: true, ...usual.view, owned: false },
        description:
          'See segments with their rules and how many people are in them. Seeing who they are also needs View for contacts.',
        descriptions: {
          nl: 'Segmenten zien, met hun regels en hoeveel mensen erin zitten. Om te zien wie dat zijn, is ook Bekijken voor contacten nodig.',
        },
      },
      {
        ...{
          key: 'segments.edit',
          api: true,
          ...usual.edit,
          owned: false,
          needs: 'segments.view',
        },
        description: 'Make, change and copy segments, and add or remove people by hand.',
        descriptions: {
          nl: 'Segmenten maken, wijzigen en kopiëren, en mensen met de hand toevoegen of verwijderen.',
        },
      },
      {
        ...{
          key: 'segments.delete',
          api: true,
          ...usual.delete,
          owned: false,
          needs: 'segments.view',
        },
        description: 'Delete segments for good. The contacts stay.',
        descriptions: { nl: 'Segmenten definitief verwijderen. De contacten blijven.' },
      },
    ],
  },
  {
    ...{ id: 'scores', title: 'Scores', titles: { nl: 'Scores' }, plugin: false },
    permissions: [
      {
        ...{ key: 'scores.view', api: true, ...usual.view, owned: false },
        description:
          'See scores with their levels, and the scores of every contact that someone may see. Changing the score of a contact also needs Edit for contacts.',
        descriptions: {
          nl: 'Scores met hun niveaus zien, en de scores van elk contact dat iemand mag zien. Om de score van een contact te wijzigen, is ook Bewerken voor contacten nodig.',
        },
      },
      {
        ...{ key: 'scores.edit', ...usual.edit, owned: false, needs: 'scores.view' },
        description: 'Make, change and delete scores and their levels.',
        descriptions: { nl: 'Scores en hun niveaus maken, wijzigen en verwijderen.' },
      },
    ],
  },
  {
    ...{ id: 'campaigns', title: 'Campaigns', titles: { nl: 'Campagnes' }, plugin: false },
    permissions: [
      {
        ...{ key: 'campaigns.view', api: true, ...usual.view, owned: false },
        description: 'See every campaign and its steps.',
        descriptions: { nl: 'Alle campagnes en hun stappen zien.' },
      },
      {
        ...{ key: 'campaigns.edit', ...usual.edit, owned: false, needs: 'campaigns.view' },
        description: 'Make, change and copy campaigns.',
        descriptions: { nl: 'Campagnes maken, wijzigen en kopiëren.' },
      },
      {
        ...{ key: 'campaigns.run', api: true, title: 'Run', titles: { nl: 'Uitvoeren' } },
        ...{ owned: false, needs: 'campaigns.view' },
        description: 'Put campaigns live, pause and stop them.',
        descriptions: {
          nl: 'Campagnes live zetten, pauzeren en stoppen.',
        },
      },
      {
        ...{ key: 'campaigns.start', api: true, title: 'Start through the API' },
        ...{ titles: { nl: 'Starten via de API' }, owned: false },
        description: 'Start campaigns for contacts with an app.',
        descriptions: { nl: 'Campagnes voor contacten starten met een app.' },
      },
      {
        ...{
          key: 'campaigns.delete',
          ...usual.delete,
          owned: false,
          needs: 'campaigns.view',
        },
        description: 'Delete campaigns for good.',
        descriptions: { nl: 'Campagnes definitief verwijderen.' },
      },
    ],
  },
  {
    ...{ id: 'emails', title: 'Emails', titles: { nl: 'E-mails' }, plugin: false },
    permissions: [
      {
        ...{ key: 'emails.view', api: true, ...usual.view, owned: false },
        description: 'See every email with its versions, and every picture and PDF.',
        descriptions: { nl: 'Alle e-mails met hun versies en alle afbeeldingen en pdf’s zien.' },
      },
      {
        ...{ key: 'emails.edit', ...usual.edit, owned: false, needs: 'emails.view' },
        description:
          'Make, change, copy and publish emails, send tests, and add pictures and PDFs.',
        descriptions: {
          nl: 'E-mails maken, wijzigen, kopiëren en publiceren, tests sturen en afbeeldingen en pdf’s toevoegen.',
        },
      },
      {
        ...{ key: 'emails.send', api: true, title: 'Send to one person' },
        ...{ titles: { nl: 'Naar één persoon versturen' }, owned: false, needs: 'emails.view' },
        description: 'Send a published email to one contact.',
        descriptions: { nl: 'Een gepubliceerde e-mail versturen naar één contact.' },
      },
      {
        ...{ key: 'emails.broadcast', api: true, title: 'Send broadcasts' },
        ...{ titles: { nl: 'Broadcasts versturen' }, owned: false, needs: 'emails.view' },
        description:
          'Send, plan, pause and stop emails to everyone in a segment. This also needs View for segments and for contacts.',
        descriptions: {
          nl: 'E-mails naar iedereen in een segment versturen, plannen, pauzeren en stoppen. Hiervoor is ook Bekijken voor segmenten en contacten nodig.',
        },
      },
      {
        ...{ key: 'emails.delete', ...usual.delete, owned: false, needs: 'emails.view' },
        description: 'Delete emails, pictures and PDFs, and restore them from the bin.',
        descriptions: {
          nl: 'E-mails, afbeeldingen en pdf’s verwijderen, en ze terugzetten uit de prullenbak.',
        },
      },
    ],
  },
  {
    ...{ id: 'patterns', title: 'Patterns', titles: { nl: 'Patronen' }, plugin: false },
    permissions: [
      {
        // Whoever sees a pattern also sees which emails have it, and its pictures.
        ...{
          key: 'patterns.view',
          api: true,
          ...usual.view,
          owned: false,
          needs: 'emails.view',
        },
        description: 'See every pattern and where it is used, and insert patterns in emails.',
        descriptions: { nl: 'Alle patronen zien, en waar ze worden gebruikt, en ze invoegen.' },
      },
      {
        ...{ key: 'patterns.edit', ...usual.edit, owned: false, needs: 'patterns.view' },
        description:
          'Make, change and rename patterns. A synced pattern changes emails, so making or publishing one also needs Edit for emails.',
        descriptions: {
          nl: 'Patronen maken, wijzigen en hernoemen. Een gesynchroniseerd patroon wijzigt e-mails. Om er een te maken of te publiceren is daarom ook Bewerken voor e-mails nodig.',
        },
      },
      {
        ...{ key: 'patterns.delete', ...usual.delete, owned: false, needs: 'patterns.view' },
        description: 'Delete patterns for good. Emails keep the content as normal blocks.',
        descriptions: {
          nl: 'Patronen definitief verwijderen. E-mails houden de inhoud als gewone blokken.',
        },
      },
    ],
  },
  {
    ...{ id: 'forms', title: 'Forms', titles: { nl: 'Formulieren' }, plugin: false },
    permissions: [
      {
        ...{ key: 'forms.view', api: true, ...usual.view, owned: false },
        description: 'See every form, the names of contact fields and every picture.',
        descriptions: {
          nl: 'Alle formulieren, de namen van contactvelden en alle afbeeldingen zien.',
        },
      },
      {
        ...{ key: 'forms.edit', ...usual.edit, owned: false, needs: 'forms.view' },
        description: 'Make, change, copy and publish forms, and add pictures.',
        descriptions: {
          nl: 'Formulieren maken, wijzigen, kopiëren en publiceren, en afbeeldingen toevoegen.',
        },
      },
      {
        ...{ key: 'forms.delete', ...usual.delete, owned: false, needs: 'forms.view' },
        description: 'Delete forms for good. One with entries also needs Delete for entries.',
        descriptions: {
          nl: 'Formulieren definitief verwijderen. Voor een met inzendingen is ook Verwijderen voor inzendingen nodig.',
        },
      },
    ],
  },
  {
    ...{ id: 'entries', title: 'Form entries', titles: { nl: 'Inzendingen' }, plugin: false },
    permissions: [
      {
        ...{
          key: 'entries.view',
          api: true,
          ...usual.view,
          owned: false,
          needs: 'forms.view',
        },
        description: 'See what people filled in, with their IP address.',
        descriptions: { nl: 'Zien wat mensen hebben ingevuld, met hun IP-adres.' },
      },
      {
        ...{ key: 'entries.send', api: true, title: 'Send through the API' },
        ...{ titles: { nl: 'Versturen via de API' }, owned: false },
        description:
          'Send entries with an app. They add or change contacts, also those of someone else.',
        descriptions: {
          nl: 'Inzendingen versturen met een app. Die voegen contacten toe of wijzigen ze, ook die van iemand anders.',
        },
      },
      {
        ...{ key: 'entries.edit', ...usual.edit, owned: false, needs: 'entries.view' },
        description:
          'Say that an entry is not spam. It can then add or change a contact, also one of someone else.',
        descriptions: {
          nl: 'Aangeven dat een inzending geen spam is. Die kan dan een contact toevoegen of wijzigen, ook dat van iemand anders.',
        },
      },
      {
        ...{ key: 'entries.delete', ...usual.delete, owned: false, needs: 'entries.view' },
        description: 'Delete entries for good. The contacts stay.',
        descriptions: { nl: 'Inzendingen definitief verwijderen. De contacten blijven.' },
      },
      {
        ...{ key: 'entries.export', title: 'Export', titles: { nl: 'Exporteren' } },
        ...{ owned: false, needs: 'entries.view' },
        description: 'Download what people filled in as a file, with their IP address.',
        descriptions: { nl: 'Downloaden wat mensen hebben ingevuld, met hun IP-adres.' },
      },
    ],
  },
  {
    ...{ id: 'pages', title: 'Landing pages', titles: { nl: 'Landingspagina’s' }, plugin: false },
    permissions: [
      {
        ...{ key: 'pages.view', api: true, ...usual.view, owned: false },
        description: 'See every landing page, also drafts, and every picture.',
        descriptions: { nl: 'Alle landingspagina’s zien, ook concepten, en alle afbeeldingen.' },
      },
      {
        ...{ key: 'pages.edit', ...usual.edit, owned: false, needs: 'pages.view' },
        description:
          'Make, change, copy and publish landing pages, take them offline, and add pictures.',
        descriptions: {
          nl: 'Landingspagina’s maken, wijzigen, kopiëren, publiceren en offline halen, en afbeeldingen toevoegen.',
        },
      },
      {
        ...{ key: 'pages.delete', ...usual.delete, owned: false, needs: 'pages.view' },
        description: 'Delete landing pages for good.',
        descriptions: { nl: 'Landingspagina’s definitief verwijderen.' },
      },
    ],
  },
  {
    ...{ id: 'categories', title: 'Categories', titles: { nl: 'Categorieën' }, plugin: false },
    permissions: [
      {
        ...{ key: 'categories.view', api: true, ...usual.view, owned: false },
        description:
          'See categories, and put items in them that this role may edit. What is in a category also needs View for that kind.',
        descriptions: {
          nl: 'Categorieën zien, en er items in zetten die deze rol mag bewerken. Voor wat er in een categorie zit, is ook Bekijken voor die soort nodig.',
        },
      },
      {
        ...{
          key: 'categories.edit',
          api: true,
          ...usual.edit,
          owned: false,
          needs: 'categories.view',
        },
        description: 'Make categories, and change their name and description.',
        descriptions: { nl: 'Categorieën maken, en hun naam en omschrijving wijzigen.' },
      },
      {
        ...{
          key: 'categories.delete',
          api: true,
          ...usual.delete,
          owned: false,
          needs: 'categories.view',
        },
        description: 'Delete categories for good. What is in them stays.',
        descriptions: { nl: 'Categorieën definitief verwijderen. Wat erin zit, blijft.' },
      },
    ],
  },
  {
    ...{ id: 'themes', title: 'Themes', titles: { nl: 'Thema’s' }, plugin: false },
    permissions: [
      {
        ...{ key: 'themes.manage', title: 'Manage', titles: { nl: 'Beheren' }, owned: false },
        description:
          'Upload, replace and delete themes, choose the one for everything new, and delete templates.',
        descriptions: {
          nl: 'Thema’s uploaden, vervangen en verwijderen, het thema voor alles wat nieuw is kiezen, en templates verwijderen.',
        },
      },
    ],
  },
  {
    ...{ id: 'users', title: 'Users', titles: { nl: 'Gebruikers' }, plugin: false },
    permissions: [
      {
        ...{ key: 'users.view', api: true, ...usual.view, owned: false },
        description: 'See who can sign in, and with which role.',
        descriptions: { nl: 'Zien wie kan inloggen, en met welke rol.' },
      },
      {
        ...{
          key: 'users.edit',
          api: true,
          ...usual.edit,
          owned: false,
          needs: 'users.view',
        },
        description:
          'Invite people, change them and their email address, switch them off and send a link for a new password.',
        descriptions: {
          nl: 'Mensen uitnodigen, hen en hun e-mailadres wijzigen, uitschakelen en een link voor een nieuw wachtwoord sturen.',
        },
      },
      {
        ...{
          key: 'users.delete',
          api: true,
          ...usual.delete,
          owned: false,
          needs: 'users.view',
        },
        description: 'Delete anyone for good, except administrators.',
        descriptions: { nl: 'Iedereen definitief verwijderen, behalve beheerders.' },
      },
    ],
  },
  {
    ...{ id: 'general', title: 'General settings', titles: { nl: 'Algemene instellingen' } },
    plugin: false,
    permissions: [
      {
        ...{ key: 'general.view', ...usual.view, owned: false },
        description:
          'See the time zone, the default country for phone numbers, the websites that may show forms, website tracking and when commands ran.',
        descriptions: {
          nl: 'De tijdzone, het standaardland voor telefoonnummers, de websites die formulieren mogen tonen, websitetracking en wanneer commando’s draaiden zien.',
        },
      },
      {
        ...{ key: 'general.edit', ...usual.edit, owned: false, needs: 'general.view' },
        description:
          'Choose the time zone, the default country for phone numbers and the websites that may show forms, and set up website tracking.',
        descriptions: {
          nl: 'De tijdzone, het standaardland voor telefoonnummers en de websites die formulieren mogen tonen kiezen, en websitetracking instellen.',
        },
      },
    ],
  },
  {
    ...{ id: 'mail', title: 'Email', titles: { nl: 'E-mail' }, plugin: false },
    permissions: [
      {
        ...{ key: 'mail.view', ...usual.view, owned: false },
        description:
          'See which service and sender Vocator uses for email, but not the password or key.',
        descriptions: {
          nl: 'Zien welke dienst en afzender Vocator voor e-mail gebruikt, maar niet het wachtwoord of de sleutel.',
        },
      },
      {
        ...{ key: 'mail.edit', ...usual.edit, owned: false, needs: 'mail.view' },
        description:
          'Choose the service that sends the emails. Whoever manages that one can read the links to sign in, also of administrators.',
        descriptions: {
          nl: 'De dienst kiezen die de e-mails verstuurt. Wie die beheert, kan de links om in te loggen lezen, ook die van beheerders.',
        },
      },
    ],
  },
  {
    ...{ id: 'plugins', title: 'Plugins', titles: {}, plugin: false },
    permissions: [
      {
        ...{ key: 'plugins.view', ...usual.view, owned: false },
        description:
          'See which plugins there are, and what went wrong with one. Installing is done on the server.',
        descriptions: {
          nl: 'Zien welke plugins er zijn, en wat er misging. Installeren gaat op de server.',
        },
      },
    ],
  },
  {
    ...{ id: 'files', title: 'Library', titles: { nl: 'Bibliotheek' }, plugin: false },
    permissions: [
      {
        ...{ key: 'files.view', api: true, title: 'See files through the API' },
        ...{ titles: { nl: 'Bestanden zien via de API' }, owned: false },
        description:
          'Read with an app which pictures and PDFs there are, also those with a hidden address. In Vocator, everyone who can see emails, forms or landing pages sees the library.',
        descriptions: {
          nl: 'Met een app lezen welke afbeeldingen en pdf’s er zijn, ook die met een verborgen adres. In Vocator ziet iedereen die e-mails, formulieren of landingspagina’s kan zien de bibliotheek.',
        },
      },
    ],
  },
  {
    ...{ id: 'apps', title: 'API', titles: {}, plugin: false },
    permissions: [
      {
        ...{ key: 'apps.view', ...usual.view, owned: false },
        description: 'See which apps can use the API, what they may do and their requests.',
        descriptions: {
          nl: 'Zien welke apps de API kunnen gebruiken, wat ze mogen en wat ze opvragen.',
        },
      },
      {
        ...{ key: 'apps.edit', ...usual.edit, owned: false, needs: 'apps.view' },
        description:
          'Make and change apps and their keys. An app never gets more permissions than the person who makes it.',
        descriptions: {
          nl: 'Apps en hun sleutels maken en wijzigen. Een app krijgt nooit meer rechten dan wie hem maakt.',
        },
      },
      {
        ...{ key: 'apps.delete', ...usual.delete, owned: false, needs: 'apps.view' },
        description: 'Delete any app. Its key stops working right away.',
        descriptions: { nl: 'Elke app verwijderen. De sleutel werkt dan meteen niet meer.' },
      },
    ],
  },
  {
    ...{ id: 'activity', title: 'Activity', titles: { nl: 'Activiteit' }, plugin: false },
    permissions: [
      {
        ...{ key: 'activity.view', api: true, ...usual.view, owned: false },
        description: 'See what everyone did, and from which IP address.',
        descriptions: { nl: 'Zien wat iedereen deed, en vanaf welk IP-adres.' },
      },
    ],
  },
];

/** What a plugin adds to the list. */
export interface PluginPermissions extends Titled {
  id: string;
  /** Its own categories, next to the one with the title of the plugin. */
  categories: (Titled & { id: string })[];
  /** Each in a category of the plugin or of Vocator. */
  permissions: (Permission & { category: string })[];
}

/** Every permission there is, of Vocator and of its plugins, in categories. */
export function listPermissions(plugins: PluginPermissions[]): PermissionGroup[] {
  const groups = corePermissions.map((group) => ({
    ...group,
    permissions: [...group.permissions],
  }));
  for (const { id, title, titles, categories, permissions } of plugins) {
    const added = [{ id, title, titles }, ...categories].map((category) => ({
      ...category,
      plugin: true,
      permissions: [] as Permission[],
    }));
    for (const { category, ...permission } of permissions) {
      const own = added.find((group) => group.id === category);
      const core = groups.find((group) => !group.plugin && group.id === category);
      if (own) {
        own.permissions.push(permission);
      } else {
        core?.permissions.push({ ...permission, plugin: { title, titles } });
      }
    }
    groups.push(...added.filter(({ permissions }) => permissions.length));
  }
  return groups;
}

/** Adds the permissions that others need, such as seeing users for someone who may change them. */
export function withNeeded(permissions: Permissions, groups: PermissionGroup[]): Permissions {
  const all = { ...permissions };
  const known = groups.flatMap((group) => group.permissions);
  // From the back, because one that others need can need another one, which is in the list before it.
  for (const { key, needs } of known.toReversed()) {
    const reach = all[key];
    const needed = known.find((permission) => permission.key === needs);
    if (!reach || !needed) {
      continue;
    }
    // Someone who may edit the items of their role also sees those, and not only their own.
    const least = needed.owned ? reach : 'all';
    const now = all[needed.key];
    if (!now || reaches.indexOf(now) < reaches.indexOf(least)) {
      all[needed.key] = least;
    }
  }
  return all;
}

/** From the least to the most. */
const reaches: Reach[] = ['own', 'role', 'all'];

export interface RoleRights {
  id: string;
  admin: boolean;
  permissions: Permissions;
}

/**
 * Whether someone may give this role to others, and change the people who have it. Never when the
 * role can do more than they can themselves, or they could use it to get more.
 */
export function covers(user: Pick<User, 'admin' | 'roleId' | 'permissions'>, role: RoleRights) {
  if (user.admin) {
    return true;
  }
  if (role.admin) {
    return false;
  }
  return Object.entries(role.permissions).every(([key, reach]) => {
    const own = user.permissions[key];
    if (own === 'all' || (own && reach === 'own')) {
      return true;
    }
    // "Same role" means other people when it is another role.
    return own === 'role' && reach === 'role' && role.id === user.roleId;
  });
}

export function createUser(row: Omit<User, 'may' | 'reach'>): User {
  const reachOf = (permission: string): Reach | undefined =>
    row.admin ? 'all' : row.permissions[permission];
  function rows(permission: string, ownerColumn: string) {
    const owner = sql.ref(ownerColumn);
    switch (reachOf(permission)) {
      case 'all':
        return sql<SqlBool>`true`;
      case 'role':
        return sql<SqlBool>`${owner} in (select id from users where role_id = ${row.roleId})`;
      case 'own':
        return sql<SqlBool>`${owner} = ${row.id}`;
      default:
        return sql<SqlBool>`false`;
    }
  }
  const user: User = {
    ...row,
    may: (permission) => reachOf(permission) !== undefined,
    reach: (permission, ownerColumn) => ({
      expressionType: undefined,
      // Kysely calls this when it builds the query, so asking for the reach alone does not count.
      toOperationNode() {
        markReached(user, permission);
        return rows(permission, ownerColumn).toOperationNode();
      },
    }),
  };
  return user;
}

/** Someone with their role of now, for work that goes on without them. Nobody if they cannot sign in. */
export async function findUser(db: Kysely<Database>, id: string) {
  const user = await db
    .selectFrom('users')
    .innerJoin('roles', 'roles.id', 'users.roleId')
    .select(['users.id', 'users.name', 'users.email', 'users.roleId'])
    .select(['roles.name as role', 'roles.admin', 'roles.permissions'])
    .where('users.id', '=', id)
    .where('users.active', '=', true)
    .executeTakeFirst();
  return user && createUser(user);
}

/** Makes `allow`, which says who may use a route. */
export function createAllow(groups: PermissionGroup[]): PluginContext['allow'] {
  const permissions = groups.flatMap((group) => group.permissions);
  return (key, { reach = true } = {}) => {
    // For everyone, because a request only gets this far after the login. A permission has a dot.
    if (key === 'signed-in') {
      return guard(() => {});
    }
    const permission = permissions.find((permission) => permission.key === key);
    if (!permission) {
      throw new Error(`The permission "${key}" does not exist.`);
    }
    return guard(
      ({ user }) => {
        if (!user.may(key)) {
          throw notAllowed();
        }
      },
      permission.owned && reach ? key : undefined,
    );
  };
}

export const notAllowed = () => fail(403, 'Your role does not allow this.', 'not-allowed');

export const adminOnly = guard(({ user }) => {
  if (!user.admin) {
    throw fail(403, 'Only administrators can do this.', 'not-allowed');
  }
});
