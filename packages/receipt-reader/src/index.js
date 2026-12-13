// @vouch/receipt-reader (Engineer B), SHARED.md §3c. The real Preprod reader lives at '@vouch/receipt-reader/preprod'
// so code that only needs the fake does not load Midnight.js.
export { UNAVAILABLE_REASONS, ReceiptQueryError, checkQuery, releasesClaim } from './query.js';
export { SourceError, createReader } from './reader.js';
