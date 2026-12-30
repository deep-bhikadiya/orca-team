import React from 'react'
import { cn } from '@/lib/class-names'
import { connectorAskerInitials } from '#shared/connectors/connector-message-asker-view'
import type { RuntimeClientTarget } from '#shared/remote-runtime/host-catalog/runtime-client-target'
import { AUTO_REPO_COLORS, softMarkColors } from '#shared/repository/appearance/repo-badge-color'
import { teamFaceColorIndex } from '#shared/team/team-pictures'
import { useTeamPicture } from './team-pictures'

type FaceColors = React.CSSProperties & Record<`--face-${string}`, string>

const colorsById = new Map<string, FaceColors>()

/** The same person has the same color everywhere. */
function faceColors(userId: string): FaceColors {
  const known = colorsById.get(userId)
  if (known) {
    return known
  }
  const color = AUTO_REPO_COLORS[teamFaceColorIndex(userId, AUTO_REPO_COLORS.length)]
  const light = softMarkColors(color, 'light')
  const dark = softMarkColors(color, 'dark')
  const colors: FaceColors = {
    '--face-bg-light': light.background,
    '--face-bg-dark': dark.background,
    '--face-fg-light': light.foreground,
    '--face-fg-dark': dark.foreground
  }
  colorsById.set(userId, colors)
  return colors
}

/** A person's picture, or their initials. It says nothing to a screen reader: their name is beside it. */
export function TeamFace({
  target,
  userId,
  name,
  className
}: {
  target: RuntimeClientTarget | null
  userId: string
  name: string
  /** Its size, `size-4` when left out. */
  className?: string
}): React.JSX.Element {
  const picture = useTeamPicture(target, userId)
  return (
    <span
      aria-hidden
      data-team-face={picture ? 'picture' : 'initials'}
      className={cn(
        'inline-flex size-4 shrink-0 items-center justify-center overflow-hidden rounded-full bg-background leading-none font-semibold [container-type:size]',
        className
      )}
    >
      {picture ? (
        <img src={picture} alt="" draggable={false} className="size-full object-cover" />
      ) : (
        <span
          style={faceColors(userId)}
          className="flex size-full items-center justify-center bg-(--face-bg-light) text-(--face-fg-light) dark:bg-(--face-bg-dark) dark:text-(--face-fg-dark)"
        >
          <span className="text-[44cqh]">{connectorAskerInitials(name)}</span>
        </span>
      )}
    </span>
  )
}
