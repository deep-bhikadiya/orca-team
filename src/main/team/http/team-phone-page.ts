// Orca Team: the part of the sign-in page that signs in the Orca app on a phone. The app takes a one-time
// link: a computer shows it as a QR code to scan, and a phone opens it.

const APP_STORE_URL = 'https://apps.apple.com/app/orca-ide/id6766130217'
const PLAY_STORE_URL = 'https://play.google.com/store/apps/details?id=dev.orca.app'

export const PHONE_STYLE = `
#phone-qr { display: block; width: 240px; margin: 0 auto; border-radius: 8px; image-rendering: pixelated; }
a.button { box-sizing: border-box; display: block; margin-top: 20px; padding: 10px; border-radius: 8px; background: CanvasText; color: Canvas; font-size: inherit; font-weight: 600; text-align: center; text-decoration: none; opacity: 1; }
@media (pointer: coarse) { .on-computer { display: none; } }
@media (pointer: fine) { .on-phone { display: none; } }
`

export const PHONE_LINK =
  '<p><a id="phone-link" href="/team/sign-in?for=phone">Signing in to the Orca app on your phone?</a></p>'

export const PHONE_SECTION = `
  <section id="phone" hidden>
    <div class="on-computer">
      <p class="lead">Scan this with the Orca app on your phone. It works once, for the next 10 minutes.</p>
      <img id="phone-qr" alt="Sign-in code for the Orca app on your phone">
    </div>
    <div class="on-phone">
      <p class="lead">Open this in the Orca app. It works once, for the next 10 minutes.</p>
      <a id="phone-open" class="button">Open the Orca app</a>
    </div>
    <p class="help" id="phone-local" hidden>This address only works on the computer the server runs on. A phone needs the address your team uses.</p>
    <p class="help">No app yet? Get Orca for <a href="${APP_STORE_URL}" rel="noreferrer">iPhone</a> or <a href="${PLAY_STORE_URL}" rel="noreferrer">Android</a> first, then come back here.</p>
  </section>`

/** `forPhone` and `showPhoneLink` are for the page's own script, which runs in the same scope. */
export const PHONE_SCRIPT = `
const forPhone = new URLSearchParams(location.search).get('for') === 'phone';
if (forPhone) {
  const link = document.getElementById('phone-link');
  if (link) {
    link.textContent = 'Signing in from this browser?';
    link.href = '/team/sign-in?again';
  }
  document.querySelector('p.lead').textContent = 'Sign in here, then connect the Orca app on your phone as you.';
}
function showPhoneLink(result) {
  document.querySelector('p.lead').hidden = true;
  document.getElementById('phone-open').href = result.pairingUrl;
  const qr = document.getElementById('phone-qr');
  if (result.pairingQr) qr.src = result.pairingQr;
  else qr.hidden = true;
  document.getElementById('phone-local').hidden = !['127.0.0.1', 'localhost', '[::1]'].includes(location.hostname);
  document.getElementById('phone').hidden = false;
}
`
