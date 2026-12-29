import { useRef,useState,type ReactNode } from 'react';
import { downloadVisibleTable } from '../utils/tableMarkdown';
import { compareSortValues,type SortDirection,type SortValue } from './sessionMetrics';

export type MarketColumn<T>={key:string;label:string;accessibleLabel?:string;value:(row:T)=>SortValue;render:(row:T)=>ReactNode};
export function SortableMarketTable<T>({name,rows,columns,rowKey,defaultCompare,onRowClick,rowClassName,exportContext=[]}:{
  name:string;rows:T[];columns:MarketColumn<T>[];rowKey:(row:T)=>string;
  defaultCompare?:(a:T,b:T)=>number;onRowClick?:(row:T)=>void;rowClassName?:(row:T)=>string;exportContext?:string[];
}){
  const tableRef=useRef<HTMLTableElement>(null);
  const [sort,setSort]=useState<{key:string;direction:SortDirection}|null>(null);
  const column=sort&&columns.find(c=>c.key===sort.key);
  const ordered=[...rows].sort((a,b)=>{
    if(column){const result=compareSortValues(column.value(a),column.value(b),sort!.direction);if(result)return result;}
    return defaultCompare?.(a,b)??rowKey(a).localeCompare(rowKey(b));
  });
  return <div><div className="mb-2 flex justify-end"><button className="rounded-lg border border-cyan-700 px-3 py-1 text-xs text-cyan-200 hover:border-cyan-400" onClick={()=>downloadVisibleTable(tableRef.current,name,name.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g,'').replace(/[^a-z0-9]+/g,'_').replace(/^_|_$/g,''),exportContext)}>Descargar .md tabla</button></div><div className="overflow-x-auto"><table ref={tableRef} className="w-full text-left text-xs border-collapse" aria-label={name}><thead className="bg-slate-900 text-slate-300"><tr>{columns.map(c=><th key={c.key} className="p-2 whitespace-nowrap" aria-sort={sort?.key===c.key?sort.direction==='asc'?'ascending':'descending':'none'}><button aria-label={c.accessibleLabel} onClick={()=>setSort(previous=>previous?.key===c.key?previous.direction==='desc'?{key:c.key,direction:'asc'}:null:{key:c.key,direction:'desc'})} className="hover:text-amber-200">{c.label} {sort?.key===c.key?sort.direction==='asc'?'↑ ASC':'↓ DESC':''}</button></th>)}</tr></thead><tbody>{ordered.map(row=><tr key={rowKey(row)} onClick={()=>onRowClick?.(row)} className={`border-b border-slate-800 hover:bg-slate-800 ${onRowClick?'cursor-pointer':''} ${rowClassName?.(row)??''}`}>{columns.map(c=><td key={c.key} className="p-2 whitespace-nowrap">{c.render(row)}</td>)}</tr>)}</tbody></table>{!ordered.length&&<p className="p-4 text-sm text-slate-400">No hay activos que cumplan los filtros.</p>}</div></div>;
}
