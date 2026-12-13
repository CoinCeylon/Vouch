import type { ButtonHTMLAttributes, ReactNode } from 'react'

const P = {
  check: '<path d="M20 6 9 17l-5-5"/>',
  x: '<path d="M18 6 6 18M6 6l12 12"/>',
  lock: '<rect x="3" y="11" width="18" height="11" rx="2"/><path d="M7 11V7a5 5 0 0 1 10 0v4"/>',
  mail: '<rect x="2" y="4" width="20" height="16" rx="2"/><path d="m22 7-8.97 5.7a1.94 1.94 0 0 1-2.06 0L2 7"/>',
  phone: '<rect x="5" y="2" width="14" height="20" rx="2"/><path d="M12 18h.01"/>',
  shield:
    '<path d="M20 13c0 5-3.5 7.5-7.66 8.95a1 1 0 0 1-.67-.01C7.5 20.5 4 18 4 13V6a1 1 0 0 1 1-1c2 0 4.5-1.2 6.24-2.72a1.17 1.17 0 0 1 1.52 0C14.51 3.81 17 5 19 5a1 1 0 0 1 1 1z"/>',
  shieldCheck:
    '<path d="M20 13c0 5-3.5 7.5-7.66 8.95a1 1 0 0 1-.67-.01C7.5 20.5 4 18 4 13V6a1 1 0 0 1 1-1c2 0 4.5-1.2 6.24-2.72a1.17 1.17 0 0 1 1.52 0C14.51 3.81 17 5 19 5a1 1 0 0 1 1 1z"/><path d="m9 12 2 2 4-4"/>',
  key: '<path d="m15.5 7.5 2.3 2.3a1 1 0 0 0 1.4 0l2.1-2.1a1 1 0 0 0 0-1.4L19 4"/><path d="m21 2-9.6 9.6"/><circle cx="7.5" cy="15.5" r="5.5"/>',
  fingerprint:
    '<path d="M12 10a2 2 0 0 0-2 2c0 1.02-.1 2.51-.26 4"/><path d="M14 13.12c0 2.38 0 6.38-1 8.88"/><path d="M17.29 21.02c.12-.6.43-2.3.5-3.02"/><path d="M2 12a10 10 0 0 1 18-6"/><path d="M2 16h.01"/><path d="M21.8 16c.2-2 .131-5.354 0-6"/><path d="M5 19.5C5.5 18 6 15 6 12a6 6 0 0 1 .34-2"/><path d="M8.65 22c.21-.66.45-1.32.57-2"/><path d="M9 6.8a6 6 0 0 1 9 5.2v2"/>',
  eye: '<path d="M2.062 12.348a1 1 0 0 1 0-.696 10.75 10.75 0 0 1 19.876 0 1 1 0 0 1 0 .696 10.75 10.75 0 0 1-19.876 0"/><circle cx="12" cy="12" r="3"/>',
  eyeOff:
    '<path d="M10.733 5.076a10.744 10.744 0 0 1 11.205 6.575 1 1 0 0 1 0 .696 10.747 10.747 0 0 1-1.444 2.49"/><path d="M14.084 14.158a3 3 0 0 1-4.242-4.242"/><path d="M17.479 17.499a10.75 10.75 0 0 1-15.417-5.151 1 1 0 0 1 0-.696 10.75 10.75 0 0 1 4.446-5.143"/><path d="m2 2 20 20"/>',
  copy: '<rect x="8" y="8" width="14" height="14" rx="2"/><path d="M4 16c-1.1 0-2-.9-2-2V4c0-1.1.9-2 2-2h10c1.1 0 2 .9 2 2"/>',
  external: '<path d="M15 3h6v6"/><path d="M10 14 21 3"/><path d="M18 13v6a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h6"/>',
  arrowLeft: '<path d="m12 19-7-7 7-7"/><path d="M19 12H5"/>',
  arrowRight: '<path d="M5 12h14"/><path d="m12 5 7 7-7 7"/>',
  clock: '<circle cx="12" cy="12" r="10"/><path d="M12 6v6l4 2"/>',
  alert: '<path d="m21.73 18-8-14a2 2 0 0 0-3.48 0l-8 14A2 2 0 0 0 4 21h16a2 2 0 0 0 1.73-3"/><path d="M12 9v4"/><path d="M12 17h.01"/>',
  refresh:
    '<path d="M3 12a9 9 0 0 1 9-9 9.75 9.75 0 0 1 6.74 2.74L21 8"/><path d="M21 3v5h-5"/><path d="M21 12a9 9 0 0 1-9 9 9.75 9.75 0 0 1-6.74-2.74L3 16"/><path d="M8 16H3v5"/>',
  inbox:
    '<path d="M22 12h-6l-2 3h-4l-2-3H2"/><path d="M5.45 5.11 2 12v6a2 2 0 0 0 2 2h16a2 2 0 0 0 2-2v-6l-3.45-6.89A2 2 0 0 0 16.76 4H7.24a2 2 0 0 0-1.79 1.11z"/>',
  user: '<circle cx="12" cy="8" r="5"/><path d="M20 21a8 8 0 0 0-16 0"/>',
  panel: '<rect x="3" y="3" width="18" height="18" rx="2"/><path d="M9 3v18"/>',
  wifiOff:
    '<path d="M12 20h.01"/><path d="M8.5 16.429a5 5 0 0 1 7 0"/><path d="M5 12.859a10 10 0 0 1 5.17-2.69"/><path d="M19 12.859a10 10 0 0 0-2.007-1.523"/><path d="M2 8.82a15 15 0 0 1 4.177-2.643"/><path d="M22 8.82a15 15 0 0 0-11.288-3.764"/><path d="m2 2 20 20"/>',
  hourglass:
    '<path d="M5 22h14"/><path d="M5 2h14"/><path d="M17 22v-4.172a2 2 0 0 0-.586-1.414L12 12l-4.414 4.414A2 2 0 0 0 7 17.828V22"/><path d="M7 2v4.172a2 2 0 0 0 .586 1.414L12 12l4.414-4.414A2 2 0 0 0 17 6.172V2"/>',
  chevronDown: '<path d="m6 9 6 6 6-6"/>',
  chevronRight: '<path d="m9 18 6-6-6-6"/>',
  globe: '<circle cx="12" cy="12" r="10"/><path d="M12 2a14.5 14.5 0 0 0 0 20 14.5 14.5 0 0 0 0-20"/><path d="M2 12h20"/>',
  info: '<circle cx="12" cy="12" r="10"/><path d="M12 16v-4"/><path d="M12 8h.01"/>',
  logout: '<path d="m16 17 5-5-5-5"/><path d="M21 12H9"/><path d="M9 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h4"/>',
  server: '<rect width="20" height="8" x="2" y="2" rx="2"/><rect width="20" height="8" x="2" y="14" rx="2"/><path d="M6 6h.01"/><path d="M6 18h.01"/>',
  ban: '<circle cx="12" cy="12" r="10"/><path d="m4.9 4.9 14.2 14.2"/>',
  clipboard: '<rect width="8" height="4" x="8" y="2" rx="1"/><path d="M16 4h2a2 2 0 0 1 2 2v14a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2V6a2 2 0 0 1 2-2h2"/>',
  wallet: '<path d="M19 7V4a1 1 0 0 0-1-1H5a2 2 0 0 0 0 4h15a1 1 0 0 1 1 1v4h-3a2 2 0 0 0 0 4h3a1 1 0 0 0 1-1v-2a1 1 0 0 0-1-1"/><path d="M3 5v14a2 2 0 0 0 2 2h15a1 1 0 0 0 1-1v-4"/>',
  sparkle: '<path d="M12 3l1.9 5.8L20 10l-6.1 1.2L12 17l-1.9-5.8L4 10l6.1-1.2z"/>',
  reload: '<path d="M21 12a9 9 0 1 1-9-9c2.52 0 4.93 1 6.74 2.74L21 8"/><path d="M21 3v5h-5"/>',
  menu: '<path d="M4 6h16M4 12h16M4 18h16"/>',
}
export type IconName = keyof typeof P

