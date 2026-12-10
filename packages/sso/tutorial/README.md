# Build Vouch SSO from scratch

Build an identity provider that signs users in with passkeys, two web apps that share that sign-in, and a wallet handoff fixture. Along the way, you’ll see which server keeps each piece of state and why the browser visits several origins during a single sign-in.

You’ll need basic JavaScript, a text editor, a POSIX shell, Node 22 LTS with npm, and Chromium or another WebAuthn-capable browser with an authenticator. You can use a platform authenticator, a security key that supports resident credentials and user verification, or Chromium DevTools’ WebAuthn virtual authenticator. Install Docker or have PostgreSQL 17 available by lesson 3.

Start in an empty directory separate from your Vouch checkout. Every file heading names the destination relative to that new directory. Write the complete code block into the named file. When a later lesson lists the same filename, replace the whole file. Run each checkpoint before continuing and stop its servers with Ctrl+C. The direct dependency versions are pinned to the versions used in Vouch. npm creates the lockfiles as you install.

1. [Sign in to one app with a passkey](01-passkey-sign-in.md)
2. [Split the provider and app into workspaces](02-workspaces.md)
3. [Persist the provider in PostgreSQL](03-persistent-sso.md)
4. [Share sign-in across two apps](04-two-apps.md)
5. [Build and test a wallet handoff fixture](05-wallet-handoff.md)

The completed build covers Engineer A’s passkey SSO, SDK, demos, and handoff fixture at commit `e6cea33`. For a quick run of the existing repo, see the [two-app demo](../../../apps/passkey-demo/README.md). For the planned email issuer and proof-backed claim, see the [shared interfaces](../../../SHARED.md).
