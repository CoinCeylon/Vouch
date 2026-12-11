# Wallet setup (Midnight Preprod, test network only)

What a person needs before they can make the Vouch proof. Plan 20 minutes the first time, because DUST takes a moment to appear. Nothing here costs real money.

## 1. Lace

1. Install the Lace extension in Chrome (we used Lace 2.5.2).
2. Create a wallet with the Midnight account turned on. **Write the seed phrase on paper.** Never paste it into a website, a chat or a file.
3. Settings, Network: pick **Testnet**, then Midnight **Preprod**.
4. Settings, proof server: `http://localhost:6300` (see step 3).

## 2. Test funds and DUST

1. Copy the unshielded address (it starts `mn_addr_`) from Lace.
2. Paste it into the Preprod faucet: https://midnight-tmnight-preprod.nethermind.dev/ (5,000 tNIGHT per request).
3. In Lace, press **Generate tDUST**. DUST pays the fee. A few DUST appear in minutes and the amount grows over the next days. One proof needs very little.

## 3. Proof server (Docker)

The proof is made on your own computer. Start the proof server once, bound to this machine only:

```
docker run -d --name proof-server -p 127.0.0.1:6300:6300 midnightntwrk/proof-server:9.0.2
curl http://localhost:6300/version      # prints 9.0.2
```

Later, restart it with `docker start proof-server`. It runs natively on Apple Silicon.

## 4. Blockfrost project id

The wallet reads the chain through Blockfrost's Midnight Preprod indexer. Paste your project id into the wallet page when asked. It stays in tab memory and is never stored. Blockfrost is in maintenance mode and takes no new sign-ups (open question #16), so use an existing id. Ask the team for help if you have none.

## 5. Make the proof

1. Start on the site that wants to check you. It opens the wallet with a link.
2. Enter your email, then type the code you were sent.
3. Press **Prove and submit**. Approve the connection and then the transaction in Lace. Proving takes about 30 seconds, and the whole step takes about 70 seconds.
4. The **Done** screen shows the transaction. Go back to the site.

## When something goes wrong

| You see | Do this |
| --- | --- |
| Lace is not installed or not on Preprod | Do steps 1 and 2, then press **Try again** |
| No DUST | Press Generate tDUST in Lace, wait a minute, then **Try again** |
| You declined in Lace | Press **Try again** and approve |
| Could not reach a server, or no answer | Check the proof server (step 3) and your internet, then **Try again** |
| Less than 2 minutes left | Make the proof now. Under about 75 seconds, start again from the site |
| The request expired, or was already used | Go back to the site and start again |

If the wallet reports an error after you approved in Lace, it first checks the chain. When the proof did land, it shows Done.
