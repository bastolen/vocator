import type { Kysely } from 'kysely';

import type {
  CampaignRun,
  CampaignStep as StepWork,
  CampaignStepTest,
  CampaignStepProblem,
  CampaignStepTools,
  CampaignUse,
  Database,
  Unchecked,
} from '@vocator/plugin-kit/server';

import { Email } from './auth.ts';
import { changeProblems, hasText, say, tagsIn } from './campaign-changes.ts';
import {
  ColleagueSettings,
  DeleteSettings,
  OtherSettings,
  EmailSettings,
  FieldsSettings,
  NoteSettings,
  OwnerSettings,
  SegmentSettings,
  SubscriptionSettings,
  SystemSettings,
  TagsSettings,
  pathsOf,
  RandomSettings,
  ResponseSettings,
  SplitSettings,
  UntilSettings,
  isDate,
  WaitSettings,
  type CampaignContent,
  type CampaignProblem,
  type CampaignStep,
  type Only,
  type Same,
} from './campaign-content.ts';
import { allSteps, endsHere, followers, reachable } from './campaign-paths.ts';
import type { PluginStarts } from './campaign-plugin-starts.ts';
import { responseProblems, type FollowedEmail } from './campaign-responses.ts';
import type { RunTools, StepResult } from './campaign-runs.ts';
import { systemProblems, tagsOfSystem } from './campaign-system.ts';
import type { StepRun } from './campaign-work.ts';
import { isGoodCondition } from './form-conditions.ts';
import { questionsIn } from './form-content.ts';
import { isStoppedByTest } from './outgoing.ts';
import { findUser } from './permissions.ts';
import { reasonOf } from './plugin-blocks.ts';
import { allRules, comparedWith, type RuleGroup, type Subject } from './rules.ts';
import { emailsIn, segmentsIn } from './segment-uses.ts';
import { sure } from './sure.ts';
import { dayIn } from './time-zone.ts';

/** What the steps of Vocator get too. */
interface OwnTools extends CampaignStepTools {
  /** What the rules of a split can be about. */
  subjects: Subject[];
  /** The steps with an email that can come before this one. */
  before: CampaignStep[];
  /** What Vocator counts in an email that is published. */
  followed: (email: string) => Promise<FollowedEmail | undefined>;
  /** The starts that plugins add. */
  starts: PluginStarts;
  /** The hosts that an administrator allows. */
  hosts: string[];
}

/** The steps that a campaign can have. Those of Vocator are added in the same way as those of plugins. */
export interface CampaignSteps {
  /** The type is `email`, or `hello:greet` for a step of a plugin. */
  add(type: string, step: StepWork<Unchecked>): void;
  /** Everything that is missing or wrong in the steps, from the first to the last. */
  findProblems(
    steps: CampaignStep[],
    tools: Omit<OwnTools, 'before'> & { timeZone: string },
  ): Promise<CampaignProblem[]>;
  /** The emails and the fields that the steps need. */
  usesOf(steps: CampaignStep[]): CampaignUse[];
  /** Does a step for one contact. */
  run(step: CampaignStep, tools: RunTools): Promise<StepResult>;
  /** What a step of a plugin would do. Nothing when the plugin does not say that. */
  test(step: CampaignStep, run: CampaignRun): Promise<CampaignStepTest | undefined>;
}

