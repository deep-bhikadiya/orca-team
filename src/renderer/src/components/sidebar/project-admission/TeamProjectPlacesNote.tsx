import { Button } from '@/components/ui/button'
import { useTranslate } from '@/i18n/use-translate'
import { isTeamProjectPlace, useTeamProjectPlaces } from '@/runtime/team/team-project-places'

type TeamProjectPlacesNoteProps = {
  environmentId: string | null | undefined
  use: 'open' | 'makeIn'
  /** The folder chosen so far. */
  path?: string
  disabled?: boolean
  onPick?: (place: string) => void
}

/** Tells a team member where their projects can be, before they try a folder the server refuses. */
export function TeamProjectPlacesNote({
  environmentId,
  use,
  path = '',
  disabled,
  onPick
}: TeamProjectPlacesNoteProps): React.JSX.Element | null {
  const t = useTranslate()
  const places = useTeamProjectPlaces(environmentId)
  if (!places) {
    return null
  }
  const isWrong = !isTeamProjectPlace(places, path, use)
  return (
    <div
      role={isWrong ? 'alert' : undefined}
      className="space-y-1.5 rounded-md border border-border bg-muted/30 px-3 py-2 text-xs text-muted-foreground"
    >
      <p className={isWrong ? 'text-destructive' : undefined}>
        {use === 'open'
          ? t(
              'components.sidebar.teamProjectPlaces.open',
              'You can add a folder that is inside one of these:'
            )
          : t(
              'components.sidebar.teamProjectPlaces.makeIn',
              'Your projects can go in these folders:'
            )}
      </p>
      <div className="flex flex-wrap gap-1.5">
        {places.map((place) =>
          onPick ? (
            <Button
              key={place}
              type="button"
              variant="outline"
              size="sm"
              className="h-6 max-w-full px-2 font-mono text-[11px]"
              disabled={disabled}
              onClick={() => onPick(place)}
            >
              <span className="truncate">{place}</span>
            </Button>
          ) : (
            <span key={place} className="font-mono text-[11px] text-foreground break-all">
              {place}
            </span>
          )
        )}
      </div>
    </div>
  )
}
