import {
  createContext,
  createElement,
  useCallback,
  useContext,
  useEffect,
  useState,
  type ComponentType,
  type ReactNode,
} from 'react';

import type { BlockLook } from './email.ts';
import type { Unchecked } from './unchecked.ts';

export type { Unchecked };

export { Link } from 'react-router';
export type { BlockLook };

/**
 * How a block for the email editor looks and what its settings are. Export yours from `screen.tsx`
 * as `emailBlocks`, with the keys under `blocks` in the package.json:
 *
 *   export const emailBlocks = { course: { icon, start, Look, Settings } }
 */
export interface EmailBlockScreen<Settings = unknown> {
  /** An icon of Phosphor, for the list of blocks. */
  icon: ComponentType<Unchecked>;
  /** The settings of a new block. */
  start: Settings;
  /** The block in the email. It only shows how it looks, so without buttons and fields. */
  Look: ComponentType<{ settings: Settings; look: BlockLook }>;
  /** The fields next to the email. `onChange` takes only what is different. */
  Settings?: ComponentType<{ settings: Settings; onChange(change: Partial<Settings>): void }>;
}

/**
 * How a question for forms looks and what its settings are. Export yours from `screen.tsx` as
 * `formQuestions`, with the keys under `questions` in the package.json:
 *
 *   export const formQuestions = { mood: { icon, start, Show, Settings } }
 *
 * Vocator itself takes care of the title, the help text and the contact field of every question.
 */
export interface FormQuestionScreen<Settings = unknown> {
  /** An icon of Phosphor, for the list of questions. */
  icon: ComponentType<Unchecked>;
  /** The settings of a new question. */
  start: Settings;
  /** The part below the title, as people see it in the builder. Nobody can fill it in there. */
  Show: ComponentType<{ settings: Settings }>;
  /** The fields next to the form. `onChange` takes only what is different. */
  Settings?: ComponentType<{ settings: Settings; onChange(change: Partial<Settings>): void }>;
}

/** What a step of a campaign knows about the campaign around it. */
export interface CampaignStepScreenTools {
  /** The language of the person, such as `nl`. */
  language: string;
  /** How they write dates and numbers, such as `nl-BE`. */
  locale: string;
  /** Every email, to show the name of one. */
  emails: { id: string; name: string; published: boolean }[];
  /**
   * What the step can use: what came with the start, such as `entry:course` for an answer in a form,
   * and the fields of the contact, such as `contact:city`.
   */
  fields: { id: string; title: string; type?: string }[];
}

/**
 * How a step of a campaign looks and what its settings are. Export yours from `screen.tsx` as
 * `campaignSteps`, with the keys under `campaignSteps` in the package.json:
 *
 *   export const campaignSteps = { call: { icon, start, title, Settings } }
 *
 * Vocator itself takes care of the name of a step, and of when it happens.
 */
export interface CampaignStepScreen<Settings = unknown> {
  /** An icon of Phosphor. */
  icon: ComponentType<Unchecked>;
  /** The settings of a new step. */
  start: Settings;
  /** A `tile` is smaller, for a step that does nothing for a person itself. Usually it is a `card`. */
  look?: 'card' | 'tile';
  /**
   * For a step that splits: the paths after it, from one to ten. The id of a path stays the same when
   * someone changes the settings, because the steps on it belong to that id.
   */
  paths?(settings: Settings, tools: CampaignStepScreenTools): { id: string; title: string }[];
  /** What it does, in a few words, for a step without a name. */
  title?(settings: Settings, tools: CampaignStepScreenTools): string | undefined;
  /** The fields next to the canvas. `onChange` takes only what is different. */
  Settings?: ComponentType<{
    settings: Settings;
    onChange(change: Partial<Settings>): void;
    tools: CampaignStepScreenTools;
  }>;
}

/** One person, as the parts of a plugin get them. What is not known is empty. */
export interface Contact {
  id: string;
  email: string | null;
  externalId: string | null;
  firstName: string | null;
  lastName: string | null;
  phone: string | null;
  ownerId: string | null;
  /** The name of the owner. */
  owner: string | null;
  tags: string[];
  createdAt: string;
  /** When they last did something themselves. */
  activeAt: string | null;
  /** The values of custom fields, by the name of the field. Without the ones this person may not see. */
  fields: Record<string, string | number | boolean | string[]>;
}

