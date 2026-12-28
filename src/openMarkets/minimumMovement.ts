export type MovementMetrics={highPct?:number;lowPct?:number;recoveryPct?:number;highPrice?:number;lowPrice?:number};

export function largestObservedMovement(metrics?:MovementMetrics):number|undefined{
  if(!metrics)return;
  const values=[metrics.highPct,metrics.lowPct===undefined?undefined:-metrics.lowPct,metrics.recoveryPct,
    metrics.highPrice&&metrics.lowPrice&&metrics.lowPrice>0?(metrics.highPrice/metrics.lowPrice-1)*100:undefined]
    .filter((value):value is number=>value!==undefined&&Number.isFinite(value));
  return values.length?Math.max(0,...values):undefined;
}

export function meetsMinimumMovement(metrics:MovementMetrics|undefined,minimumPct:number):boolean{
  if(minimumPct<=0)return true;
  const observed=largestObservedMovement(metrics);
  return observed!==undefined&&observed>=minimumPct;
}

// Compare the session minimum with its OPEN, including an exact threshold crossing.
export function meetsMaximumDrop(metrics:MovementMetrics|undefined,thresholdPct:number):boolean{
  if(thresholdPct===0)return true;
  return Number.isFinite(thresholdPct)&&thresholdPct<0&&metrics?.lowPct!==undefined&&Number.isFinite(metrics.lowPct)&&metrics.lowPct<=thresholdPct+1e-9;
}
