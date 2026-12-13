import { useRef, useState, type ClipboardEvent, type KeyboardEvent, type ReactNode } from 'react'
import { useProto, contactOf, intentCopy, REQUEST_MS, SITE, type ProofStage, type RecoveryKind } from './state'
import { Btn, Callout, Details, Icon, SiteChip, Spinner, StatusIcon, TimerRing, VouchWordmark, type IconName } from './ui'

const countries = [
  { code: '+94', name: 'Sri Lanka', flag: 'LK', ex: '77 123 4567' },
  { code: '+44', name: 'United Kingdom', flag: 'GB', ex: '7700 900123' },
  { code: '+1', name: 'United States', flag: 'US', ex: '415 555 0142' },
  { code: '+49', name: 'Germany', flag: 'DE', ex: '1512 3456789' },
  { code: '+81', name: 'Japan', flag: 'JP', ex: '90 1234 5678' },
  { code: '+91', name: 'India', flag: 'IN', ex: '98765 43210' },
]

const steps = ['Contact', 'Code', 'Prove', 'Done'] as const
function stepIndex(w: string) {
  return { contact: 0, code: 1, ready: 2, proving: 2, lace: 2, recovery: 2, success: 3 }[w] ?? 0
}

function Shell({ children }: { children: ReactNode }) {
  const { s, clock } = useProto()
  const idx = stepIndex(s.wallet)
  const showTimer = s.wallet !== 'success' && !(s.wallet === 'recovery' && s.recovery === 'expired')
  const c = intentCopy[s.intent]
  return (
    <div className="flex min-h-dvh flex-col bg-[#F6F5FA]">
      <header className="bg-vouch-ink text-white">
        <div className="mx-auto flex max-w-3xl items-center justify-between gap-3 px-5 py-3.5">
          <VouchWordmark sub="Wallet" dark />
          {showTimer && <TimerRing remaining={s.deadline - clock} total={REQUEST_MS} dark />}
        </div>
        <div className="mx-auto flex max-w-3xl flex-wrap items-center gap-x-3 gap-y-2 px-5 pb-4">
          <SiteChip className="!bg-white/10 !text-white !ring-white/15" />
          <span className="text-[13px] text-white/60">
            asked to verify your <span className="font-medium text-white">{c.contact || 'account'}</span>
          </span>
          <span className="ml-auto hidden font-mono text-[11px] text-white/35 @md:inline">Request {s.requestLabel}</span>
        </div>
      </header>
      <div className="mx-auto w-full max-w-3xl px-5 pt-5">
        <ol className="grid grid-cols-4 gap-1.5" aria-label="Progress">
          {steps.map((t, i) => (
            <li key={t} className="min-w-0" aria-current={i === idx ? 'step' : undefined}>
              <div className={`h-1 rounded-full transition-colors duration-500 ${i < idx ? 'bg-vouch' : i === idx ? 'bg-vouch/60' : 'bg-vouch-ink/10'}`} />
              <p className={`mt-1.5 truncate text-[11.5px] font-medium ${i <= idx ? 'text-vouch-ink' : 'text-vouch-ink/35'}`}>{t}</p>
            </li>
          ))}
        </ol>
      </div>
      <main className="mx-auto flex w-full max-w-3xl flex-1 justify-center px-4 pb-10 pt-5">
        <div className="w-full max-w-[480px]">{children}</div>
      </main>
    </div>
  )
}

function Panel({ children, className = '' }: { children: ReactNode; className?: string }) {
  return <div className={`animate-rise rounded-[24px] bg-white p-6 ring-1 ring-vouch-ink/[.07] shadow-[0_24px_60px_-36px_rgba(14,16,32,.4)] @md:p-7 ${className}`}>{children}</div>
}

function Title({ children, sub }: { children: ReactNode; sub?: ReactNode }) {
  return (
    <>
      <h1 className="text-[24px] font-semibold leading-tight tracking-[-0.03em]">{children}</h1>
      {sub && <p className="mt-2 text-[14.5px] leading-relaxed text-vouch-ink/60">{sub}</p>}
    </>
  )
}

/* ---------- 5. Contact ---------- */

