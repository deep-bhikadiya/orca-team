import React, { useState } from 'react'
import { Loader2 } from 'lucide-react'
import { RuntimeHostAccessFailureAlert } from '@/components/runtime-access/RuntimeHostAccessFailureAlert'
import { Button } from '@/components/ui/button'
import { useFieldError } from '@/components/ui/field-error'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { useTranslate } from '@/i18n/use-translate'
import { parseTeamServerAddress } from '../../../../../../shared/team/app-sign-in/team-server-address'
import { EdgeAccessRefusalNotice } from '../edge-access/EdgeAccessRefusalNotice'
import { lastTeamServerAddress, type TeamSignInServer } from './team-sign-in-request'
import { teamAddressProblem, type TeamSignInField } from './team-sign-in-problem'
import { useTeamAppSignIn } from './use-team-app-sign-in'

/** The server's own minimum (`TEAM_PASSWORD_MIN_LENGTH`), which refuses a shorter one anyway. */
const MIN_PASSWORD_LENGTH = 10
const EXAMPLE_ADDRESS = 'team.example.com'

export type TeamSignInFormProps = {
  /** A saved server to sign in to again, with its address. */
  again?: TeamSignInServer & { address: string }
  onSignedIn: () => void
  onBusyChange?: (busy: boolean) => void
  /** Gets the button that sends the form, for the caller to place. */
  actions: (submit: React.ReactNode, busy: boolean) => React.ReactNode
}

