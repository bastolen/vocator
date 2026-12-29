import { sure } from './sure.ts';

/**
 * Fields had no source before: `firstName` is now `contact:first_name`. A published version and its
 * HTML never change, so they can have the old names forever. Vocator changes them while reading.
 */
const names: Record<string, string> = {
  firstName: 'contact:first_name',
  lastName: 'contact:last_name',
  email: 'contact:email',
};

/** What a field is called now. */
export const nowCalled = (field: string) =>
  Object.hasOwn(names, field) ? sure(names[field]) : field;

/** The same content, with what its fields are called now. */
export const withSources = <Any>(content: Any) => rename(content) as Any;

/** Changes the fields, and the tags in links and code. What someone wrote as text stays. */
function rename(value: unknown, key = ''): unknown {
  if (typeof value === 'string') {
    const isLink = key === 'link' || (key !== 'text' && /^\s*https?:/i.test(value));
    const hasTags = key === 'mjml' || isLink;
    if (!hasTags) {
      return value;
    }
    return value.replace(
      /\{\{\s*(firstName|lastName|email)\s*(\|[^{}]{0,200})?\}\}/g,
      (_, name: string, rest = '') => `{{${names[name]}${rest}}}`,
    );
  }
  if (Array.isArray(value)) {
    return value.map((one) => (typeof one === 'string' ? one : rename(one)));
  }
  if (typeof value !== 'object' || value === null) {
    return value;
  }
  const { field, fallback } = value as Record<string, unknown>;
  const isField =
    typeof fallback === 'string' && typeof field === 'string' && Object.hasOwn(names, field);
  return Object.fromEntries(
    Object.entries(value).map(([key, inside]) => [
      key,
      isField && key === 'field' ? names[field] : rename(inside, key),
    ]),
  );
}
