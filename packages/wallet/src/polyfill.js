// Midnight.js uses the Buffer global; browsers lack it (docs.midnight.network/guides/browser-dapp).
import { Buffer } from 'buffer';
globalThis.Buffer ??= Buffer;