export interface ContactPartProps {
  contact: Contact;
  /** Loads the contact again, after a change. */
  reload(): void;
}

/** A form that people place on a website. */
export interface PlacedForm {
  id: string;
  /** Only for colleagues, so do not show it to visitors. */
  name: string;
  /** The page with only the form, for in a frame. */
  address: string;
  /** The script that shows it. The website says which form with `data-vocator-form`. */
  script: string;
}

/** The email that is open in the editor. */
export interface OpenEmail {
  id: string;
  /** Only for colleagues, so it is not the subject. */
  name: string;
}

/**
 * What a plugin adds to a page of Vocator, by its place. Export yours from `screen.tsx` as `parts`,
 * with the keys under `parts` in the package.json:
 *
 *   export const parts: Parts = { orders: { Part } }
 */
export interface PartPlaces {
  /** On the page of a contact, next to the details. Vocator shows the title above it. */
  'contact.card': { Part: ComponentType<ContactPartProps> };
  /** A tab on the page of a contact. */
  'contact.tab': { Part: ComponentType<ContactPartProps> };
  /** A choice in the menu of a contact. It opens your `Dialog` of the UI kit. */
  'contact.action': {
    /** An icon of Phosphor. */
    icon?: ComponentType<Unchecked>;
    Dialog: ComponentType<ContactPartProps & { onClose(): void }>;
  };
  /**
   * A choice in the menu of a line that you add with `addPlanned` in `server.ts`, for the lines that name
   * it under `choices`. It opens your `Dialog` of the UI kit. Call `reload` when the line is different.
   */
  'planned.action': {
    /** An icon of Phosphor. */
    icon?: ComponentType<Unchecked>;
    /** For a choice that takes something away, such as cancelling an order. */
    danger?: boolean;
    /** Gets the `item` of the line. */
    Dialog: ComponentType<ContactPartProps & { item?: string; onClose(): void }>;
  };
  /** A column in the list of contacts. People choose whether they see it. */
  'contacts.column': {
    /** Gets what the column needs for all contacts on the page at once, by their id. */
    load?(ids: string[]): Promise<Record<string, unknown>>;
    Cell: ComponentType<{ contact: Contact; value: Unchecked }>;
  };
  /**
   * A part of the dashboard. It gets what `addDashboardPart` in `server.ts` counted. Vocator shows the
   * title, how old it is and the button to count again.
   */
  'dashboard.part': { Part: ComponentType<{ data: Unchecked }> };
  /** A way to place a form on a website: a tab after those of Vocator, for a published form. */
  'form.place': { Part: ComponentType<{ form: PlacedForm }> };
  /**
   * A page in the settings, under "From plugins". More of them are tabs of one page. Vocator shows the
   * title above it. Without a permission it is only for administrators.
   */
  'settings.page': { Part: ComponentType };
  /** Below the last section of Your account. `useUser` says who is signed in. Vocator shows the title. */
  'account.section': { Part: ComponentType };
  /** Below the list of users. `useUser` says who is signed in. Vocator shows the title above it. */
  'users.section': { Part: ComponentType };
  /** Below the editor of an email, for who may change it. Vocator shows the title above it. */
  'email.section': { Part: ComponentType<{ email: OpenEmail }> };
}

export type Parts = Record<string, PartPlaces[keyof PartPlaces]>;

/**
 * What a step of the setup shows. Export yours from `screen.tsx` as `setupSteps`, with the keys under
 * `setupSteps` in the package.json. Vocator shows the title above it and the button to skip it below:
 *
 *   export const setupSteps: SetupSteps = { connect: { Step } }
 */
export type SetupSteps = Record<
  string,
  {
    /** Call `onDone` once it is saved, to go on to the next step. */
    Step: ComponentType<{ onDone(): void }>;
  }
>;

export interface FieldInputProps<Value = Unchecked> {
  /** For the `name` of your input, so an error message can bring someone there. */
  name: string;
  label: string;
  hint?: string;
  error?: string;
  required: boolean;
  /** `null` when it is empty. */
  value: Value | null;
  onChange(value: Value | null): void;
}

