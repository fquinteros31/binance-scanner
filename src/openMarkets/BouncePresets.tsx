import { useState,type FormEvent } from 'react';
import { validBounceTime,type BounceWindowConfig } from './bounceWindow';

type Preset={id:string;name:string;window:BounceWindowConfig};
const key='open_markets_bounce_presets';
const field='rounded border border-slate-700 bg-slate-950 p-2';
function load():Preset[]{
  try{
    const items=JSON.parse(localStorage.getItem(key)??'[]');
    return Array.isArray(items)?items.filter(item=>typeof item?.id==='string'&&typeof item.name==='string'&&item.name.trim()&&validBounceTime(item.window?.startTime)&&validBounceTime(item.window.endTime)&&typeof item.window.live==='boolean'):[];
  }catch{return [];}
}
export function BouncePresets({window,onApply,buttonClass}:{window:BounceWindowConfig;onApply:(value:BounceWindowConfig)=>void;buttonClass:string}){
  const [presets,setPresets]=useState(load),[draft,setDraft]=useState<Preset>(),[error,setError]=useState('');
  function edit(preset:Preset){setDraft(preset);setError('');}
  function save(event:FormEvent){
    event.preventDefault();
    if(!draft?.name.trim()||!validBounceTime(draft.window.startTime)||!validBounceTime(draft.window.endTime))return;
    const item={...draft,name:draft.name.trim()};
    const next=presets.some(preset=>preset.id===item.id)?presets.map(preset=>preset.id===item.id?item:preset):[...presets,item];
    try{localStorage.setItem(key,JSON.stringify(next));}
    catch{setError('El navegador no pudo guardar el horario.');return;}
    setPresets(next);setDraft(undefined);onApply(item.window);
  }
  return <div className="space-y-2 border-t border-slate-700 pt-2 text-xs">
    <div className="flex flex-wrap items-center gap-2">
      <button type="button" className={buttonClass} onClick={()=>edit({id:crypto.randomUUID(),name:'',window:{...window}})}>Agregar horario</button>
      {presets.map(preset=><span key={preset.id} className="inline-flex items-center gap-1">
        <button type="button" className={buttonClass} onClick={()=>onApply(preset.window)}>{preset.name} · {preset.window.startTime}–{preset.window.live?'En vivo':preset.window.endTime}</button>
        <button type="button" className={buttonClass} aria-label={'Editar horario '+preset.name} onClick={()=>edit(preset)}>Editar</button>
      </span>)}
    </div>
    {draft&&<form onSubmit={save} className="flex flex-wrap items-end gap-2">
      <label className="grid gap-1">Nombre del horario<input className={field} required maxLength={60} value={draft.name} onChange={event=>setDraft({...draft,name:event.target.value})}/></label>
      <label className="grid gap-1">Inicio guardado<input type="time" className={field} required value={draft.window.startTime} onChange={event=>setDraft({...draft,window:{...draft.window,startTime:event.target.value}})}/></label>
      <label className="grid gap-1">Término guardado<select className={field} value={draft.window.live?'live':'fixed'} onChange={event=>setDraft({...draft,window:{...draft.window,live:event.target.value==='live'}})}><option value="live">En vivo</option><option value="fixed">Hora fija</option></select></label>
      {!draft.window.live&&<label className="grid gap-1">Hora final guardada<input type="time" className={field} required value={draft.window.endTime} onChange={event=>setDraft({...draft,window:{...draft.window,endTime:event.target.value}})}/></label>}
      <button className={buttonClass} disabled={!draft.name.trim()}>Guardar horario</button>
      <button type="button" className={buttonClass} onClick={()=>setDraft(undefined)}>Cancelar</button>
      {error&&<p role="alert">{error}</p>}
    </form>}
  </div>;
}
