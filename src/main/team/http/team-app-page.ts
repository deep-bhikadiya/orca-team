// Orca Team: what the sign-in and join pages show someone who wants the desktop app or the CLI: a
// one-time code, a button that opens the app with it, and where to get the app.
import { ORCA_TEAM_REPOSITORY_URL } from '../../../shared/team/repository-url'

const RELEASE_PAGE = `${ORCA_TEAM_REPOSITORY_URL}/releases/latest`
const HELP_PAGE = `${ORCA_TEAM_REPOSITORY_URL}/blob/main/docs/orca-team/desktop-apps.md`

// A new tab, so that a file which isn't there can't take the page and its one-time code away.
const link = (url: string, text: string): string =>
  `<a href="${url}" target="_blank" rel="noopener noreferrer">${text}</a>`
const file = (name: string, text: string): string => link(`${RELEASE_PAGE}/download/${name}`, text)

function linuxFiles(arch: string): string {
  const name = `orca-team-linux-${arch}`
  return `${file(`${name}.AppImage`, 'AppImage')} · ${file(`${name}.deb`, 'deb')} · ${file(`${name}.rpm`, 'rpm')}`
}

// The first link of a system is the one its visitors are offered. A release can miss the files for Intel
// Macs and Windows on ARM, so those lead to the release page.
export const APP_SECTIONS = `
  <section id="code" hidden>
    <p class="lead">Your sign-in code works once, for the next 10 minutes.</p>
    <a id="open-app" class="button">Open in Orca</a>
    <p class="help">Orca shows this server's address and connects only after you choose Add server. If nothing opens, copy the code.</p>
    <p id="same-computer" class="help" hidden>This server runs on this computer, so also tick “I reach this address through an SSH tunnel” in Orca.</p>
    <textarea id="pairing" readonly aria-label="Sign-in code"></textarea>
    <button id="copy" type="button" class="secondary">Copy code</button>
    <ol>
      <li>Desktop app: Settings → Remote hosts → Add server → Paste access link, then paste the code. Newer apps can also sign in themselves: choose Sign in to a team server in the menu on the Settings icon.</li>
      <li>CLI: <code><span id="cli">orca</span> environment add --name team --pairing-code "&lt;code&gt;"</code></li>
    </ol>
  </section>
  <section id="download" hidden>
    <h2>Get the desktop app</h2>
    <a id="download-mine" class="button secondary" target="_blank" rel="noopener noreferrer" hidden></a>
    <details id="downloads">
      <summary>All downloads</summary>
      <ul>
        <li data-system="macos" data-name="macOS (Apple Silicon)">macOS: ${file('orca-team-macos-arm64.dmg', 'Apple Silicon')} · ${link(RELEASE_PAGE, 'Intel')}</li>
        <li data-system="windows" data-name="Windows (x64)">Windows: ${file('orca-team-windows-x64-setup.exe', 'x64')} · ${link(RELEASE_PAGE, 'ARM')}</li>
        <li data-system="linux" data-name="Linux (x64)">Linux x64: ${linuxFiles('x64')}</li>
        <li data-system="linux-arm" data-name="Linux (ARM)">Linux ARM: ${linuxFiles('arm64')}</li>
      </ul>
    </details>
    <p class="help">macOS and Windows warn before the first start, because the app isn't signed by a known developer. ${link(HELP_PAGE, 'How to open it')}</p>
  </section>`

// Runs before the page's own script and gives it showCode().
export const APP_SCRIPT = `
function visitorSystem() {
  const agent = navigator.userAgent;
  if (agent.includes('Windows')) return 'windows';
  if (agent.includes('Macintosh')) return 'macos';
  // Android says Linux too, and has no desktop app.
  if (!agent.includes('Linux') || agent.includes('Android')) return null;
  return /aarch64|arm64/i.test(agent) ? 'linux-arm' : 'linux';
}
function offerDownloads() {
  const system = visitorSystem();
  const files = system && document.querySelector('[data-system="' + system + '"]');
  const mine = document.getElementById('download-mine');
  if (files) {
    mine.href = files.querySelector('a').href;
    mine.textContent = 'Download for ' + files.dataset.name;
  }
  mine.hidden = !files;
  document.getElementById('downloads').open = !files;
  // On Linux "orca" is the screen reader, so the app installs its command under another name.
  if (system && system.startsWith('linux')) document.getElementById('cli').textContent = 'orca-ide';
  document.getElementById('download').hidden = false;
}
function showCode(pairingUrl) {
  document.getElementById('open-app').href = pairingUrl;
  document.getElementById('pairing').value = pairingUrl;
  // The app refuses a link to its own computer until told that is meant.
  document.getElementById('same-computer').hidden = !['127.0.0.1', 'localhost', '[::1]'].includes(location.hostname);
  // The code's own first line takes the place of the form's.
  document.querySelector('p.lead').hidden = true;
  document.getElementById('code').hidden = false;
  document.getElementById('copy').addEventListener('click', () =>
    navigator.clipboard.writeText(pairingUrl));
}
`
