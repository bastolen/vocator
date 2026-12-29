import { useState, useSyncExternalStore } from 'react';

import { api, ApiError } from '@vocator/plugin-kit/screen';
import type { Unchecked } from '@vocator/plugin-kit/screen';

import type { Block, Content, Part, Person, Problem } from '../../../server/src/email-content.ts';
import type { OpensWay } from '../../../server/src/email-following.ts';
import type { EmailKind } from '../../../server/src/unsubscribing.ts';
import { sure } from '../sure.ts';

export type { Block, Content, Part, Person, Problem };

export interface Version {
  id: string;
  number: number;
  note: string;
  maker: string;
  createdAt: string;
  subject: Part[];
  preview: Part[];
}

export interface Email {
  id: string;
  name: string;
  kind: EmailKind;
  draft: Content;
  revision: string;
  /** The revision that became the newest version. */
  publishedRevision: string | null;
  changedAt: string;
  changedById: string | null;
  changedBy: string | null;
  problems: Problem[];
  /** The newest first. */
  versions: Version[];
  /** Who the preview is filled in for. */
  people: { sample: Person; nobody: Person };
  /** Who the email can come from. */
  senders: {
    id: string;
    name: string;
    address: string;
    service: { title: string; titles?: Record<string, string> };
  }[];
  /** The id of the default for this kind of email. */
  usualSender: string | null;
  /** Whether it went out to someone, so there are results. */
  wasSent: boolean;
  /** How opens count when the email itself says nothing about it. */
  usualOpens: OpensWay;
}

/** What has a draft that saves by itself: an email, a pattern or a form. */
export interface Doc<C = Content, P = Problem> {
  id: string;
  name: string;
  draft: C;
  revision: string;
  problems: P[];
}

/** Where a kind of draft is on the server. */
export interface Home<C = Content, P = Problem> {
  path: string;
  load: (id: string) => Promise<Doc<C, P>>;
  /** What a save sends, next to the revisions. */
  toSave: (name: string, content: C) => object;
}

const emails: Home = {
  path: '/emails',
  load: (id) => api<Email>(`/emails/${id}`),
  toSave: (name, content) => ({ name, content }),
};

interface State<C, P> {
  name: string;
  content: C;
  /** Changes with every save. */
  revision: string;
  /** What has to change before publishing, as of the last save. */
  problems: P[];
  status:
    | 'saved'
    | 'saving'
    /** No answer from the server. It tries again by itself. */
    | 'offline'
    /** The server does not want it, see `error`. */
    | 'refused'
    /** Someone else saved in between. */
    | 'conflict';
  error?: unknown;
}

export type Draft<C = Content, P = Problem> = ReturnType<typeof createDraft<C, P>>;

/** Drafts that are open, or that still have something to save after someone left the page. */
const drafts = new Map<string, Draft<Unchecked, Unchecked>>();

// Not `crypto.randomUUID`, because that only works on https.
export const newId = () =>
  [...crypto.getRandomValues(new Uint8Array(16))]
    .map((byte) => byte.toString(16).padStart(2, '0'))
    .join('');

