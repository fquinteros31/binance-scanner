import { useEffect,useState } from 'react';
import type { RapidRiseEvent } from '../utils/rapidRise';
import { latestRapidEvents } from '../utils/rapidEvents';

export type RapidRiseConfig={enabled:boolean;thresholdPct:number;windowMinutes:number;retentionMinutes:number;priorMinutes:number;priorMaxPct:number};
type Field=Exclude<keyof RapidRiseConfig,'enabled'>;
type Props={kind:'crypto'|'bstocks';config:RapidRiseConfig;onChange:(field:Field,value:number)=>void;onToggle:(enabled:boolean)=>void;events:RapidRiseEvent[];now:number};
const limits:Record<Field,[number,number]>={thresholdPct:[.1,99],windowMinutes:[1,60],retentionMinutes:[2,60],priorMinutes:[0,1440],priorMaxPct:[0,99]};

export function RapidRisePanel({kind,config,onChange,onToggle,events,now}:Props){
  const [draft,setDraft]=useState<Record<Field,string>>({thresholdPct:String(config.thresholdPct),windowMinutes:String(config.windowMinutes),retentionMinutes:String(config.retentionMinutes),priorMinutes:String(config.priorMinutes),priorMaxPct:String(config.priorMaxPct)});
  useEffect(()=>setDraft({thresholdPct:String(config.thresholdPct),windowMinutes:String(config.windowMinutes),retentionMinutes:String(config.retentionMinutes),priorMinutes:String(config.priorMinutes),priorMaxPct:String(config.priorMaxPct)}),[config]);
  const name=kind==='crypto'?'Cripto':'bStocks';
  const input=(field:Field,label:string,unit:string,step:string)=><label className="flex items-center gap-1 text-xs text-slate-300">{label}<input aria-label={`${label} subidas rápidas ${name}`} type="number" min={limits[field][0]} max={limits[field][1]} step={step} className="w-20 rounded border border-emerald-500/40 bg-slate-950 px-2 py-1 text-slate-100" value={draft[field]} onChange={event=>{
    const raw=event.target.value,value=Number(raw);setDraft(old=>({...old,[field]:raw}));
    if(raw.trim()&&Number.isFinite(value)&&value>=limits[field][0]&&value<=limits[field][1]&&(field!=='priorMinutes'||Number.isInteger(value)))onChange(field,value);
  }} onBlur={()=>setDraft(old=>({...old,[field]:String(config[field])}))}/>{unit}</label>;
  const visible=config.enabled?latestRapidEvents(events,now,config.retentionMinutes):[];
  return <section id={`rapid-rise-${kind}`} tabIndex={-1} aria-label={`Subidas rápidas ${name}`} className="rounded-xl border border-emerald-500/40 bg-emerald-950/20 p-3 text-sm space-y-2">
    <div className="flex flex-wrap justify-between gap-2"><div className="flex flex-wrap items-center gap-3">
      <label className="flex items-center gap-2 text-xs text-emerald-200"><input aria-label={`Activar subidas rápidas ${name}`} type="checkbox" checked={config.enabled} onChange={event=>onToggle(event.target.checked)}/>{config.enabled?'Activado':'Desactivado'}</label>
      <strong className="text-emerald-200">Subidas rápidas · {name} · ≥{config.thresholdPct}% en hasta {config.windowMinutes} min</strong>
      {input('thresholdPct','Alertar desde','%','0.1')}{input('windowMinutes','Ventana','min','1')}{input('retentionMinutes','Mostrar durante','min','1')}
      {input('priorMinutes','Período previo','min','1')}{input('priorMaxPct','Subida máxima previa','%','0.1')}
    </div><span className="text-xs text-slate-400">Vigilancia global Spot · sonido sujeto al silencio general</span></div>
    {visible.map(event=><div key={`${event.symbol}:${event.at}`} role="status" className={`flex flex-wrap gap-2 items-center ${now-event.at<20000?'rounded bg-emerald-800/50 p-2 text-emerald-100':'text-slate-300'}`}>
      <a className="font-semibold underline" href={`https://www.binance.com/en/trade/${event.symbol.slice(0,-4)}_USDT?type=spot`} target="_blank" rel="noreferrer">{event.symbol}</a>
      <span>subió {event.risePct.toFixed(2)}% en {event.seconds<60?`${event.seconds} s`:`${Math.round(event.seconds/60)} min`}</span>
      <span>de {event.startPrice.toLocaleString('en-US',{maximumFractionDigits:8})} a {event.price.toLocaleString('en-US',{maximumFractionDigits:8})}</span>
      {event.priorRisePct!==undefined&&<span>subida previa {event.priorMinutes} min: {event.priorRisePct.toFixed(2)}%</span>}
      <span className="text-xs text-slate-400">{new Date(event.at).toLocaleTimeString('es-CL',{timeZone:'America/Santiago'})}</span>
    </div>)}
    {!visible.length&&<p className="text-xs text-slate-400">{config.enabled?'Sin subidas rápidas recientes que cumplan el filtro.':'Vigilancia y alertas desactivadas.'}</p>}
    <p className="text-xs text-slate-500">Período previo 0 min = sin filtro de subida anterior, aunque «Subida máxima previa» tenga un valor. Con un período mayor se necesita observar {config.priorMinutes} min antes del impulso; una alerta no presupone continuidad.</p>
  </section>;
}
