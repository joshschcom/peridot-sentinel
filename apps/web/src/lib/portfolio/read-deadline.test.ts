import assert from "node:assert/strict";
import test from "node:test";
import { boundedRead } from "./read-deadline.ts";

test("stalled reads end, abort their transport and allow a fresh attempt", async () => {
  let request: AbortSignal | undefined;
  await assert.rejects(boundedRead(signal => { request = signal; return new Promise(() => {}); }, 8), /timed out/);
  assert.equal(request?.aborted, true);
  assert.equal(await boundedRead(async () => 4n, 100), 4n);
});

test("cancelled and failed reads preserve their reason and never resolve to empty balances", async () => {
  const parent = new AbortController();
  const pending = boundedRead(() => new Promise(() => {}), 1000, parent.signal);
  parent.abort(new Error("wallet changed"));
  await assert.rejects(pending, /wallet changed/);
  await assert.rejects(boundedRead(async () => { throw new Error("RPC failed"); }, 100), /RPC failed/);
  let called = false;
  await assert.rejects(boundedRead(async () => { called = true; }, 100, parent.signal), /wallet changed/);
  assert.equal(called, false);
});
