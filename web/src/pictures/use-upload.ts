import { useEffect, useRef, useState } from 'react';

import { ApiError } from '@vocator/plugin-kit/screen';

import type { MediaType } from '../../../server/src/media-address.ts';
import { pdfBytes, pictureLimits } from '../../../server/src/picture-limits.ts';
import { useExplain } from '../use-task.ts';

/** A picture or a PDF of the library. */
export interface LibraryFile {
  id: string;
  name: string;
  /** What a new place with the picture starts with. */
  alt: string;
  type: MediaType;
  /** In pixels, for a picture. */
  width: number | null;
  height: number | null;
  /** In bytes. */
  size: number;
  createdAt: string;
  /** Where it can be loaded, such as `/media/summer-sale.jpg`. */
  path: string;
  /** Whether that is a long random address. */
  hidden: boolean;
}

export interface FileList {
  files: LibraryFile[];
  total: number;
  /** What comes before the path in an email. */
  publicUrl: string;
}

/** The browser offers only these. The server looks at what is really in the file. */
export const accept = 'image/jpeg,image/png,image/gif,image/webp';
export const acceptAll = `${accept},application/pdf`;

/** Uploads one file, and stops when the screen goes away. */
export function useUpload(onDone: (file: LibraryFile) => void) {
  const [progress, setProgress] = useState<number>();
  const [error, setError] = useState<unknown>();
  const explain = useExplain();
  const request = useRef<XMLHttpRequest>(undefined);
  useEffect(() => () => request.current?.abort(), []);

  async function upload(file: File) {
    if (progress !== undefined) {
      return;
    }
    setError(undefined);
    setProgress(0);
    try {
      onDone(await send(file, setProgress, (sent) => (request.current = sent)));
    } catch (error) {
      setError(error);
    } finally {
      setProgress(undefined);
    }
  }

  return { progress, upload, problem: error ? explain(error) : undefined };
}

/** The code of what is wrong with a file, as far as that shows before it is sent. */
export const problemOf = ({ type, size }: File) =>
  !accept.split(',').includes(type)
    ? 'no-picture-file'
    : size > pictureLimits.bytes
      ? 'picture-too-large'
      : undefined;

/** Not with `api`, because `fetch` does not say how far it is. */
export function send(
  file: File,
  onProgress: (part: number) => void,
  onStart: (request: XMLHttpRequest) => void,
) {
  return new Promise<LibraryFile>((resolve, reject) => {
    const isPdf = file.type === 'application/pdf';
    if (file.size > (isPdf ? pdfBytes : pictureLimits.bytes)) {
      const code = isPdf ? 'pdf-too-large' : 'picture-too-large';
      return reject(new ApiError('This file is too large.', 413, code));
    }
    const request = new XMLHttpRequest();
    request.open('POST', '/auth/api/files');
    request.responseType = 'json';
    request.setRequestHeader('Content-Type', 'application/octet-stream');
    // A header can only have simple letters.
    request.setRequestHeader('File-Name', encodeURIComponent(file.name.toWellFormed()));
    request.upload.onprogress = ({ loaded, total }) => onProgress(total ? loaded / total : 1);
    request.onerror = () => reject(new Error('No connection'));
    request.onload = () => {
      const { status, statusText, response } = request;
      if (status === 201) {
        return resolve(response);
      }
      // The same as `api` does when the login or the address does not count any more.
      if (response?.code === 'log-in') {
        location.reload();
      }
      if (response?.code === 'address-refused') {
        location.replace('/auth');
      }
      reject(new ApiError(response?.message ?? statusText, status, response?.code));
    };
    request.send(file);
    onStart(request);
  });
}
