// P6: in-memory private state provider (02-relay.md B.2). Implements the Midnight.js 6 PrivateStateProvider interface,
// scoped per contract like the level provider, but nothing ever touches the disk. The relay stores one entry per job
// ({ walletSecret: Uint8Array }) and removes it when the job ends.
export class InMemoryPrivateStateProvider {
  #states = new Map();      // contractAddress -> Map(privateStateId -> state)
  #signingKeys = new Map(); // contractAddress -> signing key

  forContract(contractAddress) {
    if (!this.#states.has(contractAddress)) this.#states.set(contractAddress, new Map());
    const states = this.#states.get(contractAddress);
    return {
      contractAddress,
      async set(id, state) { states.set(id, state); },
      async get(id) { return states.has(id) ? states.get(id) : null; },
      async remove(id) { states.delete(id); },
      async clear() { states.clear(); },
    };
  }
  async clearAll() { this.#states.clear(); }
  async setSigningKey(address, key) { this.#signingKeys.set(address, key); }
  async getSigningKey(address) { return this.#signingKeys.get(address) ?? null; }
  async removeSigningKey(address) { this.#signingKeys.delete(address); }
  async clearSigningKeys() { this.#signingKeys.clear(); }
  async exportSigningKeys() { throw new Error('The relay never exports signing keys'); }
  async importSigningKeys() { throw new Error('The relay never imports signing keys'); }
  // For tests: how many private states are held right now.
  get size() { let n = 0; for (const m of this.#states.values()) n += m.size; return n; }
}
