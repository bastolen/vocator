/**
 * For a value that is always there, while TypeScript cannot know it. When it is missing after all, this
 * says so right here instead of somewhere further on.
 */
export function sure<T>(value: T): NonNullable<T> {
  if (value === undefined || value === null) {
    throw new Error('A value that is always there is missing.');
  }
  return value;
}
