import type { Response } from 'express';

/**
 * Every code that the API itself answers with. The documentation has a list of them, made from this.
 * A request can have codes of its own too.
 */
export const apiErrors = {
  'key-missing': {
    ...{ status: 401, title: 'The key is missing' },
    detail:
      'Send the key of the app in the header "Authorization: Bearer voc_…", or a token of OAuth.',
  },
  'key-unknown': {
    ...{ status: 401, title: 'The key does not work' },
    detail:
      'There is no app with this key or token. It can be replaced, the app can be deleted, or a user disconnected it.',
  },
  'token-ended': {
    ...{ status: 401, title: 'The token has ended' },
    detail: 'A token of OAuth works for one hour. Get a new one, and send the request again.',
  },
  'app-expired': {
    ...{ status: 401, title: 'The app has expired' },
    detail: 'The end date of this app has passed. Someone can choose a later one in Vocator.',
  },
  'https-needed': {
    ...{ status: 403, title: 'Use https' },
    detail:
      'The key can be read along the way without https. Make a new key when this one was in use, and send requests to the https address. When you did, the web server in front of Vocator has to send X-Forwarded-Proto.',
  },
  'address-refused': {
    ...{ status: 403, title: 'This IP address may not use the key' },
    detail: 'The app only works from some IP addresses. An administrator can add yours.',
  },
  'not-allowed': {
    ...{ status: 403, title: 'The app may not do this' },
    detail: 'The app does not have the permission for this request.',
  },
  'not-found': { status: 404, title: 'Not found', detail: 'There is nothing at this address.' },
  'method-not-allowed': {
    ...{ status: 405, title: 'This method does not work here' },
    detail:
      'The address exists, but not with this method. The header "Allow" has the ones that do.',
  },
  'not-json': {
    ...{ status: 415, title: 'The request is not JSON' },
    detail: 'Send JSON, with the header "Content-Type: application/json".',
  },
  'bad-json': {
    ...{ status: 400, title: 'The JSON is not right' },
    detail: 'The request has a mistake in its JSON, so Vocator cannot read it.',
  },
  'too-large': {
    ...{ status: 413, title: 'The request is too large' },
    detail: 'A request can be 1 MB at most.',
  },
  'check-input': {
    ...{ status: 422, title: 'Something in the request is not right' },
    detail: 'The list "errors" says which fields are not right, and why.',
  },
  'idempotency-key': {
    ...{ status: 400, title: 'The Idempotency-Key is not right' },
    detail: 'It has 1 to 200 characters.',
  },
  'idempotency-key-used': {
    ...{ status: 422, title: 'This Idempotency-Key was for another request' },
    detail: 'Use a new one for each change, and the same one only to send that change again.',
  },
  'no-contact': {
    ...{ status: 404, title: 'There is no such contact' },
    detail: 'No contact has this ID. Someone can have deleted the contact.',
  },
  'contact-not-yours': {
    ...{ status: 403, title: 'The user may not change this contact' },
    detail: 'There is a contact like this, but not one that the user of the app may change.',
  },
  'no-note': {
    ...{ status: 404, title: 'There is no such note' },
    detail: 'This contact has no note with this ID, or the app did not write it.',
  },
  'contact-not-known': {
    ...{ status: 400, title: 'An email address or external ID is missing' },
    detail: 'A contact needs an email address or an external ID.',
  },
  'contact-email-taken': {
    ...{ status: 409, title: 'Another contact has this email address' },
    detail: 'Contacts can only share an email address when each has an external ID.',
  },
  'external-id-taken': {
    ...{ status: 409, title: 'Another contact has this external ID' },
    detail: 'Another contact has this external ID, or had it before they were merged.',
  },
  'external-id-shared': {
    ...{ status: 409, title: 'Several contacts have this external ID' },
    detail:
      'It is not clear who is meant until someone merges them in Vocator. Or send the ID in Vocator.',
  },
  'contact-anonymous': {
    ...{ status: 409, title: 'An anonymous contact has no scores' },
    detail:
      'An anonymous contact has no scores. Give the contact an email address or an external ID first.',
  },
  'no-score': {
    ...{ status: 400, title: 'There is no such score' },
    detail: 'Use the name of a score in the API, as it is in the settings of the score.',
  },
  'no-field': {
    ...{ status: 400, title: 'There is no such contact field' },
    detail: 'Use the name of a contact field, as it is in the settings of Vocator.',
  },
  'field-value': {
    ...{ status: 400, title: 'The value does not fit the contact field' },
    detail: 'Look at the type of the field, its limits and its options in the settings of Vocator.',
  },
  'field-required': {
    ...{ status: 400, title: 'A contact field has to be filled in' },
    detail: 'This field cannot be empty for a new contact, and you cannot clear it.',
  },
  'no-owner': {
    ...{ status: 400, title: 'This user cannot be an owner' },
    detail: 'An owner is a user who can sign in and may see contacts.',
  },
  'no-field-type': {
    ...{ status: 400, title: 'There is no such type of field' },
    detail:
      'This Vocator does not have the plugin with this type, or the plugin has another `type` for it.',
  },
  'field-name-taken': {
    ...{ status: 409, title: 'There is already a field with this name' },
    detail:
      'Every contact has this field, or someone made it before. A deleted field keeps its name until its values are erased.',
  },
  'field-range': {
    ...{ status: 400, title: 'The lowest number is higher than the highest' },
    detail: 'Look at `minimum` and `maximum`, also at the one that was there already.',
  },
  'field-options': {
    ...{ status: 400, title: 'The options do not fit the type' },
    detail: 'A `choice` or `choices` field needs at least one option, and other types have none.',
  },
  'field-sensitive-search': {
    ...{ status: 400, title: 'A sensitive field cannot be searched' },
    detail: 'Send `searchable` or `sensitive` as `false`.',
  },
  'field-in-use': {
    ...{ status: 409, title: 'Something uses this field' },
    detail: 'An email, pattern, segment or duplicate rule uses the field. Take it out there first.',
  },
  'option-in-use': {
    ...{ status: 409, title: 'Contacts have this option' },
    detail: 'Say in `replace` what comes in its place, or `null` for nothing.',
  },
  'option-in-segment': {
    ...{ status: 409, title: 'A segment uses this option' },
    detail: 'Change the rules of the segment first.',
  },
  'no-option': {
    ...{ status: 400, title: 'There is no such option' },
    detail: 'What comes in the place of an option has to be in `options` too.',
  },
  'no-field-group': {
    ...{ status: 404, title: 'There is no such group' },
    detail: 'No group of contact fields has this ID.',
  },
  'field-group-taken': {
    ...{ status: 409, title: 'There is already a group with this name' },
    detail: 'Choose another name for the group.',
  },
  'last-field-group': {
    ...{ status: 409, title: 'There has to be one group' },
    detail: 'The fields need a group to be in, so the only one stays.',
  },
  'no-category': {
    ...{ status: 404, title: 'There is no such category' },
    detail: 'No category has this ID.',
  },
  'category-name-taken': {
    ...{ status: 409, title: 'There is already a category with this name' },
    detail: 'Choose another name for the category. Capitals make no difference.',
  },
  'no-category-kind': {
    ...{ status: 400, title: 'There is no such kind of item' },
    detail: 'Nothing with this `kind` can be in a category.',
  },
  'no-category-item': {
    ...{ status: 404, title: 'One of the items does not exist' },
    detail: 'No item of this kind has this ID. Nothing was added.',
  },
  'no-segment': {
    ...{ status: 404, title: 'There is no such segment' },
    detail: 'No segment has this ID. A rule can also be about a segment that is not there.',
  },
  'segment-name-taken': {
    ...{ status: 409, title: 'There is already a segment with this name' },
    detail: 'Choose another name for the segment.',
  },
  'segment-in-use': {
    ...{ status: 409, title: 'Another segment uses this one' },
    detail: 'Another segment has a rule about it. Change that one first.',
  },
  'segment-circle': {
    ...{ status: 400, title: 'A segment cannot be about itself' },
    detail: 'A rule leads back to this segment, maybe through another one.',
  },
  'segment-rules': {
    ...{ status: 400, title: 'A rule of the segment is not right' },
    detail: 'The list "errors" says which one. The list of what rules can be about says what fits.',
  },
  'no-duplicate-rule': {
    ...{ status: 404, title: 'There is no such duplicate rule' },
    detail: 'No duplicate rule has this ID.',
  },
  'duplicate-field': {
    ...{ status: 400, title: 'A field cannot be compared in this way' },
    detail:
      'The field does not exist, or `match` does not fit its type. Only a text, email address, link or phone number can have something else than `exact`, or a way of a plugin.',
  },
  'duplicate-all-empty': {
    ...{ status: 400, title: 'At least one field has to be filled in' },
    detail:
      'Otherwise two contacts without any details are the same. Send `emptyIsSame` as `false` for one of the fields.',
  },
  'duplicate-fuzzy-update': {
    ...{ status: 400, title: 'This rule can only show duplicates' },
    detail: 'Two different people can look alike. Use `show`, or compare every field with `exact`.',
  },
  'no-email': {
    ...{ status: 404, title: 'There is no such email' },
    detail: 'No email has this ID.',
  },
  'not-published': {
    ...{ status: 409, title: 'The email is not published' },
    detail: 'Publish this email in Vocator before you send it.',
  },
  'contact-no-email': {
    ...{ status: 409, title: 'The contact has no email address' },
    detail: 'Give the contact an email address before you send something.',
  },
  'no-sent-email': {
    ...{ status: 404, title: 'There is no such sent email' },
    detail: 'The app did not send an email with this ID, or the contact was deleted.',
  },
  'no-broadcast': {
    ...{ status: 404, title: 'There is no such broadcast' },
    detail: 'No broadcast has this ID.',
  },
  'broadcast-reports': {
    ...{ status: 409, title: 'Someone has to look at this broadcast first' },
    detail:
      'Vocator paused it, because many emails came back or were marked as spam. Only a user can continue it, in Vocator.',
  },
  'moment-past': {
    ...{ status: 400, title: 'This moment has passed' },
    detail: 'Choose a moment that is still to come, or leave out `startAt` to start now.',
  },
  'moment-far': {
    ...{ status: 400, title: 'This moment is too far away' },
    detail: 'Choose a moment within a year.',
  },
  'reason-needed': {
    ...{ status: 400, title: 'A reason is needed' },
    detail: 'Say in `unsubscribedReason` why this person gets marketing emails again.',
  },
  'no-version': {
    ...{ status: 404, title: 'There is no such version' },
    detail: 'This email has no published version with this ID.',
  },
  'no-pattern': {
    ...{ status: 404, title: 'There is no such pattern' },
    detail: 'No pattern has this ID, or someone deleted it.',
  },
  'no-theme': {
    ...{ status: 404, title: 'There is no such theme' },
    detail: 'No theme has this ID, or someone deleted it.',
  },
  'no-campaign': {
    ...{ status: 404, title: 'There is no such campaign' },
    detail: 'No campaign has this ID.',
  },
  'no-campaign-version': {
    ...{ status: 404, title: 'There is no such version' },
    detail: 'The campaign has no version with this number that was live.',
  },
  'campaign-not-live': {
    ...{ status: 409, title: 'The campaign is not live' },
    detail: 'Nothing happens in this campaign, so there is nothing to pause.',
  },
  'campaign-no-data': {
    ...{ status: 422, title: 'This campaign does not use data' },
    detail:
      'Only a campaign that starts with an event of another system can use "data". Leave it out for this one.',
  },
  'no-form': {
    ...{ status: 404, title: 'There is no such form' },
    detail: 'No published form has this ID.',
  },
  'no-entry': {
    ...{ status: 404, title: 'There is no such entry' },
    detail: 'This form has no entry with this ID, or someone deleted it.',
  },
  'no-import': {
    ...{ status: 404, title: 'There is no such import' },
    detail: 'No import has this ID.',
  },
  'no-user': {
    ...{ status: 404, title: 'There is no such user' },
    detail: 'No user has this ID.',
  },
  'role-not-chosen': {
    ...{ status: 403, title: 'The app may not give or manage this role' },
    detail:
      'Someone can choose the roles in the settings of the app, except the one of administrators. An app that acts for a user can only give a role that the user can give too.',
  },
  'own-account': {
    ...{ status: 403, title: 'This is the account of the user of the app' },
    detail: 'People change their own account in Vocator, because that needs their password.',
  },
  'no-role': {
    ...{ status: 404, title: 'There is no such role' },
    detail: 'No role has this ID.',
  },
  'email-taken': {
    ...{ status: 409, title: 'Another user has this email address' },
    detail: 'Every user has an email address of their own.',
  },
  'still-linked': {
    ...{ status: 409, title: 'Something still belongs to this user' },
    detail: 'Look in Vocator at what has to go first.',
  },
  'cannot-email': {
    ...{ status: 409, title: 'Vocator cannot send email' },
    detail: 'Someone has to choose a mail service in the settings of Vocator first.',
  },
  'too-many-requests': {
    ...{ status: 429, title: 'Too many requests' },
    detail:
      'The app is over its limit for this minute. The header "Retry-After" says how long to wait.',
  },
  'too-many-wrong-keys': {
    ...{ status: 429, title: 'Too many wrong keys' },
    detail:
      'This IP address sent too many keys that do not work. The header "Retry-After" says how long to wait.',
  },
  'server-error': {
    ...{ status: 500, title: 'Something went wrong' },
    detail: 'This is a problem in Vocator. Its log on the server says more.',
  },
} as const satisfies Record<string, { status: number; title: string; detail: string }>;

