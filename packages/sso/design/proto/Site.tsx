import { useState } from 'react'
import hero from '../assets/hero.jpg'
import { useProto, type FailReason, type Intent } from './state'
import { FernMark, Icon, VouchMark, type IconName } from './ui'

const options: { intent: Intent; icon: IconName; title: string; body: string }[] = [
  { intent: 'signin', icon: 'key', title: 'Sign in', body: 'Use a passkey. No password, no new account form.' },
  { intent: 'email', icon: 'mail', title: 'Verify email', body: 'Unlock the weekly letter discussion. We never see the address.' },
  { intent: 'email_domain', icon: 'mail', title: 'Verify approved email domain', body: 'Check eligibility with the Domain Policy Issuer.' },
  { intent: 'phone', icon: 'phone', title: 'Verify phone', body: 'Required to RSVP for in-person events. We never see the number.' },
]

const failCopy: Record<FailReason, { title: string; body: string }> = {
  denied: { title: 'You chose not to share', body: 'You declined the request in Vouch, so nothing was sent to Fernpost. You can try again whenever you like.' },
  cancelled: { title: 'Verification was cancelled', body: "The check didn't finish, so you're still signed out. Nothing was shared with Fernpost." },
  passkey: { title: "Sign-in didn't go through", body: 'The passkey prompt was closed or failed. Nothing was saved or shared.' },
  expired: { title: 'That request expired', body: 'Verification requests last five minutes. Start again to get a fresh one.' },
}

function Header() {
  const { s, a } = useProto()
  return (
    <header className="sticky top-0 z-10 border-b border-fern-ink/10 bg-fern-paper/90 backdrop-blur">
      <div className="mx-auto flex max-w-6xl items-center justify-between gap-4 px-5 py-3.5 @3xl:px-10">
        <div className="flex items-center gap-2.5">
          <FernMark className="size-8" />
          <span className="font-serif text-[26px] leading-none tracking-tight text-fern-ink">Fernpost</span>
        </div>
        <nav className="hidden items-center gap-7 text-[14px] text-fern-ink/70 @2xl:flex" aria-label="Site">
          <span>The Letter</span>
          <span>Book club</span>
          <span>Events</span>
        </nav>
        {s.site === 'signedIn' ? (
          <button onClick={a.signOut} className="inline-flex items-center gap-2 rounded-full border border-fern-ink/15 py-1 pl-1 pr-3 text-[13px] text-fern-ink hover:bg-fern-ink/5">
            <span className="grid size-7 place-items-center rounded-full bg-fern-sage text-white">
              <Icon name="user" className="size-4" />
            </span>
            Sign out
          </button>
        ) : (
          <button onClick={() => a.startFlow('signin')} className="rounded-full bg-fern-ink px-4 py-2 text-[13.5px] font-medium text-fern-paper hover:bg-black">
            Sign in
          </button>
        )}
      </div>
    </header>
  )
}

function VouchButton({ intent, icon, title, body, primary }: { intent: Intent; icon: IconName; title: string; body: string; primary?: boolean }) {
  const { a } = useProto()
  return (
    <button
      onClick={() => a.startFlow(intent)}
      className={`group flex w-full items-center gap-3.5 rounded-2xl p-3.5 text-left transition-all ${primary ? 'bg-fern-ink text-fern-paper hover:bg-black' : 'bg-white text-fern-ink ring-1 ring-fern-ink/10 hover:ring-fern-ink/30'}`}
    >
      <span className={`grid size-10 place-items-center rounded-xl ${primary ? 'bg-white/10' : 'bg-fern-cream'}`}>
        <Icon name={icon} className="size-5" />
      </span>
      <span className="min-w-0 flex-1">
        <span className="block text-[15px] font-semibold">{title}</span>
        <span className={`block text-[13px] leading-snug ${primary ? 'text-fern-paper/65' : 'text-fern-ink/60'}`}>{body}</span>
      </span>
      <Icon name="arrowRight" className="size-4 opacity-50 transition-transform group-hover:translate-x-0.5 group-hover:opacity-100" />
    </button>
  )
}

