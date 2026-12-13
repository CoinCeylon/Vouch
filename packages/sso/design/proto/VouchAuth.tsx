import type { ReactNode } from 'react'
import { useProto, intentCopy, fmtClock, SITE } from './state'
import { Btn, Callout, Details, Icon, SiteChip, StatusIcon, VouchWordmark, type IconName } from './ui'

export function VouchShell({ children, wide, signingOut = false }: { children: ReactNode; wide?: boolean; signingOut?: boolean }) {
  const { s } = useProto()
  const label = s.intent === 'signin' ? 'Signing in to' : 'Verifying for'
  return (
    <div className="flex min-h-dvh flex-col bg-vouch-mist bg-[radial-gradient(60rem_30rem_at_50%_-10%,rgba(75,59,240,.10),transparent)]">
      <header className="flex items-center justify-between gap-3 px-5 py-4 @3xl:px-8">
        <VouchWordmark />
        {!signingOut && <span className="inline-flex items-center gap-2 text-[13px] text-vouch-ink/55">
          <span className="hidden @md:inline">{label}</span>
          <SiteChip label={SITE} />
        </span>}
      </header>
      <main className="flex flex-1 items-start justify-center px-4 pb-10 pt-2 @md:items-center @md:pt-0">
        <div className={`w-full ${wide ? 'max-w-[520px]' : 'max-w-[440px]'}`}>{children}</div>
      </main>
      <footer className="flex items-center justify-center gap-1.5 px-5 pb-5 text-[12px] text-vouch-ink/45">
        <Icon name="lock" className="size-3" /> {signingOut ? 'Your passkey stays on your device or password manager.' : `Vouch never shares your email or phone number with ${SITE}.`}
      </footer>
    </div>
  )
}

export function Card({ children, className = '' }: { children: ReactNode; className?: string }) {
  return <div className={`animate-rise rounded-[26px] bg-white p-6 shadow-[0_30px_70px_-35px_rgba(14,16,32,.35)] ring-1 ring-vouch-ink/[.06] @md:p-8 ${className}`}>{children}</div>
}

function H({ children, sub }: { children: ReactNode; sub?: ReactNode }) {
  return (
    <>
      <h1 className="text-[26px] font-semibold leading-[1.15] tracking-[-0.03em] text-vouch-ink">{children}</h1>
      {sub && <p className="mt-2.5 text-[15px] leading-relaxed text-vouch-ink/65">{sub}</p>}
    </>
  )
}

/* ---------- 2. Passkey ---------- */

