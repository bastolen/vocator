import { ArrowSquareOutIcon, TextboxIcon } from '@phosphor-icons/react';
import { useEffect, useRef, useState } from 'react';

import { useApi, useUser } from '@vocator/plugin-kit/screen';
import { Button, ChoiceField, TextLink, useWords } from '@vocator/ui-kit';

import type { FormPlace } from '../../../server/src/email-content.ts';
import { finalOf, Frame, type Tools } from './block-parts.tsx';
import { boxCss, classesOf } from './look.ts';
import { enter } from './media.tsx';
import { emailWords } from './words.ts';

interface FormRow {
  id: string;
  name: string;
  published: boolean;
}

interface Props {
  block: FormPlace;
  label: string;
  tools: Tools;
}

/** A form from the list of forms. Visitors always get what is published of it. */
export function FormPlaceBlock(props: Props) {
  const { may } = useUser();
  return may('forms.view') ? <Known {...props} /> : <Hidden {...props} />;
}

/** For someone who may not see forms. They can still move or delete the block. */
function Hidden({ block, label, tools }: Props) {
  const text = useWords(emailWords);
  return (
    <Frame block={block} label={label} tools={tools} settings={<p>{text.formHidden}</p>}>
      <Shown {...{ block, tools }}>
        <Note>{text.formHidden}</Note>
      </Shown>
    </Frame>
  );
}

/** A form in a page: the choice which one, and how it looks when it is there. */
function Known({ block, label, tools }: Props) {
  const text = useWords(emailWords);
  const { may } = useUser();
  const field = useRef<HTMLDivElement>(null);
  const { state, data } = useApi<FormRow[]>('/forms');
  const forms = data ?? [];
  const form = forms.find(({ id }) => id === block.form);
  const [error] = tools.errorOf(block.id);

  /** From the button on the page, the settings only open after this. */
  const choose = () =>
    setTimeout(() => {
      const button = field.current?.querySelector<HTMLElement>('button, input');
      if (!button?.checkVisibility()) {
        return tools.focus();
      }
      button.focus();
      button.click();
    }, 50);

  return (
    <Frame
      block={block}
      label={label}
      tools={tools}
      enterTo="form"
      onEnter={block.form ? undefined : () => enter(block.id)}
      settings={
        <>
          {forms.length > 0 && (
            <div ref={field}>
              <ChoiceField
                label={text.form}
                hint={text.formHint}
                error={error}
                placeholder={text.chooseForm}
                options={forms.map(({ id, name, published }) => ({
                  value: id,
                  label: name,
                  detail: published ? undefined : text.formNotLive,
                }))}
                value={form ? form.id : ''}
                onChange={(form) => tools.change({ ...block, form }, '')}
              />
            </div>
          )}
          {form && (
            <TextLink alone to={`/forms/${form.id}`} target="_blank">
              {text.openForm}
              <ArrowSquareOutIcon aria-hidden className="ms-1 inline" />
              <span className="sr-only"> ({text.newTab})</span>
            </TextLink>
          )}
          {data && !forms.length && (
            <>
              <p>{text.noForms}</p>
              {may('forms.edit') && (
                <Button kind="second" size="small" to="/forms/new" className="self-start">
                  {text.makeForm}
                </Button>
              )}
            </>
          )}
        </>
      }
    >
      <Shown {...{ block, tools }}>
        {form?.published ? (
          <Picture key={form.id} form={form} />
        ) : block.form && state === 'loading' ? (
          <div className="h-40" />
        ) : (
          <Note>
            {form
              ? text.formIsDraft(`\u2068${form.name}\u2069`)
              : block.form
                ? text.formGone
                : text.formEmpty}
            {!block.form && forms.length > 0 && (
              <button
                type="button"
                data-choose
                tabIndex={-1}
                onClick={choose}
                className="flex h-8 items-center gap-1.5 rounded-control border border-rose/50 bg-[#fae1ea] px-2.5 font-sans text-small font-semibold text-mulberry outline-mulberry hover:bg-[#f5cddb] max-sm:h-11"
              >
                <TextboxIcon aria-hidden size={14} />
                {text.chooseForm}
              </button>
            )}
          </Note>
        )}
      </Shown>
    </Frame>
  );
}

function Shown({
  block,
  tools,
  children,
}: Pick<Props, 'block' | 'tools'> & { children: React.ReactNode }) {
  return (
    <div className={classesOf('form', block.id, block.style)} style={boxCss(finalOf(block, tools))}>
      {children}
    </div>
  );
}

/** In the language of Vocator, and not in that of the page. */
function Note({ children }: { children: React.ReactNode }) {
  return (
    <div
      dir={document.documentElement.dir}
      className="flex flex-col items-center gap-2 rounded-control border border-dashed border-[#767676] px-4 py-6 text-center text-(--hint,#6b6b6b)"
    >
      {children}
    </div>
  );
}

/** The form as visitors get it, as high as it is. Nobody can fill it in here. */
function Picture({ form: { id, name } }: { form: FormRow }) {
  const [height, setHeight] = useState(320);
  const sizes = useRef<ResizeObserver>(undefined);
  useEffect(() => () => sizes.current?.disconnect(), []);
  return (
    <iframe
      inert
      tabIndex={-1}
      title={name}
      src={`/auth/api/forms/${id}/preview?version=live`}
      className="pointer-events-none block w-full"
      style={{ height }}
      onLoad={({ currentTarget }) => {
        const main = currentTarget.contentDocument?.querySelector('main');
        sizes.current?.disconnect();
        if (!main) {
          return;
        }
        sizes.current = new ResizeObserver(() => setHeight(Math.ceil(main.offsetHeight)));
        sizes.current.observe(main);
      }}
    />
  );
}
