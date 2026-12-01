import { BaseError, ContractFunctionRevertedError, getAddress, zeroAddress } from 'viem';
import { IsolatedControllerAbi, MarketFactoryAbi, SentinelAccountAbi, SentinelAccountFactoryAbi, TestnetOracleAbi } from '@peridot/chain-config';
import manifest from '../../packages/chain-config/deployments/1952.json' with { type: 'json' };
import { confirmedRead, profile } from '../../packages/sentinel-sdk/index.mjs';

export const demoScope = { account: profile.account, owner: profile.owner, operator: profile.operator };

export async function observe(scope, minimum = 0n, readConfirmed = confirmedRead) {
  const account = getAddress(scope.account);
  const owner = getAddress(scope.owner);
  const operator = getAddress(scope.operator);
  if ([account, owner, operator].includes(zeroAddress) || owner === operator) throw Error('Invalid runner scope');
  const snapshot = await readConfirmed(async ({ client, read, block }) => {
    const readAccount = (name, args) => read(account, SentinelAccountAbi, name, args);
    const [actualOwner, controller, debtAsset, collateralAsset] = await Promise.all([
      readAccount('owner'), readAccount('controller'), readAccount('debtAsset'), readAccount('collateralAsset'),
    ]);
    const market = manifest.markets.find(entry => getAddress(entry.controller) === getAddress(controller));
    if (getAddress(actualOwner) !== owner || !market || getAddress(debtAsset) !== profile.debtAsset ||
        getAddress(collateralAsset) !== profile.collateralAsset) throw Error('Unrecognized testnet account owner or market');
    const [registered, known] = await Promise.all([
      read(profile.factory, SentinelAccountFactoryAbi, 'accountOf', [owner, controller]),
      read(manifest.contracts.MarketFactory, MarketFactoryAbi, 'isMarket', [controller]),
    ]);
    if (getAddress(registered) !== account || !known) throw Error('Account is not registered at the testnet factory');
    const [grant, triggerBps, accountPolicy, marketPolicy] = await Promise.all([
      readAccount('operators', [operator]), readAccount('autoRepayTriggerBps'), readAccount('policyId'),
      read(controller, IsolatedControllerAbi, 'policyId'),
    ]);
    const [opMask, remaining, expiry] = grant;
    const base = { asset: debtAsset, controller, accountPolicy, marketPolicy, triggerBps, opMask,
      remainingRaw: remaining.toString(), expiresAtSeconds: expiry.toString() };
    if (opMask === 0) return { ...base, state:'revoked', reason:'No active operator permission' };
    if (expiry <= block.timestamp) return { ...base, state:'expired', reason:'Operator permission expired' };
    if (opMask !== 8) return { ...base, state:'no-action', reason:'Grant must be repay-only' };
    if (remaining === 0n) return { ...base, state:'no-action', reason:'Repayment grant has no remaining budget' };
    if (triggerBps === 0) return { ...base, state:'no-action', reason:'Owner disabled the repayment trigger' };
    const prices = await Promise.all([collateralAsset, debtAsset].map(asset =>
      read(manifest.contracts.TestnetOracle, TestnetOracleAbi, 'price', [asset])));
    if (prices.some(([price, fresh]) => price === 0n || !fresh))
      return { ...base, state:'unavailable', reason:'Stale or unavailable testnet price' };
    const ltvBps = String(await read(controller, IsolatedControllerAbi, 'currentLtvBps', [account]));
    try {
      // autoRepay accrues interest and checks trigger, operation, expiry and budget inside eth_call.
      const { result } = await client.simulateContract({ address:account, abi:SentinelAccountAbi,
        functionName:'autoRepay', account:operator, blockNumber:block.number });
      if (result <= 0n || result > remaining) throw Error('Invalid simulated amount');
      return { ...base, ltvBps, state:'proposal', reason:'On-chain repayment simulation passed', amountRaw:String(result) };
    } catch (error) {
      const revert = error instanceof BaseError && error.walk(item => item instanceof ContractFunctionRevertedError);
      if (!(revert instanceof ContractFunctionRevertedError)) throw error;
      return { ...base, ltvBps, state:'no-action', reason:revert.data?.errorName || 'Repayment simulation reverted' };
    }
  }, { minimum });
  return { ...snapshot.data, blockNumber:String(snapshot.block.number), blockHash:snapshot.block.hash,
    blockTimestamp:String(snapshot.block.timestamp) };
}
