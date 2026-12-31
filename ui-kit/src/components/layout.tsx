import { ArrowLeftIcon, CaretRightIcon, PencilSimpleIcon, XIcon } from '@phosphor-icons/react';
import { useEffect, type ComponentProps, type ReactNode } from 'react';
import { Link } from 'react-router';

import { Button, IconButton } from './actions.tsx';
import { cx, Glyph, IconTile, type Icon } from './base.tsx';
import { Tag } from './labels.tsx';
import { useText } from './language.tsx';
import { Tabs, type TabsProps } from './navigation.tsx';

export interface PageProps {
  title: string;
  /** The chosen one of its `LinkTabs`. It is only in the title of the browser tab. */
  part?: string;
  /** One sentence under the title. */
  intro?: ReactNode;
  /** Buttons on the right, with the main one last. */
  actions?: ReactNode;
  /** The screen that the arrow before the title goes to. */
  back?: string;
  /** Before the title, such as the `Avatar` of the person that the screen is about. */
  before?: ReactNode;
  /** One small button behind the title, such as an `IconButton` to change the name. */
  titleAction?: ReactNode;
  /** Right behind the title, such as how many there are. */
  count?: ReactNode;
  /** Use wine only when people are moving on this screen right now. */
  surface?: 'white' | 'wine';
  /** For an editor that fills the window. In a low window, the rest of the page takes less room. */
  compact?: boolean;
  children?: ReactNode;
}

/** Every screen starts with this. */
export function Page({
  title,
  part,
  intro,
  actions,
  back,
  before,
  titleAction,
  count,
  surface = 'white',
  compact,
  children,
}: PageProps) {
  const text = useText();
  useEffect(() => {
    document.title = [part, title, 'Vocator'].filter(Boolean).join(' | ');
  }, [part, title]);
  const explanation = intro && (
    <p className="mt-0.5 text-lead wrap-anywhere text-text-muted">{intro}</p>
  );
  return (
    <div
      data-surface={surface}
      data-page={surface}
      className={cx(
        'flex min-h-full flex-col gap-6 px-14 py-7 max-lg:px-8 max-sm:gap-4 max-sm:px-4 max-sm:py-4',
        compact && 'sm:low:gap-3 sm:low:py-3',
      )}
    >
      <header className="flex flex-wrap items-start justify-between gap-x-6 gap-y-3 max-sm:gap-x-3">
        {/* A long name wraps in its own place, so the buttons stay next to the picture. On a phone,
            more buttons than fit next to it go below it. */}
        <div className={cx('min-w-0', Boolean(before) && 'grow basis-0 max-sm:basis-52')}>
          <div className="flex items-center gap-3 max-sm:gap-1">
            {back && (
              <Link
                to={back}
                aria-label={text.back}
                className="-ms-2 grid size-9 shrink-0 place-items-center rounded-control text-text hover:bg-surface-strong max-sm:size-11"
              >
                <Glyph mirror icon={ArrowLeftIcon} size={22} />
              </Link>
            )}
            {before && <span className="me-2 flex shrink-0 max-sm:mx-1">{before}</span>}
            <div className="min-w-0">
              <div className="flex flex-wrap items-baseline gap-x-3.5">
                <h1
                  className={cx(
                    'font-display text-title font-bold tracking-[-0.012em] text-balance rtl:tracking-normal',
                    back && 'max-sm:text-[28px] max-sm:leading-[34px]',
                    compact && 'sm:low:text-heading',
                  )}
                >
                  {title}
                </h1>
                {count && <p className="text-lead text-text-muted">{count}</p>}
              </div>
              {before && explanation}
            </div>
            {titleAction && <div className="shrink-0">{titleAction}</div>}
          </div>
          {!before && explanation}
        </div>
        {actions && <div className="flex flex-wrap items-center gap-2.5">{actions}</div>}
      </header>
      {children}
    </div>
  );
}

/** A part of a screen on its own colour. */
export function Surface({
  on = 'white',
  className,
  ...props
}: { on?: 'white' | 'wine' } & ComponentProps<'section'>) {
  return <section {...props} data-surface={on} className={cx('p-6', className)} />;
}