function Passkey() {
  const { s, a } = useProto()
  if (s.passkey === 'created')
    return (
      <Card>
        <StatusIcon tone="green" icon="check" />
        <div className="mt-5">
          <H sub="It's saved to this device's password manager. Next time, you'll just confirm with your fingerprint, face, or screen lock.">Passkey created</H>
        </div>
        <Btn full size="lg" className="mt-7" iconRight="arrowRight" onClick={a.toConsent}>
          Continue
        </Btn>
      </Card>
    )
  if (s.passkey === 'failed')
    return (
      <Card>
        <StatusIcon tone="rose" icon="x" />
        <div className="mt-5">
          <H sub="The device prompt was closed or timed out. Nothing was saved, and nothing was shared with Fernpost.">The passkey didn't go through</H>
        </div>
        <div className="mt-7 flex flex-col gap-2">
          <Btn full size="lg" icon="refresh" onClick={a.passkeyStart}>Try again</Btn>
          <Btn full variant="ghost" icon="arrowLeft" onClick={() => a.backToSite('passkey')}>Back to Fernpost</Btn>
        </div>
      </Card>
    )

  const creating = !s.returning
  const waiting = s.passkey === 'prompt'
  return (
    <>
      <Card>
        <div className="relative grid size-14 place-items-center">
          {waiting && <span className="absolute inset-0 rounded-[18px] bg-vouch/30 animate-pulse-ring" />}
          <div className="relative grid size-14 place-items-center rounded-[18px] bg-vouch-ink text-vouch-lime">
            <Icon name={waiting ? 'fingerprint' : 'key'} className="size-7" sw={2} />
          </div>
        </div>
        <div className="mt-5">
          {waiting ? (
            <H sub="Look for a prompt from your browser or device. It sits on top of this page and asks for your fingerprint, face, or screen lock.">Waiting for your device…</H>
          ) : creating ? (
            <H sub="A passkey replaces a password. Your phone or computer unlocks it with your fingerprint, face, or screen lock. There's nothing to remember or type.">Create a passkey to continue</H>
          ) : (
            <H sub="Use the passkey you saved last time. Your device will ask you to confirm it's you.">Welcome back</H>
          )}
        </div>
        {!waiting && creating && (
          <ul className="mt-5 grid gap-2.5 text-[14px] text-vouch-ink/75">
            {(
              [
                ['shield', "Can't be phished or guessed"],
                ['phone', 'Stays on your device or password manager'],
                ['sparkle', 'No crypto wallet or app to install'],
              ] as [IconName, string][]
            ).map(([ic, t]) => (
              <li key={t} className="flex items-center gap-3">
                <span className="grid size-7 place-items-center rounded-lg bg-vouch-mist text-vouch"><Icon name={ic} className="size-3.5" /></span>
                {t}
              </li>
            ))}
          </ul>
        )}
        <div className="mt-7 flex flex-col gap-2">
          <Btn full size="lg" icon={waiting ? undefined : 'fingerprint'} loading={waiting} onClick={a.passkeyStart}>
            {waiting ? 'Waiting for device' : creating ? 'Create a passkey' : 'Use a passkey'}
          </Btn>
          {!waiting && (
            <Btn full variant="ghost" onClick={() => a.setReturning(!s.returning)}>
              {creating ? 'I already have a passkey' : 'New here? Create a passkey'}
            </Btn>
          )}
          {waiting && (
            <Btn full variant="ghost" onClick={a.passkeyCancel}>Cancel</Btn>
          )}
        </div>
        {!waiting && (
          <div className="mt-5">
            <Details summary="What is a passkey?">
              A passkey is a secure sign-in key made by your device. Your fingerprint or face never leaves your device; it just unlocks the key. Vouch uses it to give each website a different account ID, so sites can't connect you across the web.
            </Details>
          </div>
        )}
      </Card>
      
    </>
  )
}

/* ---------- 3. Consent ---------- */

function Row({ icon, title, body, tone }: { icon: IconName; title: string; body: string; tone: 'share' | 'private' }) {
  return (
    <li className="flex gap-3 py-3">
      <span className={`grid size-9 shrink-0 place-items-center rounded-xl ${tone === 'share' ? 'bg-vouch/10 text-vouch' : 'bg-[#EEF6E0] text-[#4D7A12]'}`}>
        <Icon name={icon} className="size-[18px]" />
      </span>
      <div className="min-w-0">
        <p className="text-[14.5px] font-medium text-vouch-ink">{title}</p>
        <p className="mt-0.5 text-[13px] leading-snug text-vouch-ink/55">{body}</p>
      </div>
    </li>
  )
}

