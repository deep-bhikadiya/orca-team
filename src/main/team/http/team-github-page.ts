// Orca Team: the page where a person connects their own GitHub account. It asks for their team sign-in
// each time instead of keeping a browser session, so nobody can set a token for someone else.
export const GITHUB_PAGE_BODY = `
<main>
  <h1>Your GitHub account</h1>
  <p class="lead">Git and gh in your Orca terminals and agents use the account you connect here.</p>
  <form id="form">
    <label for="email">Email</label>
    <input id="email" name="email" type="email" autocomplete="username" required>
    <label for="password">Orca team password</label>
    <input id="password" name="password" type="password" autocomplete="current-password" required>
    <label for="token">GitHub token</label>
    <input id="token" name="token" type="password" autocomplete="off" spellcheck="false" maxlength="500" aria-describedby="token-help">
    <p id="token-help" class="help"><a href="https://github.com/settings/personal-access-tokens/new" target="_blank" rel="noopener noreferrer">Create a fine-grained token on GitHub</a> for the repositories you work on, with read and write access to Contents and Pull requests.</p>
    <button type="submit" value="connect">Connect</button>
    <button type="submit" value="status" class="secondary">Check connection</button>
    <button type="submit" value="disconnect" class="secondary">Disconnect</button>
    <div id="result" role="status"></div>
    <div id="error" role="alert"></div>
    <p><a href="/team/sign-in">Back to sign-in</a></p>
  </form>
</main>`

export const GITHUB_PAGE_SCRIPT = `
const form = document.getElementById('form');
const error = document.getElementById('error');
const result = document.getElementById('result');
const buttons = form.querySelectorAll('button');
const REOPEN = ' Terminals and agents that are already open keep the old setting, so open new ones.';
function describe(action, status) {
  if (action === 'disconnect') return 'Disconnected.' + REOPEN;
  if (!status.connected) return 'No GitHub account is connected.';
  return 'Connected as ' + status.login + '.' + (action === 'connect' ? REOPEN : '');
}
form.addEventListener('submit', async (event) => {
  event.preventDefault();
  error.textContent = '';
  result.textContent = '';
  const token = form.token.value.trim();
  const action = event.submitter ? event.submitter.value : 'connect';
  if (action === 'connect' && !token) {
    error.textContent = 'Paste your GitHub token first.';
    form.token.focus();
    return;
  }
  const body = { email: form.email.value, password: form.password.value };
  if (action === 'connect') body.token = token;
  buttons.forEach((button) => { button.disabled = true; });
  try {
    const response = await fetch('/team/api/github/' + action, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify(body),
      credentials: 'same-origin'
    });
    const reply = await response.json();
    if (!response.ok) {
      // Clear what was refused, and keep the other field so it need not be typed again.
      if (response.status === 401) form.password.value = '';
      else form.token.value = '';
      throw new Error(reply.message || 'That did not work. Try again.');
    }
    form.password.value = '';
    form.token.value = '';
    result.textContent = describe(action, reply);
  } catch (e) {
    error.textContent = e.message;
  } finally {
    buttons.forEach((button) => { button.disabled = false; });
  }
});
`