function Contact() {
  const { s, a } = useProto()
  const phone = s.intent === 'phone'
  const country = countries.find((c) => c.code === s.country) ?? countries[0]
  const domainDenied = s.contactState === 'domain_denied'
  const invalid = domainDenied || s.contactState === 'invalid'
  const sending = s.contactState === 'sending'
  return (
    <Panel>
      <Title sub={`We'll send a six-digit code to make sure it's yours.`}>{phone ? "What's your phone number?" : "What's your email address?"}</Title>
      {s.intent === 'email_domain' && (
        <Callout tone="info" className="mt-5" title="Demo: the approved domain is example.test">
          Try <strong className="font-semibold">person@example.test</strong> to pass. Try another domain, like <strong className="font-semibold">person@other.test</strong>, to see it refused.
        </Callout>
      )}
      <form
        className="mt-6"
        noValidate
        onSubmit={(e) => {
          e.preventDefault()
          a.sendCode()
        }}
      >
        <label htmlFor="contact" className="text-[13px] font-medium text-vouch-ink/75">
          {phone ? 'Mobile number' : 'Email address'}
        </label>
        <div className={`mt-1.5 flex overflow-hidden rounded-2xl bg-white ring-1 transition-shadow focus-within:ring-2 ${invalid ? 'ring-rose-400 focus-within:ring-rose-500' : 'ring-vouch-ink/15 focus-within:ring-vouch'}`}>
          {phone && (
            <div className="relative border-r border-vouch-ink/10">
              <select
                aria-label="Country code"
                value={s.country}
                onChange={(e) => a.setField({ country: e.target.value })}
                className="h-13 appearance-none bg-vouch-mist/60 pl-3.5 pr-8 text-[15px] font-medium tabular-nums outline-none"
              >
                {countries.map((c) => (
                  <option key={c.code} value={c.code}>
                    {c.flag} {c.code}
                  </option>
                ))}
              </select>
              <Icon name="chevronDown" className="pointer-events-none absolute right-2.5 top-1/2 size-3.5 -translate-y-1/2 text-vouch-ink/45" />
            </div>
          )}
          <input
            id="contact"
            autoFocus
            type={phone ? 'tel' : 'email'}
            inputMode={phone ? 'tel' : 'email'}
            autoComplete={phone ? 'tel-national' : 'email'}
            placeholder={phone ? country.ex : 'you@example.com'}
            value={phone ? s.phone : s.email}
            onChange={(e) => a.setField(phone ? { phone: e.target.value } : { email: e.target.value })}
            aria-invalid={invalid}
            aria-describedby="contact-help"
            disabled={sending}
            className="h-13 min-w-0 flex-1 bg-transparent px-4 text-[16px] tabular-nums outline-none placeholder:text-vouch-ink/30"
          />
        </div>
        <p id="contact-help" className={`mt-2 text-[13px] ${invalid ? 'text-rose-600' : 'text-vouch-ink/50'}`} role={invalid ? 'alert' : undefined}>
          {domainDenied ? 'Use an email address from an approved domain.' : invalid
            ? phone
              ? `Enter a mobile number without the country code, like ${country.ex}.`
              : 'That doesn’t look like an email address. Check for a missing @ or domain.'
            : phone
              ? `Example for ${country.name}: ${country.code} ${country.ex}`
              : s.intent === 'email_domain' ? 'Use an address from an approved domain.' : 'Use an address you can open right now.'}
        </p>

        {s.contactState === 'failed' && (
          <Callout tone="error" className="mt-4" title="We couldn't send the code">
            The issuer didn't respond. Your {phone ? 'number' : 'address'} wasn't stored. Check it and try again.
          </Callout>
        )}

        <Callout tone="private" className="mt-5" icon="lock" title={`Goes only to the issuer, not ${SITE}`}>
          {s.intent === 'email_domain' ? 'Domain Policy Issuer' : 'Relay Issuer'} uses your {phone ? 'number' : 'address'} to send the code and issue a credential. {SITE} only learns that the check passed.
        </Callout>

        <Btn type="submit" full size="lg" className="mt-6" loading={sending}>
          {sending ? 'Sending code…' : s.contactState === 'failed' ? 'Try sending again' : 'Send code'}
        </Btn>
      </form>
    </Panel>
  )
}

