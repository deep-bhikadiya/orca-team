// Orca Team: the browser's sign-in and invite pages, served by the team server itself. Each page
// posts to the team API and then opens Orca Web with the one-time pairing link it gets back.
import { randomUUID } from 'node:crypto'
import type { ServerResponse } from 'node:http'

const STYLE = `
:root { color-scheme: light dark; font: 15px/1.45 -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif; }
body { margin: 0; min-height: 100vh; display: grid; place-items: center; background: Canvas; color: CanvasText; }
main { width: min(360px, calc(100vw - 32px)); }
h1 { font-size: 20px; font-weight: 600; margin: 0 0 4px; }
p.lead { margin: 0 0 20px; opacity: .7; }
label { display: block; font-size: 13px; font-weight: 500; margin: 14px 0 6px; }
input { box-sizing: border-box; width: 100%; padding: 9px 10px; border-radius: 8px; border: 1px solid color-mix(in srgb, CanvasText 20%, transparent); background: transparent; color: inherit; font: inherit; }
button { margin-top: 20px; width: 100%; padding: 10px; border: 0; border-radius: 8px; background: CanvasText; color: Canvas; font: inherit; font-weight: 600; cursor: pointer; }
button:disabled { opacity: .5; cursor: default; }
#error { color: #d33; font-size: 13px; min-height: 18px; margin-top: 12px; }
`

const SIGN_IN_BODY = `
<main>
  <h1>Sign in to Orca</h1>
  <p class="lead">Use the email and password for your team account.</p>
  <form id="form">
    <label for="email">Email</label>
    <input id="email" name="email" type="email" autocomplete="username" required>
    <label for="password">Password</label>
    <input id="password" name="password" type="password" autocomplete="current-password" required>
    <button id="submit" type="submit">Sign in</button>
    <div id="error" role="alert"></div>
  </form>
</main>`

const JOIN_BODY = `
<main>
  <h1>Join the team</h1>
  <p class="lead">Set up your account to start using Orca.</p>
  <form id="form">
    <label for="displayName">Your name</label>
    <input id="displayName" name="displayName" autocomplete="name" required maxlength="120">
    <label for="email">Email</label>
    <input id="email" name="email" type="email" autocomplete="username" required>
    <label for="password">Password (at least 10 characters)</label>
    <input id="password" name="password" type="password" autocomplete="new-password" minlength="10" required>
    <button id="submit" type="submit">Create account</button>
    <div id="error" role="alert"></div>
  </form>
</main>`

// One script for both pages: the invite token is read from the fragment, which browsers never send.
const SCRIPT = `
const form = document.getElementById('form');
const error = document.getElementById('error');
const submit = document.getElementById('submit');
const invite = new URLSearchParams(location.hash.slice(1)).get('invite');
if (document.body.dataset.page === 'join' && !invite) {
  error.textContent = 'This invite link is incomplete. Ask your admin for a new one.';
  submit.disabled = true;
}
form.addEventListener('submit', async (event) => {
  event.preventDefault();
  error.textContent = '';
  submit.disabled = true;
  const body = Object.fromEntries(new FormData(form));
  body.clientKind = 'web';
  if (invite) body.token = invite;
  try {
    const path = invite ? 'invites/redeem' : 'sign-in';
    const response = await fetch('/team/api/' + path, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify(body),
      credentials: 'same-origin'
    });
    const result = await response.json();
    if (!response.ok) throw new Error(result.message || 'Sign-in failed.');
    if (!result.webClientUrl) throw new Error('This server has no browser client. Use the Orca desktop app.');
    history.replaceState(null, '', location.pathname);
    location.replace(result.webClientUrl);
  } catch (e) {
    error.textContent = e.message;
    submit.disabled = false;
  }
});
`

export type TeamWebPage = 'sign-in' | 'join'

export function sendTeamWebPage(response: ServerResponse, page: TeamWebPage): void {
  const nonce = randomUUID().replace(/-/g, '')
  const html = `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="referrer" content="no-referrer">
<title>${page === 'join' ? 'Join the team' : 'Sign in'} · Orca</title>
<style nonce="${nonce}">${STYLE}</style>
</head>
<body data-page="${page}">${page === 'join' ? JOIN_BODY : SIGN_IN_BODY}
<script nonce="${nonce}">${SCRIPT}</script>
</body>
</html>`
  response.writeHead(200, {
    'content-type': 'text/html; charset=utf-8',
    'cache-control': 'no-store',
    'x-content-type-options': 'nosniff',
    'referrer-policy': 'no-referrer',
    'content-security-policy': `default-src 'none'; style-src 'nonce-${nonce}'; script-src 'nonce-${nonce}'; connect-src 'self'; form-action 'none'; frame-ancestors 'none'; base-uri 'none'`,
    'content-length': Buffer.byteLength(html)
  })
  response.end(html)
}

export function redirectTo(response: ServerResponse, location: string): void {
  response.writeHead(302, { location, 'cache-control': 'no-store' })
  response.end()
}
