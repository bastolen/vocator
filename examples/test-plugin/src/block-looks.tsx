import { CodeIcon, SealIcon } from '@phosphor-icons/react';

import { useMergeFields, type EmailBlockScreen } from '@vocator/plugin-kit/screen';
import { Field, MergeTextField, Switch, useWords, type TextPart } from '@vocator/ui-kit';

import { words } from './words.ts';

const badge: EmailBlockScreen<{ text: TextPart[]; link: string }> = {
  icon: SealIcon,
  start: { text: [], link: '' },
  Look({ settings: { text }, look }) {
    const { badgeEmpty } = useWords(words);
    return (
      <>
        <p style={{ color: look.linkColor }}>◆ ◆ ◆</p>
        <p>
          {text.map((part) => (part.type === 'text' ? part.text : `{{${part.field}}}`)).join('') ||
            badgeEmpty}
        </p>
      </>
    );
  },
  Settings({ settings: { text, link }, onChange }) {
    const own = useWords(words);
    return (
      <>
        <MergeTextField
          label={own.badge}
          value={text}
          onChange={(text) => onChange({ text })}
          fields={useMergeFields()}
        />
        <Field
          type="url"
          label={own.to}
          value={link}
          onChange={({ target }) => onChange({ link: target.value })}
        />
      </>
    );
  },
};

const live: EmailBlockScreen<{ without: string; works: string; frame: boolean }> = {
  icon: CodeIcon,
  start: { without: '', works: '', frame: false },
  Look({ settings: { without } }) {
    const text = useWords(words);
    return <p>{without || text.without}</p>;
  },
  Settings({ settings: { without, works, frame }, onChange }) {
    const text = useWords(words);
    return (
      <>
        <Field
          label={text.without}
          value={without}
          maxLength={200}
          onChange={({ target }) => onChange({ without: target.value })}
        />
        <Field
          label={text.works}
          value={works}
          maxLength={200}
          onChange={({ target }) => onChange({ works: target.value })}
        />
        <Switch label={text.frame} on={frame} onChange={(frame) => onChange({ frame })} />
      </>
    );
  },
};

export const emailBlocks = { badge, live };
