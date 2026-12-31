import type { useUser } from '@vocator/plugin-kit/screen';

type Me = Pick<ReturnType<typeof useUser>, 'may'>;

/** Everyone who works with something that can have a picture or a PDF. */
export const maySeeLibrary = ({ may }: Me) => ['emails.view', 'forms.view', 'pages.view'].some(may);

export const mayAddFiles = ({ may }: Me) => ['emails.edit', 'forms.edit', 'pages.edit'].some(may);
