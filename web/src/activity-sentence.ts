import { useLanguage, useWords } from '@vocator/ui-kit';

import { activityWords } from './activity-words.ts';
import { isStandard, useGroupTitle, useStandardTitle } from './fields/groups.ts';
import { sure } from './sure.ts';
import { words } from './words.ts';

/** Keeps a name from mixing up the direction of the sentence around it, as `<bdi>` does. */
export const isolate = (name: string) => `\u2068${name}\u2069`;

interface Entry {
  kind: string;
  userName: string | null;
  subjectName: string | null;
  details: Record<string, unknown>;
}

/** The name of the app that did it through the API. */
export const appOf = ({ userName, details }: Pick<Entry, 'userName' | 'details'>) =>
  !userName && typeof details.app === 'string' ? details.app : undefined;

/** The name of the campaign that did it with one of its steps. */
export const campaignOf = ({ userName, details }: Pick<Entry, 'userName' | 'details'>) =>
  !userName && typeof details.campaign === 'string' ? details.campaign : undefined;

/** The name of the plugin that did it by itself. */
export const pluginOf = ({ userName, details }: Pick<Entry, 'userName' | 'details'>) =>
  !userName && typeof details.plugin === 'string' ? details.plugin : undefined;

/** The words that a plugin has for its own kind. */
interface PluginWords {
  sentence: string;
  sentences: Record<string, string>;
}

/** Turns an entry of the activity log into a sentence in the language of the reader. */
export function useSentence() {
  const own = useWords(activityWords);
  const common = useWords(words);
  const { language } = useLanguage();
  const standardTitle = useStandardTitle();
  const groupTitle = useGroupTitle();

  return ({ kind, userName, subjectName, details }: Entry, plugin?: PluginWords | null) => {
    const app = appOf({ userName, details });
    const campaign = campaignOf({ userName, details });
    const byPlugin = pluginOf({ userName, details });
    const who = app
      ? common.theApp(isolate(app))
      : campaign
        ? common.theCampaign(isolate(campaign))
        : byPlugin
          ? common.thePlugin(isolate(byPlugin))
          : isolate(userName ?? own.onServer);
    const isBuiltIn = kind === 'field.moved' && subjectName !== null && isStandard(subjectName);
    // The first group has no name of its own until someone gives it one.
    const isFirstGroup = kind === 'field-group.deleted' && subjectName === '';
    const name = isBuiltIn
      ? standardTitle(subjectName)
      : isFirstGroup
        ? groupTitle({ title: '' })
        : subjectName;
    const what = name === null ? '' : isolate(name);
    const known = own.kinds[kind];
    if (known) {
      return known.sentence(who, what, details);
    }
    // A plugin that was removed took its words along.
    if (!plugin) {
      return [userName, kind, subjectName].filter(Boolean).join(', ');
    }
    const places: Record<string, string> = { who: userName ? who : 'Vocator', what };
    const sentence = plugin.sentences[language] ?? plugin.sentence;
    return sentence.replace(/\{(who|what)\}/g, (_, place: string) => sure(places[place]));
  };
}