/* ---------- 6. Code ---------- */

function CodeInput({ value, onChange, error, disabled, onComplete }: { value: string; onChange: (v: string) => void; error: boolean; disabled: boolean; onComplete: () => void }) {
  const refs = useRef<(HTMLInputElement | null)[]>([])
  const digits = Array.from({ length: 6 }, (_, i) => value[i] ?? '')
  const setAt = (i: number, d: string) => {
    const arr = [...digits]
    arr[i] = d
    onChange(arr.join('').slice(0, 6))
  }
  const fill = (raw: string, from = 0) => {
    const clean = raw.replace(/\D/g, '').slice(0, 6 - from)
    if (!clean) return
    const arr = [...digits]
    clean.split('').forEach((d, k) => (arr[from + k] = d))
    const next = arr.join('')
    onChange(next)
    refs.current[Math.min(5, from + clean.length)]?.focus()
    if (next.replace(/\D/g, '').length === 6) setTimeout(onComplete, 50)
  }
  return (
    <div className="grid grid-cols-6 gap-2" role="group" aria-label="Six-digit code">
      {digits.map((d, i) => (
        <input
          key={i}
          ref={(el) => {
            refs.current[i] = el
          }}
          value={d}
          disabled={disabled}
          inputMode="numeric"
          autoComplete={i === 0 ? 'one-time-code' : 'off'}
          aria-label={`Digit ${i + 1}`}
          autoFocus={i === 0}
          maxLength={i === 0 ? 6 : 1}
          onChange={(e) => {
            const v = e.target.value.replace(/\D/g, '')
            if (v.length > 1) return fill(v, i)
            setAt(i, v)
            if (v && i < 5) refs.current[i + 1]?.focus()
            if (v && i === 5 && digits.slice(0, 5).every(Boolean)) setTimeout(onComplete, 50)
          }}
          onKeyDown={(e: KeyboardEvent<HTMLInputElement>) => {
            if (e.key === 'Backspace' && !d && i > 0) refs.current[i - 1]?.focus()
            if (e.key === 'ArrowLeft' && i > 0) refs.current[i - 1]?.focus()
            if (e.key === 'ArrowRight' && i < 5) refs.current[i + 1]?.focus()
          }}
          onPaste={(e: ClipboardEvent<HTMLInputElement>) => {
            e.preventDefault()
            fill(e.clipboardData.getData('text'), 0)
          }}
          className={`aspect-[4/5] w-full min-w-0 rounded-2xl bg-white text-center font-mono text-[26px] font-semibold tabular-nums outline-none ring-1 transition-all focus:ring-2 disabled:opacity-60 @md:text-[30px] ${
            error ? 'text-rose-700 ring-rose-300 focus:ring-rose-500' : d ? 'ring-vouch/40 focus:ring-vouch' : 'ring-vouch-ink/15 focus:ring-vouch'
          }`}
        />
      ))}
    </div>
  )
}