/**
 * How a type of contact field looks. Export yours from `screen.tsx` as `fieldTypes`, with the keys
 * under `fieldTypes` in the package.json. What you leave out looks like the base of the type:
 *
 *   export const fieldTypes: FieldTypes = { stars: { Value, Input } }
 */
export type FieldTypes = Record<
  string,
  { Value?: ComponentType<{ value: Unchecked }>; Input?: ComponentType<FieldInputProps> }
>;

export class ApiError extends Error {
  /** Such as 403, when someone may not see this. */
  readonly status: number;

  /** Says which problem it is, for a screen that translates it. */
  readonly code?: string;

  /** After how many seconds a new try is possible. */
  readonly wait?: number;

  /** What exactly was not right, when the server says more than one thing about it. */
  readonly issues?: unknown[];

  constructor(message: string, status: number, code?: string, wait?: number, issues?: unknown[]) {
    super(message);
    this.status = status;
    this.code = code;
    this.wait = wait;
    this.issues = issues;
  }
}

/** What someone is about to do, for when they have to give their password first. */
export interface Reason {
  /** Finishes "Enter your password to …", such as "make Lotte an administrator". */
  text: string;
  /** The button, such as "Change the role". */
  action: string;
}

export interface ApiOptions extends RequestInit {
  /** Sends this along. The request is then a POST, unless `method` says something else. */
  json?: unknown;
  reason?: Reason;
}

/** Asks for the password and says whether it was given. Vocator sets this. */
let askPassword = async (_reason?: Reason): Promise<boolean> => false;
export const setAskPassword = (ask: typeof askPassword) => {
  askPassword = ask;
};

/** Calls the Vocator API and returns the JSON answer. Throws an `ApiError` when the request fails. */
export async function api<T>(path: string, options: ApiOptions = {}): Promise<T> {
  const response = await callApi(path, options);
  return response.json().catch(() => ({}));
}

/** As `api`, for an answer that is not JSON, such as a file. */
export async function callApi(path: string, options: ApiOptions = {}): Promise<Response> {
  const { json, reason, ...init } = options;
  const response = await fetch(`/auth/api${path}`, {
    ...(json !== undefined && { method: 'POST', body: JSON.stringify(json) }),
    ...init,
    headers: {
      'Accept-Language': document.documentElement.lang,
      ...(json !== undefined && { 'Content-Type': 'application/json' }),
      ...(init.headers as Record<string, string>),
    },
  });
  if (response.ok) {
    return response;
  }
  const body = await response.json().catch(() => ({}));
  const wait = body.wait ?? (Number(response.headers.get('X-Retry-After')) || undefined);
  // Vocator always says what is wrong. Without that, the server in front of it answered.
  const away = !body.message && [502, 503, 504].includes(response.status);
  const usual = response.status === 429 ? 'too-many' : away ? 'offline' : undefined;
  const code = body.code ?? usual;
  // The session ended, for example because someone logged out in another tab.
  if (code === 'log-in') {
    location.reload();
  }
  // The address of this device may not open Vocator any more, and the page at /auth explains that.
  if (code === 'address-refused') {
    location.replace('/auth');
  }
  if (code === 'confirm-password') {
    if (await askPassword(reason)) {
      return callApi(path, options);
    }
    throw new ApiError('Cancelled', 403, 'cancelled');
  }
  const message = away ? 'Vocator cannot be reached.' : (body.message ?? response.statusText);
  throw new ApiError(message, response.status, code, wait, body.issues);
}

/** Who is using this screen. */
export interface CurrentUser {
  id: string;
  name: string;
  email: string;
  roleId: string;
  /** The name of their role. */
  role: string;
  /** Administrators may do everything. */
  admin: boolean;
  /** Whether their role allows something, such as `hello.greet`. The server checks it too. */
  may(permission: string): boolean;
}

export const UserContext = createContext<CurrentUser | null>(null);

export function useUser() {
  const user = useContext(UserContext);
  if (!user) {
    throw new Error('useUser only works on a screen of Vocator.');
  }
  return user;
}

