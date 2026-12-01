import assert from "node:assert/strict";
import test from "node:test";
import { stringToHex } from "viem";
import { withReviewedOwnerChallenge } from "../../lib/reviewed-owner-challenge.ts";
import { type WalletSession, type OkxSessionProvider, createOkxSession, sessionIdentity } from "./okx-session.ts";

const owner = "0x0000000000000000000000000000000000000001";
const other = "0x0000000000000000000000000000000000000002";
const origin = "https://sentinel.example";
const chainIds = ["eip155:196","eip155:1952"];
function namespace(chain:string, accounts=[owner]):WalletSession {
  return {namespaces:{eip155:{chains:chainIds,defaultChain:chain,accounts:accounts.map(a=>"eip155:"+chain+":"+a)}}};
}
class FakeProvider implements OkxSessionProvider {
  session: WalletSession | undefined;
  grant: WalletSession = namespace("1952");
  error: number | null = null;
  reportedOwner = owner;
  calls: {method:string;params?:unknown[]}[]=[];
  options: Parameters<OkxSessionProvider["connect"]>[0] | null = null;
  events = new Map<string,()=>void>();
  async connect(options:Parameters<OkxSessionProvider["connect"]>[0]) {
    this.options=options;
    if (this.error) throw {code:this.error};
    return this.session=this.grant;
  }
  connected() {return !!this.session;}
  on(event:string,handler:()=>void) {this.events.set(event,handler);}
  async disconnect(){this.session=undefined;this.events.get("session_delete")?.();}
  setDefaultChain(chain:string) {this.session=namespace(chain.split(":")[1]!);this.events.get("chainChanged")?.();}
  async request<T>(args:{method:string;params?:unknown[]}):Promise<T> {
    this.calls.push(args);
    const result = args.method==="eth_chainId" ? Number(this.session?.namespaces?.eip155?.defaultChain) :
      args.method==="eth_accounts" ? [this.reportedOwner] : "simulated-wallet-response";
    return result as T;
  }
}

function setup() {
  const sdk = new FakeProvider();
  const state = {remembered:false,loads:0,environment:"testnet" as "mainnet"|"testnet"};
  const session = createOkxSession({load:async()=>{state.loads++;return sdk;},page:()=>({href:origin+"/portfolio/create?step=6&token=secret",environment:state.environment}),
    remembered:()=>state.remembered,remember:value=>{state.remembered=value;}});
  return {sdk,state,session};
}

test("one explicit account request, safe return URL, cancellation, restore, chain/account changes and revocation",async ()=>{
  const {sdk,state,session}=setup();
  assert.equal(await session.restore(),null);
  assert.equal(state.loads,0);
  sdk.error=300;
  await assert.rejects(session.connect(),{code:4001});
  assert.equal(state.remembered,false);
  sdk.error=null;
  assert.equal((await session.connect()).chainId,1952);
  assert.equal(new URL(sdk.options!.sessionConfig.redirect).searchParams.get("step"),"6");
  assert.equal(sdk.options!.sessionConfig.redirect.includes("secret"),false);
  assert.equal((await session.restore())?.accounts[0],owner);
  const changes:(number|null)[]=[];
  session.subscribe(value=>changes.push(value?.chainId??null));
  sdk.session=namespace("196",[other]);sdk.events.get("session_update")?.();
  assert.equal((await session.request({method:"eth_accounts"}) as string[])[0],other);
  await session.switchTestnet();
  await session.disconnect();
  assert.deepEqual(changes,[196,1952,null]);
  assert.equal(state.remembered,false);
  assert.equal(sessionIdentity({namespaces:{eip155:{chains:["eip155:1952"],accounts:["eip155:196:"+owner]}}}),null);
});

test("only the correct online testnet owner can forward reviewed contract data to the simulated wallet",async ()=>{
  const {sdk,state,session}=setup();await session.connect();
  const tx = {from:owner,to:other,data:"0x12345678",chainId:"0x7a0"};
  const send = (payload:typeof tx)=>session.request({method:"eth_sendTransaction",params:[payload]});
  assert.equal(await send(tx),"simulated-wallet-response");
  assert.deepEqual(sdk.calls.at(-1),{method:"eth_sendTransaction",params:[tx]});
  await assert.rejects(send({...tx,from:other}),{code:4100});
  await assert.rejects(send({...tx,chainId:"0xc4"}),{code:4100});
  await assert.rejects(session.request({method:"eth_signTypedData_v4",params:[]}),{code:4200});
  state.environment="mainnet";await assert.rejects(send(tx),{code:4901});state.environment="testnet";
  sdk.reportedOwner=other;await assert.rejects(send(tx),{code:4100});
  sdk.session=namespace("196"); await assert.rejects(send(tx),{code:4901});
  assert.equal(sdk.calls.filter(row=>row.method==="eth_sendTransaction").length,1);
});

test("personal_sign is single-use and bound to the exact reviewed owner control and expiry",async ()=>{
  const {sdk,session}=setup();await session.connect();
  const scope={operation:"pause" as const,owner,account:other};
  const expiresAt = new Date(Date.now()+60_000).toISOString();
  const text = ["Peridot Sentinel monitoring request","Application: "+origin,"Network: X Layer testnet (1952)","Operation: pause","Wallet owner: "+owner,"Sentinel account: "+other,
    "This signature controls monitoring only. No transaction, transfer or financial grant is authorized.","Expires: "+expiresAt,"Request: "+"ab".repeat(24)].join("\n");
  const challenge={message:text,challengeId:"fixture",expiresAt};
  const sign=(message=text)=>session.request({method:"personal_sign",params:[stringToHex(message),owner]});
  await assert.rejects(sign(),{code:4100});
  await assert.rejects(withReviewedOwnerChallenge({...challenge,expiresAt:"2001-01-01T00:00:00.000Z"},scope,origin,()=>sign()));
  await withReviewedOwnerChallenge(challenge,scope,origin,async()=>{
    await assert.rejects(sign(text.replace("Operation: pause","Operation: resume")),{code:4100});
    assert.equal(await sign(),"simulated-wallet-response");
    await assert.rejects(sign(),{code:4100});
  });
  assert.equal(sdk.calls.filter(row=>row.method==="personal_sign").length,1);
});

test("the pinned SDK's EVM provider serves both identity reads from the active namespace with no transport",async () => {
  const {Eip155Provider} = await import("@okxconnect/universal-provider/src/provider/providers/eip155.js");
  const actual = Object.assign(Object.create(Eip155Provider.prototype),{
    name:"eip155",chainId:1952,namespace:namespace("1952").namespaces!.eip155,
    client:{needCheckRequestMethod:()=>false,request:()=>assert.fail("no remote request expected")},
  });
  assert.equal(await actual.request({method:"eth_chainId",chainId:"eip155:1952"}),1952);
  assert.deepEqual(await actual.request({method:"eth_accounts",chainId:"eip155:1952"}),[owner]);
});
