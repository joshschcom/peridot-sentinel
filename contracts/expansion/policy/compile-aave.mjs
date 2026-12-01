// TAP-02 stateless NAND compiler for AAVE_LENDING_POLICY_V1 (dedicated 5th TapeOut CPU #410 circuit).
// Wires 0 and 1 are constants, inputs 0..19 start at wire 2.
// Input encoding (20 bits, 3 bytes little-endian):
//   bits 0..3  : op (allowed: 9=AAVE_SUPPLY, 10=AAVE_WITHDRAW; rejects SWAP=5, VAULT=6..8, BORROW=11, and all other ops)
//   bits 4..7  : checks (all 4 safety bits must be 1 -> 0x0f: identityOk, reserveActiveNotPausedFrozenOk, capOrLiquidityOk, positionCapOk)
//   bits 8..17 : lossBps (10-bit unsigned 0..1023; allowed <= 100, denied >= 101)
//   bits 18..19: reserved (must both be 0, matching circuits #4 and #5)
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { encodeFunctionData, formatEther, keccak256, parseAbi, toHex } from 'viem';

const REPO_ROOT = resolve(new URL('../../..', import.meta.url).pathname);

export function compileAavePolicy() {
  const gates = [];
  const nand = (a, b) => {
    gates.push([a, b]);
    return 21 + gates.length;
  };
  const not = (a) => nand(a, a);
  const and = (a, b) => not(nand(a, b));
  const or = (a, b) => nand(not(a), not(b));
  const xor = (a, b) => {
    const t = nand(a, b);
    return nand(nand(a, t), nand(b, t));
  };
  const input = (bit) => 2 + bit;

  // op in {9 (1001), 10 (1010)} <=> b3 & !b2 & (b1 ^ b0)
  const opOk = and(and(input(3), not(input(2))), xor(input(1), input(0)));

  // checks == 0x0f (bits 4..7 all 1)
  const checksOk = and(and(input(4), input(5)), and(input(6), input(7)));

  // Unsigned 10-bit lossBps (bits 8..17) <= 100, LSB to MSB
  let within100 = 1;
  for (let bit = 0; bit < 10; bit++) {
    const clear = not(input(8 + bit));
    within100 = (100 >> bit) & 1 ? or(clear, within100) : and(clear, within100);
  }

  // Reserved bits 18..19 must both be 0
  const reservedZero = and(not(input(18)), not(input(19)));

  // Final output wire
  and(and(opOk, checksOk), and(within100, reservedZero));

  const program = Buffer.alloc(gates.length * 7);
  gates.forEach(([a, b], i) => {
    program.writeUIntBE(a, i * 7 + 1, 3);
    program.writeUIntBE(b, i * 7 + 4, 3);
  });
  const netlist = toHex(program);
  return {
    schema: 'sentinel-aave-lending-policy-v1',
    name: 'Aave Lending Policy V1 (AAVE_LENDING_POLICY_V1)',
    nIn: 20,
    nOut: 1,
    nState: 0,
    gateCount: gates.length,
    allowedOps: [9, 10],
    requiredChecksMask: 15,
    maxLossBps: 100,
    reservedZeroBits: [18, 19],
    netlistHash: keccak256(netlist),
    netlist,
  };
}

