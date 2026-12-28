import type { PremarketReading } from './premarket';

export type PremarketAlertKind='caída'|'recuperación'|'nuevo mínimo';
export type PremarketAlertConfig={dropPct:number;recoveryPct:number};
export type PremarketAlertState={eventStartTime?:number;newLows:number;dropAbove:boolean;recoveryAbove:boolean;maxRecovery:number};

export function advancePremarketAlerts(previous:PremarketAlertState|undefined,reading:PremarketReading,config:PremarketAlertConfig,manualRearm=false){
  const dropAbove=reading.eventActive&&-(reading.dropFromEventPeakPct??0)>=config.dropPct;
  const recoveryAbove=reading.eventActive&&(reading.recoveryPct??0)>=config.recoveryPct;
  const state:PremarketAlertState={eventStartTime:reading.eventStartTime,newLows:reading.numberOfNewLows,
    dropAbove,recoveryAbove,maxRecovery:reading.maxRecoveryPctSinceDynamicLow??0};
  if(!previous||manualRearm||!reading.eventActive)return {state,alerts:[] as PremarketAlertKind[]};
  if(previous.eventStartTime!==reading.eventStartTime)return {state,alerts:[...(dropAbove?['caída' as const]:[]),...(recoveryAbove?['recuperación' as const]:[])]};
  const alerts:PremarketAlertKind[]=[];
  if(dropAbove&&!previous.dropAbove)alerts.push('caída');
  if(recoveryAbove&&!previous.recoveryAbove)alerts.push('recuperación');
  if(reading.numberOfNewLows>previous.newLows&&previous.maxRecovery>0)alerts.push('nuevo mínimo');
  return {state,alerts};
}

export type PremarketStatus='SIN EVENTO'|'CAIDA EN CURSO'|'VIGILAR REBOTE'|'RECUPERANDO'|'NUEVO MINIMO'|'REBOTE FALLIDO';
export type PremarketAction='ESPERAR'|'VIGILAR'|'REVISAR ENTRADA';
export function premarketPriority(reading:PremarketReading|undefined,now:number,config:PremarketAlertConfig){
  if(!reading)return;
  const status=premarketStatus(reading,now,config).status;
  const base:Record<PremarketStatus,number>={'RECUPERANDO':65,'VIGILAR REBOTE':50,'CAIDA EN CURSO':30,'NUEVO MINIMO':20,'REBOTE FALLIDO':10,'SIN EVENTO':0};
  if(!reading.eventActive)return 0;
  const depth=Math.max(0,-(reading.eventDropToLowPct??reading.dropFromEventPeakPct??0));
  const depthBonus=Math.min(25,Math.max(0,(depth-.5)*10));
  const low=reading.dynamicLowPrice,peak=reading.eventPeakPrice;
  const recoveredShare=low!==undefined&&peak!==undefined&&peak>low?(reading.currentPrice-low)/(peak-low):0;
  const extensionPenalty=20*Math.min(1,Math.max(0,(recoveredShare-1/3)/(2/3)));
  return Math.round(Math.max(0,Math.min(100,base[status]+depthBonus-extensionPenalty)));
}
export function premarketStatus(reading:PremarketReading|undefined,now:number,config:PremarketAlertConfig):{status:PremarketStatus;action:PremarketAction}{
  if(!reading?.eventActive)return {status:'SIN EVENTO',action:'ESPERAR'};
  const recentLow=reading.dynamicLowTime!==undefined&&now-reading.dynamicLowTime<60_000&&reading.numberOfNewLows>0;
  if(recentLow&&reading.lastFailedRecoveryPct!==undefined)return {status:'REBOTE FALLIDO',action:'ESPERAR'};
  if(recentLow)return {status:'NUEVO MINIMO',action:'ESPERAR'};
  if((reading.recoveryPct??0)>=config.recoveryPct)return {status:'RECUPERANDO',action:'REVISAR ENTRADA'};
  if((reading.recoveryPct??0)>0)return {status:'VIGILAR REBOTE',action:'VIGILAR'};
  return {status:'CAIDA EN CURSO',action:-(reading.dropFromEventPeakPct??0)>=config.dropPct?'VIGILAR':'ESPERAR'};
}
