const reported = new Map<unknown, Promise<string | undefined>>();

/**
 * Writes a crash in the log of Vocator, once, and gives the code to find it by. Without a code when
 * Vocator does not answer or nobody is signed in. It uses nothing else of Vocator, because that may
 * be what crashed.
 */
export function reportCrash(error: unknown) {
  const known = reported.get(error) ?? send(error);
  reported.set(error, known);
  return known;
}

async function send(error: unknown) {
  try {
    const response = await fetch('/auth/api/crashes', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      // What is after the ? can have a name or an email address in it, so it stays here.
      body: JSON.stringify({ screen: location.pathname, error: describe(error) }),
    });
    const { code } = await response.json();
    return response.ok && typeof code === 'string' ? code : undefined;
  } catch {
    return undefined;
  }
}

/** The error with the first places in the code that it came from. */
function describe(error: unknown) {
  if (!(error instanceof Error)) {
    return String(error).slice(0, longest);
  }
  const title = `${error.name}: ${error.message}`;
  // Chrome repeats the message at the start of the stack, and other browsers do not.
  const places = (error.stack ?? '')
    .split('\n')
    .map((line) => line.trim())
    .filter((line) => /:\d+:\d+\)?$/.test(line))
    .slice(0, 5);
  return [title.slice(0, longest / 2), ...places].join(' | ').slice(0, longest);
}

const longest = 1000;
