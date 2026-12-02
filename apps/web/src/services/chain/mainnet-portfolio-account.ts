import { getAddress, isAddress, isAddressEqual, keccak256, maxUint256, parseAbi, zeroAddress, type Address, type Hash, type PublicClient } from "viem";

/** Release-owned runtime identities, taken from a verified mainnet deployment. */
export interface MainnetFactoryIdentity {
  chainId: 196;
  factory: Address;
  factoryRuntimeHash: Hash;
  implementation: Address;
  implementationRuntimeHash: Hash;
}

// The current factory packet contains predicted CREATE addresses only. The three deployed
// founder pilots are separate contracts. Neither source identifies a deployed user factory.
export const APPROVED_MAINNET_USER_FACTORY: MainnetFactoryIdentity | null = null;

const factoryReads = parseAbi([
  "function implementation() view returns (address)",
  "function implementationCodeHash() view returns (bytes32)",
  "function accountOf(address user) view returns (address)",
  "function predictAccount(address user) view returns (address)",
  "function betaAllowlistEnabled() view returns (bool)",
  "function isBetaParticipant(address user) view returns (bool)",
  "function maxAccounts() view returns (uint256)",
  "function accountCount() view returns (uint256)",
]);
const ownerRead = parseAbi(["function owner() view returns (address)"]);
const implementationOwner = "0x000000000000000000000000000000000000dead";

type BetaAvailability = {
  access: "public" | "allowlisted" | "unlisted";
  accountCount: bigint;
  maxAccounts: bigint;
};

type Lookup = { status: "unconfigured" } | { status: "absent"; owner: Address; blockNumber: bigint; beta: BetaAvailability }
  | { status: "found"; owner: Address; account: Address; blockNumber: bigint };

/** Resolves the connected owner's minted clone. The prediction is checked only after accountOf returns a real account. */
export async function readMainnetPortfolioAccount(
  rpc: PublicClient,
  owner: Address,
  identity: MainnetFactoryIdentity | null = APPROVED_MAINNET_USER_FACTORY,
): Promise<Lookup> {
  if (!identity) return { status: "unconfigured" };
  if (!isAddress(owner) || isAddressEqual(owner, zeroAddress)) throw new Error("A valid wallet is required.");
  if (identity.chainId !== 196 || await rpc.getChainId() !== 196) throw new Error("X Layer mainnet is required.");

  const blockNumber = await rpc.getBlockNumber({ cacheTime: 0 });
  const at = { blockNumber };
  const [factoryCode, implementationCode] = await Promise.all([
    rpc.getCode({ ...at, address: identity.factory }), rpc.getCode({ ...at, address: identity.implementation }),
  ]);
  if (!factoryCode || factoryCode === "0x" || keccak256(factoryCode) !== identity.factoryRuntimeHash ||
      !implementationCode || implementationCode === "0x" || keccak256(implementationCode) !== identity.implementationRuntimeHash) {
    throw new Error("The factory deployment could not be verified.");
  }
  const factory = { ...at, address: identity.factory, abi: factoryReads } as const;
  const [implementation, hash, lockedOwner] = await Promise.all([
    rpc.readContract({ ...factory, functionName: "implementation" }),
    rpc.readContract({ ...factory, functionName: "implementationCodeHash" }),
    rpc.readContract({ ...at, address: identity.implementation, abi: ownerRead, functionName: "owner" }),
  ]);
  if (!isAddressEqual(implementation, identity.implementation) || hash !== identity.implementationRuntimeHash ||
      !isAddressEqual(lockedOwner, implementationOwner)) throw new Error("The factory implementation could not be verified.");

  const account = await rpc.readContract({ ...factory, functionName: "accountOf", args: [owner] });
  if (isAddressEqual(account, zeroAddress)) {
    const [allowlistEnabled, participant, maxAccounts, accountCount] = await Promise.all([
      rpc.readContract({ ...factory, functionName: "betaAllowlistEnabled" }),
      rpc.readContract({ ...factory, functionName: "isBetaParticipant", args: [owner] }),
      rpc.readContract({ ...factory, functionName: "maxAccounts" }),
      rpc.readContract({ ...factory, functionName: "accountCount" }),
    ]);
    if (typeof allowlistEnabled !== "boolean" || typeof participant !== "boolean" ||
        typeof maxAccounts !== "bigint" || typeof accountCount !== "bigint" ||
        accountCount < 0n || maxAccounts > maxUint256 || accountCount > maxAccounts) {
      throw new Error("The factory’s beta availability could not be verified.");
    }
    const access = allowlistEnabled ? (participant ? "allowlisted" : "unlisted") : "public";
    return { status: "absent", owner, blockNumber, beta: { access, accountCount, maxAccounts } };
  }
  const [prediction, code] = await Promise.all([
    rpc.readContract({ ...factory, functionName: "predictAccount", args: [owner] }), rpc.getCode({ ...at, address: account }),
  ]);
  // OpenZeppelin Clones.cloneDeterministic emits the canonical EIP-1167 runtime with this embedded address.
  const expectedCode = `0x363d3d373d3d3d363d73${implementation.slice(2).toLowerCase()}5af43d82803e903d91602b57fd5bf3`;
  if (!isAddressEqual(account, prediction) || code?.toLowerCase() !== expectedCode) throw new Error("The account identity could not be verified.");
  const actualOwner = await rpc.readContract({ ...at, address: account, abi: ownerRead, functionName: "owner" });
  if (!isAddressEqual(owner, actualOwner)) throw new Error("The account owner could not be verified.");
  return { status: "found", account: getAddress(account), owner, blockNumber };
}
