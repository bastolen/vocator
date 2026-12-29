import { isGoodLink } from './email-content.ts';
import type { Final, FinalBorder } from './email-style.ts';

export const px = (size: number) => `${Math.round(size * 100) / 100}px`;

export const writeBorder = ({ width, style, color }: FinalBorder) =>
  width ? `${px(width)} ${style} ${color}` : 'none';

export const writeSides = (sides: NonNullable<Final['padding']>, rightToLeft: boolean) => {
  const { top, end, bottom, start } = sides;
  const all = [top, rightToLeft ? start : end, bottom, rightToLeft ? end : start];
  return (top === bottom && start === end ? [top, end] : all).map(px).join(' ');
};

/** Attributes of MJML, or properties of CSS. What is not chosen is left out. */
export const only = (attributes: Record<string, string | false | undefined>) =>
  Object.fromEntries(
    Object.entries(attributes).filter((entry): entry is [string, string] => Boolean(entry[1])),
  );

export const writeCss = (properties: Record<string, string>) =>
  Object.entries(properties)
    .map(([name, value]) => `${name}:${value};`)
    .join('');

export const goodLink = ({ link }: { link: string }) =>
  isGoodLink(link.trim()) ? link.trim() : undefined;

export const breaks = (html: string) => html.replaceAll('\n', '<br>');