function Code() {
  const { s, a } = useProto()
  const [pasteNote, setPasteNote] = useState('')
  const phone = s.intent === 'phone'
  const verifying = s.codeState === 'verifying'
  const err = s.codeState === 'incorrect' || s.codeState === 'expired'
  const latest = s.messages.find((m) => m.to === contactOf(s))
  const paste = async () => {
    try {
      const t = await navigator.clipboard.readText()
      if (/\d{6}/.test(t)) a.setField({ code: t.match(/\d{6}/)![0] })
      else setPasteNote('No six-digit code found on your clipboard.')
    } catch {
      setPasteNote('Your browser blocked clipboard access. Paste into the first box instead.')
    }
  }
  return (
    <Panel>
      <Title
        sub={
          <>
            {s.intent === 'email_domain' ? 'Domain Policy Issuer' : 'Relay Issuer'} sent a {phone ? 'text' : 'message'} to <strong className="font-semibold text-vouch-ink">{contactOf(s)}</strong>.{' '}
            <button onClick={a.changeContact} className="font-medium text-vouch underline-offset-2 hover:underline">Change</button>
          </>
        }
      >
        Enter the six-digit code
      </Title>

      <Callout tone="info" className="mt-5" title={`Demo: no real ${phone ? 'text' : 'email'} is sent`}>
        Click <strong className="font-semibold">Open demo inbox</strong> to read your code.
      </Callout>

      <div className="mt-6">
        <CodeInput value={s.code} onChange={(code) => a.setField({ code })} error={err} disabled={verifying || s.codeState === 'expired'} onComplete={a.verifyCode} />
      </div>

      <div className="mt-3 flex flex-wrap items-center justify-between gap-2 text-[13px]">
        <button onClick={paste} className="inline-flex items-center gap-1.5 rounded-lg px-2 py-1 font-medium text-vouch-ink/70 hover:bg-vouch-ink/5 hover:text-vouch-ink">
          <Icon name="clipboard" className="size-3.5" /> Paste code
        </button>
        <button onClick={a.openInbox} className="inline-flex items-center gap-1.5 rounded-lg px-2 py-1 font-medium text-vouch hover:bg-vouch/5">
          Open demo inbox <Icon name="external" className="size-3.5" />
        </button>
      </div>
      {pasteNote && <p className="mt-1 px-2 text-[12.5px] text-vouch-ink/50">{pasteNote}</p>}

      {s.codeState === 'incorrect' && (
        <Callout tone="error" className="mt-4" title="That code doesn't match">
          Check the latest message and try again.
        </Callout>
      )}
      {s.codeState === 'expired' && (
        <Callout tone="warn" className="mt-4" icon="hourglass" title="This code has expired">
          Codes work for ten minutes or five tries. Get a new code to continue. Your request is still open.
        </Callout>
      )}
      {s.codeState === 'resent' && (
        <Callout tone="success" className="mt-4" icon="mail" title="New code sent">
          Earlier codes no longer work. Use the newest message.
        </Callout>
      )}

      <div className="mt-6 flex flex-col gap-2">
        {s.codeState === 'expired' ? (
          <Btn full size="lg" icon="refresh" onClick={a.newCode}>Send a new code</Btn>
        ) : (
          <>
            <Btn full size="lg" loading={verifying} disabled={s.code.length < 6} onClick={a.verifyCode}>
              {verifying ? 'Checking code…' : 'Verify'}
            </Btn>
            <Btn full variant="ghost" icon="refresh" onClick={a.newCode} disabled={verifying}>New code</Btn>
          </>
        )}
      </div>
      {latest && (
        <p className="mt-4 text-center text-[12px] text-vouch-ink/40">
          Demo hint: the newest code is in the issuer's test inbox, sent {new Date(latest.at).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}.
        </p>
      )}
    </Panel>
  )
}

/* ---------- 8. Ready ---------- */

function Ready() {
  const { s, a } = useProto()
  const c = intentCopy[s.intent]
  const items: [IconName, string, string][] = [
    ['shieldCheck', 'Vouch creates a private proof', `It shows you control this ${c.contact} without including the ${c.contact} itself.`],
    ['server', 'Vouch submits it for you', 'The proof is recorded on Midnight Preprod, a public test network.'],
    ['sparkle', 'Vouch pays the network fee', 'No wallet, no funds, no extensions. Nothing to set up.'],
  ]
  return (
    <Panel>
      <div className="flex items-center gap-3">
        <span className="grid size-10 place-items-center rounded-full bg-emerald-100 text-emerald-700 animate-pop">
          <Icon name="check" className="size-5" sw={2.6} />
        </span>
        <p className="text-[14px] font-medium text-emerald-800">Code accepted</p>
      </div>
      <div className="mt-4">
        <Title sub="One last step records your verification so Fernpost can trust it.">Ready to finish</Title>
      </div>
      <ul className="mt-6 space-y-4">
        {items.map(([ic, t, b]) => (
          <li key={t} className="flex gap-3.5">
            <span className="grid size-9 shrink-0 place-items-center rounded-xl bg-vouch-mist text-vouch"><Icon name={ic} className="size-[18px]" /></span>
            <div>
              <p className="text-[14.5px] font-medium">{t}</p>
              <p className="mt-0.5 text-[13px] leading-snug text-vouch-ink/55">{b}</p>
            </div>
          </li>
        ))}
      </ul>
      <div className="mt-7 flex flex-col gap-2">
        <Btn full size="lg" icon="shieldCheck" onClick={a.submitProof}>Submit verification</Btn>
        <Btn full variant="ghost" icon="wallet" onClick={a.useLace}>Use my own Lace wallet instead</Btn>
      </div>
    </Panel>
  )
}

