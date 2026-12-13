// Types for @vouch/credential (SHARED.md §3b, AGREED).
import type { JubjubPoint } from '@midnight-ntwrk/compact-runtime';

export type Hex32 = string;                 // 64 lowercase hex chars, no 0x
export type Channel = 'email' | 'sms';
export type DecimalString = string;
export type WirePoint = { x: DecimalString; y: DecimalString };
export type IssuerSecretKey = bigint;       // Jubjub scalar, 0 < k < group order

export type CredentialV1 = {
  version: 1;
  channel: Channel;
  serial: Hex32;
  holderCommitment: Hex32;
  expiresAt: number;                        // unix seconds; must be >= the request deadline
  issuerPublicKey: WirePoint;               // display / pre-check only; the circuit uses the PINNED key
  signature: { R: WirePoint; s: DecimalString }; // R = announcement, s = response (#30)
};
export type RuntimeSignature = { announcement: JubjubPoint; response: bigint };
export type CredentialFields = { channel: Channel; holderCommitment: Hex32; expiresAt: number };

export declare const CHANNELS: readonly ['email', 'sms'];
export declare class CredentialFormatError extends Error {}

export declare function signCredential(fields: CredentialFields, issuerSecretKey: IssuerSecretKey, opts?: { serial?: Hex32 }): CredentialV1;
export declare function verifyCredential(credential: CredentialV1, pinnedPublicKey: WirePoint): boolean;
export declare function credentialMessage(fields: CredentialFields & { version?: 1; serial: Hex32 }): bigint;
export declare function holderCommitmentOf(walletSecret: Hex32): Hex32;
export declare function receiptOf(walletSecret: Hex32, nonce: Hex32): Hex32;
export declare function nullifierOf(serial: Hex32, walletSecret: Hex32): Hex32;
export declare function issuerKeyFromDecimal(decimal: DecimalString): IssuerSecretKey;
export declare function issuerPublicKeyOf(issuerSecretKey: IssuerSecretKey): WirePoint;
export declare function toClaimArgs(credential: CredentialV1): {
  version: bigint; channel: bigint; serial: Uint8Array; holderCommitment: Uint8Array; expiresAt: bigint; sig: RuntimeSignature;
};

export declare function decodeClaimState(serialized: Uint8Array): { receipts: Map<Hex32, bigint>; nullifiers: Set<Hex32> };

export declare function encodeCredential(credential: CredentialV1): string;
export declare function decodeCredential(json: string): CredentialV1;
export declare function validateCredential(value: unknown): CredentialV1;
export declare function sigFromWire(sig: CredentialV1['signature']): RuntimeSignature;
export declare function sigToWire(sig: RuntimeSignature): CredentialV1['signature'];
export declare function pointFromWire(p: WirePoint, name?: string): JubjubPoint;
export declare function pointToWire(p: JubjubPoint): WirePoint;
export declare function channelToCode(ch: Channel): bigint;
export declare function codeToChannel(code: bigint | number): Channel;
export declare function hexToBytes(h: Hex32, name?: string): Uint8Array;
export declare function bytesToHex(u8: Uint8Array): Hex32;
export declare function isHex32(v: unknown): v is Hex32;

// P6: shared claim pre-checks and log masking.
export declare const MIN_SECONDS_TO_CLAIM: 75;
export declare class ClaimCheckError extends Error { code: 'bad_credential' | 'expired' | 'too_late'; detail?: string }
export declare function checkCredential(cred: CredentialV1, opts: { handoff: { channel: Channel; deadline: number }; holderCommitment: Hex32; pinnedKeys: Record<Channel, WirePoint> }): CredentialV1;
export declare function secondsLeft(handoff: { deadline: number }, now?: () => number): number;
export declare function assertTimeToClaim(handoff: { deadline: number }, now?: () => number, extraSeconds?: number): void;
export declare const E164: RegExp;
export declare function maskEmail(email: string): string;
export declare function maskPhone(phone: string): string;
export declare function maskDestination(channel: Channel, destination: string): string;
export declare function maskHex(hex: string): string;
export declare function redactConsole(secrets: string[], c?: Console): () => void;
