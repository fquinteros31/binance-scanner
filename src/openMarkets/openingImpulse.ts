import type { Candle } from '../utils/analysis';

export const openingLevels=[.5,.8,1,1.2,1.5,2,2.5,3] as const;
export type OpeningLevel=typeof openingLevels[number];
export type OpeningSetup='ESPERANDO'|'IMPULSO LIMPIO'|'IMPULSO LIMPIO DESCARTADO'|'ORDEN NO VERIFICABLE';
export type OpeningImpulseStatus='ESPERANDO'|'IMPULSO EN FORMACION'|'IMPULSO CONFIRMADO'|'IMPULSO FUERTE'|'EXTENSION FUERTE'|'PERDIENDO FUERZA'|'IMPULSO LIMPIO DESCARTADO'|'ROUND TRIP'|'CANDIDATO REBOTE'|'REBOTE COMPLETADO'|'ORDEN NO VERIFICABLE';
export type OpeningImpulseAction='ESPERAR'|'VIGILAR'|'REVISAR ENTRADA'|'GESTIONAR'|'SEGUIR OBSERVANDO'|'VIGILAR REBOTE';
export type OpeningImpulseConfig={triggerPct:number;filterPct:number;weakeningPullbackPct?:number};
export type OpeningImpulseReading={
  open:number;currentPrice:number;currentPct:number;setup:OpeningSetup;status:OpeningImpulseStatus;action:OpeningImpulseAction;
  reached:Partial<Record<OpeningLevel,number>>;timeTo:Partial<Record<OpeningLevel,number>>;
  triggerTime?:number;triggerPrice?:number;triggerPct?:number;filteredTime?:number;
  peakAfterTrigger?:number;peakAfterTriggerTime?:number;lowestAfterTrigger?:number;lowestAfterTriggerTime?:number;
  maxPctFromOpenAfterTrigger?:number;maxGainFromTriggerPct?:number;maxPullbackFromPeakPct?:number;maxPullbackFromTriggerPct?:number;
  maxFavorableExcursionPct?:number;maxAdverseExcursionPct?:number;secondsAboveTrigger?:number;
  returnedBelowTrigger:boolean;returnedToOpen:boolean;timeFromTriggerToPeak?:number;
  timeFromTriggerTo100?:number;timeFromTriggerTo150?:number;timeFromTriggerTo200?:number;
  firstMinute?:{open:number;high:number;low:number;close:number;highPct:number;lowPct:number;closePct:number;rangePct:number};
  first60?:{observedSeconds:number;aboveOpen:number;belowOpen:number;equalOpen:number;directionChanges:number;maxPullbackPct:number;maxExtensionPct:number};
  roundTrip:boolean;roundTripTime?:number;highestPctBeforeRoundTrip?:number;lowestPctAfterRoundTrip?:number;
  distanceFromTriggerPct?:number;precision:'1s'|'1m';
};
// A sortable priority scale for current opening setups, not a win probability.
export function openingPriority(reading?:OpeningImpulseReading){
  if(!reading)return;
  const levels:Record<OpeningImpulseStatus,number>={
    'IMPULSO FUERTE':90,'IMPULSO CONFIRMADO':80,'EXTENSION FUERTE':70,
    'CANDIDATO REBOTE':65,'IMPULSO EN FORMACION':50,'ROUND TRIP':45,
    'REBOTE COMPLETADO':25,'PERDIENDO FUERZA':20,'ESPERANDO':10,
    'IMPULSO LIMPIO DESCARTADO':5,'ORDEN NO VERIFICABLE':0,
  };
  return levels[reading.status];
}
export function openingVisibilityRule(reading?:OpeningImpulseReading){
  if(!reading)return 'Sin datos de apertura suficientes para evaluar el evento.';
  switch(reading.status){
    case 'EXTENSION FUERTE':return 'Extensión fuerte: setup limpio y +2% alcanzado.';
    case 'IMPULSO FUERTE':return 'Impulso fuerte: setup limpio y +1,5% alcanzado.';
    case 'IMPULSO CONFIRMADO':return 'Impulso confirmado: setup limpio con trigger alcanzado.';
    case 'IMPULSO EN FORMACION':return 'En formación: +0,50% antes de confirmar el trigger.';
    case 'CANDIDATO REBOTE':return 'Round trip: cruzó +1% y volvió al OPEN; candidato a rebote.';
    case 'REBOTE COMPLETADO':return 'Round trip: cruzó +1% y recuperó el OPEN.';
    case 'PERDIENDO FUERZA':return 'Setup limpio perdiendo fuerza: volvió bajo el trigger o retrocedió el umbral configurado.';
    case 'IMPULSO LIMPIO DESCARTADO':return 'Descartado por filtro: tocó el filtro antes del trigger.';
    case 'ORDEN NO VERIFICABLE':return 'Orden no verificable: trigger y filtro en la misma vela sin orden de segundos.';
    default:return 'Esperando: sin trigger limpio ni movimiento relevante.';
  }
}
const pct=(price:number,base:number)=>(price/base-1)*100;
const finite=(price:number)=>Number.isFinite(price)&&price>0;
const valid=(bar:Candle)=>finite(bar.open)&&finite(bar.high)&&finite(bar.low)&&finite(bar.close)&&bar.high>=Math.max(bar.open,bar.close,bar.low)&&bar.low<=Math.min(bar.open,bar.close);

