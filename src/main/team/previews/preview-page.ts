// Orca Team: what a preview's address shows when it can't show the app.
import { randomUUID } from 'node:crypto'
import type { ServerResponse } from 'node:http'

const PAGES = {
  ended: {
    status: 404,
    title: 'This preview has ended',
    text: 'Ask whoever sent you the link to open it again.'
  },
  // 503, because Cloudflare puts a page of its own in the place of a 502 or 504.
  'not-running': {
    status: 503,
    title: "The app isn't running",
    text: 'This page tries again by itself. It opens as soon as the app has started.'
  },
  'no-access': {
    status: 403,
    title: "You don't have this project",
    text: 'Only people with the project can open this preview. Ask a team admin for access.'
  },
  'sign-in': {
    status: 401,
    title: 'Sign in to Orca first',
    text: 'Only people with the project can open this preview. Reload the page to sign in.'
  },
  elsewhere: {
    status: 403,
    title: "This preview can't be used from another site",
    text: 'Open it in a tab of its own.'
  },
  busy: {
    status: 503,
    title: 'Too many people are opening this preview',
    text: 'This page tries again by itself in a moment.'
  }
} as const

export type PreviewPage = keyof typeof PAGES

const RETRIED = new Set<PreviewPage>(['not-running', 'busy'])

const STYLE = `
:root { color-scheme: light dark; font: 15px/1.45 -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif; }
body { margin: 0; min-height: 100vh; display: grid; place-items: center; background: Canvas; color: CanvasText; }
main { width: min(360px, calc(100vw - 32px)); }
h1 { font-size: 20px; font-weight: 600; margin: 0 0 4px; }
p { margin: 0; opacity: .7; }
`

export function sendPreviewPage(response: ServerResponse, page: PreviewPage): void {
  if (response.headersSent || response.destroyed) {
    response.destroy()
    return
  }
  const { status, title, text } = PAGES[page]
  const nonce = randomUUID()
  const html = `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${title}</title>
<style nonce="${nonce}">${STYLE}</style>
</head>
<body><main><h1>${title}</h1><p>${text}</p></main></body>
</html>`
  response.writeHead(status, {
    'content-type': 'text/html; charset=utf-8',
    'content-length': Buffer.byteLength(html),
    'cache-control': 'no-store',
    'x-content-type-options': 'nosniff',
    'x-robots-tag': 'noindex',
    'content-security-policy': `default-src 'none'; style-src 'nonce-${nonce}'; frame-ancestors 'none'; base-uri 'none'`,
    ...(RETRIED.has(page) && { refresh: '3' })
  })
  response.end(html)
}
