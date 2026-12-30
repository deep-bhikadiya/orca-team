// Orca Team: a person's own account on a team server, over its RPC.
import { avatarPngFromBlob } from '@/components/bots/avatars/bot-avatar-intake'
import { decodeBase64Bytes } from '@/lib/base64-bytes'
import { callRuntimeRpc } from '@/runtime/rpc/calls/runtime-rpc-call'
import { noteTeamPicture } from '@/components/team-people/team-pictures'
import type { RuntimeClientTarget } from '../../../../../../shared/remote-runtime/host-catalog/runtime-client-target'
import { teamPictureJpeg } from '#shared/team/draw-team-picture'

const TIMEOUT = { timeoutMs: 20_000 }

export const changeTeamPassword = (
  target: RuntimeClientTarget,
  input: { currentPassword: string; newPassword: string }
): Promise<unknown> => callRuntimeRpc(target, 'team.account.changePassword', input, TIMEOUT)

export type TeamGithubStatus = { connected: boolean; login: string | null }

export const readTeamGithub = (target: RuntimeClientTarget): Promise<TeamGithubStatus> =>
  callRuntimeRpc<TeamGithubStatus>(target, 'team.github.status', undefined, {
    ...TIMEOUT,
    background: true
  })

export const connectTeamGithub = (
  target: RuntimeClientTarget,
  token: string
): Promise<TeamGithubStatus> =>
  callRuntimeRpc<TeamGithubStatus>(target, 'team.github.connect', { token }, TIMEOUT)

export const disconnectTeamGithub = (target: RuntimeClientTarget): Promise<unknown> =>
  callRuntimeRpc(target, 'team.github.disconnect', undefined, TIMEOUT)

/** Cuts the picture to a small square first. Throws a `BotAvatarIntakeFailure` for one Orca can't use. */
export async function uploadTeamPicture(
  target: RuntimeClientTarget,
  userId: string,
  file: Blob
): Promise<void> {
  const square = await createImageBitmap(
    new Blob([decodeBase64Bytes(await avatarPngFromBlob(file))], { type: 'image/png' })
  )
  const jpeg = teamPictureJpeg(square)
  square.close()
  const { version } = await callRuntimeRpc<{ version: string }>(
    target,
    'team.account.setPicture',
    { jpeg },
    TIMEOUT
  )
  noteTeamPicture(target, userId, { version, jpeg })
}

export async function removeTeamPicture(
  target: RuntimeClientTarget,
  userId: string
): Promise<void> {
  await callRuntimeRpc(target, 'team.account.removePicture', undefined, TIMEOUT)
  noteTeamPicture(target, userId, null)
}
