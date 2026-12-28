// Orca Team: an orca://pair link that was opened outside Orca, for example with "Open in Orca" on a
// server's sign-in page. Any web page can send one, so it only fills in the add-server form.
import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import { create } from 'zustand'
import { useAppStore } from '@/store'
import { appStoreActions } from '@/store/actions'
import { subscribeAppStoreKeys } from '@/store/use-app-store-keys'

const usePairingLinkStore = create<{ link: string | null }>()(() => ({ link: null }))

function openAddServerForm(link: string): void {
  usePairingLinkStore.setState({ link })
  appStoreActions.openSettingsTarget({ pane: 'servers', repoId: null })
  appStoreActions.openSettingsPage()
}

export function openPairingLink(link: string): void {
  if (!useAppStore.getState().contextualToursOnboardingVisible) {
    openAddServerForm(link)
    return
  }
  // The first-run guide covers every dialog, and a dialog behind it would block its buttons.
  const unsubscribe = subscribeAppStoreKeys(['contextualToursOnboardingVisible'], () => {
    if (!useAppStore.getState().contextualToursOnboardingVisible) {
      unsubscribe()
      openAddServerForm(link)
    }
  })
}

/** Hands an opened link to the form once nothing is being saved. Returns the last one handed over. */
export function useOpenedPairingLink(
  saving: boolean,
  fillIn: (link: string) => void
): string | null {
  const link = usePairingLinkStore((state) => state.link)
  const [opened, setOpened] = useState<string | null>(null)
  const fillInRef = useRef(fillIn)
  useLayoutEffect(() => {
    fillInRef.current = fillIn
  })
  useEffect(() => {
    if (link && !saving) {
      usePairingLinkStore.setState({ link: null })
      setOpened(link)
      fillInRef.current(link)
    }
  }, [link, saving])
  return opened
}

/** Closes a dialog that asks for a link by hand once an opened one goes to the add-server form: it would
 *  stay behind that form and go on asking after the server lets the person in again. */
export function useClosesForPairingLink(close: () => void): void {
  useEffect(() =>
    usePairingLinkStore.subscribe(({ link }) => {
      if (link) {
        close()
      }
    })
  )
}
