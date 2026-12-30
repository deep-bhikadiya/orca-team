// The phone owner's own profile picture: chosen from the photo library, cut to a small square on this page.
import type { ReactNode } from 'react'
import { MAX_BOT_AVATAR_SOURCE_BYTES } from '../../../src/shared/bot-avatar'
import { base64DecodedByteLength } from '../../../src/shared/agent-session/agent-session-attachments'
import {
  BOT_AVATAR_TOO_SMALL,
  drawSquareBotAvatar
} from '../../../src/shared/bots/avatars/bot-avatar-square'
import { CLIPBOARD_IMAGE_TOO_LARGE_ERROR } from '../../../src/shared/clipboard/clipboard-image'
import { detectImageFileSignature } from '../../../src/shared/file-content/image-file-signature'
import { teamPictureJpeg } from '../../../src/shared/team/draw-team-picture'
import { ListRow } from '../components/list/ListRow'
import type { Translate } from '../i18n/mobile-i18n'
import { useMobileTranslation } from '../i18n/use-mobile-translation'
import { useNativeVerbs } from '../mobile-web-shell/bridge/native-capabilities/use-native-verbs'
import { useMediaPicker } from '../platform/media-picking/media-picker'
import {
  ImageLibraryPermissionError,
  type PickedMobileImage
} from '../platform/media-picking/media-picker-contract'
import { decodeBase64Bytes } from '../transport/encryption/base64-byte-codec'
import { runRpcOperation } from '../transport/rpc/rpc-operation'
import { teamPictureRemove, teamPictureSet } from './team-operations'
import { TEAM_WRITE, type TeamPage } from './use-team-page'

const TOO_BIG = 'team_picture_too_big'

async function jpegFromPhoto(photo: PickedMobileImage): Promise<string> {
  if (base64DecodedByteLength(photo.base64) > MAX_BOT_AVATAR_SOURCE_BYTES) {
    throw new Error(TOO_BIG)
  }
  const signature = detectImageFileSignature(decodeBase64Bytes(photo.base64.slice(0, 16)))
  const image = new Image()
  image.src = `data:${signature?.mimeType ?? photo.mime ?? 'image/png'};base64,${photo.base64}`
  await image.decode()
  return teamPictureJpeg(drawSquareBotAvatar(image, image.naturalWidth, image.naturalHeight).canvas)
}

function photoProblem(error: unknown, t: Translate): string {
  if (error instanceof ImageLibraryPermissionError) {
    return t('bots.picture.permissionDenied', 'Photo permission denied')
  }
  const reason = error instanceof Error ? error.message : ''
  // The app itself refuses a photo that is much too big.
  return reason === TOO_BIG || reason === CLIPBOARD_IMAGE_TOO_LARGE_ERROR
    ? t('bots.picture.tooBig', 'That image is over 10 MB.')
    : reason === BOT_AVATAR_TOO_SMALL
      ? t('bots.picture.tooSmall', 'Too small. Use an image at least 128 px.')
      : t('bots.picture.unreadable', "Orca can't read that image. Try PNG or JPEG.")
}

export type TeamPictureChange = {
  /** Null in an app that gives its pages no photos. */
  choose: (() => Promise<void>) | null
  remove: () => void
}

export function useTeamPictureChange(page: TeamPage): TeamPictureChange {
  const t = useMobileTranslation()
  const picker = useMediaPicker()
  const { canPickMedia } = useNativeVerbs()
  const choose = async (): Promise<void> => {
    let jpeg: string
    try {
      const photo = await picker.pickImage('library')
      if (!photo) {
        return
      }
      jpeg = await jpegFromPhoto(photo)
    } catch (error) {
      page.toast(photoProblem(error, t))
      return
    }
    await page.change((client) => runRpcOperation(client, teamPictureSet, { jpeg }, TEAM_WRITE))
  }
  return {
    choose: canPickMedia ? choose : null,
    remove: () =>
      void page.change((client) => runRpcOperation(client, teamPictureRemove, null, TEAM_WRITE))
  }
}

export function teamPictureRows(
  page: TeamPage,
  { choose, remove }: TeamPictureChange,
  hasPicture: boolean,
  t: Translate
): ReactNode[] {
  if (!page.me.keepsPictures) {
    return []
  }
  return [
    choose ? (
      <ListRow
        key="picture"
        title={
          hasPicture
            ? t('settings.teamAccount.picture.change', 'Change picture')
            : t('settings.teamAccount.picture.upload', 'Upload picture')
        }
        navigates
        disabled={!page.canSave}
        onPress={() => void choose()}
      />
    ) : null,
    hasPicture ? (
      <ListRow
        key="no-picture"
        title={t('team.phone.removePicture', 'Remove picture')}
        destructive
        disabled={!page.canSave}
        onPress={remove}
      />
    ) : null
  ]
}