export type ApiErrorCode = keyof typeof apiErrors;

/** Something in a request that is not right, such as `{ field: 'email', message: 'Required' }`. */
export interface FieldError {
  field: string;
  message: string;
}

interface More {
  /** After how many seconds a new try is possible. */
  wait?: number;
  errors?: FieldError[];
  detail?: string;
  allow?: string;
}

/** Thrown to refuse a request to the API. */
export const refuse = (code: ApiErrorCode, more: More = {}) =>
  Object.assign(new Error(more.detail ?? apiErrors[code].detail), {
    ...{ status: apiErrors[code].status, code, title: apiErrors[code].title },
    ...more,
  });

export const errorPage = 'https://docs.vocator.app/api/errors/';

/** What an error can say when a request refuses something, with `refuse`, `fail` or in another way. */
type Refusal = More & { status: number; title?: string; code?: string; message: string };

const isRefusal = (error: unknown): error is Refusal => {
  const { status } = (error ?? {}) as Partial<Refusal>;
  return status !== undefined && status >= 400 && status < 500;
};

/** Sends an error as in RFC 9457, and gives what to write in the log. */
export function sendProblem(response: Response, error: unknown): { status: number; code: string } {
  // A request of Vocator or a plugin can refuse with `fail`, or with an error of its own.
  const refusal: Refusal = isRefusal(error) ? error : refuse('server-error');
  const { status, title, code, message, wait, errors, allow } = refusal;
  if (refusal !== error) {
    console.error(error);
  }
  const shownCode: string = code ?? 'refused';
  const known = Object.hasOwn(apiErrors, shownCode)
    ? apiErrors[shownCode as ApiErrorCode]
    : undefined;
  if (wait) {
    response.set('Retry-After', String(wait));
  }
  if (allow) {
    response.set('Allow', allow);
  }
  if (status === 401) {
    // Libraries for OAuth renew a token when they read this.
    const reason = shownCode === 'key-missing' ? '' : ', error="invalid_token"';
    response.set('WWW-Authenticate', `Bearer realm="Vocator"${reason}`);
  }
  response
    .status(status)
    .type('application/problem+json')
    .send(
      JSON.stringify({
        type: known ? `${errorPage}#${shownCode}` : 'about:blank',
        ...{
          title: title ?? known?.title ?? 'The request is refused',
          status,
          code: shownCode,
          detail: message,
        },
        ...(errors && { errors }),
      }),
    );
  return { status, code: shownCode };
}
