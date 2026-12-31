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

/** A promise that fails after a while, to race with. Stop it when the work is done. */
export function rejectAfter(milliseconds: number) {
  const { promise, reject } = Promise.withResolvers<never>();
  promise.catch(() => {});
  const timer = setTimeout(
    () => reject(new Error(`It took longer than ${milliseconds / 1000} seconds.`)),
    milliseconds,
  );
  return { promise, stop: () => clearTimeout(timer) };
}
