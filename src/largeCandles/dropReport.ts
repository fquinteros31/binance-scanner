import { chileDate,chileTime,displayDate,compactDate } from '../historical/time';
import { MarkdownSizeWriter,historicalFileByteLimit,reportPartLabel } from '../historical/markdownSize';
import type { GeneratedHistoricalFile } from '../historical/types';
import { dropOutcomeLabels,type DropOutcome,type DropReading,type DropSummary } from './drops';
import type { DropQuery } from './dropService';
import { lowDistanceWindows,type CoinLowDistances } from './lowDistances';

export const dropLocal=(at:number)=>`${displayDate(chileDate(at))} ${chileTime(at)}`;
export const dropReportExplanation='Caída = apertura→mínimo de una vela cerrada, con volumen positivo. La recuperación se mide desde el mínimo de esa vela hasta el máximo observado al cierre de la caída y en las velas 1m posteriores. No se usa el HIGH de la vela de caída como rebote: pudo ocurrir antes del mínimo. Completa = volvió a tocar la apertura (100% de la caída recuperada), aunque después vuelva a bajar. Un mínimo posterior más bajo no cambia la referencia del evento y se muestra por separado. El seguimiento puede extenderse después del período elegido para buscar caídas. Sin ventana terminada y cobertura completa no se afirma que el rebote haya quedado incompleto. Los eventos consecutivos pueden pertenecer a la misma caída.';
export const dropEventHeaders=['Inicio caída Chile','Cierre vela Chile','Caída máxima %','Apertura / objetivo','Mínimo de la vela','Cierre de la vela','Máximo observado desde el cierre','Rebote desde mínimo de la vela %','Caída recuperada máxima %','Caída recuperada al último cierre %','Resultado','Primer retorno confirmado Chile','Fin observación Chile (exclusivo)','Cobertura posterior 1m','Último precio observado','Mínimo observado desde el cierre','Volumen USDT vela','Advertencia'];
export function dropEventCells(event:DropReading):string[]{
  return [dropLocal(event.at),dropLocal(event.closeAt),`-${event.dropPct.toFixed(3)}%`,String(event.open),String(event.low),String(event.close),String(event.maximumPrice),`${event.reboundPct.toFixed(3)}%`,`${event.recoveredPct.toFixed(3)}%`,`${event.latestRecoveredPct.toFixed(3)}%`,dropOutcomeLabels[event.outcome],event.recoveredAt===undefined?'—':`${dropLocal(event.recoveredAt)} (${event.recoveredAt===event.closeAt?'cierre de la vela':'precisión 1m'})`,dropLocal(event.observationEnd),`${event.observed}/${event.expected}`,String(event.latestPrice),String(event.subsequentLow),String(event.volumeUSDT),event.error??'—'];
}
const clean=(value:string)=>value.replace(/\|/g,'/').replace(/[\r\n]+/g,' ');
function observationOngoing(event:DropReading,now:number){return event.outcome==='watching'||event.observationEnd>now;}
export async function dropReportFiles(rows:DropSummary[],query:DropQuery,filter:'all'|DropOutcome,now=Date.now(),byteLimit=historicalFileByteLimit,lows?:ReadonlyMap<string,CoinLowDistances>):Promise<GeneratedHistoricalFile[]>{
  const files:GeneratedHistoricalFile[]=[];let content='',index=0;
  const writer=new MarkdownSizeWriter({open:async(number,header)=>{index=number;content=header;},write:async text=>{content+=text;},close:async()=>{files.push({name:`caidas_grandes_${query.timeframe}_${compactDate(chileDate(query.start))}_${compactDate(chileDate(query.end-1))}_parte_${reportPartLabel(index)}.md`,title:`Caídas grandes · Parte ${reportPartLabel(index)}`,start:chileDate(query.start),end:chileDate(query.end-1),generatedAt:now,content});}},byteLimit);
  const observing=rows.some(row=>row.events.some(event=>observationOngoing(event,now))||row.counts.watching>0);
  const partialRows=rows.filter(row=>row.missingCandles>0||!!row.error).length;
  await writer.start(`# Caídas grandes y recuperación - Parte 1 de 1\n\n- Generado: ${dropLocal(now)} (America/Santiago).\n- Caídas buscadas: ${dropLocal(query.start)} → ${dropLocal(query.end)} (fin exclusivo); ${query.timeframe}; caída estrictamente >${query.thresholdPct}%.\n- Observar el rebote durante ${query.reboundHours} horas desde el cierre de cada vela. Solo se usan minutos cerrados disponibles.\n- Filtro: ${filter==='all'?'Todos':dropOutcomeLabels[filter]}. Universo: criptomonedas Spot USDT; ${query.scope==='custom'?'símbolos manuales':`volumen actual mínimo ${query.minVolumeUSDT} USDT`}.\n- Observación: ${observing?'en curso (resultados parciales; el seguimiento puede completarse después)':'finalizada'}. Cobertura parcial: ${partialRows} de ${rows.length} filas.\n- Solo se exportan las filas y eventos visibles del filtro aplicado.\n- ${dropReportExplanation}\n`);
  for(const row of rows){
    const events=row.events.filter(event=>filter==='all'||event.outcome===filter);if(!events.length)continue;
    const coin=lows?.get(row.symbol),lowText=coin?` Distancia al mínimo desde precio ${coin.price} (velas diarias): ${lowDistanceWindows.map(({label})=>{const value=coin.windows[label];return `${label} ${value?`+${value.distance.toFixed(2)}% (mín ${value.low})`:'—'}`;}).join(' · ')}.`:'';
    const header=`\n## [${row.symbol}](https://www.binance.com/en/trade/${row.symbol.slice(0,-4)}_USDT?type=spot)\n- Eventos mostrados: ${events.length}/${row.events.length}. Caídas verificadas: ${row.observed}+${row.screened}/${row.expected} velas. ${clean(row.error??'')}${lowText}\n\n| ${dropEventHeaders.join(' | ')} |\n| ${dropEventHeaders.map(()=> '---').join('|')} |\n`;
    await writer.append(header);
    for(let i=0;i<events.length;i+=200)await writer.append(events.slice(i,i+200).map(event=>'| '+dropEventCells(event).map(clean).join(' | ')+' |').join('\n')+'\n');
  }
  await writer.finish();return files;
}