function SignedOut() {
  const { s, a } = useProto()
  const fail = s.site === 'failed' ? failCopy[s.failReason] : null
  return (
    <section className="mx-auto grid max-w-6xl gap-10 px-5 py-10 @3xl:grid-cols-[1.15fr_1fr] @3xl:px-10 @3xl:py-16">
      <div className="flex flex-col justify-center">
        <p className="text-[12px] font-semibold uppercase tracking-[0.18em] text-fern-clay">A reading club for slow Sundays</p>
        <h1 className="mt-4 font-serif text-[52px] leading-[0.95] tracking-[-0.02em] text-fern-ink @xl:text-[72px]">
          Slow reading,
          <br />
          <em className="text-fern-sage">good company.</em>
        </h1>
        <p className="mt-5 max-w-md text-[16px] leading-relaxed text-fern-ink/70">
          One book a month, a weekly letter, and small gatherings in six cities. Join with a passkey and keep your inbox to yourself.
        </p>
        <div className="mt-8 overflow-hidden rounded-[28px]">
          <img src={hero} alt="An open book and a cup of tea beside pressed fern leaves" className="aspect-[16/10] w-full object-cover" />
        </div>
      </div>

      <div className="flex flex-col justify-center">
        <div className="rounded-[28px] bg-fern-cream p-5 @md:p-7">
          {fail && (
            <div role="alert" className="mb-5 animate-rise rounded-2xl bg-white p-4 ring-1 ring-fern-clay/30">
              <div className="flex gap-3">
                <span className="grid size-9 shrink-0 place-items-center rounded-full bg-[#F6E2D8] text-fern-clay">
                  <Icon name={s.failReason === 'denied' ? 'ban' : 'alert'} className="size-[18px]" />
                </span>
                <div className="min-w-0">
                  <p className="font-semibold text-fern-ink">{fail.title}</p>
                  <p className="mt-1 text-[13.5px] leading-relaxed text-fern-ink/65">{fail.body}</p>
                  <div className="mt-3 flex flex-wrap gap-2">
                    <button onClick={() => a.startFlow(s.intent)} className="rounded-full bg-fern-ink px-3.5 py-1.5 text-[13px] font-medium text-fern-paper">
                      Try again
                    </button>
                    <button onClick={a.signOut} className="rounded-full px-3.5 py-1.5 text-[13px] font-medium text-fern-ink/70 hover:bg-fern-ink/5">
                      Back to Fernpost
                    </button>
                  </div>
                </div>
              </div>
            </div>
          )}
          <h2 className="font-serif text-[34px] leading-none text-fern-ink">Join the club</h2>
          <p className="mt-2 text-[14px] text-fern-ink/65">Choose what you'd like to do. Each option opens Vouch in this tab.</p>
          <div className="mt-5 space-y-2.5">
            {options.filter((o) => o.intent !== 'email_domain' || s.domainVerification).map((o, i) => (
              <VouchButton key={o.intent} {...o} primary={i === 0} />
            ))}
          </div>
          <div className="mt-5 flex items-start gap-2.5 border-t border-fern-ink/10 pt-4 text-[12.5px] leading-relaxed text-fern-ink/60">
            <VouchMark className="mt-0.5 size-5" />
            <p>
              Secured by <strong className="font-semibold text-fern-ink">Vouch</strong>. Fernpost gets a private account ID and, if you verify, a yes-or-no confirmation. Never your email or phone number.
            </p>
          </div>
        </div>
      </div>
    </section>
  )
}

const unlocked: Record<Intent, { badge: string; icon: IconName; title: string; perks: string[] }> = {
  signin: { badge: 'Signed in with passkey', icon: 'key', title: 'Welcome to Fernpost', perks: ['Save books to your shelf', 'Read the full archive of the Letter'] },
  email_domain: { badge: 'Email domain eligibility verified', icon: 'mail', title: 'Domain eligibility confirmed', perks: [] },
  email: { badge: 'Email control verified', icon: 'mail', title: "You're in the discussion", perks: ['Comment on the weekly Letter', 'Save books to your shelf', 'Read the full archive'] },
  phone: { badge: 'Phone control verified', icon: 'phone', title: 'Event RSVPs unlocked', perks: ['RSVP to gatherings in six cities', 'Save books to your shelf', 'Read the full archive'] },
}

