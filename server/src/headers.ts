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
