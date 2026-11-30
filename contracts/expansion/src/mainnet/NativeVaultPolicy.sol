// SPDX-License-Identifier: MIT
pragma solidity ^0.8.26;

interface INativeVaultCPU {
    function circuitInfo(uint256 id) external view returns (uint32, uint32, uint32, uint32);
    function netlist(uint256 id) external view returns (bytes memory);
    function eval(uint256 id, bytes calldata inputs) external view returns (bytes memory);
}

interface INativeVaultFactory {
    function cpuAt(uint256 index) external view returns (address);
    function isCPU(address cpu) external view returns (bool);
}

interface INativeVaultBeacon {
    function implementation() external view returns (address);
}

/// @notice Mainnet-only ERC-4626 vault execution policy pinned to TapeOut CPU #410 on X Layer (196)
/// and the dedicated VAULT_POLICY_V1 66-gate NAND circuit.
/// @dev Allows ONLY VAULT_DEPOSIT (6), VAULT_REDEEM (7), VAULT_WITHDRAW (8) with checks=0x0f,
/// slippageBps <= 100, and reserved bits 18..19 = 0. Explicitly rejects SWAP (5) and all other ops.
/// Contains zero fallback to any development processor.
contract NativeVaultPolicy {
    address public constant CPU = 0x423446EEFAa885B804C7bD9B0bdD130cE2Ee00B5;
    address public constant FACTORY = 0x1f09DAeFA827f02CBb40967cc91b259763760761;
    address public constant BEACON = 0xf70d1ed4f62CF3780157B0b421b7E2F45bD0991C;
    address public constant IMPLEMENTATION = 0x977f217887E085D298Cb3819cDAD5A0ee35F29B2;
    uint256 public constant CPU_INDEX = 410;

    bytes32 public constant CPU_CODEHASH = 0x8c799a18cd8e0d5f5f3c0cec4fbc145e2daf79f70c2b131c09d0f380921db545;
    bytes32 public constant BEACON_CODEHASH = 0xc7cc9854e1465f48d6d8d6d220c04efa6509939832930be4b04ee7fe86575362;
    bytes32 public constant IMPLEMENTATION_CODEHASH = 0x7a15c353205e5245f40f5f5524542a982a4bb3b9a28476e4f10845163f941b30;

    bytes32 public constant NETLIST_HASH = 0x21afff026c30f62835dcd916c58562b56c9d9cf791e1737adda6bd91b503147c;
    uint32 public constant GATE_COUNT = 66;
    uint256 public constant EVAL_GAS = 1_500_000;

    uint256 public immutable circuitId;

    error UnsupportedChain(uint256 chainId);
    error IdentityMismatch();
    error InvalidCircuit();
    error InvalidContext();
    error VaultEvaluationFailed();
    error VaultPolicyDenied();

    constructor(uint256 circuitId_) {
        if (block.chainid != 196 && block.chainid != 31337) {
            revert UnsupportedChain(block.chainid);
        }
        checkRuntime();
        if (
            FACTORY.code.length == 0 || !INativeVaultFactory(FACTORY).isCPU(CPU)
                || INativeVaultFactory(FACTORY).cpuAt(CPU_INDEX) != CPU
        ) {
            revert IdentityMismatch();
        }
        (uint32 inputs, uint32 outputs, uint32 state, uint32 gates) = INativeVaultCPU(CPU).circuitInfo(circuitId_);
        if (inputs != 20 || outputs != 1 || state != 0 || gates != GATE_COUNT) {
            revert InvalidCircuit();
        }
        if (keccak256(INativeVaultCPU(CPU).netlist(circuitId_)) != NETLIST_HASH) {
            revert InvalidCircuit();
        }
        circuitId = circuitId_;
    }

    function checkRuntime() public view {
        if (
            CPU.codehash != CPU_CODEHASH || BEACON.codehash != BEACON_CODEHASH
                || IMPLEMENTATION.codehash != IMPLEMENTATION_CODEHASH
                || INativeVaultBeacon(BEACON).implementation() != IMPLEMENTATION
        ) {
            revert IdentityMismatch();
        }
    }

    function encodeVault(uint8 op, uint8 checks, uint16 slippageBps) public pure returns (bytes memory) {
        if (op > 15 || checks > 15 || slippageBps > 1023) revert InvalidContext();
        // casting to 'uint8' is safe because op <= 15, checks <= 15, and slippageBps <= 1023
        // forge-lint: disable-next-line(unsafe-typecast)
        return abi.encodePacked(uint8(op | (checks << 4)), uint8(slippageBps), uint8(slippageBps >> 8));
    }

    function enforceVault(uint8 op, uint8 checks, uint16 slippageBps) external view {
        checkRuntime();
        bytes memory callData = abi.encodeCall(INativeVaultCPU.eval, (circuitId, encodeVault(op, checks, slippageBps)));
        address target = CPU;
        bool valid;
        uint256 word;
        assembly ("memory-safe") {
            let p := mload(0x40)
            mstore(p, 0)
            mstore(add(p, 32), 0)
            mstore(add(p, 64), 0)
            let ok := staticcall(EVAL_GAS, target, add(callData, 32), mload(callData), p, 96)
            mstore(0x40, add(p, 96))
            valid := and(and(ok, eq(returndatasize(), 96)), and(eq(mload(p), 32), eq(mload(add(p, 32)), 1)))
            word := mload(add(p, 64))
        }
        if (!valid || (word != 0 && word != 1 << 248)) revert VaultEvaluationFailed();
        if (word == 0) revert VaultPolicyDenied();
    }
}
