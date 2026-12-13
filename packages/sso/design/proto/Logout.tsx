import { useProto } from './state'
import { Card, VouchShell } from './VouchAuth'
import { Btn, StatusIcon } from './ui'

export default function Logout() {
  const { s } = useProto()
  const confirming = s.logoutState === 'confirm'
  const kept = s.logoutState === 'kept'
  const title = confirming ? 'Sign out of Vouch?' : kept ? 'You’re still signed in to Vouch' : 'You’re signed out of Vouch'
  return (
    <VouchShell signingOut>
      <Card>
        <StatusIcon tone={confirming ? 'violet' : 'green'} icon={confirming ? 'logout' : 'check'} />
        <h1 className="mt-5 text-[26px] font-semibold leading-[1.15] tracking-[-0.03em] text-vouch-ink">{title}</h1>
        <p className="mt-2.5 text-[15px] leading-relaxed text-vouch-ink/65">
          {confirming
            ? 'Ending your Vouch session means you’ll need to sign in again when a site asks you to use Vouch.'
            : kept ? 'You can close this tab and continue using Vouch.'
              : 'You can close this tab. Use your passkey the next time you sign in.'}
        </p>
        {confirming && s.logoutClient && (
          <p className="mt-4 text-[13px] text-vouch-ink/55">Requested by {s.logoutClient}</p>
        )}
        {confirming && (
          <div className="mt-7 flex flex-col gap-2">
            <Btn full size="lg" type="submit" form="op.logoutForm" name="logout" value="yes" icon="logout">Sign out</Btn>
            <Btn full size="lg" variant="secondary" type="submit" form="op.logoutForm">Keep Vouch signed in</Btn>
          </div>
        )}
      </Card>
    </VouchShell>
  )
}
