// Orca Team: the browser's sign-in and invite pages, served by the team server itself. Each page
// posts to the team API and then opens Orca Web with the one-time pairing link it gets back.
import { randomUUID } from 'node:crypto'
import type { ServerResponse } from 'node:http'
import { GITHUB_PAGE_BODY, GITHUB_PAGE_SCRIPT } from './team-github-page'
import { PHONE_LINK, PHONE_SCRIPT, PHONE_SECTION, PHONE_STYLE } from './team-phone-page'
import { SETUP_PAGE_BODY } from './team-setup-page'

const STYLE = `
:root { color-scheme: light dark; font: 15px/1.45 -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif; }
body { margin: 0; min-height: 100vh; display: grid; place-items: center; background: Canvas; color: CanvasText; }
main { width: min(360px, calc(100vw - 32px)); }
h1 { font-size: 20px; font-weight: 600; margin: 0 0 4px; }
p.lead { margin: 0 0 20px; opacity: .7; }
label { display: block; font-size: 13px; font-weight: 500; margin: 14px 0 6px; }
input { box-sizing: border-box; width: 100%; padding: 9px 10px; border-radius: 8px; border: 1px solid color-mix(in srgb, CanvasText 20%, transparent); background: transparent; color: inherit; font: inherit; }
button { margin-top: 20px; width: 100%; padding: 10px; border: 0; border-radius: 8px; background: CanvasText; color: Canvas; font: inherit; font-weight: 600; cursor: pointer; }
button.secondary { margin-top: 8px; background: transparent; color: inherit; border: 1px solid color-mix(in srgb, CanvasText 20%, transparent); }
button:disabled { opacity: .5; cursor: default; }
#error { color: #d33; font-size: 13px; min-height: 18px; margin-top: 12px; }
#result { font-size: 13px; margin-top: 12px; }
.help { font-size: 13px; opacity: .7; margin: 6px 0 0; }
.help a { opacity: 1; }
a { color: inherit; font-size: 13px; opacity: .7; }
textarea { box-sizing: border-box; width: 100%; height: 96px; margin-top: 8px; padding: 8px; border-radius: 8px; border: 1px solid color-mix(in srgb, CanvasText 20%, transparent); background: transparent; color: inherit; font: 12px ui-monospace, monospace; word-break: break-all; }
ol { padding-left: 18px; margin: 12px 0 0; font-size: 13px; }
${PHONE_STYLE}
[hidden] { display: none !important; }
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
    <p><a id="mode-link" href="/team/sign-in?for=app">Signing in from the Orca desktop app or CLI?</a></p>
    ${PHONE_LINK}
    <p><a href="/team/github">Connect your GitHub account</a></p>
  </form>
${PHONE_SECTION}
  <section id="code" hidden>
    <p class="lead">Your sign-in code works once, for the next 10 minutes.</p>
    <textarea id="pairing" readonly aria-label="Sign-in code"></textarea>
    <button id="copy" type="button">Copy code</button>
    <ol>
      <li>Desktop app: Settings → Remote hosts → Add server → Paste access link, then paste the code.<span id="same-computer" hidden> This server runs on this computer, so also tick “I reach this address through an SSH tunnel”.</span></li>
      <li>CLI: <code>orca environment add --name team --pairing-code '&lt;code&gt;'</code></li>
    </ol>
  </section>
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

// One script for signing in, joining and first setup: the invite token is read from the fragment, which browsers never send.
const SCRIPT = `
${PHONE_SCRIPT}
// Signed in already: the address opens Orca. If that sign-in has ended, Orca comes back with 'again'.
const query = new URLSearchParams(location.search);
if (document.body.dataset.page === 'sign-in' && !location.search &&
  localStorage.getItem('orca.web.runtimeEnvironment.v1')) {
  location.replace('/web-index.html');
}
const form = document.getElementById('form');
const error = document.getElementById('error');
const submit = document.getElementById('submit');
const setup = document.body.dataset.page === 'setup';
const invite = new URLSearchParams(location.hash.slice(1)).get('invite');
// The desktop app and CLI pair with a code; the browser opens Orca Web directly.
const forApp = query.get('for') === 'app';
const modeLink = document.getElementById('mode-link');
if (query.has('preview')) {
  document.querySelector('p.lead').textContent = 'Sign in with your team account to see this preview.';
}
// Orca keeps the signed-in person's data in this browser's storage. It goes when they log out, and
// before someone else signs in.
const PERSON_KEY = 'orca.team.userId';
async function forgetPerson() {
  localStorage.clear();
  sessionStorage.clear();
  const databases = indexedDB.databases ? await indexedDB.databases().catch(() => []) : [];
  const deleted = databases.map(({ name }) => new Promise((resolve) => {
    const request = indexedDB.deleteDatabase(name);
    request.onsuccess = request.onerror = request.onblocked = resolve;
  }));
  await Promise.race([Promise.all(deleted), new Promise((resolve) => setTimeout(resolve, 1000))]);
}
let forgotten = Promise.resolve();
// The stored connection is checked too: a link from elsewhere must not log anyone out.
if (query.has('signed-out') &&
  !localStorage.getItem('orca.web.runtimeEnvironment.v1')) {
  document.querySelector('p.lead').textContent = 'You are logged out.';
  forgotten = forgetPerson();
}
if (modeLink && forApp) {
  modeLink.textContent = 'Signing in from this browser?';
  modeLink.href = '/team/sign-in?again';
  document.querySelector('p.lead').textContent = 'Get a one-time code to connect the Orca desktop app or CLI as you.';
}
if (document.body.dataset.page === 'join' && !invite) {
  error.textContent = 'This invite link is incomplete. Ask your admin for a new one.';
  submit.disabled = true;
}
form.addEventListener('submit', async (event) => {
  event.preventDefault();
  error.textContent = '';
  submit.disabled = true;
  const body = Object.fromEntries(new FormData(form));
  body.clientKind = forApp ? 'desktop' : forPhone ? 'mobile' : 'web';
  if (invite) body.token = invite;
  try {
    const path = setup ? 'setup-owner' : invite ? 'invites/redeem' : 'sign-in';
    const response = await fetch('/team/api/' + path, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify(body),
      credentials: 'same-origin'
    });
    const result = await response.json();
    if (setup && result.error === 'already_set_up') return location.replace('/team/sign-in');
    if (!response.ok) throw new Error(result.message || 'Sign-in failed.');
    history.replaceState(null, '', location.pathname + location.search);
    if (forPhone) {
      form.hidden = true;
      showPhoneLink(result);
      return;
    }
    if (forApp) {
      form.hidden = true;
      document.getElementById('pairing').value = result.pairingUrl;
      // The app refuses a link to its own computer until told that is meant.
      document.getElementById('same-computer').hidden = !['127.0.0.1', 'localhost', '[::1]'].includes(location.hostname);
      document.getElementById('code').hidden = false;
      document.getElementById('copy').addEventListener('click', () =>
        navigator.clipboard.writeText(result.pairingUrl));
      return;
    }
    if (!result.webClientUrl) throw new Error('This server has no browser client. Use the Orca desktop app.');
    await forgotten;
    if (localStorage.getItem(PERSON_KEY) !== result.user.id) {
      await forgetPerson();
      localStorage.setItem(PERSON_KEY, result.user.id);
    }
    // The pairing link has no room for it: Orca Web takes it from here (team-preview-link.ts).
    if (query.has('preview')) sessionStorage.setItem('orca.team.openPreview', location.search);
    location.replace(result.webClientUrl);
  } catch (e) {
    error.textContent = e.message;
    submit.disabled = false;
  }
});
`

export type TeamWebPage = 'sign-in' | 'join' | 'github' | 'setup'

const PAGES: Record<TeamWebPage, { title: string; body: string; script: string }> = {
  'sign-in': { title: 'Sign in', body: SIGN_IN_BODY, script: SCRIPT },
  join: { title: 'Join the team', body: JOIN_BODY, script: SCRIPT },
  setup: { title: 'Set up your team server', body: SETUP_PAGE_BODY, script: SCRIPT },
  github: { title: 'Your GitHub account', body: GITHUB_PAGE_BODY, script: GITHUB_PAGE_SCRIPT }
}

export function sendTeamWebPage(response: ServerResponse, page: TeamWebPage): void {
  const { title, body, script } = PAGES[page]
  const nonce = randomUUID().replace(/-/g, '')
  const html = `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="referrer" content="no-referrer">
<title>${title} · Orca</title>
<style nonce="${nonce}">${STYLE}</style>
</head>
<body data-page="${page}">${body}
<script nonce="${nonce}">${script}</script>
</body>
</html>`
  response.writeHead(200, {
    'content-type': 'text/html; charset=utf-8',
    'cache-control': 'no-store',
    'x-content-type-options': 'nosniff',
    'referrer-policy': 'no-referrer',
    'content-security-policy': `default-src 'none'; style-src 'nonce-${nonce}'; script-src 'nonce-${nonce}'; connect-src 'self'; img-src data:; form-action 'none'; frame-ancestors 'none'; base-uri 'none'`,
    'content-length': Buffer.byteLength(html)
  })
  response.end(html)
}

export function redirectTo(response: ServerResponse, location: string): void {
  response.writeHead(302, { location, 'cache-control': 'no-store' })
  response.end()
}
