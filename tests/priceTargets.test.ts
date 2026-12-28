import test from 'node:test';
import assert from 'node:assert/strict';
import { parseTargets, PriceTargetCrossings, targetDistance, type PriceTargets } from '../src/utils/priceTargets';
import { sortTableRows } from '../src/utils/tableOrder';
import type { ProcessedCoin } from '../src/types';
const now=1_000_000, target: PriceTargets={AAAUSDT:{price:100,revision:1}};
const quote=(price:number,at:number)=>[{symbol:'AAAUSDT',price,at}];
test('targets validate storage and signed distance uses the current price as denominator',()=>{
  assert.deepEqual(parseTargets({AAAUSDT:{price:100,revision:1},bad:{price:1,revision:1},BBBUSDT:{price:-1,revision:1},CCCUSDT:{price:'100',revision:1}}),target);
  assert.equal(targetDistance(105,100),5.000000000000004);
  assert.ok(targetDistance(95,100)!<0); assert.equal(targetDistance(100,100),0);
  assert.equal(targetDistance(undefined,100),undefined); assert.equal(targetDistance(100,0),undefined);
});
test('touches and gaps across target trigger in either direction, once per arming',()=>{
  for(const [from,to,direction] of [[99,100,'up'],[99,101,'up'],[101,100,'down'],[101,99,'down']] as const){
    const tracker=new PriceTargetCrossings();
    assert.equal(tracker.update(target,quote(from,now),now).length,0);
    const hits=tracker.update(target,quote(to,now+1000),now+1000);
    assert.equal(hits.length,1); assert.equal(hits[0].direction,direction);
    assert.equal(tracker.update(target,quote(from,now+2000),now+2000).length,0);
    assert.equal(tracker.update(target,quote(to,now+3000),now+3000).length,0);
  }
});
test('stale, missing, duplicate, out-of-order and future quotes cannot invent a crossing',()=>{
  const tracker=new PriceTargetCrossings(); tracker.update(target,quote(99,now),now);
  assert.equal(tracker.update(target,quote(101,now),now).length,0);
  assert.equal(tracker.update(target,quote(101,now-1),now).length,0);
  assert.equal(tracker.update(target,quote(101,now+40_000),now+40_000).length,0);
  tracker.update(target,[],now+41_000);
  assert.equal(tracker.update(target,quote(99,now+42_000),now+42_000).length,0);
  assert.equal(tracker.update(target,quote(101,now+100_000),now+42_000).length,0);
});
test('saving, loading or rearming does not alert immediately; fired levels persist as inactive',()=>{
  const tracker=new PriceTargetCrossings(); tracker.update(target,quote(99,now),now);
  tracker.update(target,quote(101,now+1000),now+1000);
  const rearmed={AAAUSDT:{price:100,revision:2}};
  assert.equal(tracker.update(rearmed,quote(101,now+2000),now+2000).length,0);
  assert.equal(tracker.update(rearmed,quote(99,now+3000),now+3000).length,1);
  const loaded=new PriceTargetCrossings();
  const fired={AAAUSDT:{price:100,revision:2,triggeredAt:now}};
  loaded.update(fired,quote(99,now),now);
  assert.equal(loaded.update(fired,quote(101,now+1000),now+1000).length,0);
});
test('target column puts configured values first or NA first, even with a starred NA row',()=>{
  const rows=[{symbol:'AAAUSDT',lastPrice:99},{symbol:'BBBUSDT',lastPrice:100,isPinned:true}] as ProcessedCoin[];
  const sort=(direction:'asc'|'desc')=>sortTableRows(rows,'manualTarget',direction,'first',new Map(),[],now,target).map(c=>c.symbol);
  assert.deepEqual(sort('desc'),['AAAUSDT','BBBUSDT']); assert.deepEqual(sort('asc'),['BBBUSDT','AAAUSDT']);
});