function SignedIn() {
  const { s, a } = useProto()
  const kind = s.signedInAs ?? 'signin'
  const u = unlocked[kind]
  const [copied, setCopied] = useState(false)
  const accountId = s.subject
  return (
    <section className="mx-auto max-w-6xl px-5 py-10 @3xl:px-10 @3xl:py-14">
      {s.justVerified && (
        <div role="status" className="mb-6 flex animate-rise items-center gap-3 rounded-2xl bg-fern-ink px-4 py-3 text-fern-paper">
          <VouchMark className="size-6" />
          <p className="flex-1 text-[14px]">{kind === 'signin' ? 'Signed in with Vouch.' : 'Verification confirmed by Vouch. You were returned here automatically.'}</p>
          <button onClick={a.dismissToast} aria-label="Dismiss" className="grid size-7 place-items-center rounded-lg hover:bg-white/10">
            <Icon name="x" className="size-4" />
          </button>
        </div>
      )}
      <div className="grid gap-6 @3xl:grid-cols-[1.4fr_1fr]">
        <div className="rounded-[28px] bg-fern-cream p-6 @md:p-9">
          <span className="inline-flex items-center gap-1.5 rounded-full bg-white px-3 py-1 text-[12.5px] font-semibold text-fern-ink ring-1 ring-fern-ink/10">
            <span className="grid size-4 place-items-center rounded-full bg-fern-sage text-white">
              <Icon name="check" className="size-2.5" sw={3.5} />
            </span>
            {u.badge}
          </span>
          <h1 className="mt-5 font-serif text-[48px] leading-[0.95] text-fern-ink @xl:text-[60px]">{u.title}</h1>
          <ul className="mt-6 space-y-2.5">
            {u.perks.map((p) => (
              <li key={p} className="flex items-center gap-3 text-[15px] text-fern-ink/80">
                <Icon name="check" className="size-4 text-fern-sage" sw={2.5} />
                {p}
              </li>
            ))}
          </ul>
          {kind === 'signin' && (
            <div className="mt-7 flex flex-wrap gap-2">
              <button onClick={() => a.startFlow('email')} className="rounded-full bg-fern-ink px-4 py-2 text-[13.5px] font-medium text-fern-paper">Verify email to comment</button>
              <button onClick={() => a.startFlow('phone')} className="rounded-full px-4 py-2 text-[13.5px] font-medium text-fern-ink ring-1 ring-fern-ink/20">Verify phone for events</button>
            </div>
          )}
        </div>
        <aside className="flex flex-col gap-4">
          <div className="rounded-[24px] bg-white p-5 ring-1 ring-fern-ink/10">
            <p className="text-[12px] font-semibold uppercase tracking-[0.14em] text-fern-ink/50">What Fernpost knows</p>
            <dl className="mt-4 space-y-3.5 text-[14px]">
              <div className="flex items-center justify-between gap-3">
                <dt className="text-fern-ink/60">Signed in</dt>
                <dd className="font-medium text-fern-ink">Yes, with a passkey</dd>
              </div>
              {kind !== 'signin' && (
                <div className="flex items-center justify-between gap-3">
                  <dt className="text-fern-ink/60">{kind === 'email' ? 'Controls an email' : kind === 'email_domain' ? 'Email domain' : 'Controls a phone'}</dt>
                  <dd className="inline-flex items-center gap-1.5 font-medium text-fern-sage">
                    <Icon name="shieldCheck" className="size-4" /> {kind === 'email_domain' ? 'Approved' : 'Verified'}
                  </dd>
                </div>
              )}
              {kind !== 'signin' && (
                <div className="flex items-center justify-between gap-3">
                  <dt className="text-fern-ink/60">{kind === 'email' || kind === 'email_domain' ? 'Email address' : 'Phone number'}</dt>
                  <dd className="inline-flex items-center gap-1.5 text-fern-ink/50">
                    <Icon name="lock" className="size-3.5" /> Not shared
                  </dd>
                </div>
              )}
            </dl>
          </div>
          <div className="rounded-[24px] p-5 ring-1 ring-fern-ink/10">
            <p className="text-[12px] text-fern-ink/50">Account ID (only used by Fernpost)</p>
            <div className="mt-1.5 flex items-center justify-between gap-2">
              <code className="truncate font-mono text-[12.5px] text-fern-ink/70">{accountId}</code>
              <button
                onClick={() => {
                  navigator.clipboard?.writeText(accountId).catch(() => {})
                  setCopied(true)
                  setTimeout(() => setCopied(false), 1400)
                }}
                className="inline-flex items-center gap-1 rounded-lg px-2 py-1 text-[12px] text-fern-ink/60 hover:bg-fern-ink/5"
              >
                <Icon name={copied ? 'check' : 'copy'} className="size-3.5" />
                {copied ? 'Copied' : 'Copy'}
              </button>
            </div>
          </div>
        </aside>
      </div>
    </section>
  )
}

export default function Site() {
  const { s } = useProto()
  return (
    <div className="min-h-full bg-fern-paper font-sans text-fern-ink">
      <Header />
      <div key={`${s.site}-${s.failReason}`} className="animate-rise">
        {s.site === 'signedIn' ? <SignedIn /> : <SignedOut />}
      </div>
      <footer className="mx-auto max-w-6xl px-5 pb-10 text-[12px] text-fern-ink/40 @3xl:px-10">Fernpost is a fictional demo website for the Vouch P6 prototype.</footer>
    </div>
  )
}
