import { ArrowLeftIcon } from '@phosphor-icons/react';
import type { ReactNode } from 'react';

import { Glyph, IconTile, ModeButton, TextLink, useWords, type Icon } from '@vocator/ui-kit';

import { LargeMark } from '../mark.tsx';
import { useFieldAboveKeyboard } from '../use-field-above-keyboard.ts';
import { useScreenTitle } from '../use-screen-title.ts';
import { words } from '../words.ts';

export interface ScreenProps {
  title: string;
  intro?: ReactNode;
  icon?: Icon;
  tone?: 'wine' | 'quiet';
  children?: ReactNode;
}

/** What every screen looks like for someone who is not logged in yet. */
export function LoginLayout({
  title,
  intro,
  icon,
  tone = 'wine',
  above,
  children,
}: ScreenProps & { above?: ReactNode }) {
  const heading = useScreenTitle(title);
  useFieldAboveKeyboard();
  return (
    <div className="flex min-h-screen max-lg:flex-col max-sm:min-h-svh">
      {/* On a phone it gives its height to the form, so a page that fits does not scroll. */}
      <header
        data-surface="wine"
        className="relative overflow-hidden max-lg:h-[318px] max-lg:shrink-0 max-sm:h-24 max-sm:max-h-[min(318px,38svh)] max-sm:grow lg:sticky lg:top-0 lg:h-screen lg:grow"
      >
        <LargeMark className="absolute max-lg:top-[66px] max-lg:-left-[26px] max-lg:w-[420px] lg:top-32 lg:-left-[74px] lg:w-[1000px]" />
        <img
          src="/assets/logo.svg"
          alt="Vocator"
          className="absolute start-14 top-12 w-[190px] max-lg:start-5 max-lg:top-[26px] max-lg:w-[130px] max-sm:max-w-[calc(100%-96px)]"
        />
        <div className="absolute end-5 top-[18px] sm:hidden">
          <ModeButton />
        </div>
      </header>
      <main className="flex flex-col px-5 py-7 sm:max-lg:mx-auto sm:max-lg:w-[440px] lg:w-[620px] lg:max-w-[50vw] lg:shrink-0 lg:justify-center lg:px-[clamp(40px,7.3vw,110px)] lg:py-10">
        {above}
        {icon && (
          <div className="mb-[26px]">
            <IconTile icon={icon} tone={tone} size={64} />
          </div>
        )}
        <h1
          ref={heading}
          tabIndex={-1}
          className="font-display text-[36px] leading-10 font-bold tracking-[-0.012em] outline-none lg:text-[46px] lg:leading-[50px] rtl:tracking-normal"
        >
          {title}
        </h1>
        {intro && (
          <p className="mt-1 text-lead text-text-muted lg:mt-2.5 lg:text-[17px] lg:leading-[26px]">
            {intro}
          </p>
        )}
        {children}
        <div className="contents max-sm:hidden">
          <ModeButton />
        </div>
      </main>
    </div>
  );
}

export const loginForm = 'mt-[22px] flex flex-col gap-4 lg:mt-[34px] lg:gap-5';
export const loginButton = 'mt-1.5 h-[50px]! w-full';

export function BackToLogin() {
  const text = useWords(words);
  return (
    <TextLink
      alone
      to="/auth/login"
      className="mt-7 inline-flex min-h-6 items-center gap-2 self-start text-[15px]"
    >
      <Glyph mirror icon={ArrowLeftIcon} size={16} />
      {text.backToLogin}
    </TextLink>
  );
}
