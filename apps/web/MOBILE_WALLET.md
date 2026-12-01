# Mobile wallet connections

On mobile HTTPS pages, Safari, Chrome, an installed PWA and an Android Trusted Web Activity use the same wagmi configuration. The wallet sheet first discovers installed providers. Outside an OKX-injected browser, **OKX Connect** loads OKX’s official Universal Provider 1.9.1 on demand, opens the wallet app and returns to a sanitized same-origin URL. No Reown project or paid account is involved. OKX documents app version 6.88.0 or later. [OKX EVM SDK](https://web3.okx.com/pt-br/onchainos/dev-docs/wallet/dapp-connect/app-connect-evm-sdk) · [SDK package](https://www.npmjs.com/package/@okxconnect/universal-provider)

The requested session includes X Layer 196 and optional X Layer Testnet 1952. Sentinel accepts a testnet network switch only if the wallet approved that chain. Otherwise the connected wallet sheet links to the same page in the OKX DApp browser. Existing browser-wallet and EIP-6963 connectors are available independently.

The SDK owns its bridge storage. Sentinel remembers the explicit connection choice and restores it without requesting another approval. New provider sessions and EVM accounts are checked by address and chain. Return, focus and provider session events update the current identity. Disconnection clears the local preference. A wallet refusal returns to the chooser. A suspended or unapproved wallet request must be completed or cancelled in OKX. Use the existing explicit draft export and import if Android chooses a separate browser profile.

The remote connector accepts reviewed EVM contract requests on chain 1952 and a single-use owner message for a validated monitoring operation. Before forwarding, it checks the current environment, online status, active chain and account again. The existing transaction simulation, deployment and calldata checks remain in the common write driver. Mainnet viewing never sends a transaction.

## Verification

Run the following from the repository root.

```sh
node --test apps/web/src/services/chain/okx-session.test.ts apps/web/src/services/chain/wallet-mobile.test.ts apps/web/src/lib/mobile-wallet.test.ts apps/web/src/lib/runner-status.test.ts
npm run typecheck -w @peridot/web
```

The automated wallet cases simulate approval, refusal, session restore, account and chain changes, withdrawal of permission, calldata forwarding and owner challenge expiry. No wallet signs or broadcasts transactions during these tests. A physical phone with current OKX Wallet is required to verify OS foreground return, the installed wallet’s testnet entitlement, cancellation in the native UI, and recovery after Android kills the browser or TWA. SDK dependencies include upstream-deprecated core-js 2 and CryptoJS; the SDK remains lazy-loaded.

## Optional Reown route

Reown lists a free Starter plan. For a future WalletConnect integration, an operator can create a Starter project in the Reown dashboard, capture its public project ID and authorize the exact app origins. Enable a WalletConnect connector only after supplying that ID, installing a version compatible with wagmi and testing its mobile session lifecycle. This build uses OKX Connect directly. [Reown pricing](https://reown.com/pricing) · [Reown dashboard](https://dashboard.reown.com/)
