// Orca Team: a list of access switches, each saving on its own.
import { useCallback, useState } from 'react'
import { toast } from 'sonner'
import { useMountedRef } from '@/hooks/useMountedRef'

const mark = (set: ReadonlySet<string>, id: string, present: boolean): ReadonlySet<string> => {
  const next = new Set(set)
  if (present) {
    next.add(id)
  } else {
    next.delete(id)
  }
  return next
}

export function useAccessSwitches(save: (id: string, on: boolean) => Promise<unknown>): {
  granted: ReadonlySet<string>
  saving: ReadonlySet<string>
  setGranted: (granted: ReadonlySet<string>) => void
  change: (id: string, on: boolean) => void
} {
  const mounted = useMountedRef()
  const [granted, setGranted] = useState<ReadonlySet<string>>(new Set())
  const [saving, setSaving] = useState<ReadonlySet<string>>(new Set())
  const change = useCallback(
    (id: string, on: boolean): void => {
      setSaving((current) => mark(current, id, true))
      save(id, on)
        .then(
          () => mounted.current && setGranted((current) => mark(current, id, on)),
          (error: unknown) => toast.error(error instanceof Error ? error.message : String(error))
        )
        .finally(() => mounted.current && setSaving((current) => mark(current, id, false)))
    },
    [mounted, save]
  )
  return { granted, saving, setGranted, change }
}
