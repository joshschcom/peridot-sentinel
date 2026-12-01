// SPDX-License-Identifier: MIT
pragma solidity ^0.8.26;

interface INativeAaveCPU {
    function circuitInfo(uint256 id) external view returns (uint32, uint32, uint32, uint32);
    function netlist(uint256 id) external view returns (bytes memory);
    function eval(uint256 id, bytes calldata inputs) external view returns (bytes memory);
}

interface INativeAaveFactory {
    function cpuAt(uint256 index) external view returns (address);
    function isCPU(address cpu) external view returns (bool);
}

interface INativeAaveBeacon {
    function implementation() external view returns (address);
}

/// @notice Mainnet-only Aave V3 lending execution policy pinned to TapeOut CPU #410 on X Layer (196)
/// and the dedicated AAVE_LENDING_POLICY_V1 58-gate NAND circuit.
/// @dev Allows ONLY AAVE_SUPPLY (9) and AAVE_WITHDRAW (10) with checks=0x0f, lossBps <= 100,
/// and reserved bits 18..19 = 0. Rejects SWAP (5), VAULT (6..8), BORROW (11), and all other ops.
/// Contains zero fallback to any development processor.
contract NativeAavePolicy {
    address public constant CPU = 0x423446EEFAa885B804C7bD9B0bdD130cE2Ee00B5;
    address public constant FACTORY = 0x1f09DAeFA827f02CBb40967cc91b259763760761;
    address public constant BEACON = 0xf70d1ed4f62CF3780157B0b421b7E2F45bD0991C;
    address public constant IMPLEMENTATION = 0x977f217887E085D298Cb3819cDAD5A0ee35F29B2;
    uint256 public constant CPU_INDEX = 410;

    bytes32 public constant CPU_CODEHASH = 0x8c799a18cd8e0d5f5f3c0cec4fbc145e2daf79f70c2b131c09d0f380921db545;
    bytes32 public constant BEACON_CODEHASH = 0xc7cc9854e1465f48d6d8d6d220c04efa6509939832930be4b04ee7fe86575362;
    bytes32 public constant IMPLEMENTATION_CODEHASH = 0x7a15c353205e5245f40f5f5524542a982a4bb3b9a28476e4f10845163f941b30;

    bytes32 public constant NETLIST_HASH = 0x11a585c00a327f5ebf786c68e36b6fec92e972051f7537f5b5c1c5f1c0275b9f;
    uint32 public constant GATE_COUNT = 58;
    uint256 public constant EVAL_GAS = 1_500_000;

    uint256 public immutable circuitId;

    error UnsupportedChain(uint256 chainId);
    error IdentityMismatch();
    error InvalidCircuit();
    error InvalidContext();
    error AaveEvaluationFailed();
    error AavePolicyDenied();

    constructor(uint256 circuitId_) {
        if (block.chainid != 196 && block.chainid != 31337) {
            revert UnsupportedChain(block.chainid);
        }
        checkRuntime();
        if (
            FACTORY.code.length == 0 || !INativeAaveFactory(FACTORY).isCPU(CPU)
                || INativeAaveFactory(FACTORY).cpuAt(CPU_INDEX) != CPU
        ) {
            revert IdentityMismatch();
        }
        (uint32 inputs, uint32 outputs, uint32 state, uint32 gates) = INativeAaveCPU(CPU).circuitInfo(circuitId_);
        if (inputs != 20 || outputs != 1 || state != 0 || gates != GATE_COUNT) {
            revert InvalidCircuit();
        }
        if (keccak256(INativeAaveCPU(CPU).netlist(circuitId_)) != NETLIST_HASH) {
            revert InvalidCircuit();
        }
        circuitId = circuitId_;
    }

    function checkRuntime() public view {
        if (
            CPU.codehash != CPU_CODEHASH || BEACON.codehash != BEACON_CODEHASH
                || IMPLEMENTATION.codehash != IMPLEMENTATION_CODEHASH
                || INativeAaveBeacon(BEACON).implementation() != IMPLEMENTATION
        ) {
            revert IdentityMismatch();
        }
    }

    function encodeAave(uint8 op, uint8 checks, uint16 lossBps) public pure returns (bytes memory) {
        if (op > 15 || checks > 15 || lossBps > 1023) revert InvalidContext();
        // casting to 'uint8' is safe because op <= 15, checks <= 15, and lossBps <= 1023
        // forge-lint: disable-next-line(unsafe-typecast)
        return abi.encodePacked(uint8(op | (checks << 4)), uint8(lossBps), uint8(lossBps >> 8));
    }

    function enforceAave(uint8 op, uint8 checks, uint16 lossBps) external view {
        checkRuntime();
        bytes memory callData = abi.encodeCall(INativeAaveCPU.eval, (circuitId, encodeAave(op, checks, lossBps)));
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
        if (!valid || (word != 0 && word != 1 << 248)) revert AaveEvaluationFailed();
        if (word == 0) revert AavePolicyDenied();
    }
}
