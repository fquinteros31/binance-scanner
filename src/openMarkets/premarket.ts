import type { Candle } from '../utils/analysis';

const MINUTE=60_000;
export type CryptoReference='BTC'|'ETH'|'BTC_ETH'|'NONE';
export type PremarketReading={
  symbol:string;currentPrice:number;rollingHigh60?:number;rollingHigh60Time?:number;
  premarketHighPrice:number;premarketHighTime:number;eventActive:boolean;eventStartTime?:number;
  eventPeakPrice?:number;eventPeakTime?:number;dynamicLowPrice?:number;dynamicLowTime?:number;
  dropFromRollingHighPct?:number;dropFromEventPeakPct?:number;eventDropToLowPct?:number;
  dropFromPremarketHighPct:number;recoveryPct?:number;maxRecoveryPctSinceDynamicLow?:number;
  lastFailedRecoveryPct?:number;maxFailedRecoveryPct?:number;numberOfNewLows:number;
  numberOfFailedRecoveries:number;minutesSinceDynamicLow?:number;minutesSinceEventPeak?:number;
  potentialToEventPeakPct?:number;activeMinutesLast5:number;activeMinutesLast30:number;
  observedMinutesLast5:number;observedMinutesLast30:number;lastActiveTime?:number;
  minutesSinceLastActiveMinute?:number;avgVolumeLast5?:number;medianVolumePrevious30?:number;
  volumeRatio?:number;
};
export type CryptoContext={symbol:'BTCUSDT'|'ETHUSDT';currentPrice:number;rollingHigh60?:number;
  dynamicLow?:number;dropFromPeakPct:number;recoveryPct:number;
  change5mPct?:number;change15mPct?:number;change30mPct?:number;change60mPct?:number};
const change=(price:number,base:number)=>(price/base-1)*100;
const finitePrice=(value:number)=>Number.isFinite(value)&&value>0;
const validBars=(bars:Candle[],now:number)=>[...bars].filter(bar=>bar.time<=now&&finitePrice(bar.open)&&finitePrice(bar.high)&&finitePrice(bar.low)&&finitePrice(bar.close)).sort((a,b)=>a.time-b.time);
const lastMaximum=(bars:Candle[])=>bars.reduce<Candle|undefined>((best,bar)=>!best||bar.high>best.high?bar:best,undefined);

