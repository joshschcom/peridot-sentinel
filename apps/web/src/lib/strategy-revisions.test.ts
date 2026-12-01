import assert from "node:assert/strict";
import test from "node:test";
import { CURATED, editStrategy } from "./strategy.ts";
import { checkedRevision, nextRevision } from "./strategy-revisions.ts";

test("local versions preserve validated bytes and ancestry, reject stale writes and deduplicate saves", () => {
  const base = CURATED[0]!;
  const series = "987ca916-130f-4692-bea7-6cec69d38497";
  const fork = "5a554d7a-6612-4acc-919f-4bb125c9b9f4";
  const time = "2026-12-01T10:00:00.000Z";
  const first = nextRevision(base,series,0,base.hash,null,time);
  assert.equal(first.version,1);
  assert.equal(nextRevision(base,series,1,base.hash,first,time),first);
  const updated = editStrategy(base.template,{name:"Test strategy"});
  assert.ok(updated.ok);
  const next = nextRevision(updated.strategy,series,1,base.hash,first,time);
  assert.equal(next.parentHash,first.hash);
  assert.equal(next.version,2);
  assert.throws(() => nextRevision(base,series,1,base.hash,next,time),/newer version/);
  const copy = nextRevision(updated.strategy,fork,0,next.hash,null,time);
  assert.equal(copy.version,1);
  assert.equal(copy.parentHash,next.hash);
  assert.equal(checkedRevision({...next,hash:first.hash}),null);
  assert.equal(checkedRevision({...next,canonical:"bad"}),null);
});
