import { Buffer } from 'buffer';
import { constructJubjubPoint, ContractState, jubjubPointX, jubjubPointY } from '@midnight-ntwrk/compact-runtime';
import { deployContract } from '@midnightntwrk/midnight-js-contracts';
import { dappConnectorProofProvider, dappConnectorWalletProviders } from '@midnightntwrk/midnight-js-dapp-connector-proof-provider';
import { FetchZkConfigProvider } from '@midnightntwrk/midnight-js-fetch-zk-config-provider';
import { indexerPublicDataProvider } from '@midnightntwrk/midnight-js-indexer-public-data-provider';
import { levelPrivateStateProvider } from '@midnightntwrk/midnight-js-level-private-state-provider';
import { CostModel } from '@midnightntwrk/midnight-js-protocol/v9';
import { CompiledContract } from '@midnightntwrk/midnight-js-protocol/v9/compact-js';
import { networks, validatePassword } from '@midnightntwrk/midnight-js-utils';
import { Contract, ledger } from '../managed/vouch-claim/contract/index.js';
import p3 from '../../packages/credential/deployments/preprod-p3.json';

globalThis.Buffer ??= Buffer;
const networkId = 'preprod';
const field = (id) => document.getElementById(id);
const status = (message) => { field('status').textContent = message; };
const compiledContract = CompiledContract.make('vouch-claim', Contract).pipe(
  CompiledContract.withWitnesses({ walletSecret: ({ privateState }) => [privateState, privateState.walletSecret] }),
  CompiledContract.withCompiledFileAssets('/'),
);

field('deploy').addEventListener('submit', async (event) => {
  event.preventDefault();
  const submit = field('submit');
  submit.disabled = true;
  field('address').value = '';
  const projectId = field('project').value.trim();
  const password = field('password').value;
  try {
    validatePassword(password);
    const x = field('key-x').value.trim();
    const y = field('key-y').value.trim();
    if (![x, y].every((value) => /^(0|[1-9][0-9]{0,77})$/.test(value))) {
      throw new Error('Enter both decimal coordinates of the domain issuer public key.');
    }
    if (Object.values(p3.issuerPublicKeys).some((key) => key.x === x && key.y === y)) {
      throw new Error('Use a public key dedicated to the Domain Policy Issuer.');
    }
    const pk = constructJubjubPoint(BigInt(x), BigInt(y));
    const connectors = Object.values(window.midnight ?? {}).filter((wallet) =>
      typeof wallet?.connect === 'function' && String(wallet.apiVersion).startsWith('4.'));
    const connector = connectors.find((wallet) => wallet.rdns === 'io.lace') ?? connectors[0];
    if (!connector) throw new Error('Open this page with Lace installed.');
    status('Connect your Preprod wallet in Lace.');
    const api = await connector.connect(networkId);
    const connection = await api.getConnectionStatus();
    if (connection.status !== 'connected' || connection.networkId !== networkId) {
      throw new Error('Switch Lace to Midnight Preprod.');
    }
    const dust = await api.getDustBalance();
    if (dust.balance === 0n) {
      throw new Error('Lace reports zero tDUST on Preprod. Check wallet sync and wait for tDUST generation before deploying.');
    }
    const { unshieldedAddress: accountId } = await api.getUnshieldedAddress();
    const net = networks.preprod(projectId);
    const publicDataProvider = indexerPublicDataProvider({ queryURL: net.indexer.queryURL, subscriptionURL: net.indexer.subscriptionURL });
    const zkConfigProvider = new FetchZkConfigProvider(location.origin + '/zk/vouch-claim', { fetchFunc: fetch.bind(window) });
    const providers = {
      ...await dappConnectorWalletProviders(api),
      publicDataProvider,
      privateStateProvider: levelPrivateStateProvider({ privateStateStoreName: 'vouch-domain-state',
        signingKeyStoreName: 'vouch-domain-signing-keys', privateStoragePasswordProvider: () => password, accountId }),
      zkConfigProvider,
      proofProvider: await dappConnectorProofProvider(api, zkConfigProvider, CostModel.initialCostModel()),
      config: { networkId, ttlSeconds: 3600 },
    };
    status('Approve the deployment in Lace.');
    const deployed = await deployContract(providers, {
      compiledContract, privateStateId: 'vouch-domain-claim',
      initialPrivateState: { walletSecret: crypto.getRandomValues(new Uint8Array(32)) },
      args: [pk, pk],
    });
    const { contractAddress } = deployed.deployTxData.public;
    field('address').value = contractAddress;
    const read = await publicDataProvider.queryContractState(contractAddress);
    const state = ledger(ContractState.deserialize(read.contractState.serialize()).data);
    if ([state.issuerPkEmail, state.issuerPkSms].some((point) =>
      jubjubPointX(point) !== BigInt(x) || jubjubPointY(point) !== BigInt(y))) {
      throw new Error('The public keys on chain differ from the entered key.');
    }
    status('Deployment finalized. The public key matches the contract.');
  } catch (error) {
    let message = String(error?.message ?? error);
    if (message.startsWith('balanceTx rejected the transaction')) {
      const cause = error?.cause;
      const detail = [cause?.name, cause?.message].filter(Boolean).join(' ');
      message = /InsufficientFunds|insufficient funds|could not balance dust/i.test(detail)
        ? 'Lace reports insufficient spendable tDUST for the deployment fee.'
        : /failed to connect to proof server|transport error/i.test(detail)
          ? 'Lace could not reach its configured proof server while paying the deployment fee.'
          : 'Lace could not balance the deployment. Check its spendable tDUST, sync status, and proof server setting.';
    }
    for (const secret of [password, projectId].filter(Boolean)) message = message.replaceAll(secret, '[redacted]');
    status(message);
  } finally {
    submit.disabled = false;
  }
});
