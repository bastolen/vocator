import {
  browserSupportsWebAuthn,
  startAuthentication,
  startRegistration,
  WebAuthnError,
  type PublicKeyCredentialCreationOptionsJSON,
  type PublicKeyCredentialRequestOptionsJSON,
} from '@simplewebauthn/browser';

import { api, ApiError, type Reason } from '@vocator/plugin-kit/screen';

import { checkLoggedIn } from './session.tsx';

/** Passkeys belong to a domain, so they do not work on a bare IP address or without https. */
export const canUsePasskeys = () =>
  browserSupportsWebAuthn() && !/^[\d.]+$|^\[/.test(location.hostname);

export async function signInWithPasskey() {
  const optionsJSON = await api<PublicKeyCredentialRequestOptionsJSON>(
    '/auth/passkey/generate-authenticate-options',
  );
  const response = await startAuthentication({ optionsJSON }).catch(explain);
  await api('/auth/passkey/verify-authentication', { json: { response } });
  await checkLoggedIn();
}

/** Gives backup codes when this is the first second step of someone. */
export async function addPasskey(name: string, reason: Reason) {
  const optionsJSON = await api<PublicKeyCredentialCreationOptionsJSON>(
    '/security/passkeys/options',
    { json: {}, reason },
  );
  const response = await startRegistration({ optionsJSON }).catch(explain);
  return api<{ backupCodes?: string[] }>('/security/passkeys', { json: { name, response } });
}

function explain(error: Error): never {
  if (
    error instanceof WebAuthnError &&
    error.code === 'ERROR_AUTHENTICATOR_PREVIOUSLY_REGISTERED'
  ) {
    throw new ApiError(error.message, 409, 'has-passkey');
  }
  // Someone closed the window of their browser, or waited too long.
  if (['NotAllowedError', 'AbortError'].includes(error.name)) {
    throw new ApiError(error.message, 400, 'cancelled');
  }
  throw new ApiError(error.message, 400, 'passkey-refused');
}
