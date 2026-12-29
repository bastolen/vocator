import { CodeIcon, TrayIcon } from '@phosphor-icons/react';
import { useState, type ReactNode } from 'react';

import { api, useUser, type PlacedForm } from '@vocator/plugin-kit/screen';
import {
  Button,
  Code,
  Dialog,
  IconButton,
  Loading,
  Stack,
  Switch,
  Tabs,
  TextLink,
  useWords,
} from '@vocator/ui-kit';

import { headingOf, type FormContent } from '../../../server/src/form-content.ts';
import { ownHtmlOf } from '../../../server/src/form-html.ts';
import { PartFrame, usePluginParts } from '../plugin-parts.tsx';
import { sure } from '../sure.ts';
import { usePhone } from '../use-phone.ts';
import { useTask } from '../use-task.ts';
import { entryWords } from './entry-words.ts';
import { formWords } from './words.ts';

/** To what people sent, for who may see that. */
export function EntriesLink({ id }: { id: string }) {
  const { entries } = useWords(entryWords);
  const phone = usePhone();
  if (!useUser().may('entries.view')) {
    return null;
  }
  const link = { icon: TrayIcon, to: `/forms/${id}/entries` };
  if (phone) {
    return <IconButton {...link} label={entries} />;
  }
  return (
    <Button kind="second" {...link}>
      {entries}
    </Button>
  );
}

interface Placed extends PlacedForm {
  published: FormContent | null;
  /** The ones that may show all forms, or none for every website. */
  websites: string[];
  ownHtml: boolean;
}

interface Way {
  id: string;
  title: string;
  show: () => ReactNode;
}

/** Gives the code for a website, and says which websites may show forms. */
export function PlaceButton({ form, reload }: { form: Placed; reload: () => void }) {
  const text = useWords(formWords);
  const [open, setOpen] = useState(false);
  const close = () => setOpen(false);
  const phone = usePhone();
  const button = { icon: CodeIcon, onClick: () => setOpen(true) };
  const { published } = form;
  return (
    <>
      {phone ? (
        <IconButton {...button} label={text.place} />
      ) : (
        <Button kind="second" {...button}>
          {text.place}
        </Button>
      )}
      {open && (
        <Dialog
          large
          open
          onClose={close}
          title={text.place}
          intro={published ? undefined : text.placeFirst}
          actions={
            <Button type="button" kind="second" onClick={close}>
              {text.placeDone}
            </Button>
          }
        >
          {published && <Ways form={{ ...form, published }} reload={reload} />}
        </Dialog>
      )}
    </>
  );
}

type Ready = Placed & { published: FormContent };

function Ways({ form, reload }: { form: Ready; reload: () => void }) {
  const text = useWords(formWords);
  const { id, name, address, script, published } = form;
  const ways: Way[] = [
    {
      ...{ id: 'script', title: text.script },
      show: () => (
        <>
          <p>{text.scriptText}</p>
          <Code label={text.placeCode}>{scriptFor(form)}</Code>
        </>
      ),
    },
    {
      ...{ id: 'iframe', title: text.iframe },
      show: () => <Iframe content={published} address={address} />,
    },
    {
      ...{ id: 'html', title: text.ownHtml },
      show: () => <OwnHtml form={form} reload={reload} />,
    },
    // Those of plugins are the same to the dialog as those above.
    ...usePluginParts('form.place').map((part) => ({
      ...{ id: part.id, title: part.title },
      show: () => (
        <PartFrame part={part} retryOn={id}>
          {part.code && <part.code.Part form={{ id, name, address, script }} />}
        </PartFrame>
      ),
    })),
  ];
  const [chosen, setChosen] = useState('script');
  const way = ways.find(({ id }) => id === chosen) ?? sure(ways[0]);
  return (
    <Stack>
      <Tabs label={text.placeWays} value={way.id} onChange={setChosen} tabs={ways}>
        <Stack key={way.id}>{way.show()}</Stack>
      </Tabs>
      <Websites websites={form.websites} />
    </Stack>
  );
}

