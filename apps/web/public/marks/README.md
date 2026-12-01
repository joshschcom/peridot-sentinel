# Peridot Sentinel brand marks

The release includes 17 sanitized SVGs and one PNG. The app serves them locally. Each mark identifies the named token, chain or integration. The mark conveys neither endorsement nor availability. The surrounding UI supplies the network, release state and accessible name.

[SOURCES.json](SOURCES.json) records the source URL, original SHA-256, shipped SHA-256, category, artwork collection and usage reference for every file. GitHub entries include the upstream commit URL and Git blob ID. The Spark entry points to the exact RGB file in its published press kit.

| Use | Shipped files | Source and usage |
| --- | --- | --- |
| Aave protocol | `aave.svg` | Purple ghost logomark from the Aave DAO brand kit. Preserve the original ratio, clear space and approved color. [Aave brand guide](https://aave.com/brand) |
| Spark protocol | `spark.svg` | RGB Spark logomark from the official press kit. Retain the supplied pink–orange gradient. [Spark brand assets](https://docs.spark.finance/brand) |
| OKX provider | `okx.svg` | Black OKX wordmark from Simple Icons (CC0-1.0). Use a light backing and preserve its aspect ratio. [Simple Icons license](https://github.com/simple-icons/simple-icons/blob/b272c440b09ea0d2518bc5f3f27bfd028382dcde/LICENSE.md) · [OKX brand identity](https://www.okx.com/en-us/learn/okex-rebrands-to-okx) |
| Base network | `base.svg` | Blue square from Base’s official brand kit. [Base brand guide](https://brand.base.org/) |
| X Layer network | `xlayer.svg` | Branded chain 196 mark from Web3 Icons. Keep a light backing for the black paths. [X Layer mark and chain ID](https://web3icons.com/networks/x-layer) |
| Native OKB | `okb.png` | The OKB token mark comes from Trust Wallet’s contract-addressed OKB record. The record identifies the artwork. Chain-native identity comes from OKX. [OKB](https://www.okx.com/okb) · [Trust Wallet MIT notice](TRUSTWALLET-LICENSE.txt) |
| Tokens | `btc.svg`, `eth.svg`, `sol.svg`, `usdc.svg`, `usdt.svg`, `eurc.svg`, `pyusd.svg`, `dai.svg`, `avax.svg`, `xlm.svg`, `bnb.svg`, `sui.svg` | Branded token artwork from Web3 Icons. Preserve original paths and colors. Use verified asset identities for holdings. Never identify an arbitrary contract or mint from its ticker alone. [Web3 Icons artwork and rights](https://web3icons.com/about) · [MIT notice](WEB3ICONS-LICENSE.txt) |

The two MIT notices accompany the distributed files. Third-party marks remain the property of their respective owners. First-party brand kits supply identifiers under their published usage guidance. CryptoLogos provided no distributed files.

## Text treatments and withheld files

- **Uniswap protocol** uses descriptive text. Its official pink unicorn is identified in the inventory’s withheld section. The current policy permits truthful use of textual wordmarks by integrators and requires written permission for other uses. The implementation should include attribution at its first or most prominent mention. Uniswap is a trademark of Uniswap Labs. [Verified brand kit](https://github.com/Uniswap/brand-assets) · [Uniswap Labs trademark guidelines](https://support.uniswap.org/hc/en-us/articles/30934762216973-Uniswap-Labs-Trademark-Guidelines)

- **TapeOut** uses a text label. The official TapeKit and TAPs repositories document the protocol. The public website and those repositories did not yield a verified distributable protocol mark. A protocol specification’s license does not establish a license for an account avatar. [TapeOut](https://tapeout.net/) · [TapeKit](https://github.com/TapeOutProtocol/TapeKit) · [TAPs](https://github.com/TapeOutProtocol/TAPs)
- **Wrapped OKB** uses its verified underlying OKB mark with a wrapper indicator. Testnet mocks also carry a testnet qualifier. OKX’s official list identifies WOKB on chain 196 at `0xe538905cf8410324e03A5A23C1c177a474D59b2b` and supplies a separate CDN logo URI. The source image could not be retrieved for this snapshot. The composition identifies the underlying and wrapper. A standalone WOKB logo remains unavailable. [OKX X Layer token list](https://github.com/okx/xlayer-tokenlist/blob/main/xlayer.tokenlist.json)
- **Planned stock and fund entries** use text. The SPYx and NVDAx planning records have no network or contract, so neither is matched to an xStocks-issued instrument. For a future matched entry, resolve the issuer’s contract and apply the issuer’s design rules, including a 24 px minimum mark size. [xStocks issuer registry](https://github.com/backed-fi/cowswap-xstocks-tokenlist) · [xStocks brand kit](https://xstocks.com/us/partners/brand-kit)
- **Spark USDC vault shares** use the verified Spark issuer mark and a share indicator on the matching vault token. This composition identifies the issuer and share type.
- **Peridot Sentinel** uses the app’s established first-party identity. Token artwork does not identify a protocol, wrapped asset, test fixture, network or tradable security by resemblance alone.

## Verification

Run `python3 apps/web/scripts/check-marks.py` from the repository root. It compares all files to the inventory, verifies their hashes, parses SVG with a static element and attribute allowlist, validates local paint references, and checks PNG dimensions, chunk types and CRCs. The release SVGs contain only paths, gradient definitions and their presentation attributes. An independent raster comparison at 128 × 128 verified that each sanitized SVG paints the same pixels as its downloaded source.