export function Icon({ name, className = 'size-4', sw = 2 }: { name: IconName; className?: string; sw?: number }) {
  return (
    <svg
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth={sw}
      strokeLinecap="round"
      strokeLinejoin="round"
      className={`shrink-0 ${className}`}
      aria-hidden="true"
      dangerouslySetInnerHTML={{ __html: P[name] }}
    />
  )
}

export function Spinner({ className = 'size-4' }: { className?: string }) {
  return <span className={`inline-block shrink-0 rounded-full border-2 border-current border-r-transparent animate-spin ${className}`} aria-hidden="true" />
}

type BtnProps = ButtonHTMLAttributes<HTMLButtonElement> & {
  variant?: 'primary' | 'secondary' | 'ghost' | 'danger' | 'dark' | 'lime'
  size?: 'sm' | 'md' | 'lg'
  loading?: boolean
  icon?: IconName
  iconRight?: IconName
  full?: boolean
}

const variants = {
  primary:
    'bg-vouch text-white hover:bg-vouch-deep shadow-[inset_0_1px_0_rgba(255,255,255,.18),0_8px_20px_-10px_rgba(75,59,240,.8)]',
  secondary: 'bg-white text-vouch-ink ring-1 ring-inset ring-vouch-ink/15 hover:ring-vouch-ink/30 hover:bg-vouch-mist',
  ghost: 'text-vouch-ink/70 hover:text-vouch-ink hover:bg-vouch-ink/5',
  danger: 'text-rose-700 hover:bg-rose-50',
  dark: 'bg-vouch-ink text-white hover:bg-black',
  lime: 'bg-vouch-lime text-vouch-ink hover:brightness-95',
}
const sizes = { sm: 'h-9 px-3.5 text-[13px] gap-1.5 rounded-xl', md: 'h-11 px-5 text-[15px] gap-2 rounded-2xl', lg: 'h-13 px-6 text-base gap-2.5 rounded-2xl' }

