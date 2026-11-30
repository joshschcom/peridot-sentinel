// TAP-02 stateless NAND compiler for VAULT_POLICY_V1 (dedicated 4th TapeOut CPU #410 circuit).
// Wires 0 and 1 are constants, inputs 0..19 start at wire 2.
// Input encoding (20 bits, 3 bytes little-endian):
//   bits 0..3  : op (allowed: 6=VAULT_DEPOSIT, 7=VAULT_REDEEM, 8=VAULT_WITHDRAW; all other ops incl. 5=SWAP denied)
//   bits 4..7  : checks (all 4 safety bits must be 1 -> 0x0f: identityOk, capacityOk, positionCapOk, ratioOk)
//   bits 8..17 : slippageBps (10-bit unsigned 0..1023; allowed <= 100, denied >= 101)
//   bits 18..19: reserved (must both be 0, matching circuit #4 EXECUTION_V2)
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { encodeFunctionData, formatEther, keccak256, parseAbi, toHex } from 'viem';

const REPO_ROOT = resolve(new URL('../../..', import.meta.url).pathname);

export function compileVaultPolicy() {
  const gates = [];
  const nand = (a, b) => {
    gates.push([a, b]);
    return 21 + gates.length;
  };
  const not = (a) => nand(a, a);
  const and = (a, b) => not(nand(a, b));
  const or = (a, b) => nand(not(a), not(b));
  const input = (bit) => 2 + bit;

  // Reuse inverted input wires so gate count stays compact (~67 NAND gates, well under 209 unused NAND)
  const b0 = input(0);
  const b1 = input(1);
  const b2 = input(2);
  const b3 = input(3);
  const nb0 = not(b0);
  const nb1 = not(b1);
  const nb2 = not(b2);
  const nb3 = not(b3);

  // op == 6 (0110) OR op == 7 (0111)  <=>  !b3 & b2 & b1
  const is6or7 = and(nb3, and(b2, b1));
  // op == 8 (1000)                    <=>  b3 & !b2 & !b1 & !b0
  const is8 = and(and(b3, nb2), and(nb1, nb0));
  const opOk = or(is6or7, is8);

  // checks == 0x0f (bits 4..7 all 1)
  const checksOk = and(and(input(4), input(5)), and(input(6), input(7)));

  // Unsigned 10-bit slippageBps (bits 8..17) <= 100, LSB to MSB
  let within100 = 1;
  for (let bit = 0; bit < 10; bit++) {
    const clear = not(input(8 + bit));
    within100 = (100 >> bit) & 1 ? or(clear, within100) : and(clear, within100);
  }

  // Reserved bits 18..19 must both be 0
  const reservedZero = and(not(input(18)), not(input(19)));

  // Final output wire (last gate)
  and(and(opOk, checksOk), and(within100, reservedZero));

  const program = Buffer.alloc(gates.length * 7);
  gates.forEach(([a, b], i) => {
    program.writeUIntBE(a, i * 7 + 1, 3);
    program.writeUIntBE(b, i * 7 + 4, 3);
  });
  const netlist = toHex(program);
  return {
    schema: 'sentinel-vault-policy-v1',
    name: 'Vault Policy V1 (VAULT_POLICY_V1)',
    nIn: 20,
    nOut: 1,
    nState: 0,
    gateCount: gates.length,
    allowedOps: [6, 7, 8],
    requiredChecksMask: 15,
    maxSlippageBps: 100,
    reservedZeroBits: [18, 19],
    netlistHash: keccak256(netlist),
    netlist,
  };
}

export function encodeVault(op, checks, slippageBps, reserved = 0) {
  if (!Number.isInteger(op) || op < 0 || op > 15) throw new RangeError('invalid op');
  if (!Number.isInteger(checks) || checks < 0 || checks > 15) throw new RangeError('invalid checks');
  if (!Number.isInteger(slippageBps) || slippageBps < 0 || slippageBps > 1023) throw new RangeError('invalid slippageBps');
  if (!Number.isInteger(reserved) || reserved < 0 || reserved > 3) throw new RangeError('invalid reserved');
  const word = op | (checks << 4) | (slippageBps << 8) | (reserved << 18);
  return toHex(Uint8Array.of(word & 255, (word >> 8) & 255, (word >> 16) & 255));
}

