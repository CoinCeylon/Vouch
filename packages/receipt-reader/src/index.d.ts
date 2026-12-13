// Types for @vouch/receipt-reader (SHARED.md §3c, DRAFT).
export type Hex32 = string;
export type ReceiptQuery = { expectedReceipt: Hex32; channel: 'email' | 'sms'; network: 'preprod'; contractAddress: string };
export type UnavailableReason = 'network_error' | 'indexer_error' | 'wrong_network' | 'contract_not_found';
export type ReceiptResult =
  | { status: 'pending' }
  | { status: 'finalized'; txId: string; blockHeight: number }
  | { status: 'unavailable'; reason: UnavailableReason };
export interface ReceiptReader { check(q: ReceiptQuery): Promise<ReceiptResult>; }
export type ReaderConfig = { network: 'preprod'; contractAddress: string };

export declare const UNAVAILABLE_REASONS: readonly UnavailableReason[];
export declare class ReceiptQueryError extends Error {}
export declare function checkQuery(q: ReceiptQuery, config: ReaderConfig): ReceiptResult | null;
export declare function releasesClaim(r: ReceiptResult | undefined): boolean;

// A chain source the reader runs on (real: '@vouch/receipt-reader/preprod'; or a test double).
export interface ChainSource {
  tipHeight(): Promise<number>;
  deployHeight(): Promise<number>;
  receiptsAt(height?: number): Promise<Map<Hex32, bigint> | null>;
  actionAt(height: number, receipt: Hex32): Promise<{ txId: string; blockHeight: number }>;
}
export declare class SourceError extends Error { reason: 'network_error' | 'indexer_error'; }
export type ReaderOptions = {
  source: ChainSource; contractAddress: string; network?: 'preprod';
  minConfirmations?: number; timeoutMs?: number; log?: (line: string) => void;
};
export declare function createReader(opts: ReaderOptions): ReceiptReader;
