# Vouch adoption and sustainability brief

[Project overview](../README.md) · [Preprod evidence](../README.md#preprod-evidence) · [Developer onboarding](https://github.com/CoinCeylon/Vouch/wiki/Getting-Started)

**Pilot proposal.** Start with a Sri Lankan community app that asks members to verify a phone before they can RSVP or post. The app already communicates through its own interface. Vouch lets the app make that decision without receiving the number in the verification response.

The prototype demonstrates the technical flow on Midnight Preprod. Commercial terms, customer demand and operating costs below are hypotheses to test.

## Who benefits

| Participant | Reason to try Vouch | What a pilot should establish |
|---|---|---|
| Community, marketplace or review app | Reduce the contact data passing through sign-up forms, logs and support systems | Which existing fields and operational steps can the developer actually remove? |
| Member | Sign in with a passkey and disclose a verification result to the app | Do members understand the consent screen and finish before the request expires? |
| SMS or email issuer | Earn a fee for checking the code and signing a credential | Can the partner cover delivery, resends, signing and support at an agreed service level? |
| Vouch operator | Charge the app for successful checks and sponsor hosted proofs | Does the contribution per success cover ongoing infrastructure, maintenance and support? |

Start with apps that can remove the destination from their own workflow. A courier that must call a customer still needs a number. A phone check also cannot establish one person per account or replace identity checks.

## Why an app would switch

A developer could send a code directly and delete the number immediately. That is a reasonable baseline. It still puts the destination through the developer's own systems. Vouch moves the check to an issuer and gives the app an OpenID Connect result. Compare the approaches on engineering effort, data exposure, conversion and total cost.

A conventional identity provider can also issue a verified flag. Vouch separates the destination check from the service that knows the app account. Midnight provides a shared record of trusted issuer keys, used credentials and verification receipts. The contract checks the proof without publishing a phone number or email address.

This design still trusts the issuer to check control. The hosted relay briefly receives proof inputs. Pooling observations across services could reconnect an account to a number. A pilot should test deployment boundaries and log handling with the partner. See [architecture and privacy](https://github.com/CoinCeylon/Vouch/wiki/Architecture-and-Privacy).

For local regulatory context, Sri Lanka’s [Gazette 2498/16](https://documents.gov.lk/api/content-file-proxy?file=%2Fextra-gazette-content%2F2498-16_E_1785745588.pdf) sets **1 January 2027** for sections 2 and 3 and Parts I and III of the Personal Data Protection Act. Each participant must assess its own obligations. Using Vouch alone does not establish compliance.

## Proposed economics

Charge the app for a successful check. Pay the issuer for a credential and cover hosted proving and sponsorship from that revenue. The member pays no fee in hosted mode. The prototype does not implement billing or settle commercial payments.

The following is an illustrative budget in **Sri Lankan rupees per successful verification**. It assumes one credential and one proof per success.

| Item | Email | Phone |
|---|---:|---:|
| Proposed app price | 1.00 | 3.00 |
| Assumed issuer payout | 0.30 | 1.50 |
| Assumed hosted proof cost | 0.30 | 0.30 |
| Amount left before other costs | **0.40** | **1.20** |

The last row must still cover failed attempts, sponsorship, idle capacity, support, monitoring and overhead. Test DUST usage does not establish a commercial network cost. For example, if a phone check takes two paid credentials and one proof, the assumed cost rises to LKR 3.30. At LKR 3.00 per sale, that loses LKR 0.30 before overhead.

### Price comparisons and partner incentives

- [SMSlenz pay-as-you-go pricing](https://smslenz.lk/pricing) lists LKR 0.59 per message. At an assumed 1.2 messages per success, that is about LKR 0.71 in delivery charges. The proposed LKR 1.50 payout leaves an issuer about LKR 0.79 before setup, signing, support and other expenses.
- [Twilio Verify](https://www.twilio.com/en-us/verify/pricing) lists a USD 0.05 successful verification charge plus messaging fees for SMS. Messaging fees vary by destination. A raw SMS and a managed verification service cover different work.

These are public reference prices, not partner quotes. Ask prospective customers to compare their current complete flow against the pilot. Ask the issuer to specify which party pays for failed deliveries, abandoned sign-ins and retries.

## A path to sustained operation

1. **Recruit one issuer and two or three pilot apps.** Prioritize a partner that already handles OTPs. Agree on service availability, incident handling and how to count billable events without sharing a contact-to-account mapping.
2. **Run a bounded Preprod pilot.** Begin with simulated delivery. Integrate a partner sandbox for the next trial. Measure median and tail latency, completion, resend rate, proof failures, cost per success and integration time. Compare with each app’s existing flow.
3. **Support developers.** Use the [Express tutorial](https://github.com/CoinCeylon/Vouch/wiki/Relying-Party-Tutorial) and [issuer example](https://github.com/CoinCeylon/Vouch/wiki/Issuer-Tutorial) to identify integration friction. Publish versioned SDK releases after stabilizing the interfaces. Today's packages are private workspaces.
4. **Expand only if the economics hold.** Compare recurring usage and willingness to pay with measured costs. An experimental allowance of 1,000 free successes would cost LKR 600 for email or LKR 1,800 for phone per app at the modeled variable rates, before overhead. Cap pilot spending and review it monthly.

| Risk | Decision before expanding |
|---|---|
| Proof latency drives abandonment | Compare completion against the existing flow. Use checks only for actions that need them. |
| Resends or failed proofs erase the margin | Renegotiate payout terms, control retries or change the price before scaling. |
| Issuer downtime or invalid signatures | Keep verification gated, monitor failures and rehearse coordinated key replacement. |
| Operators combine identifying records | Minimize retained data, audit access and offer local proving where appropriate. |

## Evidence and open questions

The team recorded three [Preprod runs](../README.md#preprod-evidence) taking 29.6–37.4 seconds end to end. They demonstrate feasibility with simulated delivery. They cannot establish production throughput, customer conversion, unit costs or market demand.

Before treating this as a viable business, ask pilot developers whether they actually stopped collecting destinations, ask users about the extra wait and obtain written issuer pricing. Revenue, partner commitments and pilot outcomes remain unconfirmed.
