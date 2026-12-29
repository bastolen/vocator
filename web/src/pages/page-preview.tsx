import { DesktopIcon, DeviceMobileIcon } from '@phosphor-icons/react';
import { useState } from 'react';

import { useUser } from '@vocator/plugin-kit/screen';
import { Segmented, SelectField, Stack, useWords } from '@vocator/ui-kit';

import { ContactChoice } from '../contacts/contact-choice.tsx';
import { Which, type Version } from '../editor/versions.tsx';
import { emailWords } from '../emails/words.ts';
import { usePhone } from '../use-phone.ts';
import { pageWords } from './words.ts';

/** The page as the server makes it, on a computer or a phone. */
export function PagePreview({
  id,
  name,
  revision,
  published,
  which,
  onWhich,
  children,
}: {
  id: string;
  name: string;
  /** Of what is shown, so the frame loads again after a change. */
  revision: string;
  /** Whether there is a published version to choose. */
  published: boolean;
  which: Version;
  onWhich: (which: Version) => void;
  /** What this version means for visitors. */
  children: string;
}) {
  const text = useWords(pageWords);
  const {
    width: widthLabel,
    computer,
    phone,
    contact: contactLabel,
    findContact,
  } = useWords(emailWords);
  const { may } = useUser();
  const onPhone = usePhone();
  const [width, setWidth] = useState<'computer' | 'phone'>(onPhone ? 'phone' : 'computer');
  const [shownFor, setShownFor] = useState<'everyone' | 'contact'>('everyone');
  const [contact, setContact] = useState<{ id: string; name: string }>();
  const search = new URLSearchParams({
    revision,
    ...(which === 'live' && { version: 'live' }),
    ...(shownFor === 'contact' && contact && { contact: contact.id }),
  });
  const address = `/auth/api/pages/${id}/preview?${search}`;
  return (
    <Stack>
      <Which {...{ text, published, which, onWhich }}>{children}</Which>
      <div className="flex flex-wrap items-end gap-4 *:min-w-0">
        {may('contacts.view') && (
          <div className="w-80 max-sm:w-full">
            <SelectField
              label={text.shownFor}
              value={shownFor}
              onChange={(shownFor) => setShownFor(shownFor as 'everyone' | 'contact')}
              options={[
                { value: 'everyone', label: text.everyone },
                { value: 'contact', label: text.fromEmail },
              ]}
            />
          </div>
        )}
        {shownFor === 'contact' && (
          <div className="w-72 max-sm:w-full">
            <ContactChoice
              label={contactLabel}
              placeholder={findContact}
              value={contact}
              onChange={setContact}
            />
          </div>
        )}
        <Segmented
          label={widthLabel}
          value={width}
          onChange={setWidth}
          options={[
            { value: 'computer', label: computer, icon: DesktopIcon },
            { value: 'phone', label: phone, icon: DeviceMobileIcon },
          ]}
        />
      </div>
      {/* On a small window the page of a computer scrolls, also with the keyboard. */}
      <div
        role="region"
        aria-label={text.preview}
        tabIndex={0}
        className="overflow-x-auto rounded-card bg-surface-strong p-3 max-sm:-mx-4 max-sm:rounded-none"
      >
        <iframe
          key={address}
          title={text.previewOf(name)}
          src={address}
          // Only for forms and the plugins of blocks. The server says which scripts, and the page
          // cannot get to Vocator.
          sandbox="allow-scripts allow-forms"
          className="mx-auto block h-[720px] rounded-control bg-white"
          style={
            width === 'phone' ? { width: 375, maxWidth: '100%' } : { width: '100%', minWidth: 960 }
          }
        />
      </div>
    </Stack>
  );
}