/** Signs in to a team server, or makes an account on it when the address is an invite link. */
export function TeamSignInForm({
  again,
  onSignedIn,
  onBusyChange,
  actions
}: TeamSignInFormProps): React.JSX.Element {
  const t = useTranslate()
  const id = React.useId()
  const [address, setAddress] = useState(() => again?.address ?? lastTeamServerAddress())
  const [name, setName] = useState('')
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [wrong, setWrong] = useState<{ field: TeamSignInField; text: string } | null>(null)
  // With an invite link, someone who has an account already signs in with it.
  const [hasAccount, setHasAccount] = useState(false)
  const { busy, outcome, clearOutcome, signIn } = useTeamAppSignIn({
    server: again,
    onSignedIn,
    onBusyChange,
    onAccountCreated: () => setHasAccount(true)
  })

  const parsed = parseTeamServerAddress(address)
  const invited = parsed.ok && parsed.invite !== null
  const joining = invited && !hasAccount

  const problem = wrong ?? (outcome?.kind === 'problem' ? outcome : null)
  const errorOf = (field: TeamSignInField): string | null =>
    problem?.field === field ? problem.text : null
  const addressField = useFieldError(errorOf('address'))
  const nameField = useFieldError(errorOf('name'))
  const emailField = useFieldError(errorOf('email'))
  const passwordField = useFieldError(errorOf('password'))

  const change = (set: (value: string) => void) => (event: React.ChangeEvent<HTMLInputElement>) => {
    set(event.target.value)
    setWrong(null)
    clearOutcome()
  }

  const firstProblem = (): typeof wrong => {
    if (!parsed.ok) {
      return { field: 'address', text: teamAddressProblem(parsed.problem, t) }
    }
    if (joining && !name.trim()) {
      return {
        field: 'name',
        text: t('settings.teamAccount.signIn.name.empty', 'Enter your name.')
      }
    }
    if (!email.trim()) {
      return {
        field: 'email',
        text: t('settings.teamAccount.signIn.email.empty', 'Enter your email.')
      }
    }
    if (!password) {
      return {
        field: 'password',
        text: t('settings.teamAccount.signIn.password.empty', 'Enter your password.')
      }
    }
    return joining && password.length < MIN_PASSWORD_LENGTH
      ? {
          field: 'password',
          text: t('settings.teamAccount.password.tooShort', 'Use at least {{count}} characters.', {
            count: MIN_PASSWORD_LENGTH
          })
        }
      : null
  }

  const submit = (): void => {
    const found = firstProblem()
    setWrong(found)
    if (!found && !busy) {
      void signIn({
        address,
        email: email.trim(),
        password,
        ...(joining ? { displayName: name.trim() } : {})
      })
    }
  }

  const submitButton = (
    <Button type="submit" size="sm" disabled={busy}>
      {busy ? <Loader2 className="animate-spin" /> : null}
      {joining
        ? t('settings.teamAccount.signIn.create', 'Create account')
        : t('settings.teamAccount.signIn.action', 'Sign in')}
    </Button>
  )

  return (
    <form
      noValidate
      className="space-y-4"
      onSubmit={(event) => {
        event.preventDefault()
        // React sends a portal's events to its parent, which can be another form.
        event.stopPropagation()
        submit()
      }}
    >
      {again ? null : (
        <div className="space-y-2">
          <Label htmlFor={`${id}-address`}>
            {t('settings.teamAccount.signIn.address.label', 'Server address or invite link')}
          </Label>
          <Input
            id={`${id}-address`}
            inputMode="url"
            autoFocus={!address}
            autoComplete="url"
            autoCapitalize="none"
            spellCheck={false}
            placeholder={EXAMPLE_ADDRESS}
            value={address}
            disabled={busy}
            onChange={change(setAddress)}
            {...addressField.props}
          />
          {addressField.hint}
          {invited && !addressField.hint ? (
            <p className="text-xs text-muted-foreground">
              {joining
                ? t(
                    'settings.teamAccount.signIn.invited',
                    'You have an invite to {{host}}. Choose the email and password for your new account.',
                    { host: parsed.host }
                  )
                : t('settings.teamAccount.signIn.invitedServer', 'Signing in to {{host}}.', {
                    host: parsed.host
                  })}{' '}
              <Button
                type="button"
                variant="link-underlined"
                size="inlineText"
                disabled={busy}
                onClick={() => {
                  setHasAccount(joining)
                  setWrong(null)
                  clearOutcome()
                }}
              >
                {joining
                  ? t('settings.teamAccount.signIn.haveAccount', 'I have an account')
                  : t('settings.teamAccount.signIn.noAccount', 'I need an account')}
              </Button>
            </p>
          ) : null}
        </div>
      )}
      {joining ? (
        <div className="space-y-2">
          <Label htmlFor={`${id}-name`}>
            {t('settings.teamAccount.signIn.name.label', 'Your name')}
          </Label>
          <Input
            id={`${id}-name`}
            autoComplete="name"
            maxLength={120}
            value={name}
            disabled={busy}
            onChange={change(setName)}
            {...nameField.props}
          />
          {nameField.hint}
        </div>
      ) : null}
      <div className="space-y-2">
        <Label htmlFor={`${id}-email`}>
          {t('settings.teamAccount.signIn.email.label', 'Email')}
        </Label>
        <Input
          id={`${id}-email`}
          type="email"
          autoFocus={Boolean(address)}
          autoComplete="username"
          spellCheck={false}
          value={email}
          disabled={busy}
          onChange={change(setEmail)}
          {...emailField.props}
        />
        {emailField.hint}
      </div>
      <div className="space-y-2">
        <Label htmlFor={`${id}-password`}>
          {t('settings.teamAccount.password.title', 'Password')}
        </Label>
        <Input
          id={`${id}-password`}
          type="password"
          autoComplete={joining ? 'new-password' : 'current-password'}
          value={password}
          disabled={busy}
          onChange={change(setPassword)}
          {...passwordField.props}
        />
        {passwordField.hint}
      </div>
      {problem?.field === null ? (
        <p role="alert" className="text-xs text-destructive">
          {problem.text}
        </p>
      ) : null}
      {outcome?.kind === 'edge-access' ? (
        <div role="alert" className="rounded-md border border-destructive/50 p-3 wrap-anywhere">
          <EdgeAccessRefusalNotice
            message={outcome.message}
            endpoint={outcome.endpoint}
            onChanged={submit}
          />
        </div>
      ) : null}
      {outcome?.kind === 'connection' ? (
        <RuntimeHostAccessFailureAlert
          id={`${id}-connection`}
          failure={outcome.failure}
          endpoint={parsed.ok ? parsed.host : null}
        />
      ) : null}
      {actions(submitButton, busy)}
    </form>
  )
}
