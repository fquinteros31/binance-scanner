import type { Candle } from '../utils/analysis';

export const clamp=(value:number,minimum:number,maximum:number)=>Math.max(minimum,Math.min(value,maximum));
export const pctChange=(newPrice:number,basePrice:number)=>(newPrice/basePrice-1)*100;
export const minimumBounceGainPct=.3;
export const initialStrengthPoints=(gain:number)=>clamp(gain<minimumBounceGainPct?0:gain<1?5*(gain-minimumBounceGainPct)/(1-minimumBounceGainPct):gain<3?5+15*(gain-1)/2:20,0,20);
export const roundTripPoints=(roundTrip:boolean,belowOpen:number)=>roundTrip?5+10*clamp(belowOpen/2,0,1):0;
export function recoveryPoints(recovery:number){
  if(recovery<=0)return 0;
  if(recovery<.30)return 5*recovery/.30;
  if(recovery<.50)return 5+7*(recovery-.30)/.20;
  if(recovery<.80)return 12+13*(recovery-.50)/.30;
  if(recovery<1)return 25+10*(recovery-.80)/.20;
  return 35;
}
export function activityPoints(closed:Candle[]){
  const last=closed.slice(-5),previous=closed.slice(-35,-5),nonzeroMinutes=last.filter(c=>c.volume>0).length;
  const presence=5*nonzeroMinutes/5;
  const average=last.length===5?last.reduce((sum,c)=>sum+c.volume,0)/5:0;
  const volumes=previous.length===30?previous.map(c=>c.volume).sort((a,b)=>a-b):[];
  const median=volumes.length===30?(volumes[14]+volumes[15])/2:0;
  const ratio=median>0?average/median:0;
  const volume=median>0?5*clamp(ratio/1.5,0,1):0;
  return {nonzeroMinutes,activityPresencePoints:presence,volumeRatio:ratio,volumePoints:volume,activityPoints:clamp(presence+volume,0,10)};
}
export function structurePoints(closed:Candle[],dynamicLowTime:number,currentPrice:number,now:number){
  const last=closed.slice(-3),afterLow=closed.filter(c=>c.time>dynamicLowTime).slice(-3);
  const a=(now-dynamicLowTime)/60000>=3?5:0;
  const b=afterLow.length===3&&afterLow[2].low>afterLow[1].low&&afterLow[1].low>afterLow[0].low?5:0;
  const c=last.length===3&&last[2].close>last[1].close&&last[1].close>last[0].close?5:0;
  const d=last.length===3&&currentPrice>Math.max(...last.map(k=>k.high))?5:0;
  return {a,b,c,d,total:a+b+c+d};
}
export type BounceStatus='SIN SENAL'|'RADAR'|'REBOTE EN FORMACION'|'CONFIRMANDO'|'FUERZA ALTA'|'REBOTE COMPLETADO';
export type BounceAction='ESPERAR'|'VIGILAR'|'SENAL ACTIVA';
export type BounceReading={symbol:string;score:number;status:BounceStatus;action:BounceAction;open1030:number;initialPeakPrice:number;initialPeakTime:number;initialGainPct:number;dynamicLowPrice:number;dynamicLowTime:number;dropFromPeakPct:number;belowOpenPct:number;recoveryPct:number;potentialToPreviousPeakPct:number;minutesSinceDynamicLow:number;initialStrengthPoints:number;roundTripPoints:number;recoveryPoints:number;structurePoints:number;activityPoints:number;depthPoints:number;penalties:number;recoveredShare:number;nonzeroMinutes:number;volumeRatio:number;currentPrice:number;maxRecoveryPctSinceDynamicLow:number};
const scoreStatus=(score:number):BounceStatus=>score<40?'SIN SENAL':score<60?'RADAR':score<75?'REBOTE EN FORMACION':score<85?'CONFIRMANDO':'FUERZA ALTA';
const scoreAction=(score:number):BounceAction=>score<60?'ESPERAR':score<75?'VIGILAR':'SENAL ACTIVA';
export function evaluateBounce(symbol:string,bars:Candle[],currentPrice:number,now:number,eventBars:Candle[]=bars,minimumGainPct=minimumBounceGainPct):BounceReading|undefined{
  if(!bars.length||!(currentPrice>0)||bars[0].open<=0||!Number.isFinite(minimumGainPct)||minimumGainPct<0)return;
  const ordered=[...eventBars].sort((a,b)=>a.time-b.time),open=bars[0].open;
  let peakPrice=0,peakTime=-1,roundTripTime=-1,dynamicLow=Infinity,dynamicLowTime=-1,maxRecovery=0;
  for(const candle of ordered){
    if(candle.high>peakPrice){peakPrice=candle.high;peakTime=candle.time;roundTripTime=-1;dynamicLow=Infinity;dynamicLowTime=-1;maxRecovery=0;}
    if(peakPrice<open*(1+minimumGainPct/100))continue;
    // A one-minute candle cannot prove whether its high preceded its low.
    if(roundTripTime<0&&candle.time>peakTime&&candle.low<=open){roundTripTime=candle.time;dynamicLow=candle.low;dynamicLowTime=candle.time;maxRecovery=0;continue;}
    if(roundTripTime<0)continue;
    if(candle.low<dynamicLow){dynamicLow=candle.low;dynamicLowTime=candle.time;maxRecovery=0;continue;}
    if(candle.time>dynamicLowTime)maxRecovery=Math.max(maxRecovery,pctChange(candle.high,dynamicLow));
  }
  if(roundTripTime<0||!Number.isFinite(dynamicLow))return;
  const closed=bars.filter(c=>c.closeTime<now),initialGainPct=pctChange(peakPrice,open),belowOpenPct=Math.max(0,-pctChange(dynamicLow,open)),recoveryPct=pctChange(currentPrice,dynamicLow),minutesSinceDynamicLow=(now-dynamicLowTime)/60000;
  maxRecovery=Math.max(maxRecovery,recoveryPct);
  const initial=initialStrengthPoints(initialGainPct),trip=roundTripPoints(true,belowOpenPct),recovery=recoveryPoints(recoveryPct),structure=structurePoints(closed,dynamicLowTime,currentPrice,now),activity=activityPoints(closed);
  const last=closed.slice(-3),falling=last.length===3&&last[2].low<last[1].low&&last[1].low<last[0].low;
  const dropFromPeakPct=pctChange(dynamicLow,peakPrice);
  const depthPoints=Math.round(clamp((-dropFromPeakPct-.5)*6,0,12)+clamp((belowOpenPct-.3)*5,0,8));
  const recoveredShare=open>dynamicLow?(currentPrice-dynamicLow)/(open-dynamicLow):1;
  const shallowPenalty=Math.round(12*clamp((.6-belowOpenPct)/.6,0,1));
  const extensionPenalty=Math.round(20*clamp((recoveredShare-1/3)/(2/3),0,1));
  const penalties=(minutesSinceDynamicLow<1?25:0)+(falling?15:0)+(maxRecovery>=.8&&maxRecovery-recoveryPct>=.5?10:0)+(activity.nonzeroMinutes<=1?10:0)+shallowPenalty+extensionPenalty;
  const completed=currentPrice>=open;
  const score=Math.round(clamp(completed?Math.min(39,initial+trip+recovery+structure.total+activity.activityPoints+depthPoints-penalties):initial+trip+recovery+structure.total+activity.activityPoints+depthPoints-penalties,0,100));
  return {symbol,score,status:completed?'REBOTE COMPLETADO':scoreStatus(score),action:completed?'ESPERAR':scoreAction(score),open1030:open,initialPeakPrice:peakPrice,initialPeakTime:peakTime,initialGainPct,roundTripPoints:trip,initialStrengthPoints:initial,recoveryPoints:recovery,structurePoints:structure.total,activityPoints:activity.activityPoints,depthPoints,penalties,recoveredShare,dynamicLowPrice:dynamicLow,dynamicLowTime,dropFromPeakPct,belowOpenPct,recoveryPct,potentialToPreviousPeakPct:pctChange(peakPrice,currentPrice),minutesSinceDynamicLow,nonzeroMinutes:activity.nonzeroMinutes,volumeRatio:activity.volumeRatio,currentPrice,maxRecoveryPctSinceDynamicLow:maxRecovery};
}
export type BounceAlertState={previousScore?:number;lowTime?:number;lowPrice?:number;alertArmed:boolean;alertTriggered:boolean};
export function advanceBounceAlert(previous:BounceAlertState|undefined,reading:BounceReading,manualRearm=false){
  const state:BounceAlertState={previousScore:reading.score,lowTime:reading.dynamicLowTime,lowPrice:reading.dynamicLowPrice,alertArmed:previous?.alertArmed??true,alertTriggered:previous?.alertTriggered??false};
  const newLow=previous?.lowPrice!==undefined&&reading.dynamicLowPrice<previous.lowPrice;
  if(manualRearm||newLow||reading.score<60){state.alertArmed=true;state.alertTriggered=false;return {state,triggered:false,newLow};}
  const triggered=state.alertArmed&&previous?.previousScore!==undefined&&previous.previousScore<75&&reading.score>=75;
  if(triggered){state.alertArmed=false;state.alertTriggered=true;}
  return {state,triggered,newLow};
}
export type OpeningConfig={triggerPct:number;invalidationPct:number};
export type OpeningReading={status:'ESPERANDO'|'INVALIDADO'|'ACTIVADO'|'ORDEN_NO_VERIFICABLE';open:number;triggerPrice:number;invalidationPrice:number;activationTime?:number;posteriorHigh?:number;posteriorLow?:number};
export function evaluateOpening(bars:Candle[],config:OpeningConfig):OpeningReading|undefined{
  if(!bars.length||!(bars[0].open>0))return;
  const open=bars[0].open,triggerPrice=open*(1+config.triggerPct/100),invalidationPrice=open*(1+config.invalidationPct/100);
  let status:OpeningReading['status']='ESPERANDO',activationTime:number|undefined,posteriorHigh:number|undefined,posteriorLow:number|undefined;
  for(const candle of bars){
    if(status==='ESPERANDO'){
      const invalid=candle.low<=invalidationPrice,triggered=candle.high>=triggerPrice;
      if(invalid&&triggered){status='ORDEN_NO_VERIFICABLE';break;}
      if(invalid){status='INVALIDADO';break;}
      if(triggered){status='ACTIVADO';activationTime=candle.time;}
    }else if(status==='ACTIVADO'){posteriorHigh=Math.max(posteriorHigh??candle.high,candle.high);posteriorLow=Math.min(posteriorLow??candle.low,candle.low);}
  }
  return {status,open,triggerPrice,invalidationPrice,activationTime,posteriorHigh,posteriorLow};
}
