import {test} from "node:test";
import assert from "node:assert/strict";
import {readFile} from "node:fs/promises";
import vm from "node:vm";

const files = new URL("../../../public/",import.meta.url);
const worker = await readFile(new URL("sw.js",files),"utf8");
const origin = "https://sentinel.example";
type TestEvent = {request:{url:string;method:string;mode:string}; respondWith(promise:Promise<Response>):void};

function browser(fetcher:typeof fetch) {
  const handlers = new Map<string,(event:TestEvent)=>void>();
  const self = {location:{origin},addEventListener:(type:string,handler:(event:TestEvent)=>void)=>handlers.set(type,handler)};
  // Deliberately omit caches, IndexedDB and any browser storage.
  vm.runInNewContext(worker,{self,fetch:fetcher,Response,URL});
  return (path:string,method="GET",mode="navigate") => {
    let response:Promise<Response>|undefined;
    handlers.get("fetch")!({request:{url:new URL(path,origin).href,method,mode},respondWith:result=>{response=result;}});
    return response;
  };
}

test("only network failures on public page navigation receive the static 503",async()=>{
  const send=browser(async(_request,init)=>{
    assert.equal(init?.cache,"no-store");
    throw new TypeError("disconnected");
  });
  const result=await send("/portfolio/create?step=6&private=secret");
  assert.equal(result?.status,503);
  assert.equal(result.headers.get("Cache-Control"),"no-store");
  const text=await result.text();
  assert.match(text,/Try again/);
  assert.doesNotMatch(text,/secret|<script|<input/);
});

test("serve upstream status intact without replacing access controls or financial errors",async()=>{
  for (const status of [200,401,403,429,503]) {
    const upstream=new Response("server reply",{status});
    const result=await browser(async()=>upstream)("/portfolio");
    assert.equal(result,upstream);
  }
});

test("wallet, API, asset links, external, mutation and client router requests bypass worker",()=>{
  const send=browser(async()=>{throw Error("unexpected request")});
  for (const path of ["/api/runner/control","/api/onchainos/quote","/.well-known/assetlinks.json","https://wallet.example/portfolio","/_next/static/chunk.js","/portfolioclone","/icons/sentinel-512.png"])
    assert.equal(send(path),undefined);
  assert.equal(send("/portfolio","POST"),undefined);
  assert.equal(send("/portfolio","GET","cors"),undefined);
});

test("install metadata uses a stable launch identity and PNGs at declared sizes",async()=>{
  const manifest=JSON.parse(await readFile(new URL("manifest.webmanifest",files),"utf8"));
  assert.equal(manifest.display,"standalone");
  assert.equal(manifest.start_url,"/portfolio");
  assert.equal(manifest.id,"/");
  assert.deepEqual(manifest.icons.map((icon:{sizes:string;purpose:string})=>[icon.sizes,icon.purpose]),[["192x192","any"],["512x512","any"],["512x512","maskable"]]);
  for (const icon of manifest.icons) {
    const data=await readFile(new URL(icon.src.slice(1),files));
    assert.equal(data.subarray(1,4).toString(),"PNG");
    assert.equal(data.readUInt32BE(16)+"x"+data.readUInt32BE(20),icon.sizes);
  }
});
