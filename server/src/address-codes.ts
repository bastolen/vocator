import { sure } from './sure.ts';

/** Puts a code behind the address, before what comes after a `#`. */
export function withCode(address: string, name: string, code: string) {
  const [, page, place = ''] = sure(address.match(/^([^#]*)(#.*)?$/s));
  return `${page}${sure(page).includes('?') ? '&' : '?'}${name}=${code}${place}`;
}
