import { PlusIcon } from '@phosphor-icons/react';
import { useState } from 'react';
import { useNavigate } from 'react-router';

import { useUser, type CampaignStepScreenTools } from '@vocator/plugin-kit/screen';
import { Button, ChoiceField, useWords } from '@vocator/ui-kit';

import type { EmailSettings } from '../../../server/src/campaign-content.ts';
import { NewEmail } from '../emails/new-email.tsx';
import { emailWords } from '../emails/words.ts';
import { useCampaign } from './context.ts';
import { campaignWords } from './words.ts';

/** Which email to send. The editor of the email then knows what this campaign can fill in. */
export function EmailFields({
  settings,
  onChange,
  tools: { emails },
}: {
  settings: EmailSettings;
  onChange: (change: Partial<EmailSettings>) => void;
  tools: CampaignStepScreenTools;
}) {
  const text = useWords(campaignWords);
  const { notPublished } = useWords(emailWords);
  const { may } = useUser();
  const { id } = useCampaign();
  const navigate = useNavigate();
  const [making, setMaking] = useState(false);
  const chosen = emails.find((email) => email.id === settings.email);
  const address = (email: string) => `/emails/${email}?campaign=${id}`;
  return (
    <>
      <ChoiceField
        label={text.email}
        hint={text.emailHint}
        placeholder={text.chooseEmail}
        value={chosen?.id ?? ''}
        onChange={(email) => onChange({ email })}
        options={emails.map(({ id, name, published }) => ({
          ...{ value: id, label: name },
          ...(!published && { detail: notPublished }),
        }))}
      />
      <div className="flex flex-wrap gap-2">
        {chosen && may('emails.view') && (
          <Button kind="second" size="small" to={address(chosen.id)}>
            {text.openEmail}
          </Button>
        )}
        {may('emails.edit') && (
          <Button
            type="button"
            kind="second"
            size="small"
            icon={PlusIcon}
            onClick={() => setMaking(true)}
          >
            {text.newEmail}
          </Button>
        )}
      </div>
      {making && (
        <NewEmail
          onClose={() => setMaking(false)}
          onMade={(email) => {
            onChange({ email });
            void navigate(address(email));
          }}
        />
      )}
    </>
  );
}
