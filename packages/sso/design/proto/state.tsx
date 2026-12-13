export type Intent = 'signin' | 'email' | 'phone' | 'email_domain'
export type TabId = 'origin' | 'wallet' | 'inbox'
export type OriginScreen =
  | 'site'
  | 'passkey'
  | 'consent'
  | 'launch'
  | 'waiting'
  | 'finishing'
  | 'expired'
export type SiteState = 'signedOut' | 'signedIn' | 'failed'
export type FailReason = 'denied' | 'cancelled' | 'passkey' | 'expired'
export type PasskeyState = 'choose' | 'prompt' | 'created' | 'failed'
export type WalletScreen =
  'contact' | 'code' | 'ready' | 'proving' | 'success' | 'recovery' | 'lace'
export type ContactState = 'idle' | 'domain_denied' | 'invalid' | 'sending' | 'failed'
export type CodeState =
  'idle' | 'verifying' | 'incorrect' | 'expired' | 'resent'
export type ProofStage = 'queue' | 'creating' | 'submitting' | 'confirming'
export type RecoveryKind =
  'busy' | 'syncing' | 'unavailable' | 'network' | 'rateLimit' | 'expired'
export type Message = {
  id: string
  to: string
  channel: 'email' | 'phone'
  code: string
  at: number
}

export const REQUEST_MS = 10 * 60 * 1000
export const SITE =
  document.getElementById('design')?.dataset.client || 'Fernpost'

export type S = {
  logoutState?: 'confirm' | 'complete' | 'kept'
  logoutClient?: string
  intent: Intent
  domainVerification?: boolean
  returning: boolean
  tabs: TabId[]
  origin: OriginScreen
  site: SiteState
  signedInAs: Intent | null
  verified?: Intent[]
  justVerified: boolean
  failReason: FailReason
  passkey: PasskeyState
  checkNote: 'idle' | 'checking' | 'pending'
  wallet: WalletScreen
  contactState: ContactState
  email: string
  phone: string
  country: string
  codeState: CodeState
  code: string
  proof: ProofStage
  queuePos: number
  recovery: RecoveryKind
  retryAt: number
  laceKey: string
  laceConnecting: boolean
  messages: Message[]
  deadline: number
  subject?: string
  challenge?: string
  requestLabel?: string
  transaction?: string
  errorMessage?: string
  canRetry?: boolean
  canProve?: boolean
}

export const contactOf = (s: S) =>
  s.intent === 'phone' ? `${s.country} ${s.phone.trim()}` : s.email.trim()

export const intentCopy = {
  signin: { noun: 'sign-in', contact: '', label: 'Sign in' },
  email_domain: { noun: 'email domain eligibility', contact: 'email address', label: 'Verify approved email domain' },
  email: { noun: 'email', contact: 'email address', label: 'Verify email' },
  phone: { noun: 'phone', contact: 'phone number', label: 'Verify phone' },
} as const

export const fmtClock = (ms: number) => {
  const t = Math.max(0, Math.ceil(ms / 1000))
  return `${Math.floor(t / 60)}:${String(t % 60).padStart(2, '0')}`
}

import { createContext, useContext } from 'react'
type ViewContext = {
  s: S
  clock: number
  a: Record<string, (...args: any[]) => void>
}
export const Context = createContext<ViewContext | null>(null)
export const useProto = () => useContext(Context)!
