import { createHash } from 'node:crypto';
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';

import type { RequestHandler } from 'express';

import { sure } from './sure.ts';

/** Tells browsers what Vocator never does, so they can refuse it when an attacker tries. */
export function securityHeaders(publicUrl: string, webDir: string): RequestHandler {
  const policy = [
    "default-src 'self'",
    `script-src 'self' ${inlineScripts(join(webDir, 'index.html'))}`,
    "img-src 'self' data:",
    // Vite puts small fonts inside the stylesheet.
    "font-src 'self' data:",
    "object-src 'none'",
    "base-uri 'none'",
    "form-action 'self'",
    "frame-ancestors 'none'",
  ].join('; ');

  return (request, response, next) => {
    response.set({
      'Content-Security-Policy': policy,
      'Cross-Origin-Opener-Policy': 'same-origin',
      'Referrer-Policy': 'same-origin',
      'X-Content-Type-Options': 'nosniff',
    });
    if (publicUrl.startsWith('https:')) {
      response.set('Strict-Transport-Security', 'max-age=31536000');
    }
    // Answers of the API are personal, so nothing may keep a copy.
    if (/^\/(auth\/)?api\//.test(request.path)) {
      response.set('Cache-Control', 'no-store');
    }
    next();
  };
}

/**
 * For the preview of an email, in place of the policy above. An email has its styles inside it, and
 * nothing else in it may do anything. Only Vocator itself can put it in a frame.
 */
export const previewHeaders = {
  'Content-Security-Policy': [
    "default-src 'none'",
    // The pictures of Vocator itself. One of another website could see who looks.
    "img-src 'self'",
    "style-src 'unsafe-inline'",
    "base-uri 'none'",
    "form-action 'none'",
    "frame-ancestors 'self'",
    'sandbox',
  ].join('; '),
  'Referrer-Policy': 'no-referrer',
  'Cross-Origin-Resource-Policy': 'same-origin',
};

/** What a landing page loads for the blocks that are on it, and for website tracking. */
export interface PageNeeds {
  /** The addresses of the folders with their scripts. */
  scripts: string[];
  /** The websites that they get data from, and that they show in a frame. */
  data: string[];
  frames: string[];
}
const needs = ({ scripts, data, frames }: PageNeeds) => [
  ...(scripts.length ? [`script-src ${scripts.join(' ')}`] : []),
  ...(data.length ? [`connect-src ${data.join(' ')}`] : []),
  ...(frames.length ? [`frame-src ${frames.join(' ')}`] : []),
];

/**
 * For a landing page. It can have the same address as the screens of Vocator, so a script in it could do
 * everything that someone who is logged in may do. That is why it only gets the scripts of
 * Vocator for forms and tracking, and those of plugins that are installed, for the blocks that are on it, and never one
 * that is written in the page.
 * Only its own styles work, by their hash.
 */
export const pageHeaders = (styles: string, plugins: PageNeeds) => ({
  'Content-Security-Policy': [
    "default-src 'none'",
    "img-src 'self'",
    `style-src '${styles}'`,
    ...needs(plugins),
    "base-uri 'none'",
    "form-action 'none'",
    "frame-ancestors 'none'",
  ].join('; '),
  'Referrer-Policy': 'strict-origin-when-cross-origin',
  // Browsers ask every time whether it changed, so an old version is never there for long.
  'Cache-Control': 'no-cache',
});

/**
 * For a landing page with a tag manager, on top of `pageHeaders`. That loads whatever people choose
 * there, so everything over https is fine. Only for the address where nobody can sign in.
 */
export const taggedHeaders = (publicUrl: string) => ({
  'Content-Security-Policy': [
    "default-src 'self' https: data: blob:",
    "script-src 'self' https: blob: 'unsafe-inline' 'unsafe-eval'",
    "style-src 'self' https: 'unsafe-inline'",
    `connect-src 'self' https: wss: ${new URL(publicUrl).origin}`,
    "object-src 'none'",
    "base-uri 'none'",
    "form-action 'self' https:",
    "frame-ancestors 'none'",
  ].join('; '),
});

