import type { OpeningImpulseReading } from './openingImpulse';

export function OpeningToolbar({now,readings,favorites,favoriteDraft,favoriteError,onFavoriteDraft,onAddFavorite,onRemoveFavorite,favoritesOnly,onFavoritesOnly,visual050,onVisual050,sound200,onSound200,pins=[]}:{
  now:number;readings:(OpeningImpulseReading|undefined)[];favorites:string[];favoriteDraft:string;favoriteError:string;
  onFavoriteDraft:(value:string)=>void;onAddFavorite:()=>void;onRemoveFavorite:(symbol:string)=>void;
  favoritesOnly:boolean;onFavoritesOnly:(value:boolean)=>void;visual050:boolean;onVisual050:(value:boolean)=>void;sound200:boolean;onSound200:(value:boolean)=>void;pins?:string[];
}){
  const count=(predicate:(reading:OpeningImpulseReading)=>boolean)=>readings.filter((r):r is OpeningImpulseReading=>!!r&&predicate(r)).length;
  const withReading=readings.filter((r):r is OpeningImpulseReading=>!!r);
  const secondPrecision=withReading.filter(r=>r.precision==='1s').length;
  return <div className="space-y-2 text-xs"><div className="rounded-xl border border-slate-700 bg-slate-900 p-3 flex flex-wrap gap-x-5 gap-y-2">
    <span>Hora Chile {new Date(now).toLocaleTimeString('es-CL',{timeZone:'America/Santiago',hour12:false})}</span>
    <span data-testid="opening-data-state">Datos de apertura: {withReading.length} lecturas ({secondPrecision} con segundos 1s, {withReading.length-secondPrecision} solo 1m) · {readings.length-withReading.length} sin datos</span>
    <span data-testid="opening-local-favorites">Favoritos locales 10:20: {favorites.length} (solo Apertura)</span>
    <span data-testid="opening-global-stars">Estrellas globales: {pins.length}</span>
    <span data-testid="opening-alerts-state">Alarma sonido +2%: {sound200?'activada':'desactivada'} · Aviso visual +0,50%: {visual050?'activado':'desactivado'}</span>
    <span>En formación: {count(r=>r.status==='IMPULSO EN FORMACION')}</span><span>Confirmados: {count(r=>r.status==='IMPULSO CONFIRMADO')}</span>
    <span>Fuertes: {count(r=>r.status==='IMPULSO FUERTE')}</span><span>Extensiones +2%: {count(r=>r.reached[2]!==undefined)}</span>
    <span>Round trips: {count(r=>r.roundTrip)}</span><span>Candidatos rebote: {count(r=>r.status==='CANDIDATO REBOTE')}</span>
  </div><div className="flex flex-wrap items-center gap-3">
    <label>Favorito 10:20 <input aria-label="Agregar favorito 10:20" className="ml-1 w-28 rounded bg-slate-900 p-1" value={favoriteDraft} onChange={e=>onFavoriteDraft(e.target.value)} onKeyDown={e=>{if(e.key==='Enter')onAddFavorite();}} placeholder="MSTR"/></label>
    <button className="rounded border border-slate-700 px-2 py-1" onClick={onAddFavorite}>Agregar favorito</button>
    {favorites.map(symbol=><button key={symbol} className="rounded border border-amber-600 px-2 py-1 text-amber-200" onClick={()=>onRemoveFavorite(symbol)} aria-label={`Quitar favorito 10:20 ${symbol}`}>{symbol} ×</button>)}
    <label><input type="checkbox" checked={favoritesOnly} onChange={e=>onFavoritesOnly(e.target.checked)}/> Solo favoritos 10:20</label>
    <label><input type="checkbox" checked={visual050} onChange={e=>onVisual050(e.target.checked)}/> Aviso visual +0,50%</label>
    <label><input type="checkbox" checked={sound200} onChange={e=>onSound200(e.target.checked)}/> Sonido extensión +2%</label>
    {favoriteError&&<span role="alert" className="text-rose-300">{favoriteError}</span>}
  </div></div>;
}