/** A flat close does not change direction. Reversals count only when consecutive non-flat close changes switch sign. */
export function firstMinuteSeconds(seconds:Candle[],open:number){
  const ordered=[...new Map(seconds.filter(valid).map(bar=>[bar.time,bar])).values()].sort((a,b)=>a.time-b.time);
  if(!ordered.length)return;
  let aboveOpen=0,belowOpen=0,equalOpen=0,directionChanges=0,priorSign=0,previousClose=open,peak=open,maxPullbackPct=0,maxExtensionPct=0;
  for(const bar of ordered){
    if(bar.close>open)aboveOpen++;else if(bar.close<open)belowOpen++;else equalOpen++;
    const sign=Math.sign(bar.close-previousClose);
    if(sign&&priorSign&&sign!==priorSign)directionChanges++;
    if(sign)priorSign=sign;
    previousClose=bar.close;
    peak=Math.max(peak,bar.close);
    maxPullbackPct=Math.max(maxPullbackPct,-pct(bar.close,peak));
    maxExtensionPct=Math.max(maxExtensionPct,pct(bar.high,open));
  }
  return {observedSeconds:ordered.length,aboveOpen,belowOpen,equalOpen,directionChanges,maxPullbackPct,maxExtensionPct};
}

export function evaluateOpeningImpulse(minuteBars:Candle[],eventBars:Candle[],currentPrice:number,sessionStart:number,now:number,config:OpeningImpulseConfig):OpeningImpulseReading|undefined{
  const first=minuteBars.find(bar=>bar.time===sessionStart);
  if(!first||!valid(first)||!finite(currentPrice)||!(config.triggerPct>0)||!(config.filterPct<0))return;
  const open=first.open,ordered=[...new Map(eventBars.filter(bar=>bar.time>=sessionStart&&bar.time<=now&&valid(bar)).map(bar=>[bar.time,bar])).values()].sort((a,b)=>a.time-b.time);
  if(!ordered.length)return;
  const reached:Partial<Record<OpeningLevel,number>>={},timeTo:Partial<Record<OpeningLevel,number>>={};
  const triggerPrice=open*(1+config.triggerPct/100),filterPrice=open*(1+config.filterPct/100);
  let setup:OpeningSetup='ESPERANDO',triggerTime:number|undefined,filteredTime:number|undefined;
  let peakAfterTrigger:number|undefined,peakAfterTriggerTime:number|undefined,lowestAfterTrigger:number|undefined,lowestAfterTriggerTime:number|undefined;
  let maxPullbackFromPeakPct=0,returnedBelowTrigger=false,returnedToOpen=false,secondsAboveTrigger=0,observedSecondsAfterTrigger=0;
  let seenOneAt:number|undefined,roundTripTime:number|undefined,highestBeforeRoundTrip=open,lowestAfterRoundTrip:number|undefined;
  let highestSeen=open;
  for(const bar of ordered){
    for(const level of openingLevels)if(reached[level]===undefined&&bar.high>=open*(1+level/100)){
      reached[level]=bar.time;timeTo[level]=(bar.time-sessionStart)/1000;
    }
    if(setup==='ESPERANDO'){
      const hitTrigger=bar.high>=triggerPrice,hitFilter=bar.low<=filterPrice;
      if(hitTrigger&&hitFilter)setup='ORDEN NO VERIFICABLE';
      else if(hitFilter){setup='IMPULSO LIMPIO DESCARTADO';filteredTime=bar.time;}
      else if(hitTrigger){setup='IMPULSO LIMPIO';triggerTime=bar.time;peakAfterTrigger=bar.high;peakAfterTriggerTime=bar.time;}
    }
    if(triggerTime!==undefined){
      if(bar.closeTime-bar.time<2000){observedSecondsAfterTrigger++;if(bar.close>triggerPrice)secondsAboveTrigger++;}
      if(bar.time>triggerTime){
        // LOW is comparable only with peaks observed in earlier bars; this bar's HIGH may have occurred later.
        maxPullbackFromPeakPct=Math.max(maxPullbackFromPeakPct,-pct(bar.low,peakAfterTrigger!));
        if(bar.high>(peakAfterTrigger??0)){peakAfterTrigger=bar.high;peakAfterTriggerTime=bar.time;}
        if(bar.low<(lowestAfterTrigger??Infinity)){lowestAfterTrigger=bar.low;lowestAfterTriggerTime=bar.time;}
        returnedBelowTrigger ||= bar.low<triggerPrice;
        returnedToOpen ||= bar.low<=open;
      }
    }
    // A round trip needs a previously observed +1% event. Same-candle HIGH/LOW has unknown order.
    if(seenOneAt!==undefined&&bar.time>seenOneAt&&bar.low<=open&&roundTripTime===undefined){roundTripTime=bar.time;lowestAfterRoundTrip=bar.low;}
    if(roundTripTime!==undefined)lowestAfterRoundTrip=Math.min(lowestAfterRoundTrip!,bar.low);
    if(roundTripTime===undefined)highestBeforeRoundTrip=Math.max(highestBeforeRoundTrip,bar.high);
    if(seenOneAt===undefined&&bar.high>=open*1.01)seenOneAt=bar.time;
    highestSeen=Math.max(highestSeen,bar.high);
  }
  const first60=firstMinuteSeconds(ordered.filter(bar=>bar.time>=sessionStart&&bar.time<sessionStart+60000&&bar.closeTime-bar.time<2000),open);
  const firstMinute={open:first.open,high:first.high,low:first.low,close:first.close,highPct:pct(first.high,open),lowPct:pct(first.low,open),closePct:pct(first.close,open),rangePct:(first.high-first.low)/open*100};
  const roundTrip=roundTripTime!==undefined,currentPct=pct(currentPrice,open);
  const excursionHigh=peakAfterTrigger===undefined?undefined:pct(peakAfterTrigger,triggerPrice);
  const excursionLow=lowestAfterTrigger===undefined?undefined:pct(lowestAfterTrigger,triggerPrice);
  const pullbackFromTrigger=lowestAfterTrigger===undefined?undefined:pct(lowestAfterTrigger,triggerPrice);
  let status:OpeningImpulseStatus='ESPERANDO',action:OpeningImpulseAction='VIGILAR';
  if(roundTrip){status=currentPrice>=open?'REBOTE COMPLETADO':'CANDIDATO REBOTE';action=currentPrice>=open?'SEGUIR OBSERVANDO':'VIGILAR REBOTE';}
  else if(setup==='ORDEN NO VERIFICABLE'){status='ORDEN NO VERIFICABLE';action='ESPERAR';}
  else if(setup==='IMPULSO LIMPIO DESCARTADO'){status='IMPULSO LIMPIO DESCARTADO';action='SEGUIR OBSERVANDO';}
  else if(setup==='IMPULSO LIMPIO'){
    if(currentPrice<triggerPrice||config.weakeningPullbackPct!==undefined&&config.weakeningPullbackPct>0&&peakAfterTrigger!==undefined&&-pct(currentPrice,peakAfterTrigger)>=config.weakeningPullbackPct){status='PERDIENDO FUERZA';action='GESTIONAR';}
    else if(reached[2]!==undefined){status='EXTENSION FUERTE';action='GESTIONAR';}
    else if(reached[1.5]!==undefined){status='IMPULSO FUERTE';action='GESTIONAR';}
    else{status='IMPULSO CONFIRMADO';action='REVISAR ENTRADA';}
  }else if(currentPct>=.5){status='IMPULSO EN FORMACION';action='VIGILAR';}
  return {open,currentPrice,currentPct,setup,status,action,reached,timeTo,triggerTime,triggerPrice:triggerTime===undefined?undefined:triggerPrice,triggerPct:triggerTime===undefined?undefined:config.triggerPct,filteredTime,
    peakAfterTrigger,peakAfterTriggerTime,lowestAfterTrigger,lowestAfterTriggerTime,
    maxPctFromOpenAfterTrigger:peakAfterTrigger===undefined?undefined:pct(peakAfterTrigger,open),maxGainFromTriggerPct:excursionHigh,
    maxPullbackFromPeakPct:triggerTime===undefined?undefined:maxPullbackFromPeakPct,maxPullbackFromTriggerPct:pullbackFromTrigger,
    maxFavorableExcursionPct:excursionHigh,maxAdverseExcursionPct:excursionLow,
    secondsAboveTrigger:observedSecondsAfterTrigger?secondsAboveTrigger:undefined,returnedBelowTrigger,returnedToOpen,
    timeFromTriggerToPeak:triggerTime===undefined||peakAfterTriggerTime===undefined?undefined:(peakAfterTriggerTime-triggerTime)/1000,
    timeFromTriggerTo100:triggerTime===undefined||reached[1]===undefined?undefined:Math.max(0,(reached[1]-triggerTime)/1000),
    timeFromTriggerTo150:triggerTime===undefined||reached[1.5]===undefined?undefined:Math.max(0,(reached[1.5]-triggerTime)/1000),
    timeFromTriggerTo200:triggerTime===undefined||reached[2]===undefined?undefined:Math.max(0,(reached[2]-triggerTime)/1000),
    firstMinute,first60,roundTrip,roundTripTime,highestPctBeforeRoundTrip:roundTrip?pct(highestBeforeRoundTrip,open):undefined,
    lowestPctAfterRoundTrip:lowestAfterRoundTrip===undefined?undefined:pct(lowestAfterRoundTrip,open),
    distanceFromTriggerPct:triggerTime===undefined?undefined:pct(currentPrice,triggerPrice),
    precision:first60?'1s':'1m'};
}

