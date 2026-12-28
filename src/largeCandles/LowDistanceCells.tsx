import { lowDistanceWindows,type CoinLowDistances } from './lowDistances';

export function LowDistanceCells({coin,format}:{coin?:CoinLowDistances;format:(at:number)=>string}){
  return <>{lowDistanceWindows.map(({label})=>{
    const value=coin?.windows[label];
    return <td key={label} className="p-3" title={value&&coin?`Precio ${coin.price} · mínimo ${value.low} · ${format(value.at)}`:'Sin cobertura diaria suficiente para esta ventana'}><span className="tabular-nums whitespace-nowrap text-sky-300">{value?`+${value.distance.toFixed(2)}%`:'—'}</span></td>;
  })}</>;
}
