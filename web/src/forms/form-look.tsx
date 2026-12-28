import { cx } from '@vocator/ui-kit'
import type { ReactNode, Ref } from 'react'

/** Behind the form, as on a page of its own. */
export const deskColor = '#fbeef2'

/** The paper of the form. It is always light, as it is for visitors. */
export const paperLook =
  '@container/form mx-auto w-full max-w-[640px] rounded-[14px] border border-[#eddfe4] bg-white p-5 text-[#1f1f1f] outline-none [color-scheme:light] max-sm:p-2.5'

export function FormPaper({
  direction,
  className,
  children,
  ref,
  ...props
}: {
  direction: 'ltr' | 'rtl'
  children: ReactNode
  ref?: Ref<HTMLDivElement>
} & React.ComponentProps<'div'>) {
  return (
    <div {...props} ref={ref} dir={direction} className={cx('v-email', paperLook, className)}>
      {children}
    </div>
  )
}