/** `runs` is what the steps of Vocator do. */
export function createCampaignSteps(runs: Record<string, StepRun> = {}): CampaignSteps {
  const known = new Map<string, StepWork<Unchecked>>([
    ['email', email],
    ['wait', wait],
    ['split', split as StepWork<Unchecked>],
    ['random', random],
    ['response', response as StepWork<Unchecked>],
    ['until', until as StepWork<Unchecked>],
    ['leave', other],
    ['delete', { settings: DeleteSettings }],
    ['start', other],
    ['colleague', colleague],
    ['system', system as StepWork<Unchecked>],
    ...Object.entries(changes),
  ]);

  async function ownProblems(
    { id: at, type, settings, pluginName, paths }: CampaignStep,
    tools: CampaignStepTools,
  ): Promise<CampaignProblem[]> {
    const work = known.get(type);
    if (!work) {
      return [{ at, problem: 'plugin', detail: pluginName || sure(type.split(':')[0]) }];
    }
    try {
      const parsed = work.settings.parse(settings);
      const wanted = work.paths?.(parsed);
      if (wanted?.join() !== paths?.map(({ id }) => id).join()) {
        return [{ at, problem: 'broken', detail: 'It has other paths now.' }];
      }
      const problems = (await work.findProblems?.(parsed, tools)) ?? [];
      return problems.map(({ text, texts }) => ({
        ...{ at, problem: 'own' as const, detail: text },
        ...(texts && { details: texts }),
      }));
    } catch (error) {
      return [{ at, problem: 'broken', detail: reasonOf(error) }];
    }
  }

  return {
    async run({ type, settings, paths }, tools) {
      const work = known.get(type);
      // It can be back tomorrow, such as after an update that went wrong.
      if (!work) {
        throw new Error('The plugin of this step is not there.');
      }
      const parsed = work.settings.parse(settings);
      const own = runs[type];
      if (own) {
        return (await own(parsed, tools)) ?? {};
      }
      const { db, key, campaign, contactId, values } = tools;
      try {
        const result = await work.run?.(parsed, { db, key, campaign, contactId, values });
        return result?.path === undefined ? {} : { path: result.path };
      } catch (error) {
        if (!isStoppedByTest(error)) {
          throw error;
        }
        // Nobody chose a path, so it is the last one, which is for everyone else.
        return { path: paths?.at(-1)?.id, details: { told: 'test-mode' } };
      }
    },
    async test({ type, settings }, run) {
      const work = known.get(type);
      return work?.test?.(work.settings.parse(settings), run);
    },
    add: (type, step) => void known.set(type, step),
    async findProblems(steps, { timeZone, ...tools }) {
      const today = dayIn(timeZone, new Date());
      const problems: CampaignProblem[] = [];
      const ways = followers(steps);
      const emails = allSteps(steps).filter(({ type }) => type === 'email');
      for (const { next } of afterLeave(steps)) {
        problems.push({ at: next, problem: 'after-leave' });
      }
      for (const step of allSteps(steps)) {
        const time = timeProblem(step, today);
        if (time) {
          problems.push({ at: step.id, problem: time });
        }
        const before = emails.filter(({ id }) => reachable(id, ways).has(step.id));
        problems.push(...(await ownProblems(step, { ...tools, before } as CampaignStepTools)));
      }
      return problems;
    },
    usesOf: (steps) =>
      allSteps(steps).flatMap(({ type, settings }) => {
        const work = known.get(type);
        try {
          return work?.uses?.(work.settings.parse(settings)) ?? [];
        } catch {
          // Someone sees that in the campaign itself.
          return [];
        }
      }),
  };
}

/** What is wrong with the moment of a step, or with how long it waits. */
function timeProblem(
  { type, when, settings }: CampaignStep,
  today: string,
): CampaignProblem['problem'] | undefined {
  const time = type === 'wait' ? (settings as WaitSettings) : when;
  if (type === 'until' && !settings.amount) {
    return 'no-amount';
  }
  if (!time) {
    return;
  }
  if ('amount' in time && !time.amount) {
    return 'no-amount';
  }
  if ('date' in time) {
    if (!time.date || !time.time) {
      return 'no-date';
    }
    if (time.date < today) {
      return 'date-past';
    }
  }
  return onlyProblem(time.only);
}

function onlyProblem(only?: Only) {
  if (!only) {
    return;
  }
  if (!only.days.length) {
    return 'no-days';
  }
  if (Boolean(only.from) !== Boolean(only.to) || (only.from && only.from >= only.to)) {
    return 'hours';
  }
}

/** Sends an email that is published. */
const email: StepWork<EmailSettings> = {
  settings: EmailSettings,
  async findProblems({ email: id }, { db }) {
    if (!id) {
      return [say('Choose an email.', 'Kies een e-mail.')];
    }
    const found = await db
      .selectFrom('emails')
      .select(['name', 'publishedRevision'])
      .where('id', '=', id)
      .where('deletedAt', 'is', null)
      .executeTakeFirst();
    if (!found) {
      return [
        say(
          'This email was deleted. Choose another one.',
          'Deze e-mail is verwijderd. Kies een andere.',
        ),
      ];
    }
    if (found.publishedRevision) {
      return [];
    }
    const name = `\u2068${found.name}\u2069`;
    return [say(`Publish the email ${name}.`, `Publiceer de e-mail ${name}.`)];
  },
  uses: ({ email }) => (email ? [{ type: 'email', id: email }] : []),
};

