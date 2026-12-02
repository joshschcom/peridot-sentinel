import { test } from "node:test";
import assert from "node:assert/strict";
import { automationHealth, publicHealth, recentHeartbeat, readSnapshot, validControlChallenge } from "./runner-status.ts";

test("public status omits enrollment details and requires a recent non-future heartbeat", () => {
  const value = { schemaVersion: 1, chainId: 1952, mode: "proposal-only", heartbeatAt: "2026-01-01T10:00:00Z", intervalSeconds: 30, enrolled: 2, paused: 1, pendingProposals: 0 };
  assert.deepEqual(publicHealth({ ...value, accounts: ["private"], decisions: [] }), value);
  const safe = publicHealth(value)!;
  assert.equal(recentHeartbeat(safe, Date.parse(value.heartbeatAt) + 60001), false);
  assert.equal(recentHeartbeat(safe, Date.parse(value.heartbeatAt) - 1), false);
  assert.equal(recentHeartbeat(safe, Date.parse(value.heartbeatAt)), true);
  assert.equal(publicHealth({...value, chainId:196}), null);
  assert.equal(publicHealth({...value, enrolled:-1}), null);
});
test("private snapshots need a supported chain, valid identities, statuses and decision records", () => {
  const address = "0x" + "1".repeat(40);
  const snapshot = {schemaVersion:1, chainId:1952, mode:"proposal-only", portfolioHash:null, managementMode:"advisory", owner:address, account:address, operator:address, observedAt:null, nextEvaluationAt:null, status:"paused",intervalMinutes:5,decisions:[]};
  assert.deepEqual(readSnapshot(snapshot), snapshot);
  assert.equal(readSnapshot({...snapshot,chainId:196}),null);
  assert.equal(readSnapshot({...snapshot,status:"revoked"}),null);
  assert.equal(readSnapshot({...snapshot,decisions:[{state:"signed"}]}),null);
});

test("an owner signing prompt must exactly bind origin, operation, scope and unexpired challenge", () => {
  const account = "0x" + "1".repeat(40);
  const owner = "0x" + "2".repeat(40);
  const expiresAt = "2026-01-01T10:00:00.000Z";
  const origin = "https://sentinel.example";
  const scope = {operation:"pause" as const, owner, account};
  const text = ["Peridot Sentinel monitoring request", "Application: " + origin, "Network: X Layer testnet (1952)", "Operation: pause", "Wallet owner: "+owner,
    "Sentinel account: "+account, "This signature controls monitoring only. No transaction, transfer or financial grant is authorized.", "Expires: "+expiresAt, "Request: "+"1".repeat(48)].join("\n");
  const challenge = { message:text, challengeId:"opaque", expiresAt };
  const now = Date.parse(expiresAt) - 30_000;
  assert.ok(validControlChallenge(challenge,scope,origin,now));
  assert.equal(validControlChallenge(challenge,{...scope,operation:"resume"},origin,now),false);
  assert.equal(validControlChallenge({...challenge,message:text+" extra"},scope,origin,now),false);
  assert.equal(validControlChallenge(challenge,scope,"https://other.example",now),false);
  assert.equal(validControlChallenge(challenge,scope,origin,Date.parse(expiresAt)),false);
});

test("automation health accepts only the distinct testnet service and reveals no private jobs",()=>{
  const value={schemaVersion:1,chainId:1952,service:"peridot-automation-runner",executionModel:"deterministic-onchain-bounded",execute:false,heartbeatAt:"2026-12-01T10:00:00Z",activeJobs:0,lastEvaluatedAt:null,nextRunAt:null};
  assert.deepEqual(automationHealth({...value,jobs:["private"]}),value);
  for(const field of [{chainId:196},{activeJobs:-1},{service:"proposal-only"},{execute:"true"},{heartbeatAt:null},{nextRunAt:"later"},{executionModel:"unbounded"}]) assert.equal(automationHealth({...value,...field}),null);
  assert.equal(publicHealth(value),null);
});
