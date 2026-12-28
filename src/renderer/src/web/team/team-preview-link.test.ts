// @vitest-environment happy-dom
import { afterEach, expect, it } from 'vitest'
import { encodePairingOffer } from '../../../../shared/remote-runtime/pairing/pairing'
import { takeTeamPreviewLink } from './team-preview-link'

const ELSEWHERE = encodePairingOffer({
  v: 2,
  endpoint: 'wss://elsewhere.example.net/runtime',
  deviceToken: 'made-up-device',
  publicKeyB64: Buffer.alloc(32, 7).toString('base64'),
  scope: 'runtime'
})
const openAt = (address: string): void => history.replaceState(null, '', address)

afterEach(() => sessionStorage.clear())

it('leads to the page of the preview that somebody asked for, with its part after #', () => {
  openAt('/web-index.html?preview=p-shop&path=%2Fcart%3Fx%3D1#/orders/42')
  expect(takeTeamPreviewLink()).toEqual({ previewId: 'p-shop', path: '/cart?x=1#/orders/42' })
  openAt('/web-index.html?preview=p-shop&path=javascript:alert(1)')
  expect(takeTeamPreviewLink()?.path).toBe('/')
})

it("never asks a server for a preview that the same link connects to, and goes on after the team's sign-in", () => {
  openAt(`/web-index.html?preview=p-shop&path=%2F#pairing=${encodeURIComponent(ELSEWHERE)}`)
  expect(takeTeamPreviewLink()).toBeNull()

  sessionStorage.setItem('orca.team.openPreview', '?preview=p-shop&path=%2Fcart')
  expect(takeTeamPreviewLink()).toEqual({ previewId: 'p-shop', path: '/cart' })
  expect(takeTeamPreviewLink()).toBeNull()
})
