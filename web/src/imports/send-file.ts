import { api, ApiError } from '@vocator/plugin-kit/screen';

/** Sends a file in pieces, because it can be very large. Goes on after a short break in the connection. */
export async function sendFile(
  file: File,
  { signal, onProgress }: { signal: AbortSignal; onProgress: (part: number) => void },
) {
  const json = { name: file.name, size: file.size };
  const { id, piece } = await api<{ id: string; piece: number }>('/imports', { json, signal });
  const path = `/imports/${id}`;
  let [at, failures] = [0, 0];
  try {
    while (at < file.size) {
      try {
        const { received } = await api<{ received: number }>(`${path}/file?at=${at}`, {
          ...{ method: 'PUT', body: file.slice(at, at + piece), signal },
          headers: { 'Content-Type': 'application/octet-stream' },
        });
        at = received;
        failures = 0;
        onProgress(at / file.size);
      } catch (error) {
        const isRefused = error instanceof ApiError && error.status < 500;
        if (signal.aborted || isRefused || ++failures > 5) {
          throw error;
        }
        await new Promise((go) => setTimeout(go, 1000 * failures));
        // The last piece can be there, when only the answer to it was lost.
        const now = await api<{ received: number }>(path, { signal }).catch(() => undefined);
        at = now?.received ?? at;
      }
    }
  } catch (error) {
    // Half a file is of no use.
    void api(path, { method: 'DELETE' }).catch(() => {});
    throw error;
  }
  return { id };
}