export function Section({
  title,
  intro,
  actions,
  children,
}: {
  title: string;
  intro?: ReactNode;
  actions?: ReactNode;
  children?: ReactNode;
}) {
  return (
    <section className="flex min-w-0 flex-col gap-4">
      <header className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h2 className="text-subheading font-semibold tracking-[-0.005em] rtl:tracking-normal">
            {title}
          </h2>
          {intro && <p className="text-[15px] leading-[22px] text-text-muted">{intro}</p>}
        </div>
        {actions && <div className="flex max-w-full flex-wrap items-center gap-2">{actions}</div>}
      </header>
      {children}
    </section>
  );
}

/** For something you can open or move. Not for every group on a screen. */
export function Card({
  to,
  quiet,
  className,
  children,
  ...props
}: {
  /** Makes the whole card a link. */ to?: string;
  /** Mist instead of a line. */ quiet?: boolean;
} & ComponentProps<'div'>) {
  const look = cx(
    'block min-w-0 rounded-card p-6 text-text max-sm:p-4',
    quiet ? 'bg-surface-tint' : 'bg-surface shadow-[0_0_0_1px_var(--color-line)]',
    className,
  );
  if (!to) {
    return (
      <div {...props} className={look}>
        {children}
      </div>
    );
  }
  return (
    <Link
      to={to}
      className={cx(look, 'no-underline hover:shadow-[0_0_0_1px_var(--color-control-border)]')}
    >
      {children}
    </Link>
  );
}

const gaps = { small: 'gap-2', normal: 'gap-4', large: 'gap-8' };

/** Things under each other. */
export function Stack({
  gap = 'normal',
  className,
  ...props
}: { gap?: keyof typeof gaps } & ComponentProps<'div'>) {
  return <div {...props} className={cx('flex min-w-0 flex-col', gaps[gap], className)} />;
}

/** Things next to each other. They wrap when there is no room. */
export function Row({
  gap = 'small',
  spread,
  className,
  ...props
}: {
  gap?: keyof typeof gaps;
  /** Pushes the first and the last to the edges. */ spread?: boolean;
} & ComponentProps<'div'>) {
  return (
    <div
      {...props}
      className={cx(
        'flex min-w-0 flex-wrap items-center',
        gaps[gap],
        spread && 'justify-between',
        className,
      )}
    />
  );
}

/** Equal columns, each at least `min` pixels wide. On a phone they go under each other. */
export function Columns({
  min = 260,
  className,
  style,
  ...props
}: { min?: number } & ComponentProps<'div'>) {
  return (
    <div
      {...props}
      className={cx('grid gap-6', className)}
      style={{
        gridTemplateColumns: `repeat(auto-fit, minmax(min(${min}px, 100%), 1fr))`,
        ...style,
      }}
    />
  );
}

export function Divider() {
  return <hr className="border-0 border-t border-line" />;
}

/** Fields under each other, at a width that reads well. */
export function Form(props: ComponentProps<'form'>) {
  return (
    <form
      {...props}
      className={cx('flex w-full max-w-lg flex-col items-start gap-5', props.className)}
    />
  );
}

export interface SidePanelProps<T extends string> {
  /** With `tabs`, only screen readers get it. */
  title: string;
  icon?: Icon;
  /** The name for screen readers, when the title changes with what is selected. */
  label?: string;
  /** In pixels. */
  width?: number;
  /** For its place on the screen. */
  className?: string;
  /** In place of the title. What is in the panel belongs to the open tab, and scrolls below them. */
  tabs?: Omit<TabsProps<T>, 'edge' | 'children'>;
  onClose?: () => void;
  /** Buttons at the bottom. */
  footer?: ReactNode;
  children: ReactNode;
}

/**
 * Lies next to a list or canvas, with what you can add to it or what you selected in it. Put the
 * panels and the canvas on `bg-surface-strong`, so they stand out by day and by night.
 */
