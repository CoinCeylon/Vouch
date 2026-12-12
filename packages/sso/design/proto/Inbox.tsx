import { useEffect, useMemo, useState } from 'react'
import { useProto, contactOf, SITE } from './state'
import { Icon } from './ui'

const ago = (t: number, now: number) => {
  const m = Math.floor((now - t) / 60000)
  if (m < 1) return 'just now'
  if (m < 60) return `${m} min ago`
  return `${Math.floor(m / 60)} h ago`
}

export default function Inbox() {
  const { s, a, clock } = useProto()
  const mine = s.messages.find(m => m.id === s.challenge)?.to
  const hasMine = !!mine && s.messages.some((m) => m.to === mine)
  const [filter, setFilter] = useState<'mine' | 'all'>('mine')
  const list = useMemo(() => (filter === 'mine' && hasMine ? s.messages.filter((m) => m.to === mine) : s.messages), [filter, hasMine, s.messages, mine])
  const [sel, setSel] = useState<string | null>(null)
  const selected = list.find((m) => m.id === sel) ?? list.find(m => m.id === s.challenge) ?? list[0]
  const [copied, setCopied] = useState(false)
  useEffect(() => setSel(null), [s.messages.length])
  const walletOpen = s.tabs.includes('wallet')

  return (
    <div className="flex min-h-full flex-col bg-[#FBF9F1] font-sans text-issuer-ink">
      <div className="hazard h-2" aria-hidden="true" />
      <div className="flex items-center gap-2 bg-issuer px-5 py-2 text-[12.5px] font-medium">
        <Icon name="alert" className="size-4" />
        <span>
          <strong className="font-semibold">Demo tool.</strong> Synthetic test messages only. Real email and SMS are never sent from here.
        </span>
      </div>
      <header className="border-b border-issuer-ink/10">
        <div className="mx-auto flex max-w-5xl items-center justify-between gap-4 px-5 py-4">
          <div className="flex items-center gap-3">
            <span className="grid size-9 place-items-center rounded-lg bg-issuer-ink font-mono text-[15px] font-bold text-issuer">R</span>
            <div>
              <p className="font-mono text-[15px] font-semibold leading-none">Relay Issuer</p>
              <p className="mt-1 text-[12px] text-issuer-ink/50">Test inbox · email & SMS</p>
            </div>
          </div>
          <span className="-rotate-2 rounded-md border-2 border-issuer-ink px-2 py-0.5 font-mono text-[11px] font-bold uppercase tracking-[0.15em]">Demo inbox</span>
        </div>
      </header>

      <div className="mx-auto w-full max-w-5xl flex-1 px-5 py-6">
        {s.messages.length === 0 ? (
          <div className="mx-auto mt-10 max-w-sm animate-rise text-center">
            <div className="mx-auto grid size-16 place-items-center rounded-2xl border-2 border-dashed border-issuer-ink/20 text-issuer-ink/40">
              <Icon name="inbox" className="size-7" />
            </div>
            <h1 className="mt-5 font-mono text-[18px] font-semibold">No messages yet</h1>
            <p className="mt-2 text-[14px] leading-relaxed text-issuer-ink/60">Send a code from Vouch Wallet. It'll appear here within a few seconds, addressed to the email or phone you entered.</p>
            {walletOpen && (
              <button onClick={() => a.goTab('wallet')} className="mt-6 inline-flex items-center gap-2 rounded-xl bg-issuer-ink px-4 py-2.5 text-[14px] font-medium text-white">
                <Icon name="arrowLeft" className="size-4" /> Return to Vouch Wallet
              </button>
            )}
          </div>
        ) : (
          <div className="grid gap-5 @3xl:grid-cols-[320px_1fr]">
            <section aria-label="Messages">
              {hasMine && (
                <div className="mb-3 inline-flex rounded-xl bg-issuer-ink/5 p-1 text-[12.5px] font-medium">
                  {(['mine', 'all'] as const).map((f) => (
                    <button key={f} onClick={() => setFilter(f)} className={`rounded-lg px-3 py-1.5 ${filter === f ? 'bg-white shadow-sm' : 'text-issuer-ink/55'}`}>
                      {f === 'mine' ? `For ${mine}` : 'All test messages'}
                    </button>
                  ))}
                </div>
              )}
              <ul className="space-y-1.5">
                {list.map((m, i) => {
                  const on = selected?.id === m.id
                  return (
                    <li key={m.id}>
                      <button onClick={() => setSel(m.id)} className={`flex w-full items-start gap-3 rounded-xl p-3 text-left transition-colors ${on ? 'bg-white ring-2 ring-issuer-ink' : 'hover:bg-white/70 ring-1 ring-issuer-ink/10'}`}>
                        <span className="mt-0.5 grid size-8 shrink-0 place-items-center rounded-lg bg-issuer/40">
                          <Icon name={m.channel === 'email' ? 'mail' : 'phone'} className="size-4" />
                        </span>
                        <span className="min-w-0 flex-1">
                          <span className="flex items-center gap-2">
                            <span className="truncate font-mono text-[13px] font-medium">{m.to}</span>
                            {i === 0 && <span className="shrink-0 rounded bg-issuer px-1.5 py-px text-[10px] font-bold uppercase tracking-wide">Latest</span>}
                          </span>
                          <span className="mt-0.5 block text-[12.5px] text-issuer-ink/55">Vouch code · {ago(m.at, clock)}</span>
                        </span>
                      </button>
                    </li>
                  )
                })}
              </ul>
            </section>

            {selected && (
              <article key={selected.id} className="animate-rise rounded-2xl bg-white p-6 ring-1 ring-issuer-ink/10 @md:p-8">
                <dl className="grid grid-cols-[56px_1fr] gap-y-1.5 font-mono text-[12.5px]">
                  <dt className="text-issuer-ink/45">From</dt>
                  <dd>Relay Issuer (demo)</dd>
                  <dt className="text-issuer-ink/45">To</dt>
                  <dd className="truncate">{selected.to}</dd>
                  <dt className="text-issuer-ink/45">Via</dt>
                  <dd>{selected.channel === 'email' ? 'Email (simulated)' : 'SMS (simulated)'}</dd>
                </dl>
                <hr className="my-5 border-dashed border-issuer-ink/15" />
                <p className="text-[14.5px] leading-relaxed text-issuer-ink/75">
                  Your Vouch verification code for <strong className="font-semibold text-issuer-ink">{SITE}</strong> is:
                </p>
                <div className="mt-4 flex flex-wrap items-center gap-3">
                  <span className="rounded-xl bg-issuer/25 px-4 py-2 font-mono text-[34px] font-semibold tracking-[0.25em] tabular-nums">{selected.code}</span>
                  <button
                    onClick={() => {
                      navigator.clipboard?.writeText(selected.code).catch(() => {})
                      setCopied(true)
                      setTimeout(() => setCopied(false), 1600)
                    }}
                    className="inline-flex h-11 items-center gap-2 rounded-xl px-4 text-[14px] font-medium ring-1 ring-issuer-ink/20 hover:bg-issuer-ink/5"
                  >
                    <Icon name={copied ? 'check' : 'copy'} className="size-4" />
                    {copied ? 'Copied' : 'Copy code'}
                  </button>
                </div>
                <p className="mt-4 text-[13px] leading-relaxed text-issuer-ink/55">It expires in 10 minutes. If you didn't ask for this, you can ignore it.</p>
                {walletOpen && (
                  <button onClick={() => a.goTab('wallet')} className="mt-7 inline-flex w-full items-center justify-center gap-2 rounded-xl bg-issuer-ink px-4 py-3 text-[14.5px] font-medium text-white hover:bg-black @md:w-auto">
                    <Icon name="arrowLeft" className="size-4" /> Return to Vouch Wallet
                  </button>
                )}
              </article>
            )}
          </div>
        )}
      </div>
    </div>
  )
}