/* ---------- 9. Proving ---------- */

const stageInfo: Record<ProofStage, { label: string; head: string; body: string }> = {
  queue: { label: 'Waiting in line', head: 'Waiting in line', body: 'Vouch proves requests one at a time. You’ll move up automatically.' },
  creating: { label: 'Creating your proof', head: 'Creating your private proof', body: 'This is the heavy part and can take up to a minute. Your contact details aren’t part of the proof.' },
  submitting: { label: 'Submitting to Midnight', head: 'Submitting to Midnight Preprod', body: 'Vouch is sending the proof and paying the fee.' },
  confirming: { label: 'Waiting for confirmation', head: 'Waiting for the network to confirm', body: 'Usually takes a few seconds once it’s submitted.' },
}
const order: ProofStage[] = ['queue', 'creating', 'submitting', 'confirming']
const ordinal = (n: number) => (n === 1 ? 'next' : n === 2 ? '2nd in line' : n === 3 ? '3rd in line' : `${n}th in line`)

function Proving() {
  const { s } = useProto()
  const cur = order.indexOf(s.proof)
  const info = stageInfo[s.proof]
  return (
    <Panel>
      <div className="flex items-center gap-3">
        <span className="relative grid size-12 place-items-center">
          <span className="absolute inset-0 rounded-2xl bg-vouch/25 animate-pulse-ring" />
          <span className="relative grid size-12 place-items-center rounded-2xl bg-vouch text-white"><Spinner className="size-5" /></span>
        </span>
        {s.proof === 'queue' && (
          <span className="rounded-full bg-vouch-mist px-3 py-1 text-[13px] font-medium text-vouch tabular-nums" aria-live="polite">
            You’re {ordinal(s.queuePos)}
          </span>
        )}
      </div>
      <div key={s.proof} className="mt-5 animate-rise" aria-live="polite">
        <Title sub={info.body}>{info.head}</Title>
      </div>
      <ol className="mt-6 space-y-1">
        {order.map((st, i) => {
          const done = i < cur
          const now = i === cur
          return (
            <li key={st} className={`relative flex items-center gap-3 overflow-hidden rounded-xl px-3 py-2.5 ${now ? 'bg-vouch-mist' : ''}`}>
              {now && <span className="absolute inset-x-0 bottom-0 h-0.5 shimmer-bar animate-shimmer" />}
              <span className={`grid size-6 place-items-center rounded-full ${done ? 'bg-vouch text-white' : now ? 'ring-2 ring-vouch text-vouch' : 'ring-1 ring-vouch-ink/15 text-vouch-ink/30'}`}>
                {done ? <Icon name="check" className="size-3.5" sw={3} /> : now ? <span className="size-2 rounded-full bg-vouch" /> : <span className="text-[11px] font-semibold">{i + 1}</span>}
              </span>
              <span className={`text-[14px] ${now ? 'font-semibold text-vouch-ink' : done ? 'text-vouch-ink/70' : 'text-vouch-ink/40'}`}>{stageInfo[st].label}</span>
              {done && <span className="ml-auto text-[12px] text-vouch-ink/40">Done</span>}
            </li>
          )
        })}
      </ol>
      <p className="mt-5 flex gap-2 text-[13px] leading-relaxed text-vouch-ink/50">
        <Icon name="info" className="mt-0.5 size-3.5" /> Keep this tab open. Your Fernpost tab will finish on its own once this is confirmed.
      </p>
    </Panel>
  )
}

/* ---------- 10. Success ---------- */