/** Something that an email can fill in for each person, for the `fields` of a `MergeTextField`. */
export interface MergeField {
  /** Such as `contact:first_name`. */
  id: string;
  label: string;
  /** The name of the source, such as "Contact". */
  group: string;
  /** For an answer: the name of the form. The same field can be in more forms. */
  place?: string;
}

export const MergeFieldsContext = createContext<MergeField[]>([]);

/** The fields that people can choose in an email. Only in the settings of an email block. */
export const useMergeFields = () => useContext(MergeFieldsContext);

export interface CategoryFieldProps {
  /** Such as `webshop:products`: your id, and the key that you gave `addCategoryKind`. */
  kind: string;
  /** The item. */
  id: string;
  /** When there is already a title above it that says the same. */
  hideLabel?: boolean;
}

/** What a list needs to filter by category. */
export interface CategoryFilter {
  /** Goes next to the search field. It is empty while there are no categories. */
  field: ReactNode;
  /** Whether there is anything to show for each item. */
  shown: boolean;
  /** Wait for this before you show the list, or it first has too much in it. */
  loading: boolean;
  /** Whether the item is in one of the chosen categories. Without a choice, that is every item. */
  matches(id: string): boolean;
  /** The categories of an item, to show in the list. */
  tags(id: string): ReactNode;
  /** Loads the categories again, after an item was added or deleted. */
  reload(): void;
}

/** Vocator fills this in, so plugins get the same field and filter as its own screens. */
export const CategoryToolsContext = createContext<{
  Field: ComponentType<CategoryFieldProps>;
  useFilter(kind: string): CategoryFilter;
} | null>(null);

function useCategoryTools() {
  const tools = useContext(CategoryToolsContext);
  if (!tools) {
    throw new Error('Categories only work on a screen of Vocator.');
  }
  return tools;
}

/**
 * Shows the categories of an item, and lets people change them. A change is saved right away, so keep
 * it out of a form with a Save button. Who may not see categories sees nothing.
 */
export function CategoryField(props: CategoryFieldProps) {
  return createElement(useCategoryTools().Field, props);
}

/** Filters a list by category. What people choose is in the address, as `category`. */
export function useCategoryFilter(kind: string) {
  const { useFilter } = useCategoryTools();
  return useFilter(kind);
}

/**
 * Loads something when the screen opens. Hand the result to `Content` from the UI kit, which shows
 * that it is loading, empty, failed or not allowed. Without a path it waits for one:
 *
 *   <Content {...useApi<Course[]>('/plugins/courses/courses')}>
 *     {(courses) => <Table rows={courses} … />}
 *   </Content>
 */
export function useApi<T>(path: string | undefined) {
  const [answer, setAnswer] = useState<{ path?: string; data?: T; error?: unknown }>();
  const [round, setRound] = useState(0);

  useEffect(() => {
    if (path === undefined) {
      return;
    }
    let current = true;
    const show = (result: { data?: T; error?: unknown }) => {
      if (current) {
        setAnswer({ path, ...result });
      }
    };
    api<T>(path).then(
      (data) => show({ data }),
      (error) => show({ error }),
    );
    return () => {
      current = false;
    };
  }, [path, round]);

  const onRetry = useCallback(() => {
    setAnswer(undefined);
    setRound((round) => round + 1);
  }, []);

  /** Loads it again after a change, and keeps showing what is there until then. */
  const reload = useCallback(() => setRound((round) => round + 1), []);

  // An answer to the path before this one does not count.
  const { data, error } = answer && answer.path === path ? answer : {};
  return { state: stateOf(data, error), offline: isOffline(error), data, error, onRetry, reload };
}

/** Whether Vocator did not answer at all, for example because the connection is gone. */
export const isOffline = (error: unknown) =>
  error instanceof ApiError ? error.code === 'offline' : error instanceof TypeError;

function stateOf(
  data: unknown,
  error: unknown,
): 'loading' | 'failed' | 'no-access' | 'empty' | 'ready' {
  if (error) {
    return error instanceof ApiError && error.status === 403 ? 'no-access' : 'failed';
  }
  if (data === undefined) {
    return 'loading';
  }
  return Array.isArray(data) && data.length === 0 ? 'empty' : 'ready';
}