/**
 * For a landing page with a code in its address, on top of `pageHeaders`. It can have the details of
 * one person in it, and the address is secret, so nothing may keep it or pass it on.
 */
export const personalHeaders = {
  // Not to another landing page either, because a tag manager there could read it.
  'Referrer-Policy': 'strict-origin',
  'Cache-Control': 'private, no-store',
  'X-Robots-Tag': 'noindex, nofollow, noarchive',
};

/**
 * For an email in the browser of who got it. Its links work and open next to it, and its pictures can
 * come from another website, as in an email program. The address is secret, so it goes nowhere.
 */
export const viewHeaders = {
  'Content-Security-Policy': [
    "default-src 'none'",
    "img-src 'self' https: data:",
    "style-src 'unsafe-inline'",
    "base-uri 'none'",
    "form-action 'none'",
    "frame-ancestors 'none'",
    'sandbox allow-popups allow-popups-to-escape-sandbox allow-top-navigation-by-user-activation',
  ].join('; '),
  'Referrer-Policy': 'no-referrer',
  'Cache-Control': 'private, no-store',
  'X-Robots-Tag': 'noindex, nofollow, noarchive',
};

/** The same for a page of Vocator itself that someone gets to from an email, with a form in it. */
export const formPageHeaders = {
  ...viewHeaders,
  'Content-Security-Policy': [
    "default-src 'none'",
    "style-src 'unsafe-inline'",
    "base-uri 'none'",
    "form-action 'self'",
    "frame-ancestors 'none'",
  ].join('; '),
};

/** For a link in an email, on its way to the website. The address in it is secret. */
export const redirectHeaders = {
  'Referrer-Policy': 'no-referrer',
  'Cache-Control': 'private, no-store',
  'X-Robots-Tag': 'noindex, nofollow, noarchive',
};

/** For the picture that counts opens. Email programs on the web show it on their own website. */
export const pixelHeaders = { ...redirectHeaders, 'Cross-Origin-Resource-Policy': 'cross-origin' };

/**
 * The same as `previewHeaders`, but the scripts of plugins work. The page is in a sandbox, so they
 * cannot get to Vocator or to the login of who looks.
 */
export const pagePreviewHeaders = (plugins: PageNeeds) => ({
  ...previewHeaders,
  'Content-Security-Policy': [
    previewHeaders['Content-Security-Policy'],
    // A form of Vocator is sent by its script. The page itself cannot send one, see `form-action`.
    ...(plugins.scripts.length ? ['allow-scripts allow-forms'] : []),
  ]
    .join(' ')
    .concat(
      needs(plugins)
        .map((rule) => `; ${rule}`)
        .join(''),
    ),
});

/**
 * For a file that everyone may load from everywhere. Someone uploaded it, so a browser that opens it on
 * its own may do nothing else with it.
 */
export const mediaHeaders = {
  'Content-Security-Policy': "default-src 'none'; frame-ancestors 'none'; sandbox",
  'Cross-Origin-Resource-Policy': 'cross-origin',
  'X-Content-Type-Options': 'nosniff',
};

/**
 * The same for a PDF. Chrome does not show one in a sandbox. Its reader is apart from the website, and
 * nothing in the file may load or run anything there.
 */
export const pdfHeaders = {
  ...mediaHeaders,
  'Content-Security-Policy':
    "default-src 'none'; script-src 'none'; base-uri 'none'; form-action 'none'; frame-ancestors 'none'",
};

/** The page has one script inside it, the list of shared modules. Allow exactly that one. */
function inlineScripts(page: string) {
  if (!existsSync(page)) {
    return '';
  }
  const scripts = readFileSync(page, 'utf8').matchAll(
    /<script(?![^>]*\ssrc=)[^>]*>([^]*?)<\/script>/g,
  );
  return [...scripts]
    .map(([, code]) => `'sha256-${createHash('sha256').update(sure(code)).digest('base64')}'`)
    .join(' ');
}