export function Btn({ variant = 'primary', size = 'md', loading, icon, iconRight, full, className = '', children, disabled, ...rest }: BtnProps) {
  return (
    <button
      {...rest}
      disabled={disabled || loading}
      className={`inline-flex items-center justify-center font-medium tracking-[-0.01em] transition-all duration-150 active:scale-[.98] disabled:cursor-not-allowed disabled:opacity-55 disabled:active:scale-100 ${variants[variant]} ${sizes[size]} ${full ? 'w-full' : ''} ${className}`}
    >
      {loading ? <Spinner /> : icon ? <Icon name={icon} /> : null}
      {children}
      {iconRight && !loading && <Icon name={iconRight} />}
    </button>
  )
}

export function VouchMark({ className = 'size-7' }: { className?: string }) {
  return (
    <svg viewBox="0 0 32 32" className={className} aria-hidden="true">
      <rect width="32" height="32" rx="10" fill="#4B3BF0" />
      <path d="M9.5 12l6.5 10 6.5-10" stroke="white" strokeWidth="3.2" fill="none" strokeLinecap="round" strokeLinejoin="round" />
      <circle cx="16" cy="8.4" r="2" fill="#C8F169" />
    </svg>
  )
}

export function VouchWordmark({ sub, dark }: { sub?: string; dark?: boolean }) {
  return (
    <span className="inline-flex items-center gap-2">
      <VouchMark />
      <span className={`text-[17px] font-semibold tracking-[-0.03em] ${dark ? 'text-white' : 'text-vouch-ink'}`}>vouch</span>
      {sub && <span className={`rounded-md px-1.5 py-0.5 text-[10px] font-semibold uppercase tracking-[0.08em] ${dark ? 'bg-vouch-lime text-vouch-ink' : 'bg-vouch-ink text-vouch-lime'}`}>{sub}</span>}
    </span>
  )
}

export function FernMark({ className = 'size-6' }: { className?: string }) {
  return (
    <svg viewBox="0 0 32 32" className={className} aria-hidden="true">
      <circle cx="16" cy="16" r="16" fill="#1E2620" />
      <path d="M16 25V9" stroke="#F3EDE1" strokeWidth="1.8" strokeLinecap="round" />
      {[11, 14.5, 18, 21.5].map((y, i) => (
        <g key={y} stroke="#C9D3B8" strokeWidth="1.8" strokeLinecap="round">
          <path d={`M16 ${y} l${-5 + i} ${-2.5}`} />
          <path d={`M16 ${y} l${5 - i} ${-2.5}`} />
        </g>
      ))}
    </svg>
  )
}

export function SiteChip({ label = 'Fernpost', className = '' }: { label?: string; className?: string }) {
  return (
    <span className={`inline-flex items-center gap-1.5 rounded-full bg-white py-1 pl-1 pr-2.5 text-[13px] font-medium text-vouch-ink ring-1 ring-vouch-ink/10 ${className}`}>
      <FernMark className="size-5" />
      {label}
    </span>
  )
}

