import { Resolver } from 'node:dns/promises';

/** Finds the TXT records with this name. There can be none. Throws when nobody answers. */
export type FindTxt = (name: string) => Promise<string[]>;

/** Asks the DNS server of this computer, without a memory of its own. */
export const findTxt: FindTxt = async (name) => {
  const resolver = new Resolver({ timeout: 3000, tries: 2 });
  try {
    // A long record comes in parts, which belong together.
    return (await resolver.resolveTxt(name)).map((parts) => parts.join(''));
  } catch (error) {
    const { code } = error as { code?: string };
    if (['ENOTFOUND', 'ENODATA', 'EBADNAME'].includes(code ?? '')) {
      return [];
    }
    throw error;
  }
};