function Consent() {
  const { s, a } = useProto()
  const c = intentCopy[s.intent]
  const share = [
    { icon: 'user' as IconName, title: `A ${SITE}-only account ID`, body: 'A different ID for every site, so sites can’t link your accounts together.' },
    ...(s.intent === 'signin'
      ? []
      : [{ icon: (s.intent === 'phone' ? 'phone' : 'mail') as IconName, title: s.intent === 'email_domain' ? 'Confirmation that your email meets the domain policy' : `Confirmation that you control ${s.intent === 'email' ? 'an email address' : 'a phone number'}`, body: 'Just a yes. Checked by a separate issuer with a one-time code.' }]),
  ]
  const keep = [
    ...(s.intent === 'signin'
      ? [{ icon: 'mail' as IconName, title: 'Your email and phone number', body: 'Not requested and never shared.' }]
      : [{ icon: (s.intent === 'phone' ? 'phone' : 'mail') as IconName, title: `Your ${c.contact}`, body: `Goes only to the issuer to send your code. ${SITE} never sees it.` }]),
    { icon: 'fingerprint' as IconName, title: 'Your passkey and biometrics', body: 'They never leave your device.' },
    { icon: 'globe' as IconName, title: 'Where else you use Vouch', body: 'Other sites see different, unrelated IDs.' },
  ]
  return (
    <Card>
      <div className="flex items-center gap-2">
        <SiteChip label={SITE} />
        <span className="text-[13px] text-vouch-ink/50">is asking</span>
      </div>
      <div className="mt-4">
        <H>{s.intent === 'signin' ? `Sign in to ${SITE}?` : `Let ${SITE} confirm your ${c.noun}?`}</H>
      </div>
      <div className="mt-5">
        <p className="text-[11.5px] font-semibold uppercase tracking-[0.12em] text-vouch-ink/45">{SITE} will receive</p>
        <ul className="divide-y divide-vouch-ink/[.07]">{share.map((r) => <Row key={r.title} {...r} tone="share" />)}</ul>
      </div>
      <div className="mt-3 rounded-2xl bg-[#F7FBEF] px-4 pt-3 ring-1 ring-inset ring-[#9BBF5A]/25">
        <p className="inline-flex items-center gap-1.5 text-[11.5px] font-semibold uppercase tracking-[0.12em] text-[#4D7A12]"><Icon name="lock" className="size-3" />Stays private</p>
        <ul className="divide-y divide-[#9BBF5A]/20">{keep.map((r) => <Row key={r.title} {...r} tone="private" />)}</ul>
      </div>
      <div className="mt-7 grid grid-cols-[1fr_1.6fr] gap-2">
        <Btn variant="secondary" size="lg" onClick={() => a.backToSite('denied')}>Deny</Btn>
        <Btn size="lg" onClick={a.allow}>{s.intent === 'signin' ? 'Allow' : `Allow and verify`}</Btn>
      </div>
    </Card>
  )
}

/* ---------- 4. Launch / waiting / expired ---------- */