export function Callout({ tone = 'info', icon, title, children, className = '' }: { tone?: 'info' | 'warn' | 'error' | 'success' | 'private'; icon?: IconName; title?: ReactNode; children?: ReactNode; className?: string }) {
  const t = {
    info: 'bg-vouch-mist text-vouch-ink ring-vouch/10',
    private: 'bg-[#F1F8E4] text-[#24320F] ring-[#9BBF5A]/30',
    warn: 'bg-amber-50 text-amber-950 ring-amber-300/50',
    error: 'bg-rose-50 text-rose-950 ring-rose-300/50',
    success: 'bg-emerald-50 text-emerald-950 ring-emerald-300/50',
  }[tone]
  const ic = { info: 'text-vouch', private: 'text-[#4D7A12]', warn: 'text-amber-600', error: 'text-rose-600', success: 'text-emerald-600' }[tone]
  const defIcon: IconName = { info: 'info', private: 'lock', warn: 'alert', error: 'alert', success: 'check' }[tone] as IconName
  return (
    <div role={tone === 'error' ? 'alert' : undefined} className={`flex gap-3 rounded-2xl p-3.5 text-[13.5px] leading-relaxed ring-1 ring-inset ${t} ${className}`}>
      <Icon name={icon ?? defIcon} className={`mt-0.5 size-[18px] ${ic}`} />
      <div className="min-w-0">
        {title && <p className="font-semibold">{title}</p>}
        {children && <div className={title ? 'mt-0.5 opacity-85' : ''}>{children}</div>}
      </div>
    </div>
  )
}

export function StatusIcon({ tone, icon, className = '' }: { tone: 'violet' | 'green' | 'rose' | 'amber' | 'ink'; icon: IconName; className?: string }) {
  const t = {
    violet: 'bg-vouch/10 text-vouch',
    green: 'bg-emerald-100 text-emerald-700',
    rose: 'bg-rose-100 text-rose-600',
    amber: 'bg-amber-100 text-amber-700',
    ink: 'bg-vouch-ink text-vouch-lime',
  }[tone]
  return (
    <div className={`grid size-14 place-items-center rounded-[18px] animate-pop ${t} ${className}`}>
      <Icon name={icon} className="size-7" sw={2.2} />
    </div>
  )
}

export function TimerRing({ remaining, total, dark }: { remaining: number; total: number; dark?: boolean }) {
  const r = 9
  const c = 2 * Math.PI * r
  const frac = Math.max(0, Math.min(1, remaining / total))
  const low = remaining < 2 * 60 * 1000
  const t = Math.max(0, Math.ceil(remaining / 1000))
  const label = `${Math.floor(t / 60)}:${String(t % 60).padStart(2, '0')}`
  return (
    <div
      className={`inline-flex items-center gap-2 rounded-full py-1 pl-1 pr-3 text-[13px] font-medium tabular-nums ring-1 ring-inset ${low ? 'bg-amber-50 text-amber-900 ring-amber-300/60' : dark ? 'bg-white/10 text-white ring-white/15' : 'bg-white text-vouch-ink ring-vouch-ink/10'}`}
      aria-label={`${label} remaining on this request`}
    >
      <svg viewBox="0 0 24 24" className="size-6 -rotate-90">
        <circle cx="12" cy="12" r={r} fill="none" stroke="currentColor" strokeOpacity=".15" strokeWidth="3" />
        <circle cx="12" cy="12" r={r} fill="none" stroke={low ? '#d97706' : '#4B3BF0'} strokeWidth="3" strokeLinecap="round" strokeDasharray={c} strokeDashoffset={c * (1 - frac)} className="transition-[stroke-dashoffset] duration-1000 ease-linear" />
      </svg>
      {label}
      <span className="hidden font-normal opacity-60 sm:inline">left</span>
    </div>
  )
}

export function Details({ summary, children }: { summary: ReactNode; children: ReactNode }) {
  return (
    <details className="group rounded-2xl ring-1 ring-inset ring-vouch-ink/10 [&_summary::-webkit-details-marker]:hidden">
      <summary className="flex cursor-pointer list-none items-center justify-between gap-3 px-4 py-3 text-[13.5px] font-medium text-vouch-ink/75 hover:text-vouch-ink">
        {summary}
        <Icon name="chevronDown" className="size-4 transition-transform group-open:rotate-180" />
      </summary>
      <div className="px-4 pb-4 text-[13.5px] leading-relaxed text-vouch-ink/70">{children}</div>
    </details>
  )
}
