import { useEffect, useRef, useState } from 'react';

import { ApiError } from '@vocator/plugin-kit/screen';

import type { PictureType } from '../../../server/src/picture-file.ts';
import { pictureLimits } from '../../../server/src/picture-limits.ts';
import { useExplain } from '../use-task.ts';

export interface Picture {
  id: string;
  name: string;
  /** What a new place in an email starts with. */
  alt: string;
  type: PictureType;
  width: number;
  height: number;
  /** In bytes. */
  size: number;
  createdAt: string;
  /** Where it can be loaded, such as `/media/….jpg`. */
  path: string;
}

/** The browser offers only these. The server looks at what is really in the file. */
export const accept = 'image/jpeg,image/png,image/gif,image/webp';

/** Uploads one picture, and stops when the screen goes away. */
export function useUpload(onDone: (picture: Picture) => void) {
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
  return new Promise<Picture>((resolve, reject) => {
    if (file.size > pictureLimits.bytes) {
      return reject(new ApiError('This file is too large.', 413, 'picture-too-large'));
    }
    const request = new XMLHttpRequest();
    request.open('POST', '/auth/api/pictures');
    request.responseType = 'json';
    request.setRequestHeader('Content-Type', 'application/octet-stream');
    // A header can only have simple letters.
    request.setRequestHeader('Picture-Name', encodeURIComponent(file.name.toWellFormed()));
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
