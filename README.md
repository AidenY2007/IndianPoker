# Indian Hold'em — on-chain

No-limit Texas Hold'em where **everyone can see your hole cards except you**, built as zero-knowledge
mental poker on **MegaETH testnet**. No dealer, server or contract ever knows a card before the rules allow it.

- **Deck privacy:** ElGamal encryption on BabyJubJub under a key made of every player's secret.
- **Fair shuffle:** each player shuffles and re-encrypts the deck with a Groth16 proof that the contract verifies.
- **The "Indian" deal:** your own decryption share of your cards is public. Your opponents exchange their
  shares privately (one-time-padded with ECDH + Poseidon, proven correct in-circuit and posted as events),
  so every opponent can open your cards and you can't.
- **Settlement:** the contract decodes the board and showdown cards itself, runs a 7-card evaluator, pays side
  pots and split pots, enforces timeouts and slashes stallers.

The web app has an animated **How it works** page (`/how`) that explains all of this in depth.

## Deploy from your EOA (MegaETH testnet)

```bash
npm install
cp .env.example .env        # then set PRIVATE_KEY=0x… (a testnet-only wallet)
npm run estimate            # optional: shows deploy gas/cost (≈0.0011 ETH)
npm run deploy              # builds contracts, deploys 3 verifiers + IndianPoker, creates 3 tables
npm run dev                 # http://localhost:5173
```

- Fund the deployer at <https://testnet.megaeth.com> (1 ETH/day). A deployment costs about **0.0011 ETH**.
- `npm run deploy` writes the address to `web/src/deployments.json`, and the web app picks it up automatically.
- `.env` is git-ignored. Never commit or paste your private key.

## Play

1. Open the app, connect a wallet (it offers to add MegaETH testnet, chain id 6343), and pick a table.
2. Click an empty seat and choose a buy-in. You sign **one** message, which derives
   - your card key (BabyJubJub), and
   - a **session key** that sends game transactions without wallet popups. The join transaction forwards
     0.003 ETH to it for gas.
3. Your browser automatically shuffles, deals, reveals and generates every proof in a Web Worker.
   You only make the betting decisions.

**Play solo with bots:** `npm run bots -- --table 1 --count 2`. Bots are funded from your `PRIVATE_KEY` and
keep their keys in `.bots.json`. Press Ctrl-C and they leave and cash out.

## Let others play (host the web app)

The contracts are public on MegaETH, so the web app is a plain static site. Host it anywhere and share the URL.

**Vercel (recommended, auto-redeploys on every push):** go to vercel.com/new, import this GitHub repo, and click Deploy.
`vercel.json` already sets the build command (`npm run build`), the output folder (`web/dist`) and the SPA rewrites.

**Netlify / Cloudflare Pages:** set the build command to `npm run build` and the output directory to `web/dist`.
`web/public/_redirects` handles the routing.

The 110 MB shuffle proving key is served as six parts of 20 MB or less (`circuits/manifest.json`), and the
browser joins them itself, so per-file host limits don't matter.

Your players need:
1. A browser wallet (MetaMask, Rabby, …). The app offers to add MegaETH testnet (chain 6343).
2. A little testnet ETH from <https://testnet.megaeth.com>: the buy-in plus 0.003 ETH for session gas.
3. A table link, e.g. `https://your-site/table/1`.

## Run everything locally (no testnet funds)

```bash
npm run anvil                                  # terminal 1
npm run deploy:local                           # terminal 2
npm run bots -- --network local --table 1 --count 2
npm run dev:local                              # adds a "Mock Connector" dev wallet
```

## Layout

| Path | What |
| --- | --- |
| `circuits/src/` | `shuffle.circom` (52-card shuffle, 206k constraints), `reveal.circom` (decryption share), `share.circom` (padded private shares) |
| `circuits/build.sh` | compile + Groth16 setup on the PSE perpetual powers-of-tau (2^18) |
| `contracts/src/` | `IndianPoker.sol`, `BabyJubJub.sol`, `HandEvaluator.sol`, generated verifiers |
| `sdk/src/` | curve math, deck, Indian dealing protocol, evaluator, prover, `TableEngine` (shared by web + bots) |
| `web/` | Vite + React + wagmi app: lobby, table, how-it-works |
| `scripts/` | `deploy.ts`, `bots.ts`, `estimate.ts`, ABI export |

## Tests

```bash
npm run test:sdk          # protocol: 2–6 players, owners can never decrypt their own cards, fold dumps, real proofs
npm run contracts:test    # betting, side pots, splits, min-raise rules, timeouts, slashing + full hand with real proofs
```

## Security notes (testnet)

- **Collusion:** any opponent can tell you your cards out-of-band. No protocol can prevent that.
- **Trusted setup:** the Groth16 phase 2 is a single local contribution on top of the public PSE ceremony.
  That's fine for a testnet; real stakes need a multi-party ceremony. If you rebuild the circuits
  (`npm run circuits:build`), the zkeys change, so **redeploy** the verifiers.
- **Key storage:** the card key and session key are cached in the browser's localStorage, and signing
  again re-derives them.
- `web/public/circuits/shuffle.zkey` is about 110 MB, which is over GitHub's 100 MB file limit. Use Git LFS
  or host it separately if you push this repo.
