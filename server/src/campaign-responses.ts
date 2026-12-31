import type { Kysely } from 'kysely';

import type { CampaignStepProblem, Database } from '@vocator/plugin-kit/server';

import { say } from './campaign-changes.ts';
import type { CampaignStep, Did, EmailSettings } from './campaign-content.ts';
import { linkNames } from './email-clicks.ts';
import { followingOf, type OpensWay } from './email-following.ts';
import { findHtml } from './finished-html.ts';
import { formerLinks } from './link-fixes.ts';

/** What a campaign can know about an email that is published. */
export interface FollowedEmail {
  /** Each address once, as in the email. */
  links: string[];
  /** Addresses that a link had before someone fixed it, with the one of now. They count together. */
  former: Record<string, string>;
  /** Whether clicks count. */
  clicks: boolean;
  /** Only `person` says who opened it. */
  opens: OpensWay;
}

export async function readFollowed(
  db: Kysely<Database>,
  emailId: string,
  settings: { opens: OpensWay },
): Promise<FollowedEmail | undefined> {
  const newest = await db
    .selectFrom('emailVersions')
    .innerJoin('emails', 'emails.id', 'emailId')
    .select(['emailVersions.id', 'content'])
    .where('emailId', '=', emailId)
    .where('deletedAt', 'is', null)
    .orderBy('number', 'desc')
    .limit(1)
    .executeTakeFirst();
  if (!newest) {
    return;
  }
  const links = linkNames(await findHtml(db, newest.id));
  const former = await formerLinks(db, emailId);
  return { links, former, ...followingOf(newest.content, settings) };
}

const isolate = (name: string) => `\u2068${name}\u2069`;

/** What is wrong with a step that looks at an email. `before` are the emails that can come before it. */
export async function responseProblems(
  { step, wants }: { step?: string; wants: Did[] },
  {
    before,
    followed,
  }: { before: CampaignStep[]; followed: (email: string) => Promise<FollowedEmail | undefined> },
): Promise<CampaignStepProblem[]> {
  if (!step) {
    return [say('Choose an email of this campaign.', 'Kies een e-mail van deze campagne.')];
  }
  const sent = before.find(({ id }) => id === step);
  if (!sent) {
    return [
      say(
        'The email is not before this step any more. Choose another one.',
        'De e-mail staat niet meer vóór deze stap. Kies een andere.',
      ),
    ];
  }
  const { email } = sent.settings as EmailSettings;
  // The step of the email says what is wrong with it.
  const about = email && (await followed(email));
  if (!about) {
    return [];
  }
  const isAbout = (...kinds: Did['did'][]) => wants.some(({ did }) => kinds.includes(did));
  const problems: CampaignStepProblem[] = [];
  if (isAbout('clicked', 'link') && !about.clicks) {
    problems.push(
      say(
        'Clicks in this email are not counted. Switch that on in the settings of the email.',
        'Klikken in deze e-mail worden niet geteld. Zet dat aan bij de instellingen van de e-mail.',
      ),
    );
  }
  if (isAbout('opened') && about.opens !== 'person') {
    problems.push(
      say(
        'Vocator does not know who opens this email. Choose something else, or count opens for each person.',
        'Vocator weet niet wie deze e-mail opent. Kies iets anders, of tel per persoon wie een e-mail opent.',
      ),
    );
  }
  for (const { did, link } of wants) {
    if (did !== 'link') {
      continue;
    }
    if (!link) {
      problems.push(say('Choose a link.', 'Kies een link.'));
    } else if (!about.links.includes(link) && !about.links.includes(about.former[link] ?? '')) {
      problems.push(
        say(
          `The link ${isolate(link)} is not in the email any more. Choose another one.`,
          `De link ${isolate(link)} staat niet meer in de e-mail. Kies een andere.`,
        ),
      );
    }
  }
  return problems;
}
