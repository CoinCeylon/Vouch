# How Vouch keeps the parties apart

Vouch lets a website learn one fact about you ("this person controls a verified email" or "a verified phone") without learning the email or phone itself. That only holds if the parties involved cannot pool what they know. This page shows how the demo keeps them apart, and how you can check it yourself.

The demo runs as separate Docker containers. Each party gets its own containers, its own networks and its own secrets. All of it runs on the Midnight Preprod testnet.

## The parties

| Party | Containers | What it does |
| --- | --- | --- |
| Issuer (an outside organisation) | `issuer`, `issuer-db` | Sends you a one time code and signs a credential once you type it in. Also runs the demo inbox, where codes "arrive" during the demo. |
| Vouch SSO | `sso`, `sso-db` | The sign in provider the website talks to. Uses passkeys. Tells the site "verified: yes" once your receipt is on chain. |
| Vouch relay | `relay`, `proof-server` | Builds the zero knowledge proof and pays the fee from Vouch's own sponsor wallet, so you need no wallet extension. |
| Vouch wallet | `wallet` | The browser page that runs the steps. It keeps your wallet secret in the browser. |
| Website | `site` | A demo site that signs you in with Vouch. |
| Chain | Midnight Preprod | Stores the receipt. Holds nothing that names you. |

## Who knows what

| | Email or phone | Your site account | Which sites you use | Receipt | Wallet secret |
| --- | --- | --- | --- | --- | --- |
| Issuer | **yes** | no | no | no | no |
| Vouch SSO | no | yes (passkey account) | yes | yes | no |
| Vouch relay | no | no | no | yes | **for one claim** (hosted mode only) |
| Website | no | yes | itself only | no | no |
| Chain | no | no | no | yes (public) | no |

The issuer is the only party that sees your email or phone, and it never sees a receipt. Vouch sees receipts and never sees the email or phone. The website learns only a yes.

## Who holds which secret

Each container gets its own secrets as files under `/run/secrets`, and nothing else. `npm run stack:check` lists them by name (never their contents) and fails if any container has a secret it should not.

| Container | Secrets |
| --- | --- |
| `issuer` | issuer signing keys (email, sms), OTP secret, issuer database password |
| `issuer-db` | issuer database password |
| `sso` | SSO config (cookie and client secrets), SSO database password, relay token, Blockfrost id |
| `sso-db` | SSO database password |
| `relay` | sponsor wallet seed, sponsor wallet state password, Blockfrost id, relay token |
| `site` | its own client secret |
| `wallet`, `proof-server` | none |

The sponsor seed lives only in the relay. The SSO holds no key that can spend money. The issuer keys live only in the issuer.

## Who can talk to whom

Each party sits on its own Docker networks. The databases and the proof server are on internal networks with no way out.

| Network | Members | Purpose |
| --- | --- | --- |
| `issuer-edge` | issuer | browser traffic to the issuer and the demo inbox |
| `issuer-data` (internal) | issuer, issuer-db | issuer database |
| `vouch-edge` | sso, relay, wallet | browser traffic to Vouch |
| `vouch-data` (internal) | sso, sso-db | SSO database |
| `vouch-internal` (internal) | sso, relay | the relay asks the SSO if a receipt is pending (token required) |
| `prover` (internal) | relay, proof-server | proof building |
| `site-edge` | site, sso | the site's server talks to the SSO (OIDC) |

Only the six browser ports are published, and only on `127.0.0.1`: SSO 3000, site 3001, issuer 3004, demo inbox 3005, relay 3006, wallet 5173.

Connections that must fail (`stack:check` tries each one):

- the issuer cannot reach the SSO, the relay or the SSO database
- the site cannot reach the relay or either database
- the relay cannot reach either database or the issuer
- the SSO cannot reach the proof server or the issuer database
- the wallet container cannot reach the SSO database or the proof server
- the SSO's private port 3100 refuses anyone without the token, and no container can reach it through the host

## What the logs show

Each service logs one masked line per step, so you can watch the separation live with `npm run stack:logs`:

```
[sso]    sign in started for site "Demo site" (email)
[issuer] code sent to j***@g***.com (email)
[issuer] credential signed for holder 9a0c…11fe (email)
[sso]    receipt registered 3f2a…9c1d
[relay]  claim 7c1e…a04b queued (position 1)
[sso]    receipt status 3f2a…9c1d -> pending
[relay]  claim 7c1e…a04b finalized at block 123456
[sso]    receipt 3f2a…9c1d found on chain, grant given
```

The issuer line has the masked email and no receipt. The SSO and relay lines have receipts and no email.

## Demo vs production

In the demo, we run every party on one laptop. In production:

- The issuer would be a separate company (a university, a phone carrier, an email provider) on its own servers. Vouch would only pin its public keys.
- The website would pay for its users' claims, so the sponsor wallet would be funded per site.
- Each party would have real TLS domains instead of `*.localhost`, and secrets would come from a secrets manager instead of local files.

## What hosted mode gives up

Hosted mode means the relay builds your proof for you. To do that, the browser sends the relay the wallet secret for that one claim. The relay never logs or stores it and drops it when the job ends, but while the job runs, it has it.

So in hosted mode, if Vouch and the issuer worked together, they could link a site account to an email. Lace mode removes this. There, your own Lace wallet and your own proof server build the proof, and the secret never leaves your machine. The wallet offers Lace mode with a switch (`?chain=lace`), and switches to it on the spot if the relay is down.

## Check it yourself

```
npm run stack:up       # start every container
npm run stack:check    # health, ports, secrets per container, allowed and blocked paths, clean logs
npm run stack:logs     # watch the masked step lines
```
