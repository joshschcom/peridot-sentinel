// Fixed public evidence for offline review. Never used by serve, enrollment or review.
import { decodeFunctionResult, encodeFunctionData, isAddressEqual } from 'viem';
import depleted from './fixtures/testnet-1952.json' with {type:'json'};
import historical from './fixtures/testnet-eligible-1952.json' with {type:'json'};
import { observe, demoScope } from './chain.mjs';
import { openRunner } from './runner.mjs';

export async function recordedDemo(eligible = false) {
  const fixture = eligible ? historical : depleted;
  const block = { hash:fixture.block.hash,number:BigInt(fixture.block.number),timestamp:BigInt(fixture.block.timestamp) };
  function resultFor(address,abi,functionName,args=[],from) {
    const data = encodeFunctionData({abi,functionName,args});
    const call = fixture.contractReads.find(row => isAddressEqual(row.to,address) && row.data === data &&
      (from ? row.from && isAddressEqual(row.from,from) : !row.from));
    if (!call) throw Error('Read absent from the recorded testnet snapshot');
    return decodeFunctionResult({abi,functionName,data:call.result});
  }
  const client = {
    async simulateContract({address,abi,functionName,account,blockNumber}) {
      if (blockNumber !== block.number) throw Error('Historical block differs');
      return { result:resultFor(address,abi,functionName,[],account) };
    },
  };
  const readConfirmed = async action => ({data:await action({ block,read:resultFor,client }),block});
  const read = scope => observe(scope,0n,readConfirmed);
  const observation = await read(demoScope);
  const report = { source:'Recorded public testnet observation', chainId:1952, scope:demoScope, observation };
  if (!eligible) return report;
  // Replay uses the original block clock. This historical opportunity cannot be submitted or reviewed on the live service.
  const store = openRunner(':memory:',()=>Number(block.timestamp)*1000);
  try {
    await store.enroll(demoScope,read);
    await store.tick(read);
    return {...report, historicalProposal:store.proposal(store.snapshot(demoScope.account).decisions[0].proposalId)};
  } finally {store.close();}
}
