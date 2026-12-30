import { ArrowDownIcon, ArrowUpIcon, PlusIcon, TrashIcon } from '@phosphor-icons/react';
import { useRef, useState } from 'react';

import {
  afterDraw,
  Button,
  Field,
  IconButton,
  Menu,
  NumberField,
  Switch,
  useLanguage,
  useWords,
} from '@vocator/ui-kit';

import { iconPath, sizesOf } from '../../../server/src/email-blocks/social-icon.ts';
import {
  linkProblem,
  networks,
  socialLimits,
  type Network,
  type Social,
} from '../../../server/src/email-content.ts';
import { sure } from '../sure.ts';
import { finalOf, Frame, type Tools } from './block-parts.tsx';
import { LinkField } from './link-field.tsx';
import { boxCss, classesOf, textCss } from './look.ts';
import { enter } from './media.tsx';
import { emailWords } from './words.ts';

/** The most icons that the server takes. */
const most = 30;

export function SocialBlock({
  block,
  label,
  tools,
}: {
  block: Social;
  label: string;
  tools: Tools;
}) {
  const text = useWords(emailWords);
  const { number } = useLanguage();
  const list = useRef<HTMLOListElement>(null);
  const { links, named } = block;
  const { size, gap, toName } = sizesOf(block);
  const hasError = tools.errorOf(block.id).length > 0;
  const final = finalOf(block, tools);
  const src = (network: Network) => iconPath(network, sure(final.background));

  const put = (links: Social['links']) => tools.change({ ...block, links }, '');
  const write = (index: number, change: Partial<Social['links'][number]>) =>
    tools.change({ ...block, links: links.with(index, { ...sure(links[index]), ...change }) });
  /** After the menu, or a button that went away, gave the focus back. */
  const focus = (index: number, what: string) =>
    afterDraw(() => {
      const next = list.current?.children[index]?.querySelector<HTMLElement>(what);
      if (next?.checkVisibility()) {
        next.focus();
      } else {
        tools.focus();
      }
    });
  function add(network: Network) {
    put([...links, { network, link: '', name: text.networks[network] }]);
    focus(links.length, '[role=textbox]');
  }
  function move(from: number, by: number) {
    put(links.toSpliced(from, 1).toSpliced(from + by, 0, sure(links[from])));
    focus(
      from + by,
      by < 0 ? 'button:not(:disabled)' : 'button:nth-of-type(2):not(:disabled), button',
    );
  }

  const choices = networks.map((network) => ({
    label: text.networks[network],
    onSelect: () => add(network),
  }));

  return (
    <Frame
      block={block}
      label={label}
      tools={tools}
      enterTo="network"
      onEnter={links.length ? undefined : () => enter(block.id)}
      settings={
        <>
          {links.length > 0 && (
            <ol ref={list} className="flex flex-col gap-5">
              {links.map(({ network, link, name }, index) => {
                const title = `${number(index + 1)}. ${text.networks[network]}`;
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
                            focus(Math.min(index, links.length - 2), '[role=textbox]');
                          }}
                        />
                      </div>
                      <LinkField
                        noPages
                        label={text.link}
                        hint={index ? undefined : text.linkHint}
                        error={wrong && text.wrongLink(wrong)}
                        value={link}
                        onChange={(link) => write(index, { link })}
                      />
                      <Field
                        label={text.networkName}
                        hint={index ? undefined : text.networkNameHint}
                        error={hasError && !name.trim() ? text.nameMissing : undefined}
                        autoComplete="off"
                        maxLength={100}
                        value={name}
                        onChange={({ target }) => write(index, { name: target.value })}
                      />
                    </div>
                  </li>
                );
              })}
            </ol>
          )}
          {links.length < most && (
            <Menu
              items={choices}
              trigger={(open) => (
                <Button {...open} type="button" kind="second" size="small" icon={PlusIcon}>
                  {text.addNetwork}
                </Button>
              )}
            />
          )}
          <Switch
            label={text.showNames}
            on={!!named}
            onChange={(on) => {
              const { named: _, ...rest } = block;
              tools.change({ ...rest, ...(on && { named: true }) }, '');
            }}
          />
          <Pixels
            label={text.iconSize}
            value={size}
            limits={socialLimits.size}
            onChange={(size) => tools.change({ ...block, size })}
          />
          <Pixels
            label={text.iconGap}
            value={gap}
            limits={socialLimits.gap}
            onChange={(gap) => tools.change({ ...block, gap })}
          />
        </>
      }
    >
      <div
        className={classesOf('social', block.id, block.style)}
        style={{
          ...boxCss({ padding: final.padding, background: final.containerBackground }),
          ...textCss(final),
        }}
      >
        {links.length ? (
          <ul
            className="flex flex-wrap"
            style={{ justifyContent: final.align, marginInline: -gap / 2 }}
          >
            {links.map(({ network, name }, index) => (
              <li
                // eslint-disable-next-line react/no-array-index-key -- A row has nothing of its own that stays the same while someone types.
                key={index}
                className="flex items-center py-1"
                style={{ marginInline: gap / 2, gap: toName }}
              >
                <img
                  src={src(network)}
                  alt={named ? '' : name}
                  width={size}
                  height={size}
                  draggable={false}
                />
                {named && name}
              </li>
            ))}
          </ul>
        ) : (
          <div
            dir={document.documentElement.dir}
            className="flex flex-col items-center gap-2 py-2 text-center"
          >
            <p className="text-(--hint,#6b6b6b)">{text.noNetworks}</p>
            <Menu
              items={choices}
              trigger={(open) => (
                <button
                  {...open}
                  type="button"
                  data-choose
                  tabIndex={-1}
                  className="flex h-8 items-center gap-1.5 rounded-control border border-rose/50 bg-[#fae1ea] px-2.5 font-sans text-small font-semibold text-mulberry outline-mulberry hover:bg-[#f5cddb] max-sm:h-11"
                >
                  <PlusIcon aria-hidden size={14} />
                  {text.addNetwork}
                </button>
              )}
            />
          </div>
        )}
      </div>
    </Frame>
  );
}

/** Someone can type a number that does not fit. It only counts when it does. */
function Pixels({
  label,
  value,
  limits: { least, most },
  onChange,
}: {
  label: string;
  value: number;
  limits: { least: number; most: number };
  onChange: (value: number) => void;
}) {
  const text = useWords(emailWords);
  const { number } = useLanguage();
  const [typed, setTyped] = useState<string>();
  const fits = (typed: string) =>
    /^\d+$/.test(typed) && Number(typed) >= least && Number(typed) <= most;
  return (
    <div onBlur={() => setTyped(undefined)}>
      <NumberField
        label={label}
        unit="px"
        min={least}
        max={most}
        value={typed ?? value}
        error={typed && !fits(typed) ? text.badPixels(number(least), number(most)) : undefined}
        onChange={({ target }) => {
          setTyped(target.value);
          if (fits(target.value)) {
            onChange(Number(target.value));
          }
        }}
      />
    </div>
  );
}
