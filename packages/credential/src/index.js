// @vouch/credential public API (Engineer B). See README.md and SHARED.md §3b.
export {
  CHANNELS, CredentialFormatError, bytesToHex, channelToCode, codeToChannel, decodeCredential, encodeCredential,
  hexToBytes, isHex32, pointFromWire, pointToWire, sigFromWire, sigToWire, validateCredential,
} from './codec.js';
export { decodeClaimState } from './state.js';
export {
  credentialMessage, holderCommitmentOf, issuerKeyFromDecimal, issuerPublicKeyOf, nullifierOf, receiptOf,
  signCredential, toClaimArgs, verifyCredential,
} from './sign.js';
