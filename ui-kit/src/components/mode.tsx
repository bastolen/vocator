import { CircleHalfIcon, MonitorIcon, MoonIcon, SunIcon } from '@phosphor-icons/react';
import { useSyncExternalStore } from 'react';

import { Segmented } from './actions.tsx';
import { Glyph } from './base.tsx';
import { Flag } from './flags.tsx';
import { useLanguage, useText } from './language.tsx';
import { Menu, type MenuRow } from './menus.tsx';
import { SelectField } from './select.tsx';
import { sure } from './sure.ts';
import { languages } from './words.ts';

export type Mode = 'device' | 'light' | 'dark';

const page = document.documentElement;
const year = 365 * 24 * 60 * 60;
const listeners = new Set<() => void>();

// `chosen` says whether someone picked it since the page was opened.
let now: { mode: Mode; chosen: boolean } = { mode: remembered(), chosen: false };

// Before the first screen is drawn, so it never starts in the wrong colours.
show();

function remembered(): Mode {
  const found = document.cookie.match(/(?:^|; )vocator-mode=(light|dark)/);
  return (found?.[1] as Mode) ?? 'device';
}

function show() {
  if (now.mode === 'device') {
    delete page.dataset.mode;
  } else {
    page.dataset.mode = now.mode;
  }
}

function change(mode: Mode, chosen: boolean) {
  now = { mode, chosen };
  const secure = location.protocol === 'https:' ? '; Secure' : '';
  document.cookie = `vocator-mode=${mode}; Path=/; Max-Age=${year}; SameSite=Lax${secure}`;
  show();
  for (const listener of listeners) {
    listener();
  }
}

const chooseMode = (mode: Mode) => change(mode, true);
const followMode = (mode: Mode) => change(mode, false);

function listen(listener: () => void) {
  listeners.add(listener);
  return () => void listeners.delete(listener);
}

/**
 * Light, dark or what the device does. A cookie remembers it for this browser. Use `choose` for a
 * choice someone makes now, and `follow` for one they made earlier, such as the one in their account.
 */
export function useMode() {
  const { mode, chosen } = useSyncExternalStore(listen, () => now);
  return { mode, chosen, choose: chooseMode, follow: followMode };
}

function useModeOptions() {
  const text = useText();
  return [
    { value: 'device' as Mode, label: text.likeDevice, icon: MonitorIcon },
    { value: 'light' as Mode, label: text.light, icon: SunIcon },
    { value: 'dark' as Mode, label: text.dark, icon: MoonIcon },
  ];
}

/** Lets someone choose between light, dark and what their device does. */
export function ModeChoice() {
  const text = useText();
  const { mode, choose } = useMode();
  const options = useModeOptions().map(({ value, label }) => ({ value, label }));
  return <Segmented label={text.theme} value={mode} onChange={choose} options={options} />;
}

/** The same choice as a row in a `Menu`, such as the one of the account. */
export function useModeRow(): MenuRow<Mode> {
  const text = useText();
  const { mode, choose } = useMode();
  return {
    label: text.theme,
    options: useModeOptions(),
    value: mode,
    onChange: choose,
  };
}

/**
 * The same choice for screens without a menu, such as the login. It floats in the corner, and on a
 * phone it comes after the rest, where it covers nothing.
 */
export function ModeButton() {
  const row = useModeRow();
  const chosen = sure(row.options.find(({ value }) => value === row.value));
  return (
    <Menu
      align="end"
      items={[row]}
      trigger={(open) => (
        <button
          type="button"
          {...open}
          aria-label={`${row.label}: ${chosen.label}`}
          className="grid size-11 shrink-0 place-items-center rounded-full bg-float text-text shadow-float hover:bg-surface-strong max-sm:mt-8 max-sm:self-end sm:fixed sm:end-4 sm:bottom-4 sm:z-10 forced-colors:border"
        >
          <Glyph icon={row.value === 'device' ? CircleHalfIcon : chosen.icon} size={20} />
        </button>
      )}
    />
  );
}

/** Lets someone choose the language of Vocator. This browser remembers it. */
export function LanguageChoice() {
  const text = useText();
  const { choice, choose } = useLanguage();
  return (
    <SelectField
      label={text.language}
      value={choice}
      onChange={choose}
      options={[
        {
          value: 'device',
          label: text.likeDevice,
          before: <Glyph icon={MonitorIcon} size={18} className="mx-[1.5px] text-text-muted" />,
        },
        ...languages.map(({ id, name }) => ({
          value: id,
          label: name,
          lang: id,
          before: <Flag language={id} />,
        })),
      ]}
    />
  );
}
