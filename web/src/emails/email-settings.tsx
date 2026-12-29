import { useState } from 'react';

import { useApi } from '@vocator/plugin-kit/screen';
import {
  Button,
  Dialog,
  NumberField,
  SelectField,
  Stack,
  useLanguage,
  useWords,
} from '@vocator/ui-kit';

import { emailWidth, type Content, type EmailStyle } from '../../../server/src/email-content.ts';
import { pageWidth, type Theme } from '../../../server/src/email-style.ts';
import { words } from '../words.ts';
import { useEditorWords, useEmailLook, useInPage } from './in-page.ts';
import { customColors, replaceColors, type Look } from './look.ts';
import { EmailStylePanel } from './style-panel.tsx';
import { styleWords } from './style-words.ts';
import { emailWords } from './words.ts';

type Made = Pick<Content, 'blocks' | 'style' | 'theme'>;

/** The settings of the whole email. What nobody chose is not in its style. */
export function EmailSettings({
  content,
  look,
  deleted,
  direction,
  onChange,
  onTheme,
}: {
  content: Content;
  look: Look;
  /** Whether someone deleted the theme of this email. */
  deleted: boolean;
  direction: 'ltr' | 'rtl';
  onChange: (change: EmailStyle) => void;
  onTheme: (made: Made) => void;
}) {
  const { style } = content;
  return (
    <Stack>
      <ThemeChoice {...{ content, look, deleted }} onChange={onTheme} />
      <EmailStylePanel
        {...{ look, style, direction, onChange }}
        width={
          <Width
            value={style?.width}
            now={useEmailLook(look, content).width}
            onChange={(width) => onChange({ width })}
          />
        }
      />
    </Stack>
  );
}

interface ThemeRow {
  id: string | null;
  theme: Theme;
}

function ThemeChoice({
  content,
  look,
  deleted,
  onChange,
}: {
  content: Content;
  look: Look;
  deleted: boolean;
  onChange: (made: Made) => void;
}) {
  const text = useWords(styleWords);
  const { language } = useLanguage();
  const { data } = useApi<{ themes: ThemeRow[] }>('/themes');
  const [asking, setAsking] = useState<ThemeRow>();
  const { blocks, style, theme } = content;
  const rows = data?.themes ?? [];
  const nameOf = ({ id, theme }: ThemeRow) =>
    id ? (theme.names?.[language] ?? theme.name) : text.noTheme;
  const put = (row: ThemeRow, by: Record<string, string> = {}) =>
    onChange({ ...replaceColors({ blocks, style }, by), theme: row.id ?? undefined });

  // Without other themes there is nothing to choose.
  if (rows.length < 2 && !theme) {
    return null;
  }
  const known = rows.some(({ id }) => id === (theme ?? null));
  return (
    <>
      <SelectField
        label={text.theme}
        hint={deleted ? text.themeDeleted : undefined}
        options={rows.map((row) => ({ value: row.id ?? '', label: nameOf(row) }))}
        value={known ? (theme ?? '') : undefined}
        placeholder={look.name}
        onChange={(id) => {
          const row = rows.find((row) => (row.id ?? '') === id);
          if (!row || row.id === (theme ?? null)) {
            return;
          }
          if (customColors(content).length) {
            setAsking(row);
          } else {
            put(row);
          }
        }}
      />
      {asking && (
        <ChangeTheme
          colors={customColors(content)}
          theme={asking.theme}
          onClose={() => setAsking(undefined)}
          onDone={(by) => {
            setAsking(undefined);
            put(asking, by);
          }}
        />
      )}
    </>
  );
}

/** Colours that someone picked do not change with a theme, so they decide about each one. */
function ChangeTheme({
  colors,
  theme,
  onClose,
  onDone,
}: {
  colors: string[];
  theme: Theme;
  onClose: () => void;
  onDone: (by: Record<string, string>) => void;
}) {
  const text = useWords(styleWords);
  const own = useWords(words);
  const { language } = useLanguage();
  const [by, setBy] = useState<Record<string, string>>({});
  return (
    <Dialog
      width="medium"
      open
      onClose={onClose}
      onSubmit={() => onDone(by)}
      title={text.changeTheme}
      intro={text.changeThemeText}
      actions={
        <>
          <Button type="button" kind="second" onClick={onClose}>
            {own.cancel}
          </Button>
          <Button>{text.useTheme}</Button>
        </>
      }
    >
      <Stack>
        {colors.map((color) => (
          <div key={color} className="flex items-end gap-3">
            <span
              aria-hidden
              className="mb-px size-9 shrink-0 rounded-control border border-control-border"
              style={{ background: color }}
            />
            <div className="grow">
              <SelectField
                label={text.colorFor(color)}
                options={[
                  { value: '', label: text.keepColor(color) },
                  ...theme.colors.map(({ key, name, names }) => ({
                    value: key,
                    label: names?.[language] ?? name,
                  })),
                ]}
                value={by[color] ?? ''}
                onChange={(key) => {
                  const { [color]: _, ...rest } = by;
                  setBy(key ? { ...rest, [color]: key } : rest);
                }}
              />
            </div>
          </div>
        ))}
      </Stack>
    </Dialog>
  );
}

function Width({
  value,
  now,
  onChange,
}: {
  value?: number;
  /** What applies while it is empty. */
  now: number;
  onChange: (value?: number) => void;
}) {
  const text = useEditorWords(emailWords);
  const { least, most } = useInPage() ? pageWidth : emailWidth;
  const [typed, setTyped] = useState<string>();
  const fits = (typed: string) => {
    const width = Number(typed);
    return Number.isInteger(width) && width >= least && width <= most;
  };
  return (
    <div onBlur={() => setTyped(undefined)}>
      <NumberField
        label={text.width}
        hint={text.widthHint}
        unit="px"
        min={least}
        max={most}
        placeholder={String(now)}
        value={typed ?? value ?? ''}
        error={typed && !fits(typed) ? text.badWidth : undefined}
        onChange={({ target }) => {
          setTyped(target.value);
          if (!target.value && !target.validity.badInput) {
            onChange(undefined);
          } else if (fits(target.value)) {
            onChange(Number(target.value));
          }
        }}
      />
    </div>
  );
}
