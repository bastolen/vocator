/**
 * An error that the person behind the request can do something about. The screens translate it by its
 * `code`, see `errors` in web/src/words.ts. `wait` is after how many seconds a new try is possible. The message is for everything else that uses the API.
 */
export function fail(status: number, message: string, code?: string, wait?: number) {
  return Object.assign(new Error(message), { status, code, wait });
}

/** Whether PostgreSQL refused a value because it is already taken. */
export const isTaken = (error: unknown) => (error as { code?: string }).code === '23505';
/** Whether PostgreSQL refused because the row is used elsewhere, or points to nothing. */
export const isLinked = (error: unknown) =>
  ['23503', '23001'].includes((error as { code: string }).code);

export const emailTaken = () =>
  fail(409, 'There is already a user with this email address.', 'email-taken');