export function evaluatePremarket(symbol:string,bars:Candle[],currentPrice:number,now:number,trackingDropPct=.5):PremarketReading|undefined{
  const candles=validBars(bars,now);
  if(!candles.length||!finitePrice(currentPrice)||!Number.isFinite(trackingDropPct)||trackingDropPct<0)return;
  let highPrice=0,highTime=0,eventPeakPrice:number|undefined,eventPeakTime:number|undefined,eventStartTime:number|undefined;
  let dynamicLowPrice:number|undefined,dynamicLowTime:number|undefined,maxRecovery=0;
  let lastFailedRecovery:number|undefined,maxFailedRecovery:number|undefined,newLows=0,failedRecoveries=0;
  for(let index=0;index<candles.length;index++){
    const bar=candles[index],observedPrice=index===candles.length-1?currentPrice:bar.close;
    if(bar.high>highPrice){highPrice=bar.high;highTime=bar.time;}
    if(eventPeakPrice===undefined){
      const recent=candles.slice(0,index+1).filter(candidate=>candidate.time>=bar.time-59*MINUTE);
      const rolling=lastMaximum(recent);
      if(rolling&&change(observedPrice,rolling.high)<=-trackingDropPct){
        eventPeakPrice=rolling.high;eventPeakTime=rolling.time;eventStartTime=bar.time;
        const sincePeak=candles.slice(0,index+1).filter(candidate=>candidate.time>=rolling.time);
        const low=sincePeak.reduce((best,candidate)=>candidate.low<best.low?candidate:best,bar);
        dynamicLowPrice=low.low;dynamicLowTime=low.time;
        maxRecovery=Math.max(0,change(observedPrice,dynamicLowPrice),bar.time>dynamicLowTime?change(bar.high,dynamicLowPrice):0);
      }
      continue;
    }
    if(observedPrice>=eventPeakPrice){
      eventPeakPrice=undefined;eventPeakTime=undefined;eventStartTime=undefined;
      dynamicLowPrice=undefined;dynamicLowTime=undefined;maxRecovery=0;
      lastFailedRecovery=undefined;maxFailedRecovery=undefined;newLows=0;failedRecoveries=0;
      continue;
    }
    if(dynamicLowPrice!==undefined&&bar.low<dynamicLowPrice){
      if(maxRecovery>0){lastFailedRecovery=maxRecovery;maxFailedRecovery=Math.max(maxFailedRecovery??0,maxRecovery);failedRecoveries++;}
      dynamicLowPrice=bar.low;dynamicLowTime=bar.time;maxRecovery=0;newLows++;
    }
    if(dynamicLowPrice!==undefined)maxRecovery=Math.max(maxRecovery,change(observedPrice,dynamicLowPrice),bar.time>dynamicLowTime!?change(bar.high,dynamicLowPrice):0);
  }
  const closed=candles.filter(bar=>bar.closeTime<now),anchor=Math.floor(now/MINUTE)*MINUTE;
  const rolling=lastMaximum(candles.filter(bar=>bar.time>=now-60*MINUTE));
  const last5=closed.filter(bar=>bar.time>=anchor-5*MINUTE&&bar.time<anchor),last30=closed.filter(bar=>bar.time>=anchor-30*MINUTE&&bar.time<anchor);
  const lastActive=[...candles].reverse().find(bar=>bar.volume>0);
  const previous30=closed.filter(bar=>bar.time>=anchor-35*MINUTE&&bar.time<anchor-5*MINUTE);
  const avgVolumeLast5=last5.length===5?last5.reduce((sum,bar)=>sum+bar.volume,0)/5:undefined;
  const sorted=previous30.length===30?previous30.map(bar=>bar.volume).sort((a,b)=>a-b):undefined;
  const medianVolumePrevious30=sorted?(sorted[14]+sorted[15])/2:undefined;
  return {
    symbol,currentPrice,rollingHigh60:rolling?.high,rollingHigh60Time:rolling?.time,
    premarketHighPrice:highPrice,premarketHighTime:highTime,eventActive:eventPeakPrice!==undefined,eventStartTime,
    eventPeakPrice,eventPeakTime,dynamicLowPrice,dynamicLowTime,
    dropFromRollingHighPct:rolling?change(currentPrice,rolling.high):undefined,
    dropFromEventPeakPct:eventPeakPrice?change(currentPrice,eventPeakPrice):undefined,
    eventDropToLowPct:eventPeakPrice&&dynamicLowPrice?change(dynamicLowPrice,eventPeakPrice):undefined,
    dropFromPremarketHighPct:change(currentPrice,highPrice),
    recoveryPct:dynamicLowPrice?change(currentPrice,dynamicLowPrice):undefined,
    maxRecoveryPctSinceDynamicLow:dynamicLowPrice?maxRecovery:undefined,
    lastFailedRecoveryPct:lastFailedRecovery,maxFailedRecoveryPct:maxFailedRecovery,
    numberOfNewLows:newLows,numberOfFailedRecoveries:failedRecoveries,
    minutesSinceDynamicLow:dynamicLowTime===undefined?undefined:(now-dynamicLowTime)/MINUTE,
    minutesSinceEventPeak:eventPeakTime===undefined?undefined:(now-eventPeakTime)/MINUTE,
    potentialToEventPeakPct:eventPeakPrice?change(eventPeakPrice,currentPrice):undefined,
    activeMinutesLast5:last5.filter(bar=>bar.volume>0).length,
    activeMinutesLast30:last30.filter(bar=>bar.volume>0).length,
    observedMinutesLast5:last5.length,observedMinutesLast30:last30.length,
    lastActiveTime:lastActive?.time,
    minutesSinceLastActiveMinute:lastActive?Math.max(0,(now-lastActive.time)/MINUTE):undefined,
    avgVolumeLast5,medianVolumePrevious30,
    volumeRatio:avgVolumeLast5!==undefined&&medianVolumePrevious30!==undefined&&medianVolumePrevious30>0?avgVolumeLast5/medianVolumePrevious30:undefined,
  };
}

export function evaluateCryptoContext(symbol:'BTCUSDT'|'ETHUSDT',bars:Candle[],currentPrice:number,now:number):CryptoContext|undefined{
  const candles=validBars(bars,now);
  if(!candles.length||!finitePrice(currentPrice))return;
  const peak=lastMaximum(candles)!,sincePeak=candles.filter(bar=>bar.time>=peak.time);
  const low=Math.min(...sincePeak.map(bar=>bar.low)),rolling=lastMaximum(candles.filter(bar=>bar.time>=now-60*MINUTE));
  const prior=(minutes:number)=>{
    const target=now-minutes*MINUTE,bar=[...candles].reverse().find(candidate=>candidate.closeTime<=target&&target-candidate.closeTime<=MINUTE);
    return bar?change(currentPrice,bar.close):undefined;
  };
  return {symbol,currentPrice,rollingHigh60:rolling?.high,dynamicLow:low,
    dropFromPeakPct:change(currentPrice,peak.high),recoveryPct:change(currentPrice,low),
    change5mPct:prior(5),change15mPct:prior(15),change30mPct:prior(30),change60mPct:prior(60)};
}
