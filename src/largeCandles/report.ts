import { compactCandleRuns,flatRunExplanation,flatRunState } from '../historical/flatRuns';
import { historicalCandles } from '../historical/binance';
import { chileDate,chileTime,compactChileHour,compactDate,utcLabel } from '../historical/time';
import type { GeneratedHistoricalFile } from '../historical/types';
import { outcomeLabels,type LargeEvent,type LargeSettings } from './analysis';

const margin=10*60*1000;
const local=(at:number)=>`${chileDate(at)} ${chileTime(at)}`;
export function eventReportWindow(event:LargeEvent){return {start:event.at-margin,end:event.at+margin-1000};}

export async function generateLargeCandleReport(symbol:string,events:LargeEvent[],settings:LargeSettings,signal:AbortSignal,onProgress:(message:string)=>void=()=>{}):Promise<GeneratedHistoricalFile>{
  if(!events.length)throw new Error('No hay eventos para generar el reporte');
  const now=Date.now(),lastClosed=Math.floor(now/1000)*1000-1000;
  const sorted=[...new Map(events.map(event=>[event.at,event])).values()].sort((a,b)=>a.at-b.at);
  // Merge overlapping event windows so the same seconds are only downloaded once.
  const ranges:{start:number;end:number}[]=[];
  for(const event of sorted){
    const window=eventReportWindow(event),end=Math.min(window.end,lastClosed);
    if(end<window.start)continue;
    const previous=ranges.at(-1);
    if(previous&&window.start<=previous.end+1000)previous.end=Math.max(previous.end,end);
    else ranges.push({start:window.start,end});
  }
  const bars:Awaited<ReturnType<typeof historicalCandles>>=[],errors:{start:number;end:number;message:string}[]=[];
  for(const [index,range] of ranges.entries()){
    signal.throwIfAborted();onProgress(`${symbol} · tramo ${index+1}/${ranges.length} · consultando segundos`);
    try{bars.push(...await historicalCandles(symbol,'1s',range.start,range.end,signal,undefined,300000,'report'));}
    catch(error){if(signal.aborted)throw error;errors.push({...range,message:error instanceof Error?error.message:'Error al consultar Binance'});}
  }
  signal.throwIfAborted();
  const out=[`# ${symbol} · Velas grandes · segundo a segundo`,'',`- Generado: ${local(now)} (America/Santiago) / ${utcLabel(now)}.`,`- Eventos: ${sorted.length}. Timeframe detectado: ${settings.timeframe}.`,`- Umbral: subida >${settings.thresholdPct}% desde ${settings.basis==='open'?'apertura':'mínimo'} hasta máximo; conservación mínima: ${settings.retentionPct}%.`,
    '- Referencia del suceso: inicio de la vela detectada. No se conoce el segundo exacto del máximo a partir de esa vela.',
    '- Cada ventana abarca 10 minutos antes y 10 minutos después del inicio (final exclusivo): 1200 velas de 1 segundo. En timeframes mayores a 10 minutos, la ventana no cubre toda la vela detectada.',
    '- Fuente: Binance Spot /api/v3/klines, interval=1s. Se incluyen OHLC, volumen base y volumen USDT. Solo segundos cerrados disponibles; los datos faltantes no se rellenan.'];
  out.push('- '+flatRunExplanation);
  for(const [index,event] of sorted.entries()){
    const window=eventReportWindow(event),availableEnd=Math.min(window.end,lastClosed),expected=Math.max(0,Math.floor((availableEnd-window.start)/1000)+1);
    const selected=bars.filter(bar=>bar.time>=window.start&&bar.time<=availableEnd);
    const failures=errors.filter(range=>range.start<=window.end&&range.end>=window.start);
    out.push('',`## Evento ${index+1} · ${local(event.at)}`,`- Inicio vela: ${local(event.at)} / ${utcLabel(event.at)}. Cierre: ${local(event.closeAt)} / ${utcLabel(event.closeAt)}.`,
      `- Vela detectada: Open ${event.open}; High ${event.high}; Low ${event.low}; Close ${event.close}; volumen USDT ${event.volumeUSDT}.`,
      `- Subida: ${event.risePct}%. Cambio al cierre: ${event.closePct}%. Conservación: ${event.retainedPct}%. Resultado: ${outcomeLabels[event.outcome]}.`,
      `- Ventana: ${local(window.start)} → ${local(window.end+1000)} (final exclusivo, America/Santiago).`,
      `- Cobertura: ${selected.length}/${expected} segundos cerrados esperados; faltantes: ${Math.max(0,expected-selected.length)}; pendientes futuros: ${1200-expected}.`,
      `- Estado: ${failures.length?'ERROR_API':selected.length<expected?'DATOS_INCOMPLETOS':availableEnd<window.end?'VENTANA_EN_CURSO':'COMPLETO'}.`,
      ...failures.map(failure=>`- Error de consulta: ${failure.message.replace(/[\r\n]+/g,' ')}.`),'',
      '| Fecha Chile | Hora Chile | Timestamp UTC | Segundos desde inicio | Open | High | Low | Close | Volumen base | Volumen USDT | Fin exclusivo Chile | Fin exclusivo UTC | Segundos originales | Agrupación |',
      '|---|---|---|---:|---:|---:|---:|---:|---:|---:|---|---|---:|---|',
      ...compactCandleRuns(selected,1000,now).map(run=>{const bar=run.first,end=run.last.closeTime+1;return `| ${chileDate(bar.time)} | ${chileTime(bar.time)} | ${utcLabel(bar.time)} | ${(bar.time-event.at)/1000} | ${bar.open} | ${bar.high} | ${bar.low} | ${bar.close} | ${run.volume} | ${run.quoteVolume} | ${local(end)} | ${utcLabel(end)} | ${run.rows} | ${flatRunState(run.rows)} |`;}));
    if(!selected.length)out.push('No hay datos de 1 segundo disponibles para esta ventana.');
  }
  const first=sorted[0].at,last=sorted.at(-1)!.at;
  return {name:`${symbol}_velas_grandes_${settings.timeframe}_${compactDate(chileDate(first))}_${chileTime(first).replaceAll(':','')}_${compactDate(chileDate(last))}_${chileTime(last).replaceAll(':','')}_${compactChileHour(now)}.md`,title:`${symbol} · ${sorted.length} eventos segundo a segundo`,start:chileDate(first),end:chileDate(last),content:out.join('\n'),generatedAt:now};
}