export function SidePanel<T extends string>({
  title,
  icon,
  label = title,
  width = 340,
  className,
  tabs,
  onClose,
  footer,
  children,
}: SidePanelProps<T>) {
  const text = useText();
  const inside = (
    <>
      {children}
      {footer && (
        <footer className="mt-auto flex items-center justify-between gap-2 border-t border-line pt-4">
          {footer}
        </footer>
      )}
    </>
  );
  return (
    <aside
      data-surface="white"
      aria-label={label}
      className={cx(
        'flex max-w-full flex-col rounded-float bg-float shadow-panel max-sm:w-full! forced-colors:border',
        tabs ? 'overflow-hidden' : 'gap-5 p-5',
        className,
      )}
      style={{ width }}
    >
      {tabs ? (
        <Tabs {...tabs} edge>
          {inside}
        </Tabs>
      ) : (
        <>
          <header className="flex items-center gap-3">
            {icon && <IconTile icon={icon} size={34} />}
            <h2 className="grow text-base font-semibold">{title}</h2>
            {onClose && <IconButton icon={XIcon} label={text.close} onClick={onClose} />}
          </header>
          {inside}
        </>
      )}
    </aside>
  );
}

/** Lines in a list, each with an icon or a person, a title and something on the right. */
export function List({ children }: { children: ReactNode }) {
  return <ul className="flex flex-col divide-y divide-line">{children}</ul>;
}

/** Settings under each other. Every child is a `SettingRow`. */
export function SettingRows({ children }: { children: ReactNode }) {
  return (
    <ul className="flex max-w-[860px] flex-col divide-y divide-line border-y border-line">
      {children}
    </ul>
  );
}

export interface SettingRowProps {
  name: string;
  /** A few words under the name. The whole explanation is in the dialog. */
  note?: ReactNode;
  /** What is set now, in words. */
  value: ReactNode;
  /** What it is called in `.env`, when it is set there. Nobody can change it here then. */
  env?: string;
  /** Opens a dialog with the form. Leave it out for who may only look. */
  onEdit?: () => void;
}

/** One setting: what it is, what it is now, and a button to change it. */
export function SettingRow({ name, note, value, env, onEdit }: SettingRowProps) {
  const text = useText();
  return (
    <li className="grid min-h-[62px] grid-cols-[minmax(0,5fr)_minmax(0,6fr)_96px] items-center gap-x-6 gap-y-1 py-3 max-sm:grid-cols-[minmax(0,1fr)_auto]">
      <div>
        <p className="font-semibold">{name}</p>
        {note && <p className="text-small text-text-muted">{note}</p>}
      </div>
      <div className="min-w-0 wrap-anywhere max-sm:row-start-2">
        <p>{value}</p>
        {env && (
          <p className="text-small text-text-muted">
            {text.setInEnv} <code className="font-mono">{env}</code>
          </p>
        )}
      </div>
      <div className="flex justify-end max-sm:col-start-2 max-sm:row-span-2 max-sm:row-start-1">
        {env ? (
          <Tag>{text.readOnly}</Tag>
        ) : (
          onEdit && (
            <Button
              type="button"
              kind="second"
              size="small"
              icon={PencilSimpleIcon}
              aria-label={text.editSetting(name)}
              onClick={onEdit}
            >
              {text.edit}
            </Button>
          )
        )}
      </div>
    </li>
  );
}

export interface ListItemProps extends Omit<ComponentProps<'li'>, 'title'> {
  title: ReactNode;
  detail?: ReactNode;
  /** An `IconTile` or an `Avatar`. */
  before?: ReactNode;
  /** A status, a time or a button. */
  after?: ReactNode;
  to?: string;
}

export function ListItem({ title, detail, before, after, to, className, ...props }: ListItemProps) {
  const inside = (
    <>
      {before}
      <span className="min-w-0 grow wrap-anywhere">
        <span className="block font-semibold">
          <bdi>{title}</bdi>
        </span>
        {detail && (
          <span className="block text-small text-text-muted">
            <bdi>{detail}</bdi>
          </span>
        )}
      </span>
      {after && <span className="shrink-0 text-small text-text-muted">{after}</span>}
      {to && <Glyph mirror icon={CaretRightIcon} size={16} className="text-text-muted" />}
    </>
  );
  const look = 'flex min-h-[62px] items-center gap-3.5 py-2';
  return (
    <li {...props} className={className}>
      {to ? (
        <Link
          to={to}
          className={cx(look, '-mx-3 rounded-lg px-3 text-text no-underline hover:bg-surface-tint')}
        >
          {inside}
        </Link>
      ) : (
        <div className={look}>{inside}</div>
      )}
    </li>
  );
}