/** Waits for a while, or for a date. */
const wait: StepWork<WaitSettings> = {
  settings: WaitSettings,
  findProblems(settings, { fields }) {
    if (settings.for !== 'field') {
      return [];
    }
    if (!settings.field) {
      return [say('Choose a date to wait for.', 'Kies een datum om op te wachten.')];
    }
    const field = fields.find(({ id }) => id === settings.field);
    if (!field || !isDate(field)) {
      return [
        say(
          `The date ${settings.field} is not there any more. Choose another one.`,
          `De datum ${settings.field} is er niet meer. Kies een andere.`,
        ),
      ];
    }
    if (settings.time) {
      return [];
    }
    return [say('Choose a time of the day.', 'Kies een tijdstip.')];
  },
  uses: (settings) =>
    settings.for === 'field' && settings.field ? [{ type: 'field', id: settings.field }] : [],
};

/** What a path is called while nobody gave it a name. */
const pathName = (name: string | undefined, index: number, count: number) => {
  const own = name?.trim();
  if (own) {
    return [own, own] as const;
  }
  return count === 1
    ? (['Yes', 'Ja'] as const)
    : ([`Path ${index + 1}`, `Pad ${index + 1}`] as const);
};

const campaignsIn = (rules: RuleGroup) =>
  allRules(rules).flatMap(({ on, value }) =>
    on.startsWith('campaign') && Array.isArray(value) ? (value as string[]) : [],
  );

const usesOfRules = (rules: RuleGroup): CampaignUse[] => [
  ...allRules(rules).flatMap((rule) =>
    [rule.on, comparedWith(rule) ?? ''].flatMap((id) =>
      id.startsWith('contact:') ? [{ type: 'field' as const, id }] : [],
    ),
  ),
  ...campaignsIn(rules).map((id) => ({ type: 'campaign' as const, id })),
  ...segmentsIn(rules).map((id) => ({ type: 'segment' as const, id })),
  ...emailsIn(rules).map((id) => ({ type: 'email' as const, id })),
];

/** Which of these groups have a rule about something that is not there any more. */
export async function findBroken(db: Kysely<Database>, groups: RuleGroup[], subjects: Subject[]) {
  const wanted = groups.flatMap(segmentsIn);
  const segments = wanted.length
    ? await db.selectFrom('segments').select('id').where('id', 'in', wanted).execute()
    : [];
  const known = new Set(segments.map(({ id }) => id));
  return groups.filter(
    (rules) => !isGoodCondition(rules, subjects) || segmentsIn(rules).some((id) => !known.has(id)),
  );
}

/** Chooses a path by the answers of the form and by what Vocator knows about the contact. */
const split = {
  settings: SplitSettings,
  paths: pathsOf.split,
  async findProblems({ paths }: SplitSettings, { db, subjects }: OwnTools) {
    const broken = await findBroken(
      db,
      paths.map(({ rules }) => rules),
      subjects,
    );
    return paths.flatMap(({ name, rules }, index) => {
      const [path, pad] = pathName(name, index, paths.length).map((name) => `\u2068${name}\u2069`);
      if (!rules.rules.length) {
        return say(`Choose who takes the path ${path}.`, `Kies wie het pad ${pad} neemt.`);
      }
      if (!broken.includes(rules)) {
        return [];
      }
      return say(
        `Change the rules of the path ${path}. Something in them is not there any more.`,
        `Wijzig de regels van het pad ${pad}. Iets daarin is er niet meer.`,
      );
    });
  },
  uses: ({ paths }: SplitSettings): CampaignUse[] =>
    paths.flatMap(({ rules }) => usesOfRules(rules)),
};

/** Divides people over the paths by chance. */
const random: StepWork<RandomSettings> = {
  settings: RandomSettings,
  paths: pathsOf.random,
  findProblems({ paths }) {
    if (paths.some(({ percent }) => !percent)) {
      return [say('Give every path at least 1%.', 'Geef elk pad minstens 1%.')];
    }
    const total = paths.reduce((sum, { percent }) => sum + percent, 0);
    if (total === 100) {
      return [];
    }
    return [
      say(
        `Together, the paths have to be 100%. Now they are ${total}%.`,
        `Samen moeten de paden 100% zijn. Nu zijn ze ${total}%.`,
      ),
    ];
  },
};

