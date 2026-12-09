# Open questions

Every question has an owner tag ([B], [A] or [both]) and a status (open, decided, dropped). Add the tag and status when you add a question.

From SHARED.md §7:

1. [both] **Use case.** What fact does the demo prove (e.g. verified student email), and what does the demo app do with it? Status: open.
2. [both] **Per-person uniqueness tag.** Does the credential carry a stable per-person tag? How does it relate to the nullifier? Kept out of the credential format for now. Status: open.
3. [both] **Per-request secret vs one-person-one-vote.** The roadmap uses a fresh `walletSecret` per request (unlinkable). That does not stop one person from acting many times. Do we need one-person-one-action for the use case? Status: open.
4. [B] **Tally on chain?** Does any count or aggregate live in the contract, or only receipts and nullifiers? Status: open.
5. [both] **SMS vs email-only for the hackathon.** Proposal: email only. Status: open.

Also found during scaffolding:

6. [B] The roadmap links to a "current contract" at `contracts/authorization.compact#L27` that is not in this repo. Is there earlier demo code we should look at, or was that link to a previous project? Status: open.
7. [B] Does Compact (at the pinned version) have built-in Jubjub Schnorr verification, or do we build it from curve primitives? Confirm in Phase 1. Status: open.
8. [B] What encoding do Jubjub points and scalars use on the wire (decimal vs hex)? A's issuer consumes the result. Confirm in Phase 1. Status: open.

Found during P0 setup:

9. [A] B renamed the specs folder `docs/specs/` to `docs/specs - Engineer B/` and updated SHARED.md §1. Has B told A? Status: decided (A informed 2026-12-09).
10. [B] Docker Desktop was stuck (P0 S3 parked). Status: decided (it started working; cause not recorded). S7 check: the proof server image runs natively on arm64, no `--platform` needed. Status: decided.
