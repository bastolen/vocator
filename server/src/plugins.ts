import { spawnSync } from 'node:child_process';
import {
  existsSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  renameSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { isAbsolute, join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';

import type { ServerPlugin } from '@vocator/plugin-kit/server';

import { FieldName, FieldType, type Option } from './field-types.ts';
import type { MergeSource } from './merge-sources.ts';
import type { PageBlockInfo } from './page-plugins.ts';
import { corePermissions, usualTitles, type PluginPermissions } from './permissions.ts';
import { kindOf } from './rule-query.ts';
import type { Subject } from './rules.ts';
import { sure } from './sure.ts';

/** Where the screens of a plugin are in the menu. */
export interface PluginMenu {
  /** One of Vocator, or one of its own. */
  category: string | { title: string; titles: Record<string, string> };
  items: {
    /** After the address of the plugin. Nothing is its first screen. */
    path: string;
    title: string;
    titles: Record<string, string>;
    /** Only for people with this permission, such as `hello.view`. */
    permission?: string;
  }[];
}

/** A block for the email editor. What it does is in the code of the plugin. */
export interface PluginBlockInfo {
  key: string;
  title: string;
  titles: Record<string, string>;
  /** Only people with this permission can add it, such as `hello.greet`. */
  permission?: string;
}

/** A block for the editor. */
export interface PluginEditorBlock extends PluginBlockInfo, PageBlockInfo {
  /** Where it can be. */
  on: ('email' | 'page')[];
}

/** A way to start a campaign. The code of the plugin says when it happens. */
/** Something that people do, for the rules of scores. */
export interface PluginScoreRule {
  key: string;
  title: string;
  titles: Record<string, string>;
}

export interface PluginCampaignStart {
  key: string;
  title: string;
  titles: Record<string, string>;
  /** What comes with it. */
  fields: { name: string; title: string; titles: Record<string, string>; type: FieldType }[];
}

/** A question for forms. What it does is in the code of the plugin. */
export interface PluginQuestionInfo extends PluginBlockInfo {
  /** What holds the answer, so also which contact fields it can fill. */
  base: FieldType;
}

/** Where a plugin can add a part, on a page that Vocator already has. */
export const partPlaces = [
  'contact.card',
  'contact.tab',
  'contact.action',
  'planned.action',
  'contacts.column',
  'dashboard.part',
  'form.place',
  'settings.page',
  'account.section',
  'users.section',
  'email.section',
] as const;
export type PartPlace = (typeof partPlaces)[number];

/** A part of a page. What it shows is in the code of the plugin. */
export interface PluginPart {
  /** Says what it is about, for who chooses it. Only on the dashboard. */
  description?: string;
  descriptions?: Record<string, string>;
  /** False when people have to add it to their dashboard themselves. */
  default?: boolean;
  place: PartPlace;
  key: string;
  title: string;
  titles: Record<string, string>;
  /** Only people with this permission see it, such as `hello.view`. */
  permission?: string;
}

/** A step that it adds to the setup. */
export interface PluginSetupStep {
  key: string;
  title: string;
  titles: Record<string, string>;
}

/** A line to start something new, in "Find anything". */
export interface PluginQuickAction {
  key: string;
  title: string;
  titles: Record<string, string>;
  /** Below the address of the plugin, such as `orders/new`. */
  path: string;
  permission?: string;
}

/** A type of contact field, on top of one of Vocator. What it shows is in the code of the plugin. */
export interface PluginFieldType {
  key: string;
  title: string;
  titles: Record<string, string>;
  /** How Vocator keeps the value, and shows it without the plugin. */
  base: FieldType;
}

/** A way to compare fields in duplicate rules. What it does is in the code of the plugin. */
export interface PluginComparison {
  key: string;
  title: string;
  titles: Record<string, string>;
  /** The types of fields that it works for. */
  types: FieldType[];
}

/** Something that looks for spam in forms. What it does is in the code of the plugin. */
export interface PluginSpamCheck {
  key: string;
  /** Why an entry is spam, such as "Known by Filter". */
  title: string;
  titles: Record<string, string>;
}

/** Where people can import contacts from, next to a file. What it does is in the code of the plugin. */
export interface PluginImportSource {
  key: string;
  title: string;
  titles: Record<string, string>;
  /** Only people with this permission see it, such as `hello.view`. */
  permission?: string;
}

/** Something that can happen with a contact. The plugin adds it to the timeline when it does. */
export interface PluginContactEvent {
  key: string;
  /** A sentence with a place for `{who}` did it, and for `{what}` it was about. */
  title: string;
  titles: Record<string, string>;
}

/** Something that someone can do with many contacts at once. The code of the plugin does it. */
export interface PluginContactAction {
  key: string;
  title: string;
  titles: Record<string, string>;
  /** Only people with this permission can do it, such as `hello.greet`. */
  permission?: string;
}

/** Something of a plugin that people can restore from the bin. The code of the plugin does it. */
export interface PluginBinKind {
  key: string;
  title: string;
  titles: Record<string, string>;
  /** Only people with this permission see it there, such as `hello.greet`. */
  permission: string;
}

/** Something that can happen after someone sent a form. The code of the plugin does it. */
export interface PluginFormAction {
  key: string;
  title: string;
  titles: Record<string, string>;
  /** Only people with this permission can add it to a form, such as `hello.greet`. */
  permission?: string;
  /** Whether it only runs when the entry has a contact. */
  needsContact: boolean;
  /** What people fill in when they add it. Every answer is a text. */
  fields: { key: string; title: string; titles: Record<string, string>; required: boolean }[];
}

/** A kind of file to export contacts to, next to CSV. What is in it comes from the code of the plugin. */
export interface PluginExportFormat {
  key: string;
  title: string;
  titles: Record<string, string>;
  /** What the name of the file ends with, such as `json`. */
  extension: string;
  /** Only people with this permission can choose it, such as `hello.greet`. */
  permission?: string;
}

/** Something of a plugin that a rule can be about. The value comes from the code of the plugin. */
export type PluginRule = Omit<Subject, 'sensitive' | 'plugin'>;

export interface ActivityKind {
  /** For example `hello:greeted`. */
  kind: string;
  label: string;
  labels: Record<string, string>;
  sentence: string;
  sentences: Record<string, string>;
}

/**
 * A plugin is an npm package with this in its package.json:
 *
 *   "vocator": { "id": "hello", "title": "Hello", "titles": { "nl": "Hallo" } }
 *
 * where `titles` has the title in other languages. It can add permissions, which administrators then
 * give to roles. This one is called "hello.greet" in the code:
 *
 *   "permissions": [{
 *     "key": "greet",
 *     "title": "Say hello", "titles": { "nl": "Hallo zeggen" },
 *     "description": "Greet someone by name.",
 *     "descriptions": { "nl": "Iemand bij naam begroeten." }
 *   }]
 *
 * An `owned` one can be limited to someone's own items. The keys `view`, `edit` and `delete` have a
 * title already, and whoever gets `edit` or `delete` also gets `view`. One with `"api": true` can also
 * go to apps, for the requests that the plugin adds with `addApiRequest`.
 *
 * A permission is in the category of the plugin, unless it has a `category`: one of Vocator, such as
 * "users", or another one of the plugin:
 *
 *   "categories": [{ "id": "cards", "title": "Cards", "titles": { "nl": "Kaarten" } }]
 *
 * It can also write entries in the activity log. A sentence can have a place for `{who}` did it and
 * for `{what}` it was about. The label is for the filter:
 *
 *   "activity": [{
 *     "key": "greeted",
 *     "label": "Greeting", "labels": { "nl": "Begroeting" },
 *     "sentence": "{who} greeted {what}", "sentences": { "nl": "{who} begroette {what}" }
 *   }]
 *
 * Its screen is in the menu under Plugins. It can choose another category of Vocator, or bring its
 * own. It can also have more than one item, each for a part of its screen:
 *
 *   "menu": {
 *     "category": { "title": "Learning", "titles": { "nl": "Leren" } },
 *     "items": [
 *       { "title": "Courses", "titles": { "nl": "Cursussen" } },
 *       { "path": "teachers", "title": "Teachers", "permission": "teachers.view" }
 *     ]
 *   }
 *
 * It can add blocks to the email editor. It then needs both files, which say what the blocks do:
 *
 *   "blocks": [{ "key": "course", "title": "Course", "titles": { "nl": "Cursus" } }]
 *
 * It can add questions to forms, in the same way. `base` is the type of contact field that can hold
 * the answer:
 *
 *   "questions": [{ "key": "mood", "title": "Mood", "base": "text" }]
 *
 * It can add steps to campaigns, in the same way as blocks:
 *
 *   "campaignSteps": [{ "key": "call", "title": "Call", "titles": { "nl": "Bellen" } }]
 *
 * It can start campaigns, with values that the steps can use, such as `{{start:total}}`. The type is
 * `text`, `number`, `date`, `date-time` or `yes-no`:
 *
 *   "campaignStarts": [{
 *     "key": "ordered", "title": "Someone orders", "titles": { "nl": "Iemand bestelt" },
 *     "fields": [{ "name": "total", "title": "Total", "type": "number" }]
 *   }]
 *
 * It can add things that people do for the rules of scores, which give points for them:
 *
 *   "scoreRules": [{ "key": "ordered", "title": "Orders something", "titles": { "nl": "Bestelt iets" } }]
 *
 * It can look for spam in the entries of forms. The title says why something is spam:
 *
 *   "spamChecks": [{ "key": "words", "title": "Words of spammers" }]
 *
 * It can also add parts to pages of Vocator. `partPlaces` has the places:
 *
 *   "parts": [{ "place": "contact.card", "key": "orders", "title": "Orders", "permission": "view" }]
 *
 * It can add types of contact fields. `base` is the type of Vocator that holds the value:
 *
 *   "fieldTypes": [{ "key": "stars", "title": "Stars", "base": "number" }]
 *
 * It can add ways to compare fields in duplicate rules. The code of each is in server.ts:
 *
 *   "comparisons": [{ "key": "initials", "title": "Initials", "types": ["text"] }]
 *
 * It can add sources to import contacts from. The code of each is in server.ts:
 *
 *   "importSources": [{ "key": "customers", "title": "Customers", "permission": "view" }]
 *
 * It can add events to the timeline of a contact, which can have the same places as a sentence:
 *
 *   "contactEvents": [{ "key": "ordered", "title": "Ordered {what}" }]
 *
 * It can add actions for many contacts at once in the list. The code of each is in server.ts:
 *
 *   "contactActions": [{ "key": "greet", "title": "Say hello", "permission": "greet" }]
 *
 * It can put what people delete in the bin, so they can restore it. The code of each is in server.ts:
 *
 *   "binKinds": [{ "key": "card", "title": "Card", "permission": "greet" }]
 *
 * It can add actions for after someone sent a form, with fields to fill in. The code of each is in
 * server.ts:
 *
 *   "formActions": [{
 *     "key": "greet", "title": "Send a card", "needsContact": true,
 *     "fields": [{ "key": "words", "title": "Words on the card", "required": true }]
 *   }]
 *
 * It can add kinds of files to export contacts to. The code of each is in server.ts:
 *
 *   "exportFormats": [{ "key": "json", "title": "JSON", "extension": "json" }]
 *
 * It can add a source of merge tags, for what emails can fill in. This one is `{{workshop:title}}`. With
 * `"pages": true`, landing pages can use it too:
 *
 *   "mergeSources": [{
 *     "key": "workshop", "title": "Workshop", "titles": { "nl": "Workshop" },
 *     "fields": [{ "name": "title", "title": "Workshop title", "sample": "Wheel throwing" }]
 *   }]
 *
 * It can add steps to the setup, which administrators go through after installing Vocator:
 *
 *   "setupSteps": [{ "key": "connect", "title": "Webshop", "titles": { "nl": "Webwinkel" } }]
 *
 * It can add lines to start something new from "Find anything". The path is one of its screen:
 *
 *   "quickActions": [{ "key": "order", "title": "New order", "path": "orders/new", "permission": "edit" }]
 *
 * It can add rules for segments. The type is one of a contact field, but not several choices:
 *
 *   "rules": [{ "key": "orders", "title": "Orders", "titles": { "nl": "Bestellingen" }, "type": "number" }]
 *
 * Or the type is "event", for something that people do. A rule then counts how often. In "details" is
 * what people can choose about it, and only who has the permission sees that:
 *
 *   "rules": [{
 *     "key": "bought", "title": "Bought a product", "type": "event", "permission": "orders",
 *     "details": [{ "key": "product", "title": "Product", "titles": { "nl": "Product" } }]
 *   }]
 *
 * It has one or more of these files:
 *
 *   dist/server.js         adds API routes, loaded when Vocator starts
 *   dist/screen/index.js   adds a screen, loaded by the browser when someone opens it
 *   dist/page/index.js     makes its blocks on landing pages do something, loaded by visitors
 *
 * The plugins folder is an ordinary npm project. Its dependencies are the installed plugins.
 */
export interface Plugin extends PluginPermissions {
  packageName: string;
  version: string;
  /** From the package.json of the plugin. */
  description: string;
  activity: ActivityKind[];
  menu: PluginMenu;
  blocks: PluginEditorBlock[];
  questions: PluginQuestionInfo[];
  /** The steps that it adds to campaigns. */
  campaignSteps: PluginBlockInfo[];
  campaignStarts: PluginCampaignStart[];
  scoreRules: PluginScoreRule[];
  spamChecks: PluginSpamCheck[];
  parts: PluginPart[];
  setupSteps: PluginSetupStep[];
  quickActions: PluginQuickAction[];
  fieldTypes: PluginFieldType[];
  contactEvents: PluginContactEvent[];
  contactActions: PluginContactAction[];
  binKinds: PluginBinKind[];
  formActions: PluginFormAction[];
  exportFormats: PluginExportFormat[];
  mergeSources: MergeSource[];
  comparisons: PluginComparison[];
  rules: PluginRule[];
  importSources: PluginImportSource[];
  /** The folders in `themes`. */
  themes: { key: string; dir: string }[];
  /** What is wrong in its package.json. It does not start then, and adds no permissions. */
  problem?: string;
  serverFile?: string;
  screenDir?: string;
  /** The script for landing pages, which everyone may load. */
  pageDir?: string;
}

export function listPlugins(pluginsDir: string): Plugin[] {
  return installedPackages(pluginsDir).flatMap((name) => readPlugin(pluginsDir, name) ?? []);
}

export function addPlugin(pluginsDir: string, source: string) {
  mkdirSync(pluginsDir, { recursive: true });
  const manifest = join(pluginsDir, 'package.json');
  if (!existsSync(manifest)) {
    writeFileSync(manifest, '{ "private": true }\n');
  }

  const before = installedPackages(pluginsDir);
  // npm runs in the plugins folder, so a path such as ./my-plugin has to be made complete first.
  const target = /^\.\.?\//.test(source) ? resolve(source) : source;
  const putBack = isAbsolute(target) ? setAside(pluginsDir, target, before) : undefined;
  try {
    npm(pluginsDir, 'install', target);
  } catch (error) {
    putBack?.();
    throw error;
  }
  rmSync(join(pluginsDir, asideName), { recursive: true, force: true });

  const problem = findProblem(pluginsDir, before);
  if (!problem) {
    return;
  }
  npm(pluginsDir, 'uninstall', problem.packageName);
  throw new Error(`Not installed. ${problem.message}`);
}

const asideName = '.previous';

/**
 * npm keeps the files of a plugin from a folder as long as the version is the same, also after a new
 * build. So this moves them out of the way first. Gives a function that puts them back.
 */
function setAside(pluginsDir: string, folder: string, installed: string[]) {
  const manifest = join(folder, 'package.json');
  const name = existsSync(manifest) ? readJson(manifest).name : undefined;
  const files = join(pluginsDir, 'node_modules', String(name));
  if (!installed.includes(name) || !existsSync(files)) {
    return;
  }
  const aside = join(pluginsDir, asideName);
  rmSync(aside, { recursive: true, force: true });
  renameSync(files, aside);
  return () => {
    rmSync(files, { recursive: true, force: true });
    renameSync(aside, files);
  };
}

function findProblem(pluginsDir: string, before: string[]) {
  const plugins = listPlugins(pluginsDir);
  for (const packageName of installedPackages(pluginsDir)) {
    if (before.includes(packageName)) {
      continue;
    }
    const added = plugins.find((plugin) => plugin.packageName === packageName);
    if (!added) {
      return { packageName, message: `${packageName} is not a Vocator plugin.` };
    }
    const twin = plugins.find((plugin) => plugin.id === added.id && plugin !== added);
    if (twin) {
      return { packageName, message: `${twin.packageName} already uses the id "${added.id}".` };
    }
    if (added.problem) {
      return { packageName, message: added.problem };
    }
    for (const { id } of added.mergeSources) {
      const other = plugins.find(
        (plugin) => plugin !== added && plugin.mergeSources.some((source) => source.id === id),
      );
      if (other) {
        const message = `${other.packageName} already has the source of merge tags "${id}".`;
        return { packageName, message };
      }
    }
  }
}

export function removePlugin(pluginsDir: string, packageName: string) {
  if (!installedPackages(pluginsDir).includes(packageName)) {
    throw new Error(`${packageName} is not installed.`);
  }
  npm(pluginsDir, 'uninstall', packageName);
}

export async function importServerPart(file: string): Promise<ServerPlugin> {
  const module = await import(pathToFileURL(file).href);
  if (typeof module.default !== 'function') {
    throw new Error(`${file} has no default export`);
  }
  return module.default;
}

function installedPackages(pluginsDir: string): string[] {
  const manifest = join(pluginsDir, 'package.json');
  return existsSync(manifest) ? Object.keys(readJson(manifest).dependencies ?? {}) : [];
}

/** One of the kinds of activity in the package.json of a plugin. */
interface ActivityOfPlugin {
  key: string;
  label?: string;
  labels?: Record<string, string>;
  sentence?: string;
  sentences?: Record<string, string>;
}

/**
 * Reads one installed package. Nothing if it is no plugin, and with `problem` if it cannot work.
 */
function readPlugin(pluginsDir: string, packageName: string): Plugin | undefined {
  const dir = join(pluginsDir, 'node_modules', packageName);
  if (!existsSync(join(dir, 'package.json'))) {
    return;
  }
  const { version, description = '', vocator } = readJson(join(dir, 'package.json'));
  if (!vocator?.title || !/^[a-z][a-z0-9-]*$/.test(vocator.id) || isCore(vocator.id)) {
    return;
  }

  const serverFile = join(dir, 'dist/server.js');
  const screenDir = join(dir, 'dist/screen');
  const hasBoth = existsSync(serverFile) && existsSync(join(screenDir, 'index.js'));
  const pageDir = join(dir, 'dist/page');
  const hasPage = existsSync(join(pageDir, 'index.js'));
  const dashboardParts = ((vocator as Manifest).parts ?? []).filter(
    ({ place }) => place === 'dashboard.part',
  );
  const themes = readThemes(join(dir, 'themes'));
  const wrongTheme = themes.find(({ key }) => !/^[a-z][a-z0-9-]*$/.test(key));
  const problem =
    findMistake(vocator) ??
    (wrongTheme &&
      `The folder "themes/${wrongTheme.key}" needs a name with only small letters, numbers and dashes.`) ??
    (vocator.blocks?.length && !hasBoth
      ? 'A plugin with blocks needs both server.ts and screen.tsx.'
      : (vocator as Manifest).blocks?.some(({ script }) => script) && !hasPage
        ? 'A plugin with a script for landing pages needs page.ts.'
        : vocator.campaignSteps?.length && !hasBoth
          ? 'A plugin with campaign steps needs both server.ts and screen.tsx.'
          : vocator.campaignStarts?.length && !existsSync(serverFile)
            ? 'A plugin that starts campaigns needs server.ts.'
            : vocator.scoreRules?.length && !existsSync(serverFile)
              ? 'A plugin with rules for scores needs server.ts.'
              : vocator.questions?.length && !hasBoth
                ? 'A plugin with questions needs both server.ts and screen.tsx.'
                : vocator.setupSteps?.length && !hasBoth
                  ? 'A plugin with steps of the setup needs both server.ts and screen.tsx.'
                  : vocator.parts?.length && !existsSync(join(screenDir, 'index.js'))
                    ? 'A plugin with parts needs screen.tsx.'
                    : dashboardParts.length && !existsSync(serverFile)
                      ? 'A plugin with a part of the dashboard needs server.ts.'
                      : vocator.fieldTypes?.length && !existsSync(join(screenDir, 'index.js'))
                        ? 'A plugin with types of fields needs screen.tsx.'
                        : vocator.comparisons?.length && !existsSync(serverFile)
                          ? 'A plugin with comparisons needs server.ts.'
                          : vocator.spamChecks?.length && !existsSync(serverFile)
                            ? 'A plugin with spam checks needs server.ts.'
                            : vocator.rules?.length && !existsSync(serverFile)
                              ? 'A plugin with rules needs server.ts.'
                              : vocator.contactActions?.length && !existsSync(serverFile)
                                ? 'A plugin with contact actions needs server.ts.'
                                : vocator.binKinds?.length && !existsSync(serverFile)
                                  ? 'A plugin with kinds for the bin needs server.ts.'
                                  : vocator.formActions?.length && !existsSync(serverFile)
                                    ? 'A plugin with form actions needs server.ts.'
                                    : vocator.importSources?.length && !existsSync(serverFile)
                                      ? 'A plugin with import sources needs server.ts.'
                                      : vocator.exportFormats?.length && !existsSync(serverFile)
                                        ? 'A plugin with export formats needs server.ts.'
                                        : undefined);
  return {
    packageName,
    version,
    id: vocator.id,
    title: vocator.title,
    titles: vocator.titles ?? {},
    description,
    ...(problem ? { problem, categories: [], permissions: [] } : readPermissions(vocator)),
    activity: (vocator.activity ?? []).map(
      ({ key, label = key, labels = {}, sentence, sentences = {} }: ActivityOfPlugin) => ({
        kind: `${vocator.id}:${key}`,
        label,
        labels,
        sentence: sentence ?? `{who}: ${label}`,
        sentences,
      }),
    ),
    menu: problem ? { category: 'plugins', items: [] } : readMenu(vocator),
    blocks: (problem ? [] : ((vocator as Manifest).blocks ?? [])).map(
      ({ key, title, titles = {}, permission, on = ['email'], script = false, websites = {} }) => ({
        ...{ key, title, titles, on, script },
        websites: { data: websites.data ?? [], frames: websites.frames ?? [] },
        ...(permission && { permission: `${vocator.id}.${permission}` }),
      }),
    ),
    campaignSteps: (problem ? [] : ((vocator as Manifest).campaignSteps ?? [])).map(
      ({ key, title, titles = {}, permission }) => ({
        ...{ key, title, titles },
        ...(permission && { permission: `${vocator.id}.${permission}` }),
      }),
    ),
    scoreRules: (problem ? [] : ((vocator as Manifest).scoreRules ?? [])).map(
      ({ key, title, titles = {} }) => ({ key, title, titles }),
    ),
    campaignStarts: (problem ? [] : ((vocator as Manifest).campaignStarts ?? [])).map(
      ({ key, title, titles = {}, fields = [] }) => ({
        ...{ key, title, titles },
        fields: fields.map(({ name, title, titles = {}, type }) => ({
          ...{ name, title, titles, type: type as FieldType },
        })),
      }),
    ),
    questions: (problem ? [] : ((vocator as Manifest).questions ?? [])).map(
      ({ key, title, titles = {}, permission, base }) => ({
        ...{ key, title, titles, base: base as FieldType },
        ...(permission && { permission: `${vocator.id}.${permission}` }),
      }),
    ),
    setupSteps: (problem ? [] : ((vocator as Manifest).setupSteps ?? [])).map(
      ({ key, title, titles = {} }) => ({ key, title, titles }),
    ),
    quickActions: (problem ? [] : ((vocator as Manifest).quickActions ?? [])).map(
      ({ key, title, titles = {}, path, permission }) => ({
        ...{ key, title, titles, path },
        ...(permission && { permission: `${vocator.id}.${permission}` }),
      }),
    ),
    parts: (problem ? [] : ((vocator as Manifest).parts ?? [])).map(
      ({
        place,
        key,
        title,
        titles = {},
        description,
        descriptions = {},
        permission,
        ...rest
      }) => ({
        ...{ place: place as PartPlace, key, title, titles },
        ...(place === 'dashboard.part' && {
          ...{ description, descriptions, default: rest.default ?? true },
        }),
        ...(place === 'settings.page' && description && { description, descriptions }),
        ...(permission && { permission: `${vocator.id}.${permission}` }),
      }),
    ),
    fieldTypes: (problem ? [] : ((vocator as Manifest).fieldTypes ?? [])).map(
      ({ key, title, titles = {}, base }) => ({ key, title, titles, base: base as FieldType }),
    ),
    contactEvents: (problem ? [] : ((vocator as Manifest).contactEvents ?? [])).map(
      ({ key, title, titles = {} }) => ({ key, title, titles }),
    ),
    contactActions: (problem ? [] : ((vocator as Manifest).contactActions ?? [])).map(
      ({ key, title, titles = {}, permission }) => ({
        ...{ key, title, titles },
        ...(permission && { permission: `${vocator.id}.${permission}` }),
      }),
    ),
    binKinds: (problem ? [] : ((vocator as Manifest).binKinds ?? [])).map(
      ({ key, title, titles = {}, permission }) => ({
        ...{ key, title, titles, permission: `${vocator.id}.${permission}` },
      }),
    ),
    exportFormats: (problem ? [] : ((vocator as Manifest).exportFormats ?? [])).map(
      ({ key, title, titles = {}, extension, permission }) => ({
        ...{ key, title, titles, extension },
        ...(permission && { permission: `${vocator.id}.${permission}` }),
      }),
    ),
    mergeSources: (problem ? [] : ((vocator as Manifest).mergeSources ?? [])).map(
      ({ key, title, titles = {}, pages, fields }) => ({
        ...{ id: key, title, titles, ...(pages && { pages }) },
        fields: fields.map(({ name, title, titles = {}, sample = title }) => ({
          ...{ id: `${key}:${name}`, title, titles, sample },
        })),
      }),
    ),
    spamChecks: (problem ? [] : ((vocator as Manifest).spamChecks ?? [])).map(
      ({ key, title, titles = {} }) => ({ key, title, titles }),
    ),
    comparisons: (problem ? [] : ((vocator as Manifest).comparisons ?? [])).map(
      ({ key, title, titles = {}, types }) => ({ key, title, titles, types: types as FieldType[] }),
    ),
    rules: (problem ? [] : ((vocator as Manifest).rules ?? [])).map(
      ({ key, title, titles = {}, type, options = [], details = [], permission }) => ({
        ...{ on: `${vocator.id}:${key}`, title, titles, options },
        kind: type === 'event' ? type : kindOf(type as FieldType),
        ...(type === 'event' && {
          details: details.map(({ key, title, titles = {} }) => ({
            ...{ key, title, titles, options: [] },
          })),
        }),
        ...(permission && { permission: `${vocator.id}.${permission}` }),
      }),
    ),
    formActions: (problem ? [] : ((vocator as Manifest).formActions ?? [])).map(
      ({ key, title, titles = {}, permission, needsContact = false, fields = [] }) => ({
        ...{ key, title, titles, needsContact },
        fields: fields.map(({ key, title, titles = {}, required = false }) => ({
          ...{ key, title, titles, required },
        })),
        ...(permission && { permission: `${vocator.id}.${permission}` }),
      }),
    ),
    importSources: (problem ? [] : ((vocator as Manifest).importSources ?? [])).map(
      ({ key, title, titles = {}, permission }) => ({
        ...{ key, title, titles },
        ...(permission && { permission: `${vocator.id}.${permission}` }),
      }),
    ),
    themes: problem ? [] : themes,
    serverFile: existsSync(serverFile) ? serverFile : undefined,
    screenDir: existsSync(join(screenDir, 'index.js')) ? screenDir : undefined,
    pageDir: hasPage ? pageDir : undefined,
  };
}

/** Each folder is one theme, written as in a zip that people upload. */
function readThemes(dir: string) {
  if (!existsSync(dir)) {
    return [];
  }
  return readdirSync(dir, { withFileTypes: true })
    .filter((entry) => entry.isDirectory())
    .map(({ name }) => ({ key: name, dir: join(dir, name) }))
    .toSorted((a, b) => a.key.localeCompare(b.key));
}

interface Manifest {
  id: string;
  title: string;
  titles?: Record<string, string>;
  menu?: {
    category?: string | { title: string; titles?: Record<string, string> };
    items?: {
      path?: string;
      title: string;
      titles?: Record<string, string>;
      permission?: string;
    }[];
  };
  campaignSteps?: {
    key: string;
    title: string;
    titles?: Record<string, string>;
    permission?: string;
  }[];
  scoreRules?: { key: string; title: string; titles?: Record<string, string> }[];
  campaignStarts?: {
    key: string;
    title: string;
    titles?: Record<string, string>;
    fields?: { name: string; title: string; titles?: Record<string, string>; type: string }[];
  }[];
  blocks?: {
    key: string;
    title: string;
    titles?: Record<string, string>;
    permission?: string;
    on?: ('email' | 'page')[];
    script?: boolean;
    websites?: { data?: string[]; frames?: string[] };
  }[];
  questions?: {
    key: string;
    title: string;
    titles?: Record<string, string>;
    permission?: string;
    base: string;
  }[];
  parts?: {
    place: string;
    key: string;
    title: string;
    titles?: Record<string, string>;
    description?: string;
    descriptions?: Record<string, string>;
    permission?: string;
    default?: boolean;
  }[];
  setupSteps?: { key: string; title: string; titles?: Record<string, string> }[];
  quickActions?: {
    key: string;
    title: string;
    titles?: Record<string, string>;
    path: string;
    permission?: string;
  }[];
  fieldTypes?: { key: string; title: string; titles?: Record<string, string>; base: string }[];
  spamChecks?: { key: string; title: string; titles?: Record<string, string> }[];
  comparisons?: { key: string; title: string; titles?: Record<string, string>; types: string[] }[];
  importSources?: {
    key: string;
    title: string;
    titles?: Record<string, string>;
    permission?: string;
  }[];
  contactEvents?: { key: string; title: string; titles?: Record<string, string> }[];
  contactActions?: {
    key: string;
    title: string;
    titles?: Record<string, string>;
    permission?: string;
  }[];
  binKinds?: {
    key: string;
    title: string;
    titles?: Record<string, string>;
    permission: string;
  }[];
  formActions?: {
    key: string;
    title: string;
    titles?: Record<string, string>;
    permission?: string;
    needsContact?: boolean;
    fields?: { key: string; title: string; titles?: Record<string, string>; required?: boolean }[];
  }[];
  exportFormats?: {
    key: string;
    title: string;
    titles?: Record<string, string>;
    extension: string;
    permission?: string;
  }[];
  mergeSources?: {
    key: string;
    title: string;
    titles?: Record<string, string>;
    /** Whether landing pages can use it too. */
    pages?: true;
    fields: { name: string; title: string; titles?: Record<string, string>; sample?: string }[];
  }[];
  rules?: {
    key: string;
    title: string;
    titles?: Record<string, string>;
    type: string;
    options?: Option[];
    /** Only for an event. */
    details?: { key: string; title: string; titles?: Record<string, string> }[];
    permission?: string;
  }[];
  categories?: { id: string; title: string; titles?: Record<string, string> }[];
  permissions?: {
    key: string;
    title?: string;
    titles?: Record<string, string>;
    description: string;
    descriptions?: Record<string, string>;
    category?: string;
    owned?: boolean;
    api?: boolean;
  }[];
}

/**
 * What the plugin adds to the list of permissions. Its id comes before every key and category, so it
 * can never change one of Vocator or of another plugin.
 */
function readPermissions({ id, categories = [], permissions = [] }: Manifest) {
  const keys = permissions.map(({ key }) => key);
  return {
    categories: categories.map((own) => ({ titles: {}, ...own, id: `${id}.${own.id}` })),
    permissions: permissions.map(({ key, category, ...permission }) => {
      const { title = '', titles = {}, description, descriptions = {} } = permission;
      const { owned = false, api = false } = permission;
      const view = key.replace(/(^|\.)(edit|delete)$/, '$1view');
      const own = categories.some((known) => known.id === category);
      return {
        ...{ key: `${id}.${key}`, description, descriptions, owned, ...(api && { api }) },
        ...(title ? { title, titles } : sure(usualTitles[lastPart(key)])),
        needs: view !== key && keys.includes(view) ? `${id}.${view}` : undefined,
        category: own ? `${id}.${category}` : (category ?? id),
      };
    }),
  };
}

/** An address below the one of the plugin. Empty is its first screen. */
const isPath = /^([\w-]+(\/[\w-]+)*)?$/;

/** The categories of the menu that a plugin can choose. */
const menuCategories = ['contacts', 'content', 'plugins'];

function readMenu({ id, title, titles = {}, menu = {} }: Manifest): PluginMenu {
  const { category = 'plugins', items = [{ title, titles }] } = menu;
  return {
    category: typeof category === 'string' ? category : { titles: {}, ...category },
    items: items.map(({ path = '', permission, ...item }) => ({
      ...{ path, titles: {}, ...item },
      ...(permission && { permission: `${id}.${permission}` }),
    })),
  };
}

/** The first mistake in the menu of a plugin, if there is one. */
function findMenuMistake({ menu = {}, permissions = [] }: Manifest) {
  const { category = 'plugins', items = [] } = menu;
  if (typeof category !== 'string') {
    if (!category?.title) {
      return 'The category in the menu has no title.';
    }
  } else if (!menuCategories.includes(category)) {
    return `There is no category "${category}" in the menu.`;
  }
  const paths = new Set<string>();
  for (const { path = '', title, permission } of items) {
    if (!isPath.test(path)) {
      return `"${path}" cannot be a path in the menu.`;
    }
    if (paths.has(path)) {
      return `The path "${path}" is in the menu twice.`;
    }
    if (!title) {
      return `The path "${path}" has no title in the menu.`;
    }
    if (permission && !permissions.some(({ key }) => key === permission)) {
      return `There is no permission "${permission}" for the menu.`;
    }
    paths.add(path);
  }
}

const blockPlaces = ['email', 'page'];
const isWebsite = /^https:\/\/(\*\.)?[a-z0-9-]+(\.[a-z0-9-]+)+(:\d{1,5})?$/;

/** The first mistake in the blocks of a plugin, if there is one. */
function findBlockMistake({ blocks = [], permissions }: Manifest) {
  const mistake = findKeyMistake('block', blocks, permissions);
  if (mistake) {
    return mistake;
  }
  for (const { key, on = ['email'], script, websites = {} } of blocks) {
    if (!Array.isArray(on) || !on.length || on.some((place) => !blockPlaces.includes(place))) {
      return `The block "${key}" has to be on "email", "page" or both.`;
    }
    if ((script || Object.keys(websites).length) && !on.includes('page')) {
      return `The block "${key}" is not for pages, so it cannot have a script or websites.`;
    }
    // These go in the security policy of a page, so nothing else can be in them.
    for (const website of [websites.data ?? [], websites.frames ?? []].flat()) {
      if (typeof website === 'string' && isWebsite.test(website)) {
        continue;
      }
      return `"${website}" is not a website for the block "${key}". Write it as "https://example.com".`;
    }
  }
}

const findStepMistake = ({ campaignSteps, permissions }: Manifest) =>
  findKeyMistake('step', campaignSteps, permissions);

const findSetupMistake = ({ setupSteps }: Manifest) =>
  findKeyMistake('step of the setup', setupSteps);

function findQuickActionMistake({ quickActions = [], permissions }: Manifest) {
  const wrong = quickActions.find(({ path }) => typeof path !== 'string' || !isPath.test(path));
  return (
    findKeyMistake('quick action', quickActions, permissions) ??
    (wrong && `"${wrong.path}" cannot be the path of the quick action "${wrong.key}".`)
  );
}

const givenTypes = ['text', 'number', 'date', 'date-time', 'yes-no'];

const findScoreRuleMistake = ({ scoreRules }: Manifest) =>
  findKeyMistake('rule of a score', scoreRules);

function findStartMistake({ campaignStarts = [] }: Manifest) {
  const mistake = findKeyMistake('start', campaignStarts);
  if (mistake) {
    return mistake;
  }
  for (const { key, fields = [] } of campaignStarts) {
    if (!Array.isArray(fields)) {
      return `The fields of the start "${key}" have to be a list.`;
    }
    const names = new Set<string>();
    for (const { name, title, type } of fields) {
      if (!FieldName.safeParse(name).success) {
        return `"${name}" cannot be the name of a field of the start "${key}".`;
      }
      if (names.has(name)) {
        return `The field "${name}" is in the start "${key}" twice.`;
      }
      if (!title) {
        return `The field "${name}" of the start "${key}" has no title.`;
      }
      if (!givenTypes.includes(type)) {
        return `There is no type "${type}" for the field "${name}" of the start "${key}".`;
      }
      names.add(name);
    }
  }
}

function findKeyMistake(
  what: 'block' | 'step' | 'start' | 'rule of a score' | 'step of the setup' | 'quick action',
  parts: NonNullable<Manifest['campaignSteps']> = [],
  permissions: Manifest['permissions'] = [],
) {
  const keys = new Set<string>();
  for (const { key, title, permission } of parts) {
    if (typeof key !== 'string' || !/^[a-z][\w-]{0,99}$/i.test(key)) {
      return `"${key}" cannot be the key of a ${what}.`;
    }
    if (keys.has(key)) {
      return `The ${what} "${key}" is there twice.`;
    }
    if (!title) {
      return `The ${what} "${key}" has no title.`;
    }
    if (permission && !permissions.some((known) => known.key === permission)) {
      return `There is no permission "${permission}" for the ${what} "${key}".`;
    }
    keys.add(key);
  }
}

function findQuestionMistake({ questions = [], permissions = [] }: Manifest) {
  const keys = new Set<string>();
  for (const { key, title, permission, base } of questions) {
    if (typeof key !== 'string' || !/^[a-z][\w-]{0,99}$/i.test(key)) {
      return `"${key}" cannot be the key of a question.`;
    }
    if (keys.has(key)) {
      return `The question "${key}" is there twice.`;
    }
    if (!title) {
      return `The question "${key}" has no title.`;
    }
    if (!FieldType.safeParse(base).success) {
      return `There is no type "${base}" for the question "${key}".`;
    }
    if (permission && !permissions.some((known) => known.key === permission)) {
      return `There is no permission "${permission}" for the question "${key}".`;
    }
    keys.add(key);
  }
}

function findSpamCheckMistake({ spamChecks = [] }: Manifest) {
  const keys = new Set<string>();
  for (const { key, title } of spamChecks) {
    if (typeof key !== 'string' || !/^[a-z][\w-]{0,99}$/i.test(key)) {
      return `"${key}" cannot be the key of a spam check.`;
    }
    if (keys.has(key)) {
      return `The spam check "${key}" is there twice.`;
    }
    if (!title) {
      return `The spam check "${key}" has no title.`;
    }
    keys.add(key);
  }
}

/** The first mistake in the parts that a plugin adds to pages, if there is one. */
function findPartMistake({ parts = [], permissions = [] }: Manifest) {
  const keys = new Set<string>();
  for (const { place, key, title, permission, description } of parts) {
    if (typeof key !== 'string' || !/^[a-z][\w-]{0,99}$/i.test(key)) {
      return `"${key}" cannot be the key of a part.`;
    }
    if (keys.has(key)) {
      return `The part "${key}" is there twice.`;
    }
    if (!title) {
      return `The part "${key}" has no title.`;
    }
    if (place === 'dashboard.part' && !description) {
      return `The part "${key}" has no description.`;
    }
    if (!partPlaces.some((known) => known === place)) {
      return `There is no place "${place}" for the part "${key}".`;
    }
    if (permission && !permissions.some((known) => known.key === permission)) {
      return `There is no permission "${permission}" for the part "${key}".`;
    }
    keys.add(key);
  }
}

function findFieldTypeMistake({ fieldTypes = [] }: Manifest) {
  const keys = new Set<string>();
  for (const { key, title, base } of fieldTypes) {
    if (typeof key !== 'string' || !/^[a-z][\w-]{0,99}$/i.test(key)) {
      return `"${key}" cannot be the key of a type of field.`;
    }
    if (keys.has(key)) {
      return `The type of field "${key}" is there twice.`;
    }
    if (!title) {
      return `The type of field "${key}" has no title.`;
    }
    if (!FieldType.safeParse(base).success) {
      return `There is no type "${base}" for the type of field "${key}".`;
    }
    keys.add(key);
  }
}

/** The first mistake in the comparisons for duplicates of a plugin, if there is one. */
function findComparisonMistake({ comparisons = [] }: Manifest) {
  const keys = new Set<string>();
  for (const { key, title, types } of comparisons) {
    if (typeof key !== 'string' || !/^[a-z][\w-]{0,99}$/i.test(key)) {
      return `"${key}" cannot be the key of a comparison.`;
    }
    if (keys.has(key)) {
      return `The comparison "${key}" is there twice.`;
    }
    if (!title) {
      return `The comparison "${key}" has no title.`;
    }
    if (!Array.isArray(types) || !types.length) {
      return `The comparison "${key}" has no types.`;
    }
    for (const type of types) {
      if (!['text', 'email', 'phone', 'url'].includes(type)) {
        return `The comparison "${key}" cannot be for the type "${type}".`;
      }
    }
    keys.add(key);
  }
}

function findImportSourceMistake({ importSources = [], permissions = [] }: Manifest) {
  const keys = new Set<string>();
  for (const { key, title, permission } of importSources) {
    if (typeof key !== 'string' || !/^[a-z][\w-]{0,99}$/i.test(key)) {
      return `"${key}" cannot be the key of an import source.`;
    }
    if (keys.has(key)) {
      return `The import source "${key}" is there twice.`;
    }
    if (!title) {
      return `The import source "${key}" has no title.`;
    }
    if (permission && !permissions.some((known) => known.key === permission)) {
      return `There is no permission "${permission}" for the import source "${key}".`;
    }
    keys.add(key);
  }
}

function findContactEventMistake({ contactEvents = [] }: Manifest) {
  const keys = new Set<string>();
  for (const { key, title } of contactEvents) {
    if (typeof key !== 'string' || !/^[a-z][\w-]{0,99}$/i.test(key)) {
      return `"${key}" cannot be the key of a contact event.`;
    }
    if (keys.has(key)) {
      return `The contact event "${key}" is there twice.`;
    }
    if (!title) {
      return `The contact event "${key}" has no title.`;
    }
    keys.add(key);
  }
}

/** The first mistake in the form actions of a plugin and their fields, if there is one. */
function findFormActionMistake({ formActions = [], permissions = [] }: Manifest) {
  const keys = new Set<string>();
  const isKey = (key: unknown) => typeof key === 'string' && /^[a-z][\w-]{0,99}$/i.test(key);
  for (const { key, title, permission, fields = [] } of formActions) {
    if (!isKey(key)) {
      return `"${key}" cannot be the key of a form action.`;
    }
    if (keys.has(key)) {
      return `The form action "${key}" is there twice.`;
    }
    if (!title) {
      return `The form action "${key}" has no title.`;
    }
    if (permission && !permissions.some((known) => known.key === permission)) {
      return `There is no permission "${permission}" for the form action "${key}".`;
    }
    const own = new Set<string>();
    for (const field of fields) {
      if (!isKey(field.key)) {
        return `"${field.key}" cannot be the key of a field of "${key}".`;
      }
      if (own.has(field.key)) {
        return `The field "${field.key}" of "${key}" is there twice.`;
      }
      if (!field.title) {
        return `The field "${field.key}" of "${key}" has no title.`;
      }
      own.add(field.key);
    }
    keys.add(key);
  }
}

function findContactActionMistake({ contactActions = [], permissions = [] }: Manifest) {
  const keys = new Set<string>();
  for (const { key, title, permission } of contactActions) {
    if (typeof key !== 'string' || !/^[a-z][\w-]{0,99}$/i.test(key)) {
      return `"${key}" cannot be the key of a contact action.`;
    }
    if (keys.has(key)) {
      return `The contact action "${key}" is there twice.`;
    }
    if (!title) {
      return `The contact action "${key}" has no title.`;
    }
    if (permission && !permissions.some((known) => known.key === permission)) {
      return `There is no permission "${permission}" for the contact action "${key}".`;
    }
    keys.add(key);
  }
}

/** The first mistake in the kinds for the bin of a plugin, if there is one. */
function findBinMistake({ binKinds = [], permissions = [] }: Manifest) {
  const keys = new Set<string>();
  for (const { key, title, permission } of binKinds) {
    if (typeof key !== 'string' || !/^[a-z][\w-]{0,99}$/i.test(key)) {
      return `"${key}" cannot be the key of a kind for the bin.`;
    }
    if (keys.has(key)) {
      return `The kind "${key}" for the bin is there twice.`;
    }
    if (!title) {
      return `The kind "${key}" for the bin has no title.`;
    }
    if (!permissions.some((known) => known.key === permission)) {
      return `The kind "${key}" for the bin needs a permission of the plugin.`;
    }
    keys.add(key);
  }
}

/** The first mistake in the export formats of a plugin, if there is one. */
function findExportFormatMistake({ exportFormats = [], permissions = [] }: Manifest) {
  const keys = new Set<string>();
  for (const { key, title, extension, permission } of exportFormats) {
    if (typeof key !== 'string' || !/^[a-z][\w-]{0,99}$/i.test(key)) {
      return `"${key}" cannot be the key of an export format.`;
    }
    if (keys.has(key)) {
      return `The export format "${key}" is there twice.`;
    }
    if (!title) {
      return `The export format "${key}" has no title.`;
    }
    if (typeof extension !== 'string' || !/^[a-z0-9]{1,10}$/.test(extension)) {
      return `The export format "${key}" needs an extension, such as "json".`;
    }
    if (permission && !permissions.some((known) => known.key === permission)) {
      return `There is no permission "${permission}" for the export format "${key}".`;
    }
    keys.add(key);
  }
}

/** The first mistake in the sources of merge tags of a plugin, if there is one. */
function findSourceMistake({ mergeSources = [] }: Manifest) {
  // What comes with the start of a campaign has the last four.
  const keys = new Set(['contact', 'email', 'data', 'entry', 'segment', 'start', 'event']);
  for (const { key, title, pages, fields } of mergeSources) {
    if (typeof key !== 'string' || !/^[a-z][a-z0-9-]{0,59}$/.test(key)) {
      return `"${key}" cannot be the key of a source of merge tags.`;
    }
    if (keys.has(key)) {
      return `There is already a source of merge tags "${key}".`;
    }
    if (!title) {
      return `The source of merge tags "${key}" has no title.`;
    }
    if (pages !== undefined && typeof pages !== 'boolean') {
      return `"pages" of the source "${key}" has to be true or false.`;
    }
    if (!Array.isArray(fields) || !fields.length) {
      return `The source "${key}" has no fields.`;
    }
    const names = new Set<string>();
    for (const { name, title } of fields) {
      if (!FieldName.safeParse(name).success) {
        return `"${name}" cannot be the name of a field of the source "${key}".`;
      }
      if (names.has(name)) {
        return `The field "${name}" is in the source "${key}" twice.`;
      }
      if (!title) {
        return `The field "${name}" of the source "${key}" has no title.`;
      }
      names.add(name);
    }
    keys.add(key);
  }
}

/** The first mistake in the rules for segments of a plugin, if there is one. */
function findRuleMistake({ id, rules = [], permissions = [] }: Manifest) {
  if (rules.length && ['contact', 'email'].includes(id)) {
    return `A plugin with rules cannot have the id "${id}".`;
  }
  const keys = new Set<string>();
  for (const { key, title, type, options = [], details = [], permission } of rules) {
    if (typeof key !== 'string' || !/^[a-z][\w-]{0,99}$/i.test(key)) {
      return `"${key}" cannot be the key of a rule.`;
    }
    if (keys.has(key)) {
      return `The rule "${key}" is there twice.`;
    }
    if (!title) {
      return `The rule "${key}" has no title.`;
    }
    if (type !== 'event' && (details.length || permission)) {
      return `The rule "${key}" can only have details or a permission when its type is "event".`;
    }
    if (permission && !permissions.some((known) => known.key === permission)) {
      return `There is no permission "${permission}" for the rule "${key}".`;
    }
    const names = new Set<string>();
    for (const detail of details) {
      if (typeof detail.key !== 'string' || !/^[a-z][\w-]{0,99}$/i.test(detail.key)) {
        return `"${detail.key}" cannot be the key of a detail of the rule "${key}".`;
      }
      if (names.has(detail.key)) {
        return `The detail "${detail.key}" of the rule "${key}" is there twice.`;
      }
      if (!detail.title) {
        return `The detail "${detail.key}" of the rule "${key}" has no title.`;
      }
      names.add(detail.key);
    }
    if (type !== 'event' && (type === 'choices' || !FieldType.safeParse(type).success)) {
      return `There is no type "${type}" for the rule "${key}".`;
    }
    if ((type === 'choice') !== options.length > 0) {
      return `The rule "${key}" needs options only when its type is "choice".`;
    }
    if (options.some(({ label, value }) => !label || !value)) {
      return `An option of the rule "${key}" has no label or no value.`;
    }
    keys.add(key);
  }
}

/** Says what is wrong in a package.json, for the one who makes the plugin. */
function findMistake(manifest: Manifest) {
  const { id, categories = [], permissions = [] } = manifest;
  const isId = (id: unknown) => typeof id === 'string' && /^[a-z][\w-]*(\.[a-z][\w-]*)*$/i.test(id);
  const known = [id, ...corePermissions.map((group) => group.id)];
  for (const category of categories) {
    if (!isId(category.id)) {
      return `"${category.id}" cannot be the id of a category.`;
    }
    if (known.includes(category.id)) {
      return `There is already a category "${category.id}".`;
    }
    if (!category.title) {
      return `The category "${category.id}" has no title.`;
    }
    known.push(category.id);
  }
  const keys = new Set<string>();
  for (const { key, title, description, category } of permissions) {
    if (!isId(key)) {
      return `"${key}" cannot be the key of a permission.`;
    }
    if (keys.has(key)) {
      return `The permission "${key}" is there twice.`;
    }
    if (!title && !usualTitles[lastPart(key)]) {
      return `The permission "${key}" has no title.`;
    }
    if (!description) {
      return `The permission "${key}" has no description.`;
    }
    if (category && !known.includes(category)) {
      return `There is no category "${category}".`;
    }
    keys.add(key);
  }
  return (
    findMenuMistake(manifest) ??
    findBlockMistake(manifest) ??
    findStepMistake(manifest) ??
    findStartMistake(manifest) ??
    findScoreRuleMistake(manifest) ??
    findQuestionMistake(manifest) ??
    findSpamCheckMistake(manifest) ??
    findSetupMistake(manifest) ??
    findQuickActionMistake(manifest) ??
    findPartMistake(manifest) ??
    findFieldTypeMistake(manifest) ??
    findContactEventMistake(manifest) ??
    findContactActionMistake(manifest) ??
    findBinMistake(manifest) ??
    findFormActionMistake(manifest) ??
    findExportFormatMistake(manifest) ??
    findSourceMistake(manifest) ??
    findComparisonMistake(manifest) ??
    findRuleMistake(manifest) ??
    findImportSourceMistake(manifest)
  );
}

const lastPart = (key: string) => key.slice(key.lastIndexOf('.') + 1);

/** Whether Vocator uses this itself, so a plugin with this id would share its permissions. */
const isCore = (id: string) => corePermissions.some((group) => group.id === id);

const npmOptions = [
  '--omit=dev',
  '--omit=peer', // Vocator itself provides React and the plugin kit.
  '--ignore-scripts',
  '--install-links', // Copies a plugin that is installed from a folder, instead of linking to it.
  '--no-audit',
  '--no-fund',
];

function npm(cwd: string, command: 'install' | 'uninstall', target: string) {
  const { status, error } = spawnSync('npm', [command, ...npmOptions, '--', target], {
    cwd,
    stdio: 'inherit',
  });
  if (error) {
    throw error;
  }
  if (status !== 0) {
    throw new Error('npm could not finish. See the message above.');
  }
}

function readJson(file: string) {
  return JSON.parse(readFileSync(file, 'utf8'));
}