/** Chooses a path by what someone did with an email of the same run. */
const response = {
  settings: ResponseSettings,
  paths: pathsOf.response,
  findProblems: ({ step, paths }: ResponseSettings, tools: OwnTools) =>
    responseProblems({ step, wants: paths }, tools),
};

const gone = (what: string, nl: string) =>
  say(`${what} Choose another one.`, `${nl} Kies een andere.`);

/** Waits until someone does something, for as long as someone chose. */
const until = {
  settings: UntilSettings,
  paths: pathsOf.until,
  /** What someone still has to choose or change before people can wait for this. */
  async findProblems(settings: UntilSettings, tools: OwnTools): Promise<CampaignStepProblem[]> {
    const { db, subjects, fields, starts } = tools;
    switch (settings.for) {
      case 'email':
        return responseProblems({ step: settings.step, wants: [settings] }, tools);
      case 'contact': {
        const { rules } = settings;
        if (!rules.rules.length) {
          return [say('Choose what has to be true.', 'Kies wat er waar moet zijn.')];
        }
        if (!(await findBroken(db, [rules], subjects)).length) {
          return [];
        }
        return [
          say(
            'Change the rules. Something in them is not there any more.',
            'Wijzig de regels. Iets daarin is er niet meer.',
          ),
        ];
      }
      case 'page':
        return settings.page.trim()
          ? []
          : [say('Write the address of a page.', 'Schrijf het adres van een pagina.')];
      case 'event':
        return settings.is === 'any' || settings.text.trim()
          ? []
          : [say('Write what it has to be.', 'Schrijf wat het moet zijn.')];
      case 'segment': {
        if (!settings.segment) {
          return [say('Choose a segment.', 'Kies een segment.')];
        }
        const found = await db
          .selectFrom('segments')
          .select('id')
          .where('id', '=', settings.segment)
          .executeTakeFirst();
        return found ? [] : [gone('This segment was deleted.', 'Dit segment is verwijderd.')];
      }
      case 'form': {
        if (!settings.form) {
          return [say('Choose a form.', 'Kies een formulier.')];
        }
        const form = await db
          .selectFrom('forms')
          .select('published')
          .where('id', '=', settings.form)
          .executeTakeFirst();
        if (!form) {
          return [gone('This form was deleted.', 'Dit formulier is verwijderd.')];
        }
        if (!form.published) {
          return [say('Publish the form.', 'Publiceer het formulier.')];
        }
        const names = questionsIn(form.published.blocks).map(({ name }) => name);
        return sameProblems(settings.same, names, fields);
      }
      case 'plugin': {
        if (!settings.start) {
          return [say('Choose what to wait for.', 'Kies waarop je wacht.')];
        }
        const start = starts.get(settings.start);
        if (!start) {
          const name = `\u2068${settings.pluginName || settings.start.split(':')[0]}\u2069`;
          return [say(`The plugin ${name} is not there.`, `De plugin ${name} is er niet.`)];
        }
        const names = start.fields.map(({ id }) => id.slice('start:'.length));
        return sameProblems(settings.same, names, fields);
      }
    }
  },
  uses(settings: UntilSettings): CampaignUse[] {
    const same = 'same' in settings ? (settings.same ?? []) : [];
    return [
      ...(settings.for === 'form' && settings.form
        ? [{ type: 'form' as const, id: settings.form }]
        : []),
      ...(settings.for === 'segment' && settings.segment
        ? [{ type: 'segment' as const, id: settings.segment }]
        : []),
      ...(settings.for === 'contact' ? usesOfRules(settings.rules) : []),
      ...same.map(({ as }) => ({ type: 'field' as const, id: as })),
    ];
  },
};

/** Whether both sides of what has to be the same are still there. */
function sameProblems(same: Same[] = [], names: string[], fields: CampaignStepTools['fields']) {
  if (same.some(({ value, as }) => !value || !as.split(/:(.*)/s)[1])) {
    return [say('Choose what has to be the same.', 'Kies wat hetzelfde moet zijn.')];
  }
  const isThere = ({ value, as }: Same) =>
    names.includes(value) && fields.some(({ id }) => id === as);
  if (same.every(isThere)) {
    return [];
  }
  return [
    say(
      'What has to be the same is not there any more. Choose something else.',
      'Wat hetzelfde moet zijn is er niet meer. Kies iets anders.',
    ),
  ];
}

