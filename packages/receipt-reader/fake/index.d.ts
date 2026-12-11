import type { ReceiptQuery, ReceiptReader, ReceiptResult, UnavailableReason } from '../src/index.js';
export declare const FAKE_CONTRACT_ADDRESS: string;
export interface FakeReceiptReader extends ReceiptReader {
  script(expectedReceipt: string, results: Array<ReceiptResult & { channel?: 'email' | 'sms' }>): FakeReceiptReader;
  finalize(expectedReceipt: string, opts?: { channel?: 'email' | 'sms'; txId?: string; blockHeight?: number }): FakeReceiptReader;
  setUnavailable(reason: UnavailableReason | null): FakeReceiptReader;
  readonly calls: ReceiptQuery[];
}
export declare function createFakeReader(opts?: { network?: 'preprod'; contractAddress?: string; delayMs?: number }): FakeReceiptReader;