export type OpeningAlertKind='formación'|'confirmado'|'fuerte'|'extensión'|'round trip';
export type OpeningAlertState={setup:OpeningSetup;reached050:boolean;reached150:boolean;reached200:boolean;roundTrip:boolean};
export function advanceOpeningAlerts(previous:OpeningAlertState|undefined,reading:OpeningImpulseReading){
  const state:OpeningAlertState={setup:reading.setup,reached050:reading.reached[.5]!==undefined,reached150:reading.reached[1.5]!==undefined,reached200:reading.reached[2]!==undefined,roundTrip:reading.roundTrip};
  if(!previous)return {state,alerts:[] as OpeningAlertKind[]};
  const alerts:OpeningAlertKind[]=[];
  if(!previous.reached050&&state.reached050&&reading.setup!=='IMPULSO LIMPIO DESCARTADO'&&reading.setup!=='ORDEN NO VERIFICABLE')alerts.push('formación');
  if(previous.setup!=='IMPULSO LIMPIO'&&state.setup==='IMPULSO LIMPIO')alerts.push('confirmado');
  if(!previous.reached150&&state.reached150&&reading.setup==='IMPULSO LIMPIO')alerts.push('fuerte');
  if(!previous.reached200&&state.reached200)alerts.push('extensión');
  if(!previous.roundTrip&&state.roundTrip)alerts.push('round trip');
  return {state,alerts};
}