function Success() {
  const { s, a } = useProto()
  const c = intentCopy[s.intent]
  return (
    <Panel>
      <StatusIcon tone="green" icon="shieldCheck" />
      <div className="mt-5">
        <Title sub={<>Head back to your <strong className="font-semibold text-vouch-ink">Fernpost tab</strong>. It finishes signing you in automatically. You can close this tab.</>}>Verification recorded</Title>
      </div>
      <div className="mt-6 rounded-2xl bg-fern-paper p-4 ring-1 ring-fern-ink/10">
        <p className="text-[11.5px] font-semibold uppercase tracking-[0.12em] text-fern-ink/45">What Fernpost will see</p>
        <div className="mt-3 flex items-center justify-between gap-3 text-[14px]">
          <span className="inline-flex items-center gap-2 font-medium text-fern-ink"><Icon name="shieldCheck" className="size-4 text-fern-sage" />{s.intent === 'email' ? 'Email control verified' : s.intent === 'email_domain' ? 'Email domain eligibility verified' : 'Phone control verified'}</span>
          <span className="inline-flex items-center gap-1 text-[12.5px] text-fern-ink/50"><Icon name="lock" className="size-3" />{c.contact} not shared</span>
        </div>
      </div>
      <Btn full size="lg" variant="dark" className="mt-6" icon="arrowLeft" onClick={() => a.goTab('origin')}>Go to Fernpost tab</Btn>
      <div className="mt-4">
        <Details summary="Transaction reference">
          <p>Recorded on Midnight Preprod (test network).</p>
          <code className="mt-2 block break-all rounded-xl bg-vouch-mist px-3 py-2 font-mono text-[12px] text-vouch-ink/70">{s.transaction}</code>
        </Details>
      </div>
    </Panel>
  )
}

/* ---------- 11. Recovery + Lace ---------- */

const recovery: Record<RecoveryKind, { icon: IconName; tone: 'amber' | 'rose' | 'violet'; title: string; body: string }> = {
  busy: { icon: 'clock', tone: 'amber', title: 'Vouch’s prover is busy', body: 'Lots of people are verifying right now. Your code is still accepted, so nothing is lost. Try again in a moment.' },
  syncing: { icon: 'refresh', tone: 'violet', title: 'The prover is catching up', body: 'It’s syncing with Midnight Preprod and can’t take new proofs yet. This usually takes under a minute.' },
  unavailable: { icon: 'server', tone: 'rose', title: 'Hosted proving is unavailable', body: 'Vouch can’t create proofs right now. Your request is still open. Try again shortly, or use your own Lace wallet.' },
  network: { icon: 'wifiOff', tone: 'rose', title: 'Connection lost', body: 'We couldn’t reach Vouch. Check your internet connection, then try again. Your progress is saved.' },
  rateLimit: { icon: 'hourglass', tone: 'amber', title: 'Too many attempts', body: 'To keep things fair, there’s a short pause before you can try again.' },
  expired: { icon: 'hourglass', tone: 'amber', title: 'This request expired', body: 'Requests last ten minutes to stay secure. Nothing was shared with Fernpost. Go back to the site and start again to get a fresh request.' },
}

function Recovery() {
  const { s, a, clock } = useProto()
  const r = recovery[s.recovery]
  const wait = Math.max(0, Math.ceil((s.retryAt - clock) / 1000))
  const expired = s.canRetry === false || s.recovery === 'expired'
  return (
    <Panel>
      <StatusIcon tone={r.tone} icon={r.icon} />
      <div className="mt-5">
        <Title sub={s.errorMessage || r.body}>{r.title}</Title>
      </div>
      {s.recovery === 'rateLimit' && (
        <p className="mt-4 inline-flex items-center gap-2 rounded-full bg-amber-50 px-3 py-1.5 text-[13px] font-medium text-amber-900 tabular-nums ring-1 ring-amber-200">
          <Icon name="clock" className="size-3.5" /> {wait > 0 ? `You can try again in ${wait}s` : 'You can try again now'}
        </p>
      )}
      <div className="mt-7 flex flex-col gap-2">
        {expired ? (
          <Btn full size="lg" variant="dark" icon="arrowLeft" onClick={() => a.goTab('origin')}>Start again from Fernpost</Btn>
        ) : (
          <Btn full size="lg" icon="refresh" disabled={s.recovery === 'rateLimit' && wait > 0} onClick={a.submitProof}>Try again</Btn>
        )}
      </div>
      {!expired && s.canProve && (
        <div className="mt-5 flex items-center gap-3 rounded-2xl bg-vouch-mist/70 p-3.5 ring-1 ring-inset ring-vouch-ink/[.06]">
          <span className="grid size-9 shrink-0 place-items-center rounded-xl bg-white text-vouch-ink/70 ring-1 ring-vouch-ink/10"><Icon name="wallet" className="size-[18px]" /></span>
          <div className="min-w-0 flex-1 text-[13px] leading-snug">
            <p className="font-medium">Have a Lace wallet?</p>
            <p className="text-vouch-ink/55">Prove it yourself. Keeps this request and your verified code.</p>
          </div>
          <Btn size="sm" variant="secondary" onClick={a.useLace}>Use Lace instead</Btn>
        </div>
      )}
    </Panel>
  )
}

