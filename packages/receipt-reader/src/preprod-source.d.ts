import type { ChainSource, ReceiptReader } from './index.js';
export type PreprodOptions = { contractAddress: string; blockfrostProjectId: string; minConfirmations?: number; timeoutMs?: number; log?: (line: string) => void };
export declare function preprodSource(opts: { contractAddress: string; blockfrostProjectId?: string; queryURL?: string; subscriptionURL?: string; fetch?: typeof fetch }): ChainSource;
export declare function createPreprodReader(opts: PreprodOptions): ReceiptReader;