/** The steps that change a contact. What they do is in campaign-changes.ts. */
const changes: Record<string, StepWork<Unchecked>> = {
  fields: {
    settings: FieldsSettings,
    findProblems: changeProblems.fields,
    uses: ({ changes }: FieldsSettings) =>
      changes.flatMap((change) => [
        { type: 'field' as const, id: `contact:${change.field}` },
        ...(change.how === 'copy' ? [{ type: 'field' as const, id: change.from }] : []),
        ...(change.how === 'text' ? tagsIn(change.text) : []).map((id) => ({
          ...{ type: 'field' as const, id },
        })),
      ]),
  },
  tags: { settings: TagsSettings, findProblems: changeProblems.tags },
  owner: { settings: OwnerSettings, findProblems: changeProblems.owner },
  segment: {
    settings: SegmentSettings,
    findProblems: changeProblems.segment,
    uses: ({ segment }: SegmentSettings) => (segment ? [{ type: 'segment', id: segment }] : []),
  },
  subscription: { settings: SubscriptionSettings, findProblems: changeProblems.subscription },
  note: {
    settings: NoteSettings,
    findProblems: changeProblems.note,
    uses: ({ text }: NoteSettings) =>
      text.flatMap((part) => (part.type === 'field' ? [{ type: 'field', id: part.field }] : [])),
  },
};

/** Ends the run. What comes after it on the same path, nobody gets. */
const other: StepWork<OtherSettings> = {
  settings: OtherSettings,
  findProblems: async ({ other, campaign }, { db }) => {
    if (!other) {
      return [];
    }
    if (!campaign) {
      return [say('Choose a campaign.', 'Kies een campagne.')];
    }
    const found = await db
      .selectFrom('campaigns')
      .select('id')
      .where('id', '=', campaign)
      .executeTakeFirst();
    if (found) {
      return [];
    }
    return [
      say(
        'This campaign was deleted. Choose another one.',
        'Deze campagne is verwijderd. Kies een andere.',
      ),
    ];
  },
  uses: ({ other, campaign }) => (other && campaign ? [{ type: 'campaign', id: campaign }] : []),
};

const colleague: StepWork<ColleagueSettings> = {
  settings: ColleagueSettings,
  async findProblems({ to, user, address, text }, { db }) {
    const problems = [];
    if (to === 'user') {
      if (!user) {
        problems.push(say('Choose a colleague.', 'Kies een collega.'));
      } else if (!(await findUser(db, user))?.may('contacts.view')) {
        problems.push(
          say(
            'This colleague cannot see contacts any more. Choose someone else.',
            'Deze collega kan geen contacten meer zien. Kies iemand anders.',
          ),
        );
      }
    }
    if (to === 'address' && !Email.safeParse(address).success) {
      problems.push(say('Fill in an email address.', 'Vul een e-mailadres in.'));
    }
    if (!hasText(text)) {
      problems.push(say('Write the message.', 'Schrijf het bericht.'));
    }
    return problems;
  },
  uses: ({ text }) =>
    text.flatMap((part) => (part.type === 'field' ? [{ type: 'field', id: part.field }] : [])),
};

/** Sends data to another system. */
const system = {
  settings: SystemSettings,
  findProblems: (settings: SystemSettings, { db, hosts }: OwnTools) =>
    systemProblems(settings, db, hosts),
  uses: (settings: SystemSettings) => tagsOfSystem(settings).map((id) => ({ type: 'field', id })),
};

const afterLeave = (steps: CampaignStep[]): { next: string }[] => {
  const lists = [
    steps,
    ...allSteps(steps).flatMap(({ paths = [] }) => paths.map(({ steps }) => steps)),
  ];
  return lists.flatMap((list) => {
    const next = list[list.findIndex(endsHere) + 1];
    return next && list[0] !== next ? [{ next: next.id }] : [];
  });
};

/** Everything that a campaign needs, so nobody deletes it without knowing. */
export const usesOf = (
  steps: CampaignSteps,
  { start, exits, steps: all, spam = [] }: CampaignContent,
): CampaignUse[] => [
  ...(start.type === 'form' && start.form ? [{ type: start.type, id: start.form }] : []),
  ...(start.type === 'segment' && start.segment ? [{ type: start.type, id: start.segment }] : []),
  ...(exits ? usesOfRules(exits) : []),
  ...steps.usesOf(all),
  ...steps.usesOf(spam),
];