export function encodeAave(op, checks, lossBps, reserved = 0) {
  if (!Number.isInteger(op) || op < 0 || op > 15) throw new RangeError('invalid op');
  if (!Number.isInteger(checks) || checks < 0 || checks > 15) throw new RangeError('invalid checks');
  if (!Number.isInteger(lossBps) || lossBps < 0 || lossBps > 1023) throw new RangeError('invalid lossBps');
  if (!Number.isInteger(reserved) || reserved < 0 || reserved > 3) throw new RangeError('invalid reserved');
  const word = op | (checks << 4) | (lossBps << 8) | (reserved << 18);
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

export const aaveCircuit = compileAavePolicy();

function buildVectors() {
  const execFixture = JSON.parse(readFileSync(new URL('./execution.json', import.meta.url), 'utf8'));
  const vaultFixture = JSON.parse(readFileSync(new URL('./vault.json', import.meta.url), 'utf8'));
  const vectors = [];

  const add = (category, label, op, checks, lossBps, reserved, expected) => {
    const inputs = encodeAave(op, checks, lossBps, reserved);
    const actual = evalNetlistLocal(aaveCircuit.netlist, inputs);
    assert.equal(actual, expected, `Vector mismatch for ${label}: expected ${expected}, got ${actual}`);
    const execOut = evalNetlistLocal(execFixture.netlist, inputs);
    const vaultOut = evalNetlistLocal(vaultFixture.netlist, inputs);
    vectors.push({
      category,
      label,
      op,
      checks,
      lossBps,
      reserved,
      inputs,
      expectedAavePolicy: expected,
      executionV2Circuit4Output: execOut,
      vaultV1Circuit5Output: vaultOut,
    });
  };

  // 1. All 16 ops (0..15) with checks=0x0f, loss=0
  for (let op = 0; op < 16; op++) {
    const allowed = op === 9 || op === 10;
    add('op-sweep', `op=${op} (checks=0x0f, loss=0)`, op, 15, 0, 0, allowed ? '0x01' : '0x00');
  }

  // 2. Cross-circuit isolation assertions across #4 (swap), #5 (vault), #6 (aave)
  assert.equal(vectors.find((v) => v.op === 5).expectedAavePolicy, '0x00', 'AAVE must reject SWAP=5');
  assert.equal(vectors.find((v) => v.op === 5).executionV2Circuit4Output, '0x01');
  for (const vOp of [6, 7, 8]) {
    assert.equal(vectors.find((v) => v.op === vOp).expectedAavePolicy, '0x00', `AAVE must reject VAULT op=${vOp}`);
    assert.equal(vectors.find((v) => v.op === vOp).vaultV1Circuit5Output, '0x01');
  }
  for (const aOp of [9, 10]) {
    const v = vectors.find((x) => x.op === aOp);
    assert.equal(v.expectedAavePolicy, '0x01');
    assert.equal(v.executionV2Circuit4Output, '0x00', `EXECUTION #4 must reject AAVE op=${aOp}`);
    assert.equal(v.vaultV1Circuit5Output, '0x00', `VAULT #5 must reject AAVE op=${aOp}`);
  }
  assert.equal(vectors.find((v) => v.op === 11).expectedAavePolicy, '0x00', 'AAVE must reject BORROW=11');

  // 3. Every safety check bit off for ops 9 and 10
  const bitNames = ['identityOk(bit0)', 'reserveActiveNotPausedFrozenOk(bit1)', 'capOrLiquidityOk(bit2)', 'positionCapOk(bit3)'];
  for (const op of [9, 10]) {
    for (let bit = 0; bit < 4; bit++) {
      add('safety-bits', `op=${op} missing ${bitNames[bit]}`, op, 15 ^ (1 << bit), 0, 0, '0x00');
    }
  }

  // 4. Loss boundary sweep for ops 9 and 10
  for (const op of [9, 10]) {
    for (const bps of [0, 99, 100, 101, 500, 1023]) {
      add('loss-boundary', `op=${op} loss=${bps}bps`, op, 15, bps, 0, bps <= 100 ? '0x01' : '0x00');
    }
  }

  // 5. Reserved bits must be zero
  for (const reserved of [1, 2, 3]) {
    add('reserved-bits', `op=9 reserved=${reserved}`, 9, 15, 0, reserved, '0x00');
  }

  // Exhaustive 16,384 (16 ops x 1024 lossBps) truth-table verification
  let checked = 0;
  for (let op = 0; op < 16; op++) {
    for (let bps = 0; bps < 1024; bps++) {
      const exp = (op === 9 || op === 10) && bps <= 100 ? '0x01' : '0x00';
      assert.equal(evalNetlistLocal(aaveCircuit.netlist, encodeAave(op, 15, bps, 0)), exp);
      checked++;
    }
  }

  return { vectors, exhaustiveOpLossCombinationsVerified: checked };
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const { vectors, exhaustiveOpLossCombinationsVerified } = buildVectors();
  const fixtureJson = JSON.stringify(aaveCircuit, null, 2) + '\n';
  const fixturePath = new URL('./aave.json', import.meta.url);

  if (process.argv.includes('--check')) {
    assert.equal(readFileSync(fixturePath, 'utf8'), fixtureJson, 'aave.json mismatch');
    console.log(`aave.json verified (${aaveCircuit.gateCount} NAND gates, ${vectors.length} vectors, ${exhaustiveOpLossCombinationsVerified} exhaustive checks)`);
  } else {
    assert(aaveCircuit.gateCount <= 143, `Gate count ${aaveCircuit.gateCount} exceeds founder's 143 unused NAND`);
    writeFileSync(fixturePath, fixtureJson);
    const cpuAbi = parseAbi(['function tapeout(bytes netlist, uint32 nIn, uint32 nOut) payable']);
    const calldata = encodeFunctionData({
      abi: cpuAbi,
      functionName: 'tapeout',
      args: [aaveCircuit.netlist, 20, 1],
    });
    const calldataSha256 = createHash('sha256').update(Buffer.from(calldata.slice(2), 'hex')).digest('hex');
    const tapeoutFeeWei = 1_300_000_000_000_000n; // 0.0013 OKB
    const gasLimit = 620_000n;
    const maxFeePerGasWei = 50_000_000n; // 0.05 gwei
    const maxCostWei = tapeoutFeeWei + gasLimit * maxFeePerGasWei;

    const proposal = {
      schema: 'peridot-tapeout-aave-circuit-proposal-v1',
      status: 'unsigned-ready-for-founder-review',
      chainId: 196,
      network: 'X Layer Mainnet',
      founderWallet: '0xEcC234FCe91fF2bb112f8f4a4aB4F235A5cE3937',
      anticipatedCircuitId: 6,
      circuitIdNote: 'Anticipated ID #6 assuming no intervening tapeouts on CPU #410; final circuitId MUST be derived strictly from the finalized TapedOut receipt log.',
      tapeoutBindings: {
        factory: '0x1f09DAeFA827f02CBb40967cc91b259763760761',
        cpuIndex: 410,
        cpu: '0x423446EEFAa885B804C7bD9B0bdD130cE2Ee00B5',
        beacon: '0xf70d1ed4f62CF3780157B0b421b7E2F45bD0991C',
        implementation: '0x977f217887E085D298Cb3819cDAD5A0ee35F29B2',
        components: '0x3896076BE165d6a7eC2a70CCF6876673fE245007',
      },
      circuit: aaveCircuit,
      nandBudget: {
        founderUnusedNandBefore: 143,
        gatesRequired: aaveCircuit.gateCount,
        founderUnusedNandAfter: 143 - aaveCircuit.gateCount,
        additionalNandMintRequired: 0,
        nandMintCostOKB: '0',
      },
      unsignedTransaction: {
        label: 'P2-A: Fabricate AAVE_LENDING_POLICY_V1 on TapeOut CPU #410 (anticipated circuit #6)',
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
        exhaustiveOpLossCombinationsVerified,
        crossCircuitIsolationVerifiedAgainst4And5: true,
        vectors,
      },
    };

    const outPath = resolve(REPO_ROOT, 'evidence/release-20261130/contracts/tapeout-aave-circuit-proposal-196.json');
    mkdirSync(dirname(outPath), { recursive: true });
    writeFileSync(outPath, JSON.stringify(proposal, null, 2) + '\n');
    console.log(`Compiled AAVE_LENDING_POLICY_V1: ${aaveCircuit.gateCount} NAND gates (143 -> ${143 - aaveCircuit.gateCount} unused NAND)`);
    console.log(`netlistHash: ${aaveCircuit.netlistHash}`);
    console.log(`Vectors verified: ${vectors.length} + ${exhaustiveOpLossCombinationsVerified} exhaustive (op x lossBps) checks`);
    console.log(`Wrote proposal: ${outPath}`);
  }
}