function Launch() {
  const { s, a } = useProto()
  const c = intentCopy[s.intent]
  const why = s.intent === 'email_domain' ? 'to check domain eligibility' : s.intent === 'email' ? 'to keep its weekly discussion free of throwaway accounts' : 'to make sure each event RSVP belongs to a real person'
  const steps = [`Enter your ${c.contact} in Vouch Wallet`, 'Type the six-digit code the issuer sends you', 'Vouch records a private proof for you']
  return (
    <Card>
      <StatusIcon tone="ink" icon={s.intent === 'phone' ? 'phone' : 'mail'} />
      <div className="mt-5">
        <H sub={<>{SITE} asked {s.intent === 'email_domain' ? 'the Domain Policy Issuer to check your email address' : `to confirm you control ${s.intent === 'email' ? 'an email address' : 'a phone number'}`}, {why}. It won't see the {c.contact} itself.</>}>
          Verify your {c.noun} in Vouch Wallet
        </H>
      </div>
      <ol className="mt-6 space-y-3">
        {steps.map((t, i) => (
          <li key={t} className="flex items-center gap-3 text-[14.5px] text-vouch-ink/80">
            <span className="grid size-7 shrink-0 place-items-center rounded-full bg-vouch-mist font-mono text-[12px] font-semibold text-vouch">{i + 1}</span>
            {t}
          </li>
        ))}
      </ol>
      <p className="mt-5 flex items-center gap-1.5 text-[13px] text-vouch-ink/50"><Icon name="clock" className="size-3.5" />Takes about two minutes. No wallet, funds, or setup.</p>
      <div className="mt-6 flex flex-col gap-2">
        <Btn full size="lg" iconRight="external" onClick={a.openWallet}>Open Vouch Wallet</Btn>
        <p className="text-center text-[12px] text-vouch-ink/45">Opens in a new tab. This tab will wait for you.</p>
        <Btn full variant="ghost" onClick={() => a.backToSite('cancelled')}>Cancel verification</Btn>
      </div>
    </Card>
  )
}

function Waiting() {
  const { s, a, clock } = useProto()
  const c = intentCopy[s.intent]
  return (
    <Card>
      <div className="relative mx-auto grid size-24 place-items-center">
        <span className="absolute inset-0 rounded-full border border-dashed border-vouch/30" />
        <span className="absolute inset-0 animate-orbit">
          <span className="absolute -top-1 left-1/2 size-2.5 -translate-x-1/2 rounded-full bg-vouch shadow-[0_0_0_4px_rgba(75,59,240,.15)]" />
        </span>
        <span className="grid size-14 place-items-center rounded-[18px] bg-vouch-ink text-vouch-lime"><Icon name="wallet" className="size-7" /></span>
      </div>
      <div className="mt-6 text-center">
        <H sub={<>Finish checking your {c.contact} in the Vouch Wallet tab. <strong className="font-semibold text-vouch-ink">This page finishes automatically</strong> once your verification is confirmed. You don't need to come back and click anything.</>}>
          Waiting for verification
        </H>
      </div>
      <div className="mt-5 flex items-center justify-center gap-2 text-[13px] text-vouch-ink/55">
        <span className="relative flex size-2"><span className="absolute inset-0 animate-ping rounded-full bg-emerald-400/70" /><span className="relative size-2 rounded-full bg-emerald-500" /></span>
        Listening for confirmation · {fmtClock(s.deadline - clock)} left
      </div>
      {s.checkNote === 'pending' && (
        <Callout className="mt-5" title="Not confirmed yet">Keep going in the wallet. We'll keep watching and move on as soon as it's done.</Callout>
      )}
      <div className="mt-6 flex flex-col gap-2">
        <Btn full size="lg" variant="dark" iconRight="external" onClick={a.reopenWallet}>Go to Vouch Wallet tab</Btn>
        <Btn full variant="secondary" icon={s.checkNote === 'checking' ? undefined : 'refresh'} loading={s.checkNote === 'checking'} onClick={a.checkVerification}>
          {s.checkNote === 'checking' ? 'Checking…' : 'Check verification'}
        </Btn>
        <Btn full variant="ghost" onClick={() => a.backToSite('cancelled')}>Cancel verification</Btn>
      </div>
    </Card>
  )
}

function Finishing() {
  return (
    <Card className="text-center">
      <StatusIcon tone="green" icon="check" className="mx-auto" />
      <div className="mt-5">
        <H sub="Your verification was confirmed. Taking you back to Fernpost…">All set</H>
      </div>
      <div className="mx-auto mt-6 h-1 w-40 overflow-hidden rounded-full bg-vouch-ink/10">
        <div className="h-full w-full shimmer-bar animate-shimmer" />
      </div>
    </Card>
  )
}

function Expired() {
  const { a } = useProto()
  return (
    <Card>
      <StatusIcon tone="amber" icon="hourglass" />
      <div className="mt-5">
        <H sub="Verification requests last five minutes to keep them secure. Nothing was shared with Fernpost. Start again from the site to get a fresh request. Your passkey is still saved.">This request expired</H>
      </div>
      <Btn full size="lg" className="mt-7" icon="arrowLeft" onClick={a.startAgain}>Start again from Fernpost</Btn>
    </Card>
  )
}

export default function VouchAuth() {
  const { s } = useProto()
  const key = `${s.origin}-${s.passkey}-${s.returning}`
  return (
    <VouchShell wide={s.origin === 'consent'}>
      <div key={key}>
        {s.origin === 'passkey' && <Passkey />}
        {s.origin === 'consent' && <Consent />}
        {s.origin === 'launch' && <Launch />}
        {s.origin === 'waiting' && <Waiting />}
        {s.origin === 'finishing' && <Finishing />}
        {s.origin === 'expired' && <Expired />}
      </div>
    </VouchShell>
  )
}
