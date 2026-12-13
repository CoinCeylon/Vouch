import type * as __compactRuntime from '@midnight-ntwrk/compact-runtime';

export type Witnesses<PS> = {
  walletSecret(context: __compactRuntime.WitnessContext<Ledger, PS>): [PS, Uint8Array];
}

export type ImpureCircuits<PS> = {
  claim(context: __compactRuntime.CircuitContext<PS>,
        version_0: bigint,
        channel_0: bigint,
        serial_0: Uint8Array,
        holderCommitment_0: Uint8Array,
        expiresAt_0: bigint,
        sig_0: { announcement: __compactRuntime.JubjubPoint, response: bigint },
        requestedChannel_0: bigint,
        deadline_0: bigint,
        nonce_0: Uint8Array): Promise<__compactRuntime.CircuitResults<PS, []>>;
}

export type ProvableCircuits<PS> = {
  claim(context: __compactRuntime.CircuitContext<PS>,
        version_0: bigint,
        channel_0: bigint,
        serial_0: Uint8Array,
        holderCommitment_0: Uint8Array,
        expiresAt_0: bigint,
        sig_0: { announcement: __compactRuntime.JubjubPoint, response: bigint },
        requestedChannel_0: bigint,
        deadline_0: bigint,
        nonce_0: Uint8Array): Promise<__compactRuntime.CircuitResults<PS, []>>;
}

export type PureCircuits = {
  credentialMessage(version_0: bigint,
                    channel_0: bigint,
                    serial_0: Uint8Array,
                    holderCommitment_0: Uint8Array,
                    expiresAt_0: bigint): bigint;
  holderCommitmentOf(secret_0: Uint8Array): Uint8Array;
  receiptOf(secret_0: Uint8Array, nonce_0: Uint8Array): Uint8Array;
  nullifierOf(serial_0: Uint8Array, secret_0: Uint8Array): Uint8Array;
}

export type Circuits<PS> = {
  credentialMessage(context: __compactRuntime.CircuitContext<PS>,
                    version_0: bigint,
                    channel_0: bigint,
                    serial_0: Uint8Array,
                    holderCommitment_0: Uint8Array,
                    expiresAt_0: bigint): Promise<__compactRuntime.CircuitResults<PS, bigint>>;
  holderCommitmentOf(context: __compactRuntime.CircuitContext<PS>,
                     secret_0: Uint8Array): Promise<__compactRuntime.CircuitResults<PS, Uint8Array>>;
  receiptOf(context: __compactRuntime.CircuitContext<PS>,
            secret_0: Uint8Array,
            nonce_0: Uint8Array): Promise<__compactRuntime.CircuitResults<PS, Uint8Array>>;
  nullifierOf(context: __compactRuntime.CircuitContext<PS>,
              serial_0: Uint8Array,
              secret_0: Uint8Array): Promise<__compactRuntime.CircuitResults<PS, Uint8Array>>;
  claim(context: __compactRuntime.CircuitContext<PS>,
        version_0: bigint,
        channel_0: bigint,
        serial_0: Uint8Array,
        holderCommitment_0: Uint8Array,
        expiresAt_0: bigint,
        sig_0: { announcement: __compactRuntime.JubjubPoint, response: bigint },
        requestedChannel_0: bigint,
        deadline_0: bigint,
        nonce_0: Uint8Array): Promise<__compactRuntime.CircuitResults<PS, []>>;
}

export type Ledger = {
  readonly issuerPkEmail: __compactRuntime.JubjubPoint;
  readonly issuerPkSms: __compactRuntime.JubjubPoint;
  receipts: {
    isEmpty(): boolean;
    size(): bigint;
    member(key_0: Uint8Array): boolean;
    lookup(key_0: Uint8Array): bigint;
    [Symbol.iterator](): Iterator<[Uint8Array, bigint]>
  };
  nullifiers: {
    isEmpty(): boolean;
    size(): bigint;
    member(elem_0: Uint8Array): boolean;
    [Symbol.iterator](): Iterator<Uint8Array>
  };
}

export declare class Contract<PS = any, W extends Witnesses<PS> = Witnesses<PS>> {
  witnesses: W;
  circuits: Circuits<PS>;
  impureCircuits: ImpureCircuits<PS>;
  provableCircuits: ProvableCircuits<PS>;
  constructor(witnesses: W);
  initialState(context: __compactRuntime.ConstructorContext<PS>,
               pkEmail_0: __compactRuntime.JubjubPoint,
               pkSms_0: __compactRuntime.JubjubPoint): Promise<__compactRuntime.ConstructorResult<PS>>;
}

export declare function ledger(state: __compactRuntime.StateValue | __compactRuntime.ChargedState): Ledger;
export declare const pureCircuits: PureCircuits;
export declare const expectedVk: Record<string, string>;
export declare const circuitSignatures: __compactRuntime.CircuitSignatures;
export declare const declaredInterfaces: __compactRuntime.DeclaredInterfaces;
