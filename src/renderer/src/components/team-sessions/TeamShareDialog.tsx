import React, { useEffect, useMemo, useState } from 'react'
import { toast } from 'sonner'
import { Button } from '@/components/ui/button'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle
} from '@/components/ui/dialog'
import { LoadingSpinner } from '@/components/ui/LoadingSpinner'
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue
} from '@/components/ui/select'
import { useMountedRef } from '@/hooks/useMountedRef'
import { useTranslate } from '@/i18n/use-translate'
import type { RuntimeClientTarget } from '../../../../shared/remote-runtime/host-catalog/runtime-client-target'
import type { TeamSessionAccessLevel, TeamUser } from '../../../../shared/team/team-records'
import { readTeamSharing, setTeamSessionAccess } from '../settings/team/team-client'
import type { TeamSession } from './team-terminals'

type Level = TeamSessionAccessLevel | 'none'
type Sharing = Awaited<ReturnType<typeof readTeamSharing>>

/** A tab's panes are shared together; a pane left out would show as private inside a shared tab. */
function levelOf(sharing: Sharing, userId: string, terminals: readonly string[]): Level {
  const levels = terminals.map(
    (terminal) =>
      sharing.grants.find((grant) => grant.userId === userId && grant.agentSessionId === terminal)
        ?.level ?? 'none'
  )
  return levels.includes('none') ? 'none' : levels.includes('view') ? 'view' : 'control'
}

const message = (error: unknown): string => (error instanceof Error ? error.message : String(error))

/** Each choice saves on its own, and the person's open Orca follows it. */
export function TeamShareDialog({
  sessions,
  isChat,
  projectId,
  title,
  onClose
}: {
  sessions: readonly TeamSession[]
  /** Everyone with the project reads a chat, so only writing in it is shared. */
  isChat: boolean
  projectId: string | null
  title: string
  onClose: () => void
}): React.JSX.Element {
  const t = useTranslate()
  const mounted = useMountedRef()
  const { environmentId } = sessions[0]
  const target = useMemo<RuntimeClientTarget>(
    () => ({ kind: 'environment', environmentId }),
    [environmentId]
  )
  const [sharing, setSharing] = useState<Sharing | null>(null)
  const [failure, setFailure] = useState<string | null>(null)
  const [saving, setSaving] = useState<string | null>(null)

  useEffect(() => {
    let live = true
    readTeamSharing(target, projectId).then(
      (read) => live && setSharing(read),
      (error: unknown) => live && setFailure(message(error))
    )
    return () => {
      live = false
    }
  }, [target, projectId])

  const change = async (member: TeamUser, level: Level): Promise<void> => {
    setSaving(member.id)
    try {
      for (const { terminal, owner } of sessions) {
        if (owner?.id !== member.id) {
          await setTeamSessionAccess(target, member.id, terminal, level === 'none' ? null : level)
        }
      }
    } catch (error) {
      toast.error(message(error))
    }
    // Read back rather than assumed: with several panes, some may have been saved before a failure.
    const read = await readTeamSharing(target, projectId).catch(() => null)
    if (mounted.current) {
      setSharing((current) => read ?? current)
      setSaving(null)
    }
  }

  const people = sharing?.members.filter((member) =>
    sessions.some((session) => session.owner?.id !== member.id)
  )
  return (
    <Dialog open onOpenChange={(open) => !open && onClose()}>
      <DialogContent className="sm:max-w-[480px]">
        <DialogHeader>
          <DialogTitle>
            <span className="block truncate">
              {t('team.share.title', 'Share “{{session}}”', { session: title })}
            </span>
          </DialogTitle>
          <DialogDescription>
            {isChat
              ? t(
                  'team.share.chatDescription',
                  'Everyone with this project can read this chat. Its agent works with the projects and accounts of the person who started it, so let only people you trust type in it.'
                )
              : t(
                  'team.share.description',
                  'Only the person who started it, the owner and admins can use a session until you share it.'
                )}
          </DialogDescription>
        </DialogHeader>
        {failure ? (
          <p role="alert" className="text-sm text-destructive">
            {failure}
          </p>
        ) : !sharing || !people ? (
          <LoadingSpinner className="size-4" />
        ) : people.length === 0 ? (
          <p className="text-sm text-muted-foreground">
            {t('team.share.empty', 'There is nobody else to share it with.')}
          </p>
        ) : (
          <ul className="scrollbar-sleek max-h-80 divide-y divide-border overflow-y-auto rounded-lg border border-border">
            {people.map((member) => {
              const terminals = sessions.flatMap(({ owner, terminal }) =>
                owner?.id === member.id ? [] : [terminal]
              )
              const given = levelOf(sharing, member.id, terminals)
              const level = isChat && given === 'view' ? 'none' : given
              const reaches = sharing.inProject.has(member.id)
              return (
                <li key={member.id} className="flex items-center gap-3 px-3 py-2">
                  <span className="min-w-0 flex-1">
                    <span className="block truncate text-sm font-medium">{member.displayName}</span>
                    <span className="block truncate text-xs text-muted-foreground">
                      {reaches
                        ? member.email
                        : t('team.share.needsProject', 'Give them this project first')}
                    </span>
                  </span>
                  <Select
                    value={level}
                    // Access given earlier can still be taken away.
                    disabled={saving !== null || (!reaches && level === 'none')}
                    onValueChange={(next) =>
                      void change(member, next === 'view' || next === 'control' ? next : 'none')
                    }
                  >
                    <SelectTrigger
                      size="sm"
                      className="w-32"
                      aria-label={t('team.share.accessFor', 'Access for {{name}}', {
                        name: member.displayName
                      })}
                    >
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem value="none">
                        {isChat
                          ? t('team.share.read', 'Can read')
                          : t('team.share.none', 'No access')}
                      </SelectItem>
                      {isChat ? null : (
                        <SelectItem value="view">{t('team.share.view', 'Can view')}</SelectItem>
                      )}
                      <SelectItem value="control">{t('team.share.control', 'Can type')}</SelectItem>
                    </SelectContent>
                  </Select>
                </li>
              )
            })}
          </ul>
        )}
        <DialogFooter>
          <Button size="sm" onClick={onClose}>
            {t('settings.team.link.done', 'Done')}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}
