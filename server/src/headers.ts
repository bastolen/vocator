import { createHash } from 'node:crypto'
import { existsSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import type { RequestHandler } from 'express'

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
  ].join('; ')

  return (request, response, next) => {
    response.set({
      'Content-Security-Policy': policy,
      'Cross-Origin-Opener-Policy': 'same-origin',
      'Referrer-Policy': 'same-origin',
      'X-Content-Type-Options': 'nosniff',
    })
    if (publicUrl.startsWith('https:'))
      response.set('Strict-Transport-Security', 'max-age=31536000')
    // Answers of the API are personal, so nothing may keep a copy.
    if (/^\/(auth\/)?api\//.test(request.path)) response.set('Cache-Control', 'no-store')
    next()
  }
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
}

/**
 * For a landing page. It has the same address as the screens of Vocator, so a script in it could do
 * everything that someone who is logged in may do. That is why it cannot have any, and only its own
 * styles work, by their hash.
 */
export const pageHeaders = (styles: string) => ({
  'Content-Security-Policy': [
    "default-src 'none'",
    "img-src 'self'",
    `style-src '${styles}'`,
    "base-uri 'none'",
    "form-action 'none'",
    "frame-ancestors 'none'",
  ].join('; '),
  'Referrer-Policy': 'strict-origin-when-cross-origin',
  // Browsers ask every time whether it changed, so an old version is never there for long.
  'Cache-Control': 'no-cache',
})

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
}

/**
 * For a picture, which everyone may load from everywhere. Someone uploaded it, so a browser that
 * opens it on its own may do nothing else with it.
 */
export const mediaHeaders = {
  'Content-Security-Policy': "default-src 'none'; frame-ancestors 'none'; sandbox",
  'Cross-Origin-Resource-Policy': 'cross-origin',
  'X-Content-Type-Options': 'nosniff',
}

/** The page has one script inside it, the list of shared modules. Allow exactly that one. */
function inlineScripts(page: string) {
  if (!existsSync(page)) return ''
  const scripts = readFileSync(page, 'utf8').matchAll(
    /<script(?![^>]*\ssrc=)[^>]*>([^]*?)<\/script>/g,
  )
  return [...scripts]
    .map(([, code]) => `'sha256-${createHash('sha256').update(code!).digest('base64')}'`)
    .join(' ')
}