/** Keeps a draft and saves it by itself. It lives outside React, so leaving a page loses nothing. */
function createDraft<C, P>(email: Doc<C, P>, home: Home<C, P>) {
  const { id } = email;
  const path = `${home.path}/${id}`;
  const listeners = new Set<() => void>();
  let state = stateOf(email);
  /** The name that was saved last, for while the field is empty. */
  let goodName = email.name;
  /** What the server can have now. More than one when no answer came to a save. */
  let known = [email.revision];
  let changes = 0;
  let savedChanges = 0;
  let timer: ReturnType<typeof setTimeout> | undefined;
  let running: Promise<void> | undefined;

  const isSaved = () => changes === savedChanges;
  function set(change: Partial<State<C, P>>) {
    state = { ...state, ...change };
    listeners.forEach((listener) => listener());
  }

  function saveIn(milliseconds: number) {
    clearTimeout(timer);
    timer = setTimeout(() => void flush(), milliseconds);
  }

  async function send() {
    const now = changes;
    const to = newId();
    const name = state.name.trim() || goodName;
    const json = { ...home.toSave(name, state.content), from: known, to };
    try {
      const { problems } = await api<{ problems: P[] }>(path, {
        method: 'PUT',
        json,
        // So the browser finishes it when the page closes. It only does that for small ones.
        keepalive: JSON.stringify(json).length < 20_000,
      });
      known = [to];
      goodName = name;
      savedChanges = now;
      set({ revision: to, problems, status: isSaved() ? 'saved' : 'saving', error: undefined });
    } catch (error) {
      const refused = error instanceof ApiError && error.status < 500;
      if (!refused) {
        // It can have arrived all the same. The first one is what we are sure of.
        known = [sure(known[0]), ...known.slice(1).slice(-98), to];
        saveIn(5000);
      }
      const conflict = refused && error.code === 'draft-changed';
      set({ status: conflict ? 'conflict' : refused ? 'refused' : 'offline', error });
    }
  }

  /** Saves what is not saved yet, one request at a time. Says whether everything is saved. */
  async function flush() {
    clearTimeout(timer);
    while (!isSaved() || running) {
      if (state.status === 'conflict') {
        return false;
      }
      const mine = (running ??= send().finally(() => (running = undefined)));
      await mine;
      if (state.status !== 'saved' && state.status !== 'saving') {
        return false;
      }
    }
    // Nobody looks at it any more, so the next visit starts with what the server has.
    if (!listeners.size && drafts.get(id) === draft) {
      drafts.delete(id);
    }
    return true;
  }

  /** Starts again from what the server has. */
  function reset(email: Doc<C, P>) {
    clearTimeout(timer);
    known = [email.revision];
    goodName = email.name;
    savedChanges = changes;
    set(stateOf(email));
  }

  const draft = {
    id,
    path,
    load: () => home.load(id),
    get: () => state,
    isSaved,
    flush,
    reset,
    change(change: Partial<Pick<State<C, P>, 'name' | 'content'>>) {
      changes++;
      const stuck = state.status === 'conflict';
      set({ ...change, ...(!stuck && { status: 'saving' }) });
      if (!stuck) {
        saveIn(800);
      }
    },
    /** For a conflict: replaces what someone else saved. */
    async keepMine() {
      const { revision } = await home.load(id);
      known = [revision];
      set({ status: 'saving' });
      await flush();
    },
    subscribe(listener: () => void) {
      listeners.add(listener);
      drafts.set(id, draft);
      return () => {
        listeners.delete(listener);
        void flush();
      };
    },
    /** For an email that was deleted. */
    forget() {
      clearTimeout(timer);
      savedChanges = changes;
    },
  };
  return draft;
}

const stateOf = <C, P>({ name, draft, revision, problems }: Doc<C, P>): State<C, P> => ({
  ...{ name, content: draft, revision, problems },
  status: 'saved',
  error: undefined,
});

/** The draft of this one. It goes on with what is not saved yet from an earlier visit. */
export function useDraft<C = Content, P = Problem>(
  email: Doc<C, P>,
  // Without one, it is an email.
  home = emails as unknown as Home<C, P>,
) {
  const [draft] = useState<Draft<C, P>>(() => drafts.get(email.id) ?? createDraft(email, home));
  return { draft, state: useSyncExternalStore(draft.subscribe, draft.get) };
}

const unsaved = () => [...drafts.values()].filter((draft) => !draft.isSaved());

addEventListener('beforeunload', (event) => {
  const left = unsaved();
  left.forEach((draft) => void draft.flush());
  // The browser asks whether someone is sure.
  if (left.length) {
    event.preventDefault();
  }
});
// A phone can stop a page in the background without a word.
document.addEventListener('visibilitychange', () => {
  if (document.hidden) {
    unsaved().forEach((draft) => void draft.flush());
  }
});
addEventListener('online', () => unsaved().forEach((draft) => void draft.flush()));

/** What the made-up person of a preview is called. */
export const nameOf = (person: Person) =>
  `${person['contact:first_name']} ${person['contact:last_name']}`;

/** The words for one person, on one line. */
export const fillIn = (parts: Part[], person: Person | 'tags') =>
  parts
    .map((part) => {
      if (part.type === 'text') {
        return part.text;
      }
      if (person === 'tags') {
        return `{{${part.field}${part.fallback && `|${part.fallback}`}}}`;
      }
      return person[part.field] || part.fallback;
    })
    .join('')
    .replace(/\s+/g, ' ')
    .trim();