export function evalNetlistLocal(netlistHex, inputsHex) {
  const prog = Buffer.from(netlistHex.slice(2), 'hex');
  const inp = Buffer.from(inputsHex.slice(2), 'hex');
  assert.equal(prog.length % 7, 0);
  const nGates = prog.length / 7;
  const wires = new Uint8Array(22 + nGates);
  wires[0] = 0;
  wires[1] = 1;
  for (let bit = 0; bit < 20; bit++) {
    wires[2 + bit] = (inp[bit >> 3] >> (bit & 7)) & 1;
  }
  for (let i = 0; i < nGates; i++) {
    assert.equal(prog[i * 7], 0, 'non-NAND opcode');
    const a = prog.readUIntBE(i * 7 + 1, 3);
    const b = prog.readUIntBE(i * 7 + 4, 3);
    wires[22 + i] = wires[a] & wires[b] ? 0 : 1;
  }
  return wires[21 + nGates] === 1 ? '0x01' : '0x00';
}

export const vaultCircuit = compileVaultPolicy();

function buildVectors() {
  const execFixture = JSON.parse(readFileSync(new URL('./execution.json', import.meta.url), 'utf8'));
  const vectors = [];

  const add = (category, label, op, checks, slippageBps, reserved, expected) => {
    const inputs = encodeVault(op, checks, slippageBps, reserved);
    const actual = evalNetlistLocal(vaultCircuit.netlist, inputs);
    assert.equal(actual, expected, `Vector mismatch for ${label}: expected ${expected}, got ${actual}`);
    const execCircuitResult = evalNetlistLocal(execFixture.netlist, inputs);
    vectors.push({ category, label, op, checks, slippageBps, reserved, inputs, expectedVaultPolicy: expected, executionV2Circuit4Output: execCircuitResult });
  };

  // 1. All 16 ops (0..15) with checks=0x0f, slippage=0
  for (let op = 0; op < 16; op++) {
    const allowed = op === 6 || op === 7 || op === 8;
    add('op-sweep', `op=${op} (checks=0x0f, slip=0)`, op, 15, 0, 0, allowed ? '0x01' : '0x00');
  }

  // 2. Cross-circuit isolation assertions
  const swapVec = vectors.find((v) => v.op === 5);
  assert.equal(swapVec.expectedVaultPolicy, '0x00', 'VAULT_POLICY_V1 must reject SWAP=5');
  assert.equal(swapVec.executionV2Circuit4Output, '0x01', 'EXECUTION_V2 (#4) allows SWAP=5');
  for (const vOp of [6, 7, 8]) {
    const v = vectors.find((x) => x.op === vOp);
    assert.equal(v.expectedVaultPolicy, '0x01', `VAULT_POLICY_V1 must allow op=${vOp}`);
    assert.equal(v.executionV2Circuit4Output, '0x00', `EXECUTION_V2 (#4) must reject op=${vOp}`);
  }

  // 3. Every safety check bit off for each vault op
  const bitNames = ['identityOk(bit0)', 'capacityOk(bit1)', 'positionCapOk(bit2)', 'ratioOk(bit3)'];
  for (const op of [6, 7, 8]) {
    for (let bit = 0; bit < 4; bit++) {
      const checks = 15 ^ (1 << bit);
      add('safety-bits', `op=${op} missing ${bitNames[bit]}`, op, checks, 0, 0, '0x00');
    }
  }

  // 4. Slippage boundary sweep for each vault op
  for (const op of [6, 7, 8]) {
    for (const bps of [0, 99, 100, 101, 500, 1023]) {
      add('slippage-boundary', `op=${op} slippage=${bps}bps`, op, 15, bps, 0, bps <= 100 ? '0x01' : '0x00');
    }
  }

  // 5. Reserved bits must be zero
  for (const reserved of [1, 2, 3]) {
    add('reserved-bits', `op=6 reserved=${reserved}`, 6, 15, 0, reserved, '0x00');
  }

  // Exhaustive brute-force check over all 2^20? Let's verify all 16 ops x 1024 slippage values with checks=15, reserved=0 (16,384 combinations)
  let checked = 0;
  for (let op = 0; op < 16; op++) {
    for (let bps = 0; bps < 1024; bps++) {
      const exp = (op === 6 || op === 7 || op === 8) && bps <= 100 ? '0x01' : '0x00';
      assert.equal(evalNetlistLocal(vaultCircuit.netlist, encodeVault(op, 15, bps, 0)), exp);
      checked++;
    }
  }

  return { vectors, exhaustiveOpSlippageCombinationsVerified: checked };
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const { vectors, exhaustiveOpSlippageCombinationsVerified } = buildVectors();
  const fixtureJson = JSON.stringify(vaultCircuit, null, 2) + '\n';
  const fixturePath = new URL('./vault.json', import.meta.url);

  if (process.argv.includes('--check')) {
    assert.equal(readFileSync(fixturePath, 'utf8'), fixtureJson, 'vault.json mismatch');
    console.log(`vault.json verified (${vaultCircuit.gateCount} NAND gates, ${vectors.length} vectors, ${exhaustiveOpSlippageCombinationsVerified} exhaustive checks)`);
  } else {
    writeFileSync(fixturePath, fixtureJson);
    const cpuAbi = parseAbi(['function tapeout(bytes netlist, uint32 nIn, uint32 nOut) payable']);
    const calldata = encodeFunctionData({
      abi: cpuAbi,
      functionName: 'tapeout',
      args: [vaultCircuit.netlist, 20, 1],
    });
    const calldataSha256 = createHash('sha256').update(Buffer.from(calldata.slice(2), 'hex')).digest('hex');
    const tapeoutFeeWei = 1_300_000_000_000_000n; // 0.0013 OKB
    const gasLimit = 620_000n;
    const maxFeePerGasWei = 50_000_000n; // 0.05 gwei (2.5x spot 0.02 gwei)
    const maxCostWei = tapeoutFeeWei + gasLimit * maxFeePerGasWei;

    const proposal = {
      schema: 'peridot-tapeout-vault-circuit-proposal-v1',
      status: 'unsigned-ready-for-founder-review',
      chainId: 196,
      network: 'X Layer Mainnet',
      founderWallet: '0xEcC234FCe91fF2bb112f8f4a4aB4F235A5cE3937',
      expectedFounderNonce: 1,
      expectedAssignedCircuitId: 5,
      tapeoutBindings: {
        factory: '0x1f09DAeFA827f02CBb40967cc91b259763760761',
        cpuIndex: 410,
        cpu: '0x423446EEFAa885B804C7bD9B0bdD130cE2Ee00B5',
        beacon: '0xf70d1ed4f62CF3780157B0b421b7E2F45bD0991C',
        implementation: '0x977f217887E085D298Cb3819cDAD5A0ee35F29B2',
        components: '0x3896076BE165d6a7eC2a70CCF6876673fE245007',
      },
      circuit: vaultCircuit,
      nandBudget: {
        founderUnusedNandBefore: 209,
        gatesRequired: vaultCircuit.gateCount,
        founderUnusedNandAfter: 209 - vaultCircuit.gateCount,
        additionalNandMintRequired: 0,
        nandMintCostOKB: '0',
      },
      unsignedTransaction: {
        label: 'P1-A: Fabricate VAULT_POLICY_V1 on TapeOut CPU #410 (circuit #5)',
        chainId: '0xc4',
        type: '0x2',
        from: '0xEcC234FCe91fF2bb112f8f4a4aB4F235A5cE3937',
        to: '0x423446EEFAa885B804C7bD9B0bdD130cE2Ee00B5',
        value: toHex(tapeoutFeeWei),
        valueOKB: formatEther(tapeoutFeeWei),
        gas: toHex(gasLimit),
        gasDecimal: gasLimit.toString(),
        maxFeePerGas: toHex(maxFeePerGasWei),
        maxPriorityFeePerGas: '0x1',
        selector: calldata.slice(0, 10),
        dataBytes: (calldata.length - 2) / 2,
        dataSha256: calldataSha256,
        dataKeccak256: keccak256(calldata),
        data: calldata,
      },
      feeCeiling: {
        tapeoutFeeWei: tapeoutFeeWei.toString(),
        gasCeilingWei: (gasLimit * maxFeePerGasWei).toString(),
        totalCeilingWei: maxCostWei.toString(),
        totalCeilingOKB: formatEther(maxCostWei),
      },
      verification: {
        vectorCount: vectors.length,
        exhaustiveOpSlippageCombinationsVerified,
        crossCircuitIsolationVerified: true,
        vectors,
      },
    };

    const outPath = resolve(REPO_ROOT, 'evidence/release-20261130/contracts/tapeout-vault-circuit-proposal-196.json');
    mkdirSync(dirname(outPath), { recursive: true });
    writeFileSync(outPath, JSON.stringify(proposal, null, 2) + '\n');
    console.log(`Compiled VAULT_POLICY_V1: ${vaultCircuit.gateCount} NAND gates (209 -> ${209 - vaultCircuit.gateCount} unused NAND)`);
    console.log(`netlistHash: ${vaultCircuit.netlistHash}`);
    console.log(`Vectors verified: ${vectors.length} + ${exhaustiveOpSlippageCombinationsVerified} exhaustive (op x slippage) checks`);
    console.log(`Wrote proposal: ${outPath}`);
  }
}
