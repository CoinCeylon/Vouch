import { createRoot } from 'react-dom/client'
import { useEffect, useSyncExternalStore } from 'react'
import Site from './proto/Site'
import Wallet from './proto/Wallet'
import Inbox from './proto/Inbox'
import VouchAuth from './proto/VouchAuth'
import Logout from './proto/Logout'
import { Context } from './proto/state'
import './compiled.css'

const root = document.getElementById('design')!
const surface = root.dataset.surface
const initial = JSON.parse(decodeURIComponent(root.dataset.state || '%7B%7D'))
let state = {
  site: 'signedOut',
  origin: 'site',
  passkey: 'choose',
  returning: false,
  wallet: 'contact',
  intent: 'signin',
  country: '+44',
  phone: '',
  email: '',
  code: '',
  laceKey: '',
  contactState: 'idle',
  codeState: 'idle',
  messages: [],
  tabs: [],
  deadline: 0,
  clock: Date.now(),
  ...initial,
}
const listeners = new Set<() => void>()
function update(values) {
  state = { ...state, ...values }
  listeners.forEach((fn) => fn())
}
function subscribe(fn) {
  listeners.add(fn)
  return () => listeners.delete(fn)
}
function post(action, fields = {}, targetDocument = document) {
  const form = targetDocument.createElement('form')
  form.method = 'post'
  form.action = action

  for (const [name, value] of Object.entries(fields)) {
    const input = targetDocument.createElement('input')
    input.type = 'hidden'
    input.name = name
    input.value = String(value)
    form.append(input)
  }
  targetDocument.body.append(form)
  form.submit()
  form.remove()
}
const interaction = location.pathname.replace(/\/$/, '')
const contact = interaction + '/contact/'
async function passkey(register) {
  if (state.passkey === 'prompt') return
  update({ passkey: 'prompt' })
  const kind = register ? 'register' : 'authenticate'
  async function request(step, value?) {
    const response = await fetch(interaction + '/' + kind + '/' + step, {
      method: 'POST',
      ...(value && {
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(value),
      }),
    })
    if (!response.ok) throw Error()
    return response.status === 204 ? null : response.json()
  }
  try {
    const optionsJSON = await request('options')
    const api = window.SimpleWebAuthnBrowser
    const credential = await (register
      ? api.startRegistration({ optionsJSON })
      : api.startAuthentication({ optionsJSON }))
    const result = await request('verify', credential)
    if (register) update({ passkey: 'created', returning: true })
    else location.assign(result.next)
  } catch {
    update({ passkey: 'failed' })
  }
}
let checking = false
async function check() {
  if (checking) return
  checking = true
  try {
    const response = await fetch(contact + 'status?clock=1', {
      cache: 'no-store',
    })
    if (!response.ok) return
    const result = await response.json()
    if (result.deadline) update({ deadline: Number(result.deadline) * 1000 })
    if (result.state === 'ready') {
      update({ origin: 'finishing' })
      post(contact + 'check')
    } else if (result.state === 'expired') update({ origin: 'expired' })
    else update({ checkNote: 'pending' })
  } finally {
    checking = false
  }
}
let walletTab: Window | null = null
function openWallet() {
  if (walletTab && !walletTab.closed) {
    walletTab.focus()
    return
  }
  walletTab = window.open('about:blank', '_blank')
  if (!walletTab) return
  walletTab.opener = null
  post(new URL(contact + 'start', location.origin).href, {}, walletTab.document)
  update({ origin: 'waiting', deadline: Date.now() + 300000 })
}
const actions = {
  setField: update,
  startFlow: (intent) =>
    post('/login' + ({ signin: '', email: '/email', phone: '/sms', email_domain: '/email_domain' }[intent])),
  signOut: () =>
    state.site === 'signedIn' ? post('/logout') : location.assign('/'),
  dismissToast: () => update({ justVerified: false }),
  setReturning: (returning) => update({ returning }),
  passkeyStart: () => passkey(!state.returning),
  toConsent: () => passkey(false),
  passkeyCancel: () => {
    window.SimpleWebAuthnBrowser.WebAuthnAbortService?.cancelCeremony()
    update({ passkey: 'failed' })
  },
  allow: () => post(interaction + '/consent', { decision: 'allow' }),
  backToSite: () =>
    state.origin === 'consent'
      ? post(interaction + '/consent', { decision: 'deny' })
      : state.origin === 'passkey'
        ? location.assign(initial.siteOrigin)
        : post(contact + 'cancel'),
  startAgain: () => location.assign(initial.siteOrigin),
  openWallet,
  reopenWallet: openWallet,
  checkVerification: () =>
    check().catch(() => update({ checkNote: 'pending' })),
  goTab: () => window.close(),
}
function View() {
  const s = useSyncExternalStore(subscribe, () => state)
  useEffect(() => {
    const tick = setInterval(() => update({ clock: Date.now() }), 1000)
    async function refresh() {
      if (surface === 'inbox') {
        const response = await fetch('/messages', { cache: 'no-store' })
        if (response.ok) update({ messages: await response.json() })
      } else if (surface === 'sso' && state.origin === 'waiting') await check()
    }
    const poll = setInterval(() => refresh().catch(() => {}), 3000)
    return () => {
      clearInterval(tick)
      clearInterval(poll)
    }
  }, [])
  const Component = {
    site: Site,
    sso: VouchAuth,
    logout: Logout,
    wallet: Wallet,
    inbox: Inbox,
  }[surface]
  return (
    <Context.Provider value={{ s, a: actions, clock: s.clock }}>
      <Component />
    </Context.Provider>
  )
}
if (surface === 'wallet') {
  window.vouchWalletView = { update, actions, state: () => state }
  window.dispatchEvent(new Event('vouch-wallet-view'))
}
createRoot(root).render(<View />)