function Iframe({ content, address }: { content: FormContent; address: string }) {
  const text = useWords(formWords);
  const [height, setHeight] = useState<number>();
  return (
    <>
      <p>{text.iframeText}</p>
      {height ? (
        <Code label={text.placeCode}>{codeFor(content, address, height)}</Code>
      ) : (
        <Loading />
      )}
      <p className="text-small text-text-muted">
        {text.placeHeight} {content.look && text.iframeTheme}
      </p>
      {/* The real form, out of sight, to see how high it is. */}
      <iframe
        aria-hidden
        tabIndex={-1}
        title={text.form}
        src={new URL(address).pathname}
        className="pointer-events-none invisible fixed top-0 h-px w-[640px]"
        style={{ insetInlineStart: -9999 }}
        onLoad={({ currentTarget }) => setHeight(heightOf(currentTarget))}
      />
    </>
  );
}

function OwnHtml({ form, reload }: { form: Ready; reload: () => void }) {
  const text = useWords(formWords);
  const { busy, problem, run } = useTask();
  const mayEdit = useUser().may('forms.edit');
  const { id, published, address, ownHtml } = form;
  const save = (ownHtml: boolean) =>
    run(async () => {
      await api(`/forms/${id}/own-html`, { method: 'PUT', json: { ownHtml } });
      reload();
    });
  return (
    <>
      <p>{text.ownHtmlText}</p>
      <Switch
        label={text.ownHtmlOn}
        hint={text.ownHtmlHint}
        on={ownHtml}
        disabled={!mayEdit || busy}
        onChange={save}
      />
      {problem && <p className="text-danger">{problem}</p>}
      {ownHtml && (
        <div
          role="region"
          aria-label={text.ownHtml}
          tabIndex={0}
          className="max-h-80 overflow-y-auto rounded-card"
        >
          <Code label={text.placeCode}>{ownHtmlOf(published, address, text.ownHtmlNotes)}</Code>
        </div>
      )}
    </>
  );
}

/** For all forms at once, so it is in the settings. Someone who places a form does see it. */
function Websites({ websites }: { websites: string[] }) {
  const text = useWords(formWords);
  const { may } = useUser();
  return (
    <p className="border-t border-line pt-4 text-small wrap-anywhere text-text-muted">
      {websites.length ? text.onlyWebsites(websites.join(', ')) : text.everyWebsite}{' '}
      {may('general.edit') && (
        <TextLink to="/settings/websites/forms">{text.changeWebsites}</TextLink>
      )}
    </p>
  );
}

/**
 * With some room for messages. When the browser does not tell, most forms fit in this. A form with
 * steps is as high as its highest step, with every question that has a condition.
 */
function heightOf({ contentDocument }: HTMLIFrameElement) {
  const main = contentDocument?.querySelector('main');
  if (!main) {
    return 600;
  }
  for (const part of main.querySelectorAll<HTMLElement>('fieldset[hidden]')) {
    part.hidden = false;
  }
  const steps = [...main.querySelectorAll<HTMLElement>('.vf-step')].map(
    (step) => step.offsetHeight,
  );
  const all = steps.reduce((sum, height) => sum + height, 0);
  const height = main.scrollHeight - all + Math.max(0, ...steps);
  return Math.ceil(height / 10) * 10 + 40;
}

const scriptFor = ({ script, id }: PlacedForm) =>
  `<script src="${safe(script)}" data-vocator-form="${id}" async></script>`;

const safe = (text: string) => text.replaceAll('&', '&amp;').replaceAll('"', '&quot;');

/**
 * The name of the form is only for colleagues, so visitors get its heading. The `referrerpolicy` lets
 * Vocator know which page the form is on, also when the website tells that to nobody else.
 */
const codeFor = (content: FormContent, address: string, height: number) =>
  `<iframe src="${safe(address)}" title="${safe(headingOf(content))}" width="100%" height="${height}" style="border: 0" loading="lazy" referrerpolicy="no-referrer-when-downgrade"></iframe>`;
