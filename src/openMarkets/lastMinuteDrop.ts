import type { Candle } from '../utils/analysis';
import type { LastDrop } from '../utils/lastUnusualDrop';

// bStocks are evaluated against their observed minute history. The low marks
// a real traded price within the candle, including a fall that rebounded before close.
const windows=[['1m',1],['5m',5],['15m',15],['30m',30],['1h',60]] as const;
const threshold=2;

export function latestMinuteDrop(bars:Candle[],now:number):LastDrop|undefined{
  const closed=[...new Map(bars.filter(bar=>bar.closeTime<now&&bar.time<=now&&bar.open>0&&bar.low>0&&Number.isFinite(bar.low)).map(bar=>[bar.time,bar])).values()].sort((a,b)=>a.time-b.time);
  const armed=new Map<string,boolean>(windows.map(([period])=>[period,true]));
  const lastEventLow=new Map<string,number>();
  let consecutive=0,last:LastDrop|undefined;
  for(let i=0;i<closed.length;i++){
    const bar=closed[i];
    consecutive=i>0&&bar.time-closed[i-1].time===60000?consecutive+1:1;
    if(consecutive===1){for(const [period] of windows)armed.set(period,true);lastEventLow.clear();}
    for(const [period,minutes] of windows){
      if(minutes>1&&consecutive<minutes+1)continue;
      const base=minutes===1&&consecutive===1?bar.open:closed[i-minutes].close;
      if(!(base>0)||!Number.isFinite(base))continue;
      const change=(bar.low/base-1)*100;
      if(change<=-threshold&&(armed.get(period)||bar.low<=(lastEventLow.get(period)??0)*.98)){
        const event:LastDrop={at:bar.closeTime,change,period,basis:'low'};
        if(!last||event.at>last.at||event.at===last.at&&event.change<last.change)last=event;
        armed.set(period,false);
        lastEventLow.set(period,bar.low);
      }else if(change>-threshold*.7)armed.set(period,true);
    }
  }
  return last;
}
