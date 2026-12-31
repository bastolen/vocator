import { emails, type SecurityEvent } from '@vocator/emails';

import type { Mail } from './mail.ts';
import { sure } from './sure.ts';

interface Options {
  publicUrl: string;
  mail?: Mail;
}

interface About {
  to: { name: string; email: string };
  /** What the browser asks for in its `Accept-Language` header. */
  language?: string | null;
  address?: string;
}

/**
 * Tells someone that something about signing in to their account changed, so they notice it when it
 * was not them. A request does not wait for this, and a change does not fail with it.
 */
export function createNotify({ publicUrl, mail }: Options) {
  return ({ to, language, address }: About, event: SecurityEvent) => {
    const link = `${publicUrl}/auth/settings/account/security`;
    async function tell() {
      if (!(await mail?.canSend())) {
        return;
      }
      const email = await emails(language).security({ name: to.name, event, address, link });
      await sure(mail).send({ to: to.email, always: true, ...email });
    }
    return tell().catch((error) => console.error('Could not send a security email.', error));
  };
}

export type Notify = ReturnType<typeof createNotify>;
