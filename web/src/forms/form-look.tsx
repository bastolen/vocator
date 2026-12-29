import type { CSSProperties, ReactNode, Ref } from 'react';

import { cx } from '@vocator/ui-kit';

import { lookOf, plainLook, variablesOf, vocatorLook } from '../../../server/src/form-style.ts';
import { useLook } from '../emails/look.ts';

/** Behind the form, as on a page of its own. */
export const deskColor = '#fbeef2';

/** The colors, fonts and corners of a form. Vocator does not know those of a website. */
export function useFormLook({ theme, look }: { theme?: string; look?: 'website' }) {
  const { look: found, deleted } = useLook(theme);
  const values = look ? plainLook : theme ? lookOf(found) : vocatorLook;
  return { style: variablesOf(values) as CSSProperties, name: found.name, deleted };
}

/** The paper of the form. It is as light or dark as its theme, as it is for visitors. */
export const paperLook =
  '@container/form mx-auto w-full max-w-[640px] rounded-(--vf-corner) [border:var(--vf-edge)] bg-(--vf-paper) p-5 [font:var(--vf-size)/var(--vf-height)_var(--vf-font)] text-(--vf-text) outline-none max-sm:p-2.5';

export function FormPaper({
  direction,
  className,
  children,
  ref,
  ...props
}: {
  direction: 'ltr' | 'rtl';
  children: ReactNode;
  ref?: Ref<HTMLDivElement>;
} & React.ComponentProps<'div'>) {
  return (
    <div {...props} ref={ref} dir={direction} className={cx('v-email', paperLook, className)}>
      {children}
    </div>
  );
}
