import type { Response } from 'express'

/**
 * Every code that the API itself answers with. The documentation has a list of them, made from this.
 * A request can have codes of its own too.
 */
export const apiErrors = {
  'key-missing': {
    ...{ status: 401, title: 'The key is missing' },
    detail: 'Send the key of the app in the header "Authorization: Bearer voc_…".',
  },
  'key-unknown': {
    ...{ status: 401, title: 'The key does not work' },
    detail: 'There is no app with this key. It can be replaced by a new one, or the app is deleted.',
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
    detail: 'The address exists, but not with this method. The header "Allow" has the ones that do.',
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
    detail: 'It is not clear who is meant until someone merges them in Vocator. Or send the ID in Vocator.',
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
  'too-many-requests': {
    ...{ status: 429, title: 'Too many requests' },
    detail: 'The app is over its limit for this minute. The header "Retry-After" says how long to wait.',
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
} as const satisfies Record<string, { status: number; title: string; detail: string }>

export type ApiErrorCode = keyof typeof apiErrors

/** Something in a request that is not right, such as `{ field: 'email', message: 'Required' }`. */
export interface FieldError {
  field: string
  message: string
}

interface More {
  /** After how many seconds a new try is possible. */
  wait?: number
  errors?: FieldError[]
  detail?: string
  allow?: string
}

/** Thrown to refuse a request to the API. */
export const refuse = (code: ApiErrorCode, more: More = {}) =>
  Object.assign(new Error(more.detail ?? apiErrors[code].detail), {
    ...{ status: apiErrors[code].status, code, title: apiErrors[code].title },
    ...more,
  })

export const errorPage = 'https://docs.vocator.app/api/errors/'

/** Sends an error as in RFC 9457, and gives what to write in the log. */
export function sendProblem(response: Response, error: any): { status: number; code: string } {
  // A request of Vocator or a plugin can refuse with `fail`, or with an error of its own.
  const isRefusal = error?.status >= 400 && error.status < 500
  const { status, title, code, message, wait, errors, allow } = isRefusal
    ? error
    : refuse('server-error')
  if (!isRefusal) console.error(error)
  const shownCode: string = code ?? 'refused'
  const known = Object.hasOwn(apiErrors, shownCode) ? apiErrors[shownCode as ApiErrorCode] : undefined
  if (wait) response.set('Retry-After', String(wait))
  if (allow) response.set('Allow', allow)
  if (status === 401) response.set('WWW-Authenticate', 'Bearer realm="Vocator"')
  response
    .status(status)
    .type('application/problem+json')
    .send(
      JSON.stringify({
        type: known ? `${errorPage}#${shownCode}` : 'about:blank',
        ...{ title: title ?? known?.title ?? 'The request is refused', status, code: shownCode, detail: message },
        ...(errors && { errors }),
      }),
    )
  return { status, code: shownCode }
}