function Lace() {
  const { s, a } = useProto()
  const [show, setShow] = useState(false)
  const prereqs = ['Lace browser extension installed and unlocked', 'Lace set to the Midnight Preprod network', 'Some tDUST in Lace to pay the network fee', 'A Midnight Preprod project ID']
  return (
    <Panel>
      <button onClick={a.backFromLace} className="-ml-2 inline-flex items-center gap-1.5 rounded-lg px-2 py-1 text-[13px] font-medium text-vouch-ink/60 hover:bg-vouch-ink/5 hover:text-vouch-ink">
        <Icon name="arrowLeft" className="size-3.5" /> Back to hosted proof
      </button>
      <div className="mt-3">
        <Title sub="Optional. You'll submit the proof from your own wallet and pay the fee yourself.">Use your Lace wallet</Title>
      </div>
      <Callout tone="success" icon="check" className="mt-5">Your current request and verified code are kept. You won't need to start over.</Callout>
      <p className="mt-6 text-[11.5px] font-semibold uppercase tracking-[0.12em] text-vouch-ink/45">You'll need</p>
      <ul className="mt-2.5 space-y-2">
        {prereqs.map((p) => (
          <li key={p} className="flex items-start gap-2.5 text-[14px] text-vouch-ink/75">
            <span className="mt-0.5 grid size-5 shrink-0 place-items-center rounded-md ring-1 ring-vouch-ink/20"><Icon name="check" className="size-3 text-vouch-ink/35" sw={3} /></span>
            {p}
          </li>
        ))}
      </ul>
      <label htmlFor="pid" className="mt-6 block text-[13px] font-medium text-vouch-ink/75">Preprod project ID</label>
      <div className="mt-1.5 flex items-center rounded-2xl bg-white ring-1 ring-vouch-ink/15 focus-within:ring-2 focus-within:ring-vouch">
        <input
          id="pid"
          type={show ? 'text' : 'password'}
          autoComplete="off"
          spellCheck={false}
          value={s.laceKey}
          onChange={(e) => a.setField({ laceKey: e.target.value })}
          placeholder="prj_••••••••••••"
          className="h-12 min-w-0 flex-1 bg-transparent px-4 font-mono text-[14px] outline-none placeholder:text-vouch-ink/30"
        />
        <button type="button" onClick={() => setShow(!show)} aria-label={show ? 'Hide project ID' : 'Show project ID'} className="mr-1.5 grid size-9 place-items-center rounded-xl text-vouch-ink/50 hover:bg-vouch-ink/5">
          <Icon name={show ? 'eyeOff' : 'eye'} className="size-4" />
        </button>
      </div>
      <p className="mt-2 text-[12.5px] text-vouch-ink/45">Stays in this browser. Find it in your Midnight developer console.</p>
      <Btn full size="lg" variant="dark" className="mt-6" icon="wallet" loading={s.laceConnecting} disabled={s.laceKey.trim().length < 4} onClick={a.connectLace}>
        {s.laceConnecting ? 'Waiting for Lace…' : 'Connect Lace and submit'}
      </Btn>
    </Panel>
  )
}

export default function Wallet() {
  const { s } = useProto()
  return (
    <div>
      <Shell>
        <div key={s.wallet}>
          {s.wallet === 'contact' && <Contact />}
          {s.wallet === 'code' && <Code />}
          {s.wallet === 'ready' && <Ready />}
          {s.wallet === 'proving' && <Proving />}
          {s.wallet === 'success' && <Success />}
          {s.wallet === 'recovery' && <Recovery />}
          {s.wallet === 'lace' && <Lace />}
        </div>
      </Shell>
    </div>
  )
}
