/** Waits for something of a plugin, but not forever. */
export async function within<Result>(milliseconds: number, work: Result | Promise<Result>) {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const late = new Promise<never>((_, refuse) => {
    timer = setTimeout(() => refuse(new Error('A plugin took too long.')), milliseconds);
  });
  try {
    return await Promise.race([work, late]);
  } finally {
    clearTimeout(timer);
  }
}
