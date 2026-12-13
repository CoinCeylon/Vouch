import { createHash, createHmac, randomBytes, timingSafeEqual } from 'node:crypto';

const digest = (...values) => createHash('sha256').update(JSON.stringify(values)).digest('hex');

export function createProofStub({ contractAddress }) {
  const key = randomBytes(32);
  const receipts = new Map();
  const serials = new Map();
  const signature = ({ channel, serial, holderCommitment, expiresAt }) =>
    createHmac('sha256', key).update(JSON.stringify([channel, serial, holderCommitment, expiresAt])).digest('hex');
  const decimal = (value) => BigInt('0x' + value).toString(10);

  function signCredential({ channel, holderCommitment, expiresAt }) {
    const credential = { version: 1, channel, serial: randomBytes(32).toString('hex'), holderCommitment, expiresAt,
      issuerPublicKey: { x: '0', y: '0' } };
    const mac = signature(credential);
    return { ...credential, signature: { R: { x: '0', y: '0' }, s: decimal(mac) } };
  }

  function submit({ request, walletSecret, credential, expectedReceipt }) {
    const now = Math.floor(Date.now() / 1000);
    if (now >= request.deadline || credential?.version !== 1 || credential.channel !== request.channel ||
        typeof walletSecret !== 'string' || !/^[a-f0-9]{64}$/.test(walletSecret) ||
        typeof credential.serial !== 'string' || !/^[a-f0-9]{64}$/.test(credential.serial) ||
        !Number.isSafeInteger(credential.expiresAt) || credential.expiresAt < request.deadline ||
        credential.holderCommitment !== digest('local-holder', walletSecret) ||
        expectedReceipt !== digest('local-receipt', walletSecret, request.nonce)) return false;
    const actual = credential.signature?.s;
    const expected = decimal(signature(credential));
    if (typeof actual !== 'string' || actual.length !== expected.length ||
        !/^[0-9]+$/.test(actual) || !timingSafeEqual(Buffer.from(actual), Buffer.from(expected))) return false;
    if (serials.has(credential.serial) || receipts.has(expectedReceipt)) return false;
    serials.set(credential.serial, credential.expiresAt);
    receipts.set(expectedReceipt, { channel: request.channel, deadline: request.deadline,
      txId: randomBytes(32).toString('hex') });
    return true;
  }

  const receiptReader = {
    async check({ expectedReceipt, channel, network, contractAddress: requestedContract }) {
      if (network !== 'preprod') return { status: 'unavailable', reason: 'wrong_network' };
      if (requestedContract !== contractAddress) return { status: 'unavailable', reason: 'contract_not_found' };
      const receipt = receipts.get(expectedReceipt);
      return receipt?.channel === channel
        ? { status: 'finalized', txId: receipt.txId, blockHeight: 1 }
        : { status: 'pending' };
    },
  };

  function cleanup() {
    const now = Math.floor(Date.now() / 1000);
    for (const [key, expiresAt] of serials) if (expiresAt <= now) serials.delete(key);
    for (const [key, receipt] of receipts) if (receipt.deadline <= now) receipts.delete(key);
  }

  return { signCredential, submit, receiptReader, cleanup };
}
