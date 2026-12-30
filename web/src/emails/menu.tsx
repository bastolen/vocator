import { ArrowDownIcon, ArrowUpIcon, PlusIcon, TrashIcon } from '@phosphor-icons/react';
import { useRef } from 'react';

import {
  afterDraw,
  Button,
  Field,
  IconButton,
  Switch,
  useLanguage,
  useWords,
} from '@vocator/ui-kit';

import {
  linkProblem,
  menuLimits,
  standardMenu,
  type Menu as MenuOf,
} from '../../../server/src/email-content.ts';
import { sure } from '../sure.ts';
import { finalOf, Frame, type Tools } from './block-parts.tsx';
import { LinkField } from './link-field.tsx';
import { boxCss, classesOf, textCss } from './look.ts';
import { enter } from './media.tsx';
import { emailWords } from './words.ts';

/** Links to pages and other addresses, for the header or the footer of a page. */
export function MenuBlock({ block, label, tools }: { block: MenuOf; label: string; tools: Tools }) {
  const text = useWords(emailWords);
  const { number } = useLanguage();
  const list = useRef<HTMLOListElement>(null);
  const { links, stacked, folds, title } = block;
  const hasError = tools.errorOf(block.id).length > 0;
  const final = finalOf(block, tools);

  const put = (links: MenuOf['links']) => tools.change({ ...block, links }, '');
  const write = (index: number, change: Partial<MenuOf['links'][number]>) =>
    tools.change({ ...block, links: links.with(index, { ...sure(links[index]), ...change }) });
  /** After a button that went away or moved. */
  const focus = (index: number, what: string) =>
    afterDraw(() => {
      const next = list.current?.children[index]?.querySelector<HTMLElement>(what);
      if (next?.checkVisibility()) {
        next.focus();
      } else {
        tools.focus();
      }
    });
  function add() {
    put([...links, { text: '', link: '' }]);
    afterDraw(() => {
      const go = () => focus(links.length, 'input');
      // From the button on the page, the settings only open after this.
      if (list.current?.checkVisibility()) {
        go();
      } else {
        setTimeout(go, 50);
      }
    });
  }
  function move(from: number, by: number) {
    put(links.toSpliced(from, 1).toSpliced(from + by, 0, sure(links[from])));
    focus(
      from + by,
      by < 0 ? 'button:not(:disabled)' : 'button:nth-of-type(2):not(:disabled), button',
    );
  }
  /** Leaves out what is off. */
  const set = (name: 'stacked' | 'folds', on: boolean) => {
    const { [name]: _, ...rest } = block;
    tools.change({ ...rest, ...(on && { [name]: true }) } as MenuOf, '');
  };

  return (
    <Frame
      block={block}
      label={label}
      tools={tools}
      enterTo="menu"
      onEnter={links.length ? undefined : () => enter(block.id)}
      settings={
        <>
          {links.length > 0 && (
            <ol ref={list} className="flex flex-col gap-5">
              {links.map(({ text: name, link }, index) => {
                const title = `${number(index + 1)}. ${name.trim() || text.menuLink}`;
                const wrong = hasError ? linkProblem(link.trim()) : undefined;
                return (
                  // eslint-disable-next-line react/no-array-index-key -- A row has nothing of its own that stays the same while someone types.
                  <li key={index}>
                    <div role="group" aria-label={title} className="flex flex-col gap-3">
                      <div className="flex items-center">
                        <span className="min-w-0 grow truncate font-semibold">{title}</span>
                        <IconButton
                          icon={ArrowUpIcon}
                          label={`${text.up}: ${title}`}
                          disabled={index === 0}
                          onClick={() => move(index, -1)}
                        />
                        <IconButton
                          icon={ArrowDownIcon}
                          label={`${text.down}: ${title}`}
                          disabled={index === links.length - 1}
                          onClick={() => move(index, 1)}
                        />
                        <IconButton
                          icon={TrashIcon}
                          label={`${text.remove}: ${title}`}
                          onClick={() => {
                            put(links.toSpliced(index, 1));
                            focus(Math.min(index, links.length - 2), 'input');
                          }}
                        />
                      </div>
                      <Field
                        label={text.menuText}
                        error={hasError && !name.trim() ? text.menuTextMissing : undefined}
                        autoComplete="off"
                        maxLength={menuLimits.text}
                        value={name}
                        onChange={({ target }) => write(index, { text: target.value })}
                      />
                      <LinkField
                        label={text.link}
                        hint={index ? undefined : text.linkHint}
                        error={wrong && text.wrongLink(wrong)}
                        value={link}
                        onChange={(link) => write(index, { link })}
                      />
                    </div>
                  </li>
                );
              })}
            </ol>
          )}
          {links.length < menuLimits.links && (
            <Button
              type="button"
              kind="second"
              size="small"
              icon={PlusIcon}
              className="self-start"
              onClick={add}
            >
              {text.addMenuLink}
            </Button>
          )}
          <Switch label={text.menuStacked} on={!!stacked} onChange={(on) => set('stacked', on)} />
          <Switch
            label={text.menuFolds}
            hint={text.menuFoldsHint}
            on={!!folds}
            onChange={(on) => set('folds', on)}
          />
          <Field
            label={text.menuTitle}
            hint={text.menuTitleHint}
            autoComplete="off"
            maxLength={menuLimits.text}
            placeholder={standardMenu}
            value={title ?? ''}
            onChange={({ target }) =>
              tools.change({ ...block, title: target.value || undefined }, 'title')
            }
          />
        </>
      }
    >
      <div
        className={classesOf('menu', block.id, block.style)}
        style={{ ...boxCss(final), ...textCss(final) }}
      >
        {links.length ? (
          <ul
            className={stacked ? 'flex flex-col gap-2' : 'flex flex-wrap gap-x-6 gap-y-2'}
            style={stacked ? undefined : { justifyContent: final.align }}
          >
            {links.map(({ text: name }, index) => (
              // eslint-disable-next-line react/no-array-index-key -- A row has nothing of its own that stays the same while someone types.
              <li key={index} style={{ color: final.linkColor }}>
                {name.trim() || text.menuLink}
              </li>
            ))}
          </ul>
        ) : (
          <div
            dir={document.documentElement.dir}
            className="flex flex-col items-center gap-2 py-2 text-center"
          >
            <p className="text-(--hint,#6b6b6b)">{text.menuEmpty}</p>
            <button
              type="button"
              data-choose
              tabIndex={-1}
              onClick={add}
              className="flex h-8 items-center gap-1.5 rounded-control border border-rose/50 bg-[#fae1ea] px-2.5 font-sans text-small font-semibold text-mulberry outline-mulberry hover:bg-[#f5cddb] max-sm:h-11"
            >
              <PlusIcon aria-hidden size={14} />
              {text.addMenuLink}
            </button>
          </div>
        )}
      </div>
    </Frame>
  );
}
