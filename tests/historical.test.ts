import test, { beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { chileDate,chileOffset,chileTime,chileToUtc,compactChileHour,datesBetween,validChileLocal } from '../src/historical/time';
import { bstocksReportWindows,dailyReportWindow,generateHistoricalReports,reportParts,uncoveredRanges,uniqueExpectedRanges } from '../src/historical/reporter';
import { marketClient } from '../src/services/market';
import type { HistoricalConfig } from '../src/historical/types';
import { historicalZip } from '../src/historical/zip';
import { dailySummaryRows,openingDayWindow } from '../src/historical/dailySummary';
import { currentReportConfig,filteredRollingRanges,matchesReportDay } from '../src/historical/dayFilter';
import { persistentReportPlan,streamHistoricalJob } from '../src/historical/reporter';
import { compactSummaryRows,selectedSummaryHours,selectedSummaryBlockHours,summaryWindows } from '../src/historical/compactSummary';
import { cryptoProxyMetadata,cryptoProxySymbols } from '../src/historical/cryptoProxies';
import { aggregateReport } from '../src/historical/aggregate';
import type { Candle } from '../src/utils/analysis';

// Each mock represents an independent market dataset.
beforeEach(()=>marketClient.releaseHistoryData());

const config:HistoricalConfig={bstocksIntervalSeconds:60,types:['bstocks'],periodDays:15,start:'2026-09-01',end:'2026-09-15',weekends:1,openingEndTime:'10:35',allAssets:true,symbols:[],includeBTC:true,includeETH:true};

test('summary accepts exactly one integer duration from 1 to 24 and clips the last daily block',()=>{
  const now=chileToUtc('2026-10-20','12:00'),catalog={assets:[],fetchedAt:0,fallback:true};
  for(let hours=1;hours<=24;hours++){
    const [job]=persistentReportPlan({...config,types:['bstocks_summary'],periodDays:'custom',start:'2026-10-19',end:'2026-10-19',summaryBlockHours:hours,summaryHours:[4,8,12,24],allAssets:false,symbols:['COINBUSDT']},catalog,now);
    assert.deepEqual(job.part.summaryHours,[hours]);
    const windows=summaryWindows(job.part,now);
    assert.equal(windows.length,Math.ceil(24/hours));
    assert.equal(windows.at(-1)!.end,chileToUtc('2026-10-20','00:00'));
    assert.equal(windows.at(-1)!.partial,24%hours!==0);
    assert.ok(windows.every((window,i)=>i===0||window.start===windows[i-1].end));
  }
  for(const hours of [0,25,1.5,NaN])assert.throws(()=>selectedSummaryBlockHours({summaryBlockHours:hours}),/entre 1 y 24/);
  assert.equal(selectedSummaryBlockHours({summaryHours:[8,12]}),8);
});

test('compact summaries use closed minutes, honest coverage and missing-open handling',()=>{
  const now=chileToUtc('2026-10-20','12:00:40'),end=chileToUtc('2026-10-20','00:00');
  const bars:Candle[]=Array.from({length:1440},(_,i)=>({time:end-(1440-i)*60000,closeTime:end-(1439-i)*60000-1,open:100,close:101,high:102,low:99,volume:2,quoteVolume:200,buyQuoteVolume:100}));
  const selection={start:'2026-10-19',end:'2026-10-19',summaryHours:[4,8,12,24]};
  const rows=compactSummaryRows([...bars,bars[0],{...bars[0],time:end,closeTime:end+59999,high:999}],selection,now);
  assert.equal(rows.length,12);
  for(const [i,minutes] of [240,240,240,240,240,240,480,480,480,720,720,1440].entries()){
    assert.match(rows[i],new RegExp(`COMPLETO \\| ${minutes}/${minutes} \\| 100 \\| 102 \\| 99 \\| 101 \\| 1.00%`));
    assert.ok(rows[i].endsWith(`| ${minutes*200} | 1 |`));
  }
  const incomplete=compactSummaryRows(bars.slice(1),{...selection,summaryHours:[24]},now)[0];
  assert.match(incomplete,/INCOMPLETO \| 1439\/1440 \| - \| 102/);
  assert.match(compactSummaryRows([],{...selection,summaryHours:[4]},now)[0],/SIN_DATOS \| 0\/240/);
  assert.throws(()=>selectedSummaryHours([]),/ventanas/);
  assert.throws(()=>selectedSummaryHours([4,4]),/ventanas/);
});

test('compact historical blocks respect selected dates, DST and partial current blocks',()=>{
  const selection={start:'2026-09-06',end:'2026-09-06',summaryMode:'blocks' as const,summaryHours:[24] as const};
  const windows=summaryWindows({...selection,summaryHours:[...selection.summaryHours]},chileToUtc('2026-09-07','12:00'));
  assert.equal(windows.length,1);assert.equal(windows[0].end-windows[0].start,23*3600000);assert.equal(windows[0].partial,true);
  const filtered=summaryWindows({start:'2026-09-25',end:'2026-09-28',summaryMode:'blocks',summaryHours:[24],dayFilter:'weekends'},chileToUtc('2026-09-29','00:00'));
  assert.deepEqual(filtered.map(window=>chileDate(window.start)),['2026-09-26','2026-09-27']);
  const current=summaryWindows({start:'2026-10-20',end:'2026-10-20',summaryMode:'blocks',summaryHours:[4]},chileToUtc('2026-10-20','05:15:40'));
  assert.equal(current.length,2);assert.equal(current[1].end,chileToUtc('2026-10-20','05:15'));assert.equal(current[1].partial,true);
});

test('compact plans combine symbols and dates, deferring file cuts to the actual byte budget',()=>{
  const now=chileToUtc('2026-10-20','12:00'),catalog={assets:[],fetchedAt:0,fallback:true};
  const symbols=Array.from({length:100},(_,i)=>`STOCK${i}BUSDT`);
  const selection={...config,types:['bstocks_summary'] as HistoricalConfig['types'],allAssets:false,separateBySymbol:true,symbols,periodDays:'custom' as const,start:'2026-09-01',end:'2026-09-30',summaryMode:'blocks' as const};
  const small=persistentReportPlan(selection,catalog,now);
  assert.equal(small.length,1);assert.equal(small[0].assets.length,100);assert.equal(small[0].part.symbol,undefined);
  const large=persistentReportPlan({...selection,symbols:Array.from({length:1000},(_,i)=>`STOCK${i}BUSDT`)},catalog,now);
  assert.equal(large.length,1);
  assert.equal(large[0].assets.length,1000);
  assert.equal(new Set(large.map(job=>job.file.name)).size,large.length);
  const recent=persistentReportPlan({...selection,summaryMode:'recent'},catalog,now);
  assert.equal(recent.length,1);assert.equal(summaryWindows(recent[0].part,now).length,180);assert.equal(recent[0].part.summaryMode,'blocks');
  assert.throws(()=>persistentReportPlan({...selection,periodDays:'4h'},catalog,now),/cantidad de días/);
});

test('compact exports and background streaming share one minute history per symbol across all horizons',async()=>{
  const original=marketClient.cached,originalNow=Date.now,now=chileToUtc('2026-10-20','12:00:40');let requests=0;
  Date.now=()=>now;
  const catalog={assets:[],fetchedAt:0,fallback:true},selection:HistoricalConfig={...config,types:['bstocks_summary'],periodDays:'custom',start:'2026-10-18',end:'2026-10-19',allAssets:false,separateBySymbol:true,symbols:['COINBUSDT','MSTRBUSDT']};
  marketClient.cached=async path=>{
    if(path==='/exchangeInfo')return {symbols:selection.symbols.map(symbol=>({symbol,baseAsset:symbol.slice(0,-4),quoteAsset:'USDT',status:'TRADING',isSpotTradingAllowed:true}))};
    assert.ok(path.startsWith('/klines?'),'summary needs no ticker or auxiliary reference requests');
    const url=new URL(path,'https://example.test');assert.equal(url.searchParams.get('interval'),'1m');requests++;
    const start=Number(url.searchParams.get('startTime')),end=Number(url.searchParams.get('endTime'));
    assert.ok(end<Math.floor(now/60000)*60000);
    return Array.from({length:Math.min(1000,(end-start)/60000+1)},(_,i)=>{const at=start+i*60000;return [at,'100','102','99','101','2',at+59999,'200',1,'1','100','0'];});
  };
  try{
    const files=await generateHistoricalReports(selection,catalog,()=>{},new AbortController().signal);
    assert.equal(files.length,1);assert.equal(requests,6);
    assert.equal(files[0].content.match(/^\| 4h \|/gm)?.length,24);
    assert.doesNotMatch(files[0].content,/Datos minuto a minuto|Datos segundo a segundo|Precios de referencia/);
    assert.match(files[0].content,/COMPLETO \| 240\/240/);
    const [job]=persistentReportPlan(selection,catalog,now);let streamed='';requests=0;
    await streamHistoricalJob(job,catalog,now,new AbortController().signal,{write:async chunk=>{streamed+=chunk;},asset:async()=>{},progress:()=>{}});
    assert.equal(requests,0);assert.equal(streamed.match(/^\| 4h \|/gm)?.length,24);
  }finally{marketClient.cached=original;Date.now=originalNow;}
});

test('day filters use Chile calendar dates, including rolling windows across midnight',()=>{
  assert.ok(matchesReportDay('2026-09-26','weekends'));
  assert.ok(!matchesReportDay('2026-09-25','weekends'));
  assert.ok(matchesReportDay('2026-09-25','weekdays'));
  const start=chileToUtc('2026-09-25','22:00'),end=chileToUtc('2026-09-26','02:00')-1;
  assert.deepEqual(filteredRollingRanges(start,end,'weekdays'),[{start,end:chileToUtc('2026-09-26','00:00')-1}]);
  assert.deepEqual(filteredRollingRanges(start,end,'weekends'),[{start:chileToUtc('2026-09-26','00:00'),end}]);
  const dst=filteredRollingRanges(chileToUtc('2026-09-06','01:00'),chileToUtc('2026-09-07','00:00')-1,'weekends');
  assert.equal(dst[0].end-dst[0].start+1,23*3600000);
});

test('editable legacy selections migrate to the general report without changing stored configs',()=>{
  const old={...config,types:['bstocks_opening'] as const,openingStartTime:'09:30',openingEndTime:'09:31'};
  const migrated=currentReportConfig({...old,types:[...old.types]});
  assert.deepEqual(migrated.types,['bstocks']);
  assert.equal(migrated.bstocksIntervalSeconds,1);
  assert.deepEqual(migrated.bstocksTimeRanges,[{start:'09:30',end:'09:30'}]);
  assert.deepEqual(old.types,['bstocks_opening']);
  assert.equal(currentReportConfig({...config,types:['weekend']}).dayFilters?.bstocks,'weekends');
});

test('persistent report plans include selected weekends, skip excluded days and reject empty selections',()=>{
  const catalog={assets:[{symbol:'COINBUSDT',asset:'COINB',underlying:'Coinbase',conflict:false}],fetchedAt:0,fallback:true};
  const base={...config,periodDays:'custom' as const,start:'2026-09-25',end:'2026-09-28',allAssets:true,includeBTC:false,includeETH:false};
  const now=chileToUtc('2026-09-29','12:00');
  for(const [filter,dates] of [['all',['2026-09-25','2026-09-26','2026-09-27','2026-09-28']],['weekdays',['2026-09-25','2026-09-28']],['weekends',['2026-09-26','2026-09-27']]] as const){
    const plan=persistentReportPlan({...base,dayFilters:{bstocks:filter}},catalog,now);
    assert.equal(plan.length,1);
    assert.deepEqual(datesBetween(plan[0].part.start,plan[0].part.end).filter(date=>matchesReportDay(date,filter)),dates);
    assert.equal(plan[0].part.total,1);
  }
  assert.throws(()=>persistentReportPlan({...base,start:'2026-09-28',dayFilters:{bstocks:'weekends'}},catalog,now),/fechas/);
});

test('all report exports filter detail, references and summaries by each selected start date',async()=>{
  const original=marketClient.cached,originalNow=Date.now;
  Date.now=()=>chileToUtc('2026-09-29','12:00');
  const catalog={assets:[{symbol:'COINBUSDT',asset:'COINB',underlying:'Coinbase',conflict:false}],fetchedAt:0,fallback:true};
  const requestedDates=new Set<string>();
  marketClient.cached=async path=>{
    if(path==='/exchangeInfo')return {symbols:[{symbol:'COINBUSDT',baseAsset:'COIN',quoteAsset:'USDT',status:'TRADING',isSpotTradingAllowed:true}]};
    if(path==='/ticker/24hr')return [];
    const url=new URL(path,'https://example.test'),start=Number(url.searchParams.get('startTime')),end=Number(url.searchParams.get('endTime')),size=url.searchParams.get('interval')==='1s'?1000:60000;
    requestedDates.add(chileDate(start));
    return Array.from({length:Math.min(1000,Math.floor((end-start)/size)+1)},(_,i)=>{const at=start+i*size;return [at,'100','101','99','100','1',at+size-1,'100',1,'.5','50','0'];});
  };
  try{
    for(const filter of ['all','weekdays','weekends'] as const){
      const selected=['2026-09-25','2026-09-26','2026-09-27','2026-09-28'].filter(date=>matchesReportDay(date,filter));
      const files=await generateHistoricalReports({...config,types:['bstocks','crypto','bstocks_daily'],periodDays:'custom',start:'2026-09-25',end:'2026-09-28',dayFilters:{bstocks:filter,crypto:filter,bstocks_daily:filter},bstocksTimeRanges:[{start:'10:30',end:'10:30'}],allAssets:false,symbols:['COINBUSDT'],includeBTC:false,includeETH:false},catalog,()=>{},new AbortController().signal);
      assert.equal(files.length,3);
      for(const file of files){
        assert.doesNotMatch(file.content,/GAP_API|SIN_DATOS|SIMBOLO_NO_LISTADO_EN_ESE_PERIODO/);
        const rows=file.content.split('\n').filter(line=>/^\| 2026-/.test(line));
        assert.deepEqual([...new Set(rows.map(row=>row.split(' | ')[0].slice(2)))],selected);
        assert.match(file.content,/Días incluidos:/);
      }
      requestedDates.clear();
    }
    Date.now=()=>chileToUtc('2026-09-28','02:00:45');
    for(const filter of ['weekdays','weekends'] as const){
      requestedDates.clear();
      const files=await generateHistoricalReports({...config,types:['bstocks','crypto'],periodDays:'4h',dayFilters:{bstocks:filter,crypto:filter},allAssets:false,symbols:['COINBUSDT'],includeBTC:false,includeETH:false},catalog,()=>{},new AbortController().signal);
      const expectedDate=filter==='weekdays'?'2026-09-28':'2026-09-27';
      assert.deepEqual([...requestedDates],[expectedDate]);
      for(const file of files){
        assert.doesNotMatch(file.content,/GAP_API/);
        const rows=file.content.split('\n').filter(line=>/^\| 2026-/.test(line));
        assert.equal(rows.length,120);
        assert.ok(rows.every(row=>row.startsWith(`| ${expectedDate} |`)));
      }
    }
  }finally{marketClient.cached=original;Date.now=originalNow;}
});

test('OHLC aggregation uses every source second, sums volume and respects arbitrary intervals',()=>{
  const at=chileToUtc('2026-08-14','09:30');
  const bars:Candle[]=Array.from({length:60},(_,i)=>({time:at+i*1000,closeTime:at+i*1000+999,open:100+i,high:110+i,low:90+i,close:101+i,volume:2,quoteVolume:200,buyQuoteVolume:100}));
  bars[7]={...bars[7],high:200,low:50};
  const ranges=[{start:at,end:at+60000}];
  const buckets=aggregateReport(bars,ranges,15,1000,at+60000);
  assert.equal(buckets.length,4);
  assert.deepEqual([buckets[0].open,buckets[0].high,buckets[0].low,buckets[0].close,buckets[0].volume],[100,200,50,115,30]);
  assert.ok(buckets.every(b=>b.count===15&&b.expected===15&&b.status==='COMPLETO'));
  const odd=aggregateReport(bars,[...ranges,{start:at+20000,end:at+60000}],17,1000,at+60000);
  assert.deepEqual(odd.map(b=>b.count),[17,17,17,9]);assert.equal(odd.at(-1)!.status,'TRAMO_FINAL');
  const gap=aggregateReport(bars.slice(1),ranges,15,1000,at+60000)[0];
  assert.equal(gap.open,undefined);assert.equal(gap.status,'INCOMPLETO');assert.equal(gap.count,14);
  const live=aggregateReport(bars.slice(0,21),ranges,15,1000,at+20500);
  assert.equal(live.length,2);assert.equal(live[1].status,'EN_CURSO');assert.equal(live[1].expected,6);
  for(const seconds of [0,-1,1.5,NaN,86401])assert.throws(()=>aggregateReport(bars,ranges,seconds,1000,at+60000),/intervalo/);
});

test('general report defaults to 15s and exports aggregated OHLC from seconds with distinct filenames',async()=>{
  const original=marketClient.cached,at=chileToUtc('2026-08-14','09:30'),calls:string[]=[];
  marketClient.cached=async(path)=>{
    calls.push(path);
    if(path==='/exchangeInfo')return {symbols:[{symbol:'COINBUSDT',baseAsset:'COINB',quoteAsset:'USDT',status:'TRADING',isSpotTradingAllowed:true}]};
    if(path==='/ticker/24hr')return [];
    if(path.startsWith('/klines?')){
      const url=new URL(path,'https://example.test'),start=Number(url.searchParams.get('startTime')),end=Number(url.searchParams.get('endTime'));
      const size=url.searchParams.get('interval')==='1s'?1000:60000;
      return Array.from({length:Math.min(1000,(end-start)/size+1)},(_,i)=>[start+i*size,'100','103','99','102','2',start+(i+1)*size-1,'200',1,'1','100','0']);
    }
    throw new Error(path);
  };
  try{
    const selection={...config,bstocksIntervalSeconds:undefined,periodDays:'custom' as const,start:'2026-08-14',end:'2026-08-14',bstocksTimeRanges:[{start:'09:30',end:'09:30'}],allAssets:false,symbols:['COINBUSDT']};
    const [file]=await generateHistoricalReports(selection,{assets:[],fetchedAt:0,fallback:true},()=>{},new AbortController().signal);
    assert.match(file.name,/bstocks_15s/);assert.match(file.content,/### Datos OHLC cada 15 segundos/);
    const detail=file.content.split('### Datos OHLC')[1].split('### Precios de referencia')[0];
    assert.equal(detail.split('\n').filter(line=>line.startsWith('| 2026-')).length,4);
    assert.match(detail,/\| 100 \| 103 \| 99 \| 102 \| 30 \| 15\/15 \| COMPLETO/);
    assert.ok(calls.some(path=>path.includes(`interval=1s&startTime=${at}&endTime=${at+59000}`)));
    assert.doesNotMatch(file.content,/### Datos segundo a segundo/);
  }finally{marketClient.cached=original;}
});

test('extreme order compares first appearances and refuses same-second, missing or ongoing order',()=>{
  const at=chileToUtc('2026-08-14','09:30');
  const bars:Candle[]=Array.from({length:60},(_,i)=>({time:at+i*1000,closeTime:at+i*1000+999,open:100,high:101,low:99,close:100,volume:1,quoteVolume:100,buyQuoteVolume:50}));
  const ranges=[{start:at,end:at+60000}];
  const read=(sample:Candle[],now=at+60000)=>aggregateReport(sample,ranges,60,1000,now)[0];
  assert.equal(read(bars).extremeOrder,'NO_DETERMINABLE_EN_1S');
  bars[5]={...bars[5],high:110};bars[20]={...bars[20],low:90};
  const firstHigh=read(bars);
  assert.equal(firstHigh.extremeOrder,'MÁX→MÍN');assert.equal(firstHigh.highAt,at+5000);assert.equal(firstHigh.lowAt,at+20000);
  bars[2]={...bars[2],low:90};
  assert.equal(read(bars).extremeOrder,'MÍN→MÁX');
  assert.equal(read(bars.filter((_,i)=>i!==1)).extremeOrder,'NO_VERIFICABLE');
  assert.equal(read(bars.slice(0,31),at+30500).extremeOrder,'NO_VERIFICABLE');
  const flat=bars.map(bar=>({...bar,high:100,low:100}));
  assert.equal(read(flat).extremeOrder,'SIN_VARIACIÓN');
});

test('separate symbols each use single-asset partitions for every report type',()=>{
  const now=chileToUtc('2026-10-05','15:00');
  const selection={...config,types:['bstocks','bstocks_daily','bstocks_opening','crypto','weekend'] as HistoricalConfig['types'],periodDays:30 as const,weekends:5 as const,allAssets:false,separateBySymbol:true,symbols:['coinbusdt','MSTRBUSDT','COINBUSDT']};
  const parts=reportParts(selection,now);
  for(const type of selection.types){
    const symbols=type==='crypto'||type==='weekend'?['COINBUSDT','MSTRBUSDT','BTCUSDT','ETHUSDT']:['COINBUSDT','MSTRBUSDT'];
    assert.deepEqual([...new Set(parts.filter(p=>p.type===type).map(p=>p.symbol))],symbols);
    for(const symbol of symbols){
      const actual=parts.filter(p=>p.type===type&&p.symbol===symbol).map(({symbol,...part})=>part);
      assert.deepEqual(actual,reportParts({...selection,types:[type],symbols:[symbol],separateBySymbol:false,includeBTC:false,includeETH:false},now,10));
    }
  }
  const allAssets=reportParts({...selection,allAssets:true},now);
  assert.deepEqual(allAssets,reportParts({...selection,allAssets:true,separateBySymbol:false},now));
});

test('separate reports isolate content, prefix filenames and keep all files in the ZIP',async()=>{
  const original=marketClient.cached,progress:{done:number;total:number}[]=[],symbols=['COINBUSDT','MSTRBUSDT','BTCUSDT','ETHUSDT'];
  marketClient.cached=async(path)=>{
    if(path==='/exchangeInfo')return {symbols:symbols.map(symbol=>({symbol,baseAsset:symbol.slice(0,-4),quoteAsset:'USDT',status:'TRADING',isSpotTradingAllowed:true}))};
    if(path.startsWith('/klines?'))return [];
    if(path==='/ticker/24hr')return symbols.map(symbol=>({symbol,lastPrice:'100'}));
    throw new Error(`Unexpected request: ${path}`);
  };
  try{
    const catalog={assets:[],fetchedAt:0,fallback:true};
    const selection={...config,types:['bstocks','crypto','weekend'] as HistoricalConfig['types'],periodDays:'4h' as const,weekends:'4h' as const,allAssets:false,separateBySymbol:true,symbols:['coinbusdt','MSTRBUSDT','COINBUSDT','BTCUSDT']};
    const files=await generateHistoricalReports(selection,catalog,({done,total})=>progress.push({done,total}),new AbortController().signal);
    assert.equal(files.length,11);
    assert.equal(new Set(files.map(f=>f.name)).size,11);
    for(const file of files){
      const symbol=file.name.split('_')[0];
      assert.ok(symbols.includes(symbol));
      assert.ok(file.title.startsWith(symbol));
      assert.ok(file.content.includes(`- Activos: ${symbol}.`));
      assert.equal((file.content.match(/^## \[/gm)??[]).length,1);
      for(const other of symbols.filter(s=>s!==symbol))assert.ok(!file.content.includes(other));
    }
    assert.deepEqual(progress.at(-1),{done:11,total:11});
    const zip=new TextDecoder().decode(await historicalZip(files).arrayBuffer());
    for(const file of files)assert.ok(zip.includes(file.name));
    const combined=await generateHistoricalReports({...selection,separateBySymbol:false},catalog,()=>{},new AbortController().signal);
    assert.equal(combined.length,3);
    assert.ok(combined.every(file=>file.name.startsWith('reporte_')));
  }finally{marketClient.cached=original;}
});

test('crypto proxy preset is explicit and has the configured metadata',()=>{
  assert.deepEqual(cryptoProxySymbols,['AGPUBUSDT','BMNRBUSDT','BNCBUSDT','COINBUSDT','CRCLBUSDT','CYPHBUSDT','DJTBUSDT','HOODBUSDT','IRENBUSDT','MSTRBUSDT']);
  assert.equal(cryptoProxySymbols.includes('QNTBUSDT' as never),false);
  assert.deepEqual(cryptoProxyMetadata.get('BNCBUSDT'),{symbol:'BNCBUSDT',ticker:'BNC',name:'CEA Industries'});
  assert.deepEqual(cryptoProxyMetadata.get('MSTRBUSDT'),{symbol:'MSTRBUSDT',ticker:'MSTR',name:'Strategy'});
});

test('Chile conversion follows historical DST instead of assuming UTC-3',()=>{
  const summer=chileToUtc('2026-01-15','10:30:00'),winter=chileToUtc('2026-07-15','10:30:00');
  assert.equal(new Date(summer).toISOString(),'2026-01-15T13:30:00.000Z');
  assert.equal(new Date(winter).toISOString(),'2026-07-15T14:30:00.000Z');
  assert.equal(chileTime(summer),'10:30:00');assert.equal(chileOffset(summer),'UTC−03:00');
  assert.equal(chileTime(winter),'10:30:00');assert.equal(chileOffset(winter),'UTC−04:00');
  assert.equal(compactChileHour(summer),'h1030');assert.equal(compactChileHour(winter),'h1030');
  assert.equal(validChileLocal('2026-09-06','00:00'),false);
});

test('overlapping crypto windows count expected minute timestamps once',()=>{
  const minute=60_000;
  assert.equal(uniqueExpectedRanges('1m',[{start:-210*minute,end:30*minute},{start:0,end:1020*minute}]),1231);
});

test('ordinary reports plan the whole period before content size is known',()=>{
  const parts=reportParts(config,Date.parse('2026-09-15T18:00:00Z'));
  assert.equal(parts.length,1);assert.deepEqual(parts.map(p=>[p.start,p.end,p.number,p.total]),[
    ['2026-09-01','2026-09-15',1,1],
  ]);
});

test('one manually selected symbol retains all dates regardless of report type',()=>{
  const now=Date.parse('2026-10-05T18:00:00Z');
  for(const type of ['bstocks','bstocks_opening','bstocks_daily','crypto'] as const){
    const parts=reportParts({...config,types:[type],periodDays:'custom',start:'2026-09-01',end:'2026-10-05',allAssets:false,symbols:['COINBUSDT'],includeBTC:false,includeETH:false},now);
    assert.deepEqual(parts.map(p=>[p.start,p.end,p.number,p.total]),[
      ['2026-09-01','2026-10-05',1,1],
    ]);
  }
  const parts=reportParts({...config,periodDays:30,allAssets:false,symbols:['coinbusdt','COINBUSDT']},now);
  assert.deepEqual(parts.map(p=>[p.start,p.end]),[['2026-09-06','2026-10-05']]);
  const short=reportParts({...config,periodDays:10,allAssets:false,symbols:['COINBUSDT']},now);
  assert.equal(short.length,1);
});

test('multiple symbols and BTC or ETH do not trigger calendar cuts',()=>{
  const now=Date.parse('2026-09-15T18:00:00Z');
  assert.equal(reportParts({...config,allAssets:false,symbols:['COINBUSDT','MSTRBUSDT']},now).length,1);
  assert.equal(reportParts({...config,types:['crypto'],allAssets:false,symbols:['COINBUSDT'],includeBTC:true,includeETH:false},now).length,1);
  assert.equal(reportParts({...config,types:['crypto'],allAssets:false,symbols:['BTCUSDT'],includeBTC:true,includeETH:false},now).length,1);
  assert.equal(reportParts({...config,types:['bstocks_daily'],allAssets:false,symbols:['COINBUSDT','MSTRBUSDT'],periodDays:30},now).length,1);
});

test('weekend plans retain the selected weekends without calendar cuts',()=>{
  const parts=reportParts({...config,types:['weekend'],weekends:5,allAssets:false,symbols:['COINBUSDT'],includeBTC:false,includeETH:false},Date.parse('2026-09-27T18:00:00Z'));
  assert.deepEqual(parts.map(p=>p.weekends?.length),[5]);
  const rolling=reportParts({...config,periodDays:'4h',allAssets:false,symbols:['COINBUSDT']},Date.parse('2026-09-27T18:00:00Z'));
  assert.equal(rolling.length,1);
  assert.equal((rolling[0].rollingEnd!-rolling[0].rollingStart!)/60000+1,240);
});

test('daily report windows use Chile local time and only opening uses seconds',()=>{
  for(const date of ['2026-01-15','2026-07-15']){
    const stocks=dailyReportWindow('bstocks',date),crypto=dailyReportWindow('crypto',date),opening=dailyReportWindow('bstocks_opening',date);
    assert.deepEqual([chileTime(stocks.start),chileTime(stocks.end),stocks.resolution],['04:30:00','18:00:00','1m']);
    assert.deepEqual([chileTime(crypto.start),chileTime(crypto.end),crypto.resolution],['04:30:00','10:29:00','1m']);
    assert.deepEqual([chileTime(opening.start),chileTime(opening.end),opening.resolution],['10:30:00','10:34:59','1s']);
    assert.equal((stocks.end-stocks.start)/60000+1,811);
    assert.equal((crypto.end-crypto.start)/60000+1,360);
    assert.equal((opening.end-opening.start)/1000+1,300);
  }
});

test('opening report accepts freely entered end hours and keeps the final limit exclusive',()=>{
  for(const minute of [31,32,33,34,35] as const){
    const window=dailyReportWindow('bstocks_opening','2026-09-29',`10:${minute}`);
    assert.equal(chileTime(window.start),'10:30:00');
    assert.equal(chileTime(window.end),`10:${String(minute-1).padStart(2,'0')}:59`);
    assert.equal((window.end-window.start)/1000+1,(minute-30)*60);
  }
  for(const [time,seconds,end] of [['11:00',1800,'10:59:59'],['12:30',7200,'12:29:59'],['23:59',48540,'23:58:59'],['01:00',52200,'00:59:59']] as const){
    const window=dailyReportWindow('bstocks_opening','2026-09-29',time);
    assert.equal((window.end-window.start)/1000+1,seconds);
    assert.equal(chileTime(window.end),end);
    if(time==='01:00')assert.equal(new Date(window.end).toISOString().slice(0,10),'2026-09-30');
  }
  for(const time of ['','24:00','12:99','no hora','10:30'])assert.throws(()=>dailyReportWindow('bstocks_opening','2026-09-29',time),/hora final/);
  assert.throws(()=>reportParts({...config,types:['bstocks_opening'],openingEndTime:''},Date.now()),/hora final/);
});

test('one and two day shortcuts use Chile calendar days ending today',()=>{
  const now=Date.parse('2026-09-28T15:30:00Z');
  assert.deepEqual(reportParts({...config,periodDays:1},now).map(p=>[p.start,p.end]),[['2026-09-28','2026-09-28']]);
  assert.deepEqual(reportParts({...config,periodDays:2},now).map(p=>[p.start,p.end]),[['2026-09-27','2026-09-28']]);
});

test('opening start is configurable, validates local times and drives overnight boundaries',()=>{
  const sameDay=dailyReportWindow('bstocks_opening','2026-08-14','09:35','09:30');
  assert.equal(sameDay.start,chileToUtc('2026-08-14','09:30'));
  assert.equal((sameDay.end-sameDay.start)/1000+1,300);
  const overnight=dailyReportWindow('bstocks_opening','2026-08-14','10:30','11:30');
  assert.equal(overnight.end,chileToUtc('2026-08-15','10:30')-1000);
  for(const initial of ['','24:00','09:99'])assert.throws(()=>dailyReportWindow('bstocks_opening','2026-08-14','09:35',initial),/hora inicial/);
  assert.throws(()=>dailyReportWindow('bstocks_opening','2026-08-14','09:30','09:30'),/hora final/);
  assert.throws(()=>dailyReportWindow('bstocks_opening','2026-09-06','02:00','00:30'),/hora inicial no existe/);
  assert.throws(()=>reportParts({...config,types:['bstocks_opening'],openingStartTime:'',openingEndTime:'09:35'},Date.now()),/hora inicial/);
  const parts=reportParts({...config,types:['bstocks_opening'],openingStartTime:'09:30',openingEndTime:'09:35',allAssets:false,separateBySymbol:true,symbols:['COINBUSDT','MSTRBUSDT']},Date.now());
  assert.ok(parts.every(part=>part.openingStartTime==='09:30'&&part.openingEndTime==='09:35'));
});

test('daily bStocks report uses the latest Chile opening date and keeps all dates in one file',()=>{
  const now=Date.parse('2026-10-02T01:00:00Z');
  const parts=reportParts({...config,types:['bstocks_daily'],periodDays:30},now);
  assert.deepEqual(parts.map(p=>[p.start,p.end,p.number,p.total]),[['2026-09-02','2026-10-01',1,1]]);
  const before=reportParts({...config,types:['bstocks_daily'],periodDays:1},chileToUtc('2026-10-02','09:00'));
  assert.equal(before[0].start,'2026-10-01');
  const atOpening=reportParts({...config,types:['bstocks_daily'],periodDays:1},chileToUtc('2026-10-02','10:30'));
  assert.equal(atOpening[0].start,'2026-10-02');
  assert.throws(()=>reportParts({...config,types:['bstocks_daily'],periodDays:'4h'},now),/requiere un per\u00edodo expresado en d\u00edas/);
});

const summaryMinutes=(date:string):Candle[]=>{
  const {start,end}=openingDayWindow(date);
  return Array.from({length:(end-start)/60000+1},(_,i)=>({time:start+i*60000,closeTime:start+(i+1)*60000-1,open:100,high:i===420?110:105,low:i===120?90:95,close:105,volume:10,quoteVolume:1000,buyQuoteVolume:500}));
};

test('daily opening windows stop before the next opening and follow Chile DST',()=>{
  for(const [date,count] of [['2026-09-29',1440],['2026-09-05',1380],['2026-04-04',1500]] as const){
    const window=openingDayWindow(date);
    assert.equal(chileTime(window.start),'10:30:00');
    assert.equal(chileTime(window.end),'10:29:00');
    assert.equal((window.end-window.start)/60000+1,count);
  }
});

test('daily bStocks summary aggregates only the opening window and flags missing minutes',()=>{
  const window=openingDayWindow('2026-09-30'),bars=summaryMinutes('2026-09-30');
  const outside={...bars[0],time:window.start-60000,high:999,low:1};
  const nextOpening={...outside,time:window.end+60000};
  const rows=dailySummaryRows('2026-09-30','2026-10-01',[outside,...bars,nextOpening],window.end+2*60000);
  assert.match(rows[0],/\| 2026-09-30 \| COMPLETO \| 100 \| 110 \| 90 \| 105 \| 5\.00% \| 10\.00% \| -10\.00% \| 16\.67% \| -4\.55% \| 22\.22% \|/);
  assert.match(rows[0],/M\u00cdN\u2192M\u00c1X/);
  assert.match(rows[0],/1440000 \| 1 \|$/);
  assert.match(rows[0],/2026-09-30 12:30/);
  const missing=dailySummaryRows('2026-09-30','2026-09-30',bars.slice(1),window.end+60000)[0];
  assert.match(missing,/INCOMPLETO \| -/);
  assert.match(missing,/NO_VERIFICABLE/);
  const ongoing=dailySummaryRows('2026-09-30','2026-09-30',bars,window.start+9037_000)[0];
  assert.match(ongoing,/EN_CURSO/);
  const future=dailySummaryRows('2026-09-30','2026-09-30',bars,window.start-1)[0];
  assert.match(future,/NO_INICIADO/);
  for(const date of ['2026-09-05','2026-04-04']){
    const row=dailySummaryRows(date,date,summaryMinutes(date),openingDayWindow(date).end+60000)[0];
    assert.match(row,/COMPLETO/);
  }
});

test('four-hour shortcut creates 240 closed one-minute timestamps for all report types',()=>{
  const now=Date.parse('2026-09-28T15:30:45Z'),parts=reportParts({...config,types:['bstocks','crypto','weekend'],periodDays:'4h',weekends:'4h'},now);
  assert.equal(parts.length,3);for(const part of parts){assert.equal(part.rollingEnd,Date.parse('2026-09-28T15:29:00Z'));assert.equal((part.rollingEnd!-part.rollingStart!)/60_000+1,240);}
});

test('sixteen-hour shortcut creates 960 closed one-minute timestamps for all report types',()=>{
  const now=Date.parse('2026-09-28T15:30:45Z'),parts=reportParts({...config,types:['bstocks','crypto','weekend'],periodDays:'16h',weekends:'16h'},now);
  assert.equal(parts.length,3);for(const part of parts){assert.equal(part.rollingEnd,Date.parse('2026-09-28T15:29:00Z'));assert.equal((part.rollingEnd!-part.rollingStart!)/60_000+1,960);}
});

test('historical report uses the chosen start hour and records the Spot quote after loading',async()=>{
  const original=marketClient.cached,at=chileToUtc('2026-08-14','09:30');
  let quoteRequests=0;
  marketClient.cached=async(path)=>{
    if(path==='/exchangeInfo')return {symbols:[{symbol:'COINBUSDT',baseAsset:'COIN',quoteAsset:'USDT',status:'TRADING',isSpotTradingAllowed:true}]};
    if(path.startsWith('/klines?')){
      const url=new URL(path,'https://example.test'),start=Number(url.searchParams.get('startTime')),end=Number(url.searchParams.get('endTime'));
      assert.equal(url.searchParams.get('interval'),'1s');
      assert.ok(end<=at+7200000-1000);assert.ok(end>=start);
      return Array.from({length:Math.min(1000,(end-start)/1000+1)},(_,i)=>{const time=start+i*1000;return [time,'100','101','99','100.5','1',time+999,'100',1,'.5','50','0'];});
    }
    if(path==='/ticker/24hr'){quoteRequests++;return [{symbol:'COINBUSDT',lastPrice:'105.25'}];}
    throw new Error(`Unexpected request: ${path}`);
  };
  try{
    const files=await generateHistoricalReports({...config,types:['bstocks_opening'],periodDays:'custom',start:'2026-08-14',end:'2026-08-14',openingStartTime:'09:30',openingEndTime:'11:30',allAssets:false,symbols:['COINBUSDT'],includeBTC:false,includeETH:false},{assets:[{symbol:'COINBUSDT',asset:'COINB',underlying:'Coinbase Global',conflict:false}],fetchedAt:0,fallback:true},()=>{},new AbortController().signal);
    assert.equal(files.length,1);
    assert.match(files[0].content,/Último precio Spot informado al cargar: 105\.25 USDT\. Consultado:/);
    assert.match(files[0].content,/Ventana diaria: 09:30:00–11:29:59/);
    assert.match(files[0].name,/bstocks_0930_1130_1s/);
    assert.match(files[0].title,/09:30–11:30/);
    assert.match(files[0].content,/\| COINBUSDT \| 1s \| 7200 \| 7200 \|/);
    assert.equal(quoteRequests,1);
  }finally{marketClient.cached=original;}
});

test('daily bStocks report downloads minute candles across midnight and writes a compact summary',async()=>{
  const original=marketClient.cached,calls:string[]=[];
  const bars=summaryMinutes('2026-09-29');
  marketClient.cached=async(path)=>{
    calls.push(path);
    if(path==='/exchangeInfo')return {symbols:[{symbol:'COINBUSDT',baseAsset:'COIN',quoteAsset:'USDT',status:'TRADING',isSpotTradingAllowed:true}]};
    if(path.startsWith('/klines?')){
      const url=new URL(path,'https://example.test'),start=Number(url.searchParams.get('startTime')),end=Number(url.searchParams.get('endTime'));
      return bars.filter(bar=>bar.time>=start&&bar.time<=end).slice(0,1000).map(bar=>[bar.time,bar.open,bar.high,bar.low,bar.close,bar.volume,bar.closeTime,bar.quoteVolume,1,5,500,0]);
    }
    if(path==='/ticker/24hr')return [{symbol:'COINBUSDT',lastPrice:'106'}];
    throw new Error(`Unexpected request: ${path}`);
  };
  try{
    const files=await generateHistoricalReports({...config,types:['bstocks_daily'],periodDays:'custom',start:'2026-09-29',end:'2026-09-29',allAssets:false,symbols:['COINBUSDT'],includeBTC:false,includeETH:false},{assets:[{symbol:'COINBUSDT',asset:'COINB',underlying:'Coinbase Global',conflict:false}],fetchedAt:0,fallback:true},()=>{},new AbortController().signal);
    assert.equal(files.length,1);
    assert.match(files[0].name,/bstocks_resumen_diario_1030_1029/);
    assert.match(files[0].content,/### Resumen diario/);
    assert.match(files[0].content,/\| 2026-09-29 \| COMPLETO \| 100 \| 110 \| 90 \| 105 \| 5\.00%/);
    assert.match(files[0].content,/10:29:59 del d\u00eda siguiente/);
    assert.doesNotMatch(files[0].content,/### Datos minuto a minuto/);
    const requests=calls.filter(path=>path.startsWith('/klines?')).map(path=>new URL(path,'https://example.test'));
    assert.ok(requests.length>=2);
    assert.ok(requests.every(url=>url.searchParams.get('interval')==='1m'));
    assert.equal(Number(requests[0].searchParams.get('startTime')),openingDayWindow('2026-09-29').start);
    assert.equal(Number(requests.at(-1)!.searchParams.get('endTime')),openingDayWindow('2026-09-29').end);
  }finally{marketClient.cached=original;}
});

test('second-by-second bStocks report retains the full selected range',()=>{
  const now=Date.parse('2026-09-28T15:30:45Z'),parts=reportParts({...config,types:['bstocks_opening'],periodDays:10},now);
  assert.deepEqual(parts.map(p=>[p.type,p.start,p.end,p.number,p.total]),[
    ['bstocks_opening','2026-09-19','2026-09-28',1,1],
  ]);
  assert.throws(()=>reportParts({...config,types:['bstocks_opening'],periodDays:'4h'},now),/requiere un período expresado en días/);
  assert.throws(()=>reportParts({...config,types:['bstocks_opening'],periodDays:'16h'},now),/requiere un período expresado en días/);
});

test('weekend reports defer all file cuts to the actual content size',()=>{
  const parts=reportParts({...config,types:['weekend'],weekends:3},Date.parse('2026-09-27T18:00:00Z'));
  assert.equal(parts.length,1);
  assert.deepEqual(parts.map(p=>[p.start,p.end,p.number,p.total]),[['2026-09-11','2026-09-27',1,1]]);
  const fifteen=reportParts({...config,types:['weekend'],weekends:15},Date.parse('2026-09-27T18:00:00Z'));
  assert.equal(fifteen.length,1);assert.equal(fifteen[0].weekends?.length,15);
});

test('shared history only requests gaps not covered by another report',()=>{
  assert.deepEqual(uncoveredRanges(0,9,1,[{start:2,end:4},{start:7,end:8}]),[
    {start:0,end:1},{start:5,end:6},{start:9,end:9},
  ]);
  assert.deepEqual(uncoveredRanges(2,8,1,[{start:0,end:9}]),[]);
});

test('download all builds one ZIP containing every markdown file',async()=>{
  const blob=historicalZip([
    {name:'parte_1.md',title:'Parte 1',start:'2026-09-01',end:'2026-09-05',content:'# uno'},
    {name:'parte_2.md',title:'Parte 2',start:'2026-09-06',end:'2026-09-10',content:'# dos'},
  ]),bytes=new Uint8Array(await blob.arrayBuffer()),view=new DataView(bytes.buffer);
  assert.equal(blob.type,'application/zip');assert.equal(view.getUint32(0,true),0x04034b50);assert.equal(view.getUint32(bytes.length-22,true),0x06054b50);
  const raw=new TextDecoder().decode(bytes);assert.match(raw,/parte_1\.md/);assert.match(raw,/parte_2\.md/);assert.match(raw,/# uno/);assert.match(raw,/# dos/);
});


test('bStocks custom windows include endpoints and cross midnight in Chile local time',()=>{
  const ranges=[{start:'10:30',end:'12:00'},{start:'10:30',end:'10:29'}];
  for(const date of ['2026-01-15','2026-07-15']){
    const [sameDay,overnight]=bstocksReportWindows(date,ranges);
    assert.equal((sameDay.end-sameDay.start)/60000+1,91);
    assert.equal((overnight.end-overnight.start)/60000+1,1440);
    assert.equal(chileTime(overnight.end),'10:29:00');
    assert.equal(new Date(overnight.end).getUTCDate(),16);
  }
  const sameMinute=bstocksReportWindows('2026-09-29',[{start:'10:30',end:'10:30'}])[0];
  assert.equal(sameMinute.start,sameMinute.end);
  assert.throws(()=>bstocksReportWindows('2026-09-29',[]),/al menos un horario/);
  assert.throws(()=>bstocksReportWindows('2026-09-29',[{start:'',end:'12:00'}]),/HH:mm/);
  assert.throws(()=>bstocksReportWindows('2026-09-29',[{start:'24:00',end:'12:00'}]),/HH:mm/);
  assert.throws(()=>bstocksReportWindows('2026-09-06',[{start:'00:30',end:'12:00'}]),/cambio de hora/);
});

test('bStocks ranges apply only to day-based general reports and validate before loading',()=>{
  const now=chileToUtc('2026-09-29','11:15'),ranges=[{start:'10:30',end:'10:29'}];
  const parts=reportParts({...config,types:['bstocks','crypto'],periodDays:1,bstocksTimeRanges:ranges},now);
  assert.deepEqual(parts[0].bstocksTimeRanges,ranges);
  assert.equal(parts[1].bstocksTimeRanges,undefined);
  const rolling=reportParts({...config,periodDays:'4h',bstocksTimeRanges:ranges},now)[0];
  assert.equal(rolling.bstocksTimeRanges,undefined);
  assert.throws(()=>reportParts({...config,periodDays:1,bstocksTimeRanges:[{start:'10:30',end:''}]},now),/HH:mm/);
});

test('general bStocks generation merges overlaps and clips overnight windows to available minutes',async()=>{
  const original=marketClient.cached,originalNow=Date.now;
  const catalog={assets:[{symbol:'COINBUSDT',asset:'COINB',underlying:'Coinbase Global',conflict:false}],fetchedAt:0,fallback:true};
  let now=chileToUtc('2026-09-30','15:00');
  Date.now=()=>now;
  marketClient.cached=async(path)=>{
    if(path==='/exchangeInfo')return {symbols:[{symbol:'COINBUSDT',baseAsset:'COIN',quoteAsset:'USDT',status:'TRADING',isSpotTradingAllowed:true}]};
    if(path==='/ticker/24hr')return [{symbol:'COINBUSDT',lastPrice:'105'}];
    if(path.startsWith('/klines?')){
      const url=new URL(path,'https://example.test'),start=Number(url.searchParams.get('startTime')),end=Number(url.searchParams.get('endTime'));
      assert.ok(end<=now,'no request includes future minutes');
      const size=url.searchParams.get('interval')==='1s'?1000:60000;
      return Array.from({length:Math.min(1000,Math.floor((end-start)/size)+1)},(_,i)=>{
        const at=start+i*size;return [at,'100','101','99','100.5','1',at+size-1,'100',1,'.5','50','0'];
      });
    }
    throw new Error(`Unexpected request: ${path}`);
  };
  const generate=async(ranges:NonNullable<HistoricalConfig['bstocksTimeRanges']>)=>{
    const [file]=await generateHistoricalReports({...config,periodDays:'custom',start:'2026-09-29',end:'2026-09-29',bstocksTimeRanges:ranges,allAssets:false,symbols:['COINBUSDT']},catalog,()=>{},new AbortController().signal);
    const detail=file.content.split('### Datos OHLC cada 60 segundos')[1].split('### Precios de referencia')[0];
    const rows=detail.split('\n').filter(line=>line.startsWith('| 2026-'));
    assert.equal(rows.length,new Set(rows).size);
    return {file,rows};
  };
  try{
    const overlap=await generate([{start:'10:30',end:'12:00'},{start:'11:30',end:'12:30'}]);
    assert.equal(overlap.rows.length,121);
    assert.match(overlap.rows[0],/10:30:00/);assert.match(overlap.rows.at(-1)!,/12:30:00/);
    assert.match(overlap.file.content,/10:30–12:00; 11:30–12:30/);
    const overnight=await generate([{start:'10:30',end:'10:29'}]);
    assert.equal(overnight.rows.length,1440);
    assert.match(overnight.rows.at(-1)!,/2026-09-30 \| 10:29:00/);
    assert.match(overnight.file.content,/10:30–10:29 del día siguiente/);
    now=chileToUtc('2026-09-29','11:15:37');
    const ongoing=await generate([{start:'10:30',end:'10:29'}]);
    assert.equal(ongoing.rows.length,46);
    assert.match(ongoing.rows.at(-1)!,/2026-09-29 \| 11:15:00/);
    assert.match(ongoing.file.content,/PERIODO_EN_CURSO/);
    now=chileToUtc('2026-09-29','10:00');
    const beforeStart=await generate([{start:'10:30',end:'10:29'}]);
    assert.equal(beforeStart.rows.length,0);
    assert.match(beforeStart.file.content,/No hay velas disponibles/);
  }finally{marketClient.cached=original;Date.now=originalNow;}
});


test('Markdown size cuts count UTF-8 bytes, retain table context and preserve every ordered row',async()=>{
  const {MarkdownSizeWriter,markdownBytes}=await import('../src/historical/markdownSize');
  const files:string[]=[];let current='';
  const writer=new MarkdownSizeWriter({open:async(_,header)=>{current=header;},write:async text=>{current+=text;},close:async()=>{files.push(current);}},512);
  const rows=Array.from({length:120},(_,i)=>`| fila-${String(i).padStart(3,'0')} | áéíóúñ 🚀 |\n`);
  await writer.start('# Prueba — Parte 1 de 1\n- Zona: Chile.\n');
  await writer.append('\n## [COINBUSDT](https://example.test)\n### Datos\n| Fila | Valor |\n|---|---|\n'+rows.slice(0,60).join(''));
  await writer.append(rows.slice(60).join(''));
  await writer.finish();
  assert.ok(files.length>1);
  for(const [index,file] of files.entries()){
    assert.ok(markdownBytes(file)<=512);assert.equal(markdownBytes(file),Buffer.byteLength(file,'utf8'));
    assert.match(file,new RegExp('Parte '+String(index+1).padStart(6,'0')));
    assert.ok(file.includes('## [COINBUSDT]'));assert.ok(file.includes('| Fila | Valor |\n|---|---|\n'));
  }
  assert.deepEqual(files.flatMap(file=>file.match(/^\| fila-.*\n/gm)??[]),rows);
});

test('Markdown writer retains small reports and rejects an indivisible oversized row',async()=>{
  const {MarkdownSizeWriter}=await import('../src/historical/markdownSize');
  let opens=0,output='';const writer=new MarkdownSizeWriter({open:async(_,header)=>{opens++;output=header;},write:async text=>{output+=text;},close:async()=>{}},256);
  await writer.start('# Breve — Parte 1 de 1\n');await writer.append('Días: 30.\n');await writer.finish();
  assert.equal(opens,1);assert.match(output,/Días: 30/);
  const tooLarge=new MarkdownSizeWriter({open:async()=>{},write:async()=>{},close:async()=>{}},100);
  await tooLarge.start('# Breve — Parte 1 de 1\n');
  await assert.rejects(tooLarge.append('ñ'.repeat(100)+'\n'),/fila supera/);
});


const flatCandle=(time:number,step=1000,value=100):Candle=>({time,closeTime:time+step-1,open:value,high:value,low:value,close:value,volume:1,quoteVolume:10,buyQuoteVolume:5});

test('flat seconds and minutes compact only contiguous exact prices, retaining round trips and volume',async()=>{
  const {compactCandleRuns,compactCandleRows}=await import('../src/historical/flatRuns');
  const bars=[0,1,2,3,4,6,7,8,9].map(second=>({...flatCandle(second*1000,1000,second>=8?101:100),volume:second+1}));
  bars[2]={...bars[2],high:105,low:95};
  const runs=compactCandleRuns(bars,1000,11000);
  assert.deepEqual(runs.map(run=>run.rows),[2,1,2,2,2]);
  assert.equal(runs[0].volume,3);assert.equal(runs[0].quoteVolume,20);
  assert.equal(runs[1].first.close,100);assert.equal(runs[1].first.high,105);assert.equal(runs[1].first.low,95);
  const rows=compactCandleRows(bars,1000,11000);
  assert.match(rows[0],/SIN_MOVIMIENTO × 2/);assert.match(rows[1],/100 \| 105 \| 95 \| 100/);
  assert.equal(runs.reduce((sum,run)=>sum+run.rows,0),bars.length);
  assert.equal(runs.reduce((sum,run)=>sum+run.volume!,0),bars.reduce((sum,bar)=>sum+bar.volume,0));
  const almostSame=[flatCandle(0),flatCandle(1000,1000,100+1e-12)];
  assert.equal(compactCandleRuns(almostSame,1000,3000).length,2);
  assert.deepEqual(compactCandleRuns([0,60000,120000].map(at=>flatCandle(at,60000)),60000,150000).map(run=>run.rows),[2,1]);
});

test('OHLC compression preserves source coverage and price excursions inside larger intervals',async()=>{
  const {compactReportBuckets}=await import('../src/historical/aggregate');
  const bars=Array.from({length:75},(_,i)=>flatCandle(i*1000));bars[30]={...bars[30],high:105,low:95};
  const buckets=aggregateReport(bars,[{start:0,end:75000}],15,1000,75000);
  const compact=compactReportBuckets(buckets);
  assert.deepEqual(compact.map(bucket=>bucket.groupedRows),[2,1,2]);
  assert.equal(compact[0].end,30000);assert.equal(compact[0].count,30);assert.equal(compact[0].expected,30);assert.equal(compact[0].volume,30);
  assert.equal(compact[1].open,compact[1].close);assert.equal(compact[1].high,105);assert.equal(compact[1].low,95);
  assert.equal(compact.reduce((sum,b)=>sum+b.count,0),75);
  const incomplete=[{...buckets[0],status:'INCOMPLETO',count:14},buckets[1]];
  assert.equal(compactReportBuckets(incomplete).length,2);
});

test('block summaries compact quiet full blocks but retain a returning movement and missing coverage',()=>{
  const date='2026-10-19',start=chileToUtc(date,'00:00'),now=chileToUtc('2026-10-20','00:00');
  const minutes=Array.from({length:1440},(_,i)=>flatCandle(start+i*60000,60000));
  const selection={start:date,end:date,summaryHours:[4]};
  const quiet=compactSummaryRows(minutes,selection,now);
  assert.equal(quiet.length,1);assert.match(quiet[0],/4h × 6/);assert.match(quiet[0],/1440\/1440/);assert.match(quiet[0],/14400 \| 6 \|$/);
  minutes[500]={...minutes[500],high:105,low:95};
  const changed=compactSummaryRows(minutes,selection,now);
  assert.equal(changed.length,3);assert.match(changed[1],/100 \| 105 \| 95 \| 100/);
  const missing=compactSummaryRows(minutes.filter((_,i)=>i!==10),selection,now);
  assert.match(missing[0],/INCOMPLETO/);assert.doesNotMatch(missing[0],/SIN_MOVIMIENTO/);
});

test('daily summaries compact quiet days and extreme timestamp runs without hiding returning moves',()=>{
  const dates=['2026-10-19','2026-10-20'];
  const bars=dates.flatMap(date=>{const window=openingDayWindow(date);return Array.from({length:1440},(_,i)=>flatCandle(window.start+i*60000,60000));});
  const now=openingDayWindow('2026-10-21').start;
  const quiet=dailySummaryRows(dates[0],dates[1],bars,now);
  assert.equal(quiet.length,1);assert.match(quiet[0],/SIN_MOVIMIENTO × 2/);assert.match(quiet[0],/2026-10-21 10:30:00 \(fin exclusivo\)/);
  assert.match(quiet[0],/28800 \| 2 \|$/);assert.ok(quiet[0].length<1000);
  bars[1500]={...bars[1500],high:105,low:95};
  const changed=dailySummaryRows(dates[0],dates[1],bars,now);
  assert.equal(changed.length,2);assert.match(changed[1],/100 \| 105 \| 95 \| 100/);
  assert.doesNotMatch(changed[1],/SIN_MOVIMIENTO/);
  const extremeBars=summaryMinutes(dates[0]).map((bar,i)=>({...bar,low:[0,1,2,4].includes(i)?90:95}));
  const extreme=dailySummaryRows(dates[0],dates[0],extremeBars,now)[0];
  assert.match(extreme,/3 velas 1m/);assert.match(extreme,/10:34/);assert.doesNotMatch(extreme,/4 velas 1m/);
});



const H03_REFERENCE = {
  "bloque": [
    {
      "name": "reporte_bstocks_resumen_rapido_20261019_20261019_h1200_parte_000001.md",
      "lines": [
        "# bStocks · resumen rápido por bloques — Parte 000001",
        "## [COINBUSDT](https://www.binance.com/en/trade/COINB_USDT?type=spot) — Coinbase",
        "### Resumen por ventana",
        "| Ventana | Inicio Chile | Fin exclusivo Chile | Estado | Cobertura 1m | Apertura | Máximo | Mínimo | Cierre | Variación % | Máx. subida % | Máx. caída % | Desde mínimo % | Primer máximo (1m) | Primer mínimo (1m) | Volumen USDT | Bloques originales |",
        "|---|---|---|---|---|---:|---:|---:|---:|---:|---:|---:|---:|---|---|---:|---:|",
        "| 12h | 2026-10-19 00:00 (UTC−03:00) | 2026-10-19 12:00 (UTC−03:00) | COMPLETO | 720/720 | 100 | 101 | 99 | 100 | 0.00% | 1.00% | -1.00% | 1.01% | 2026-10-19 00:00 (UTC−03:00) | 2026-10-19 00:00 (UTC−03:00) | 72000 | 1 |",
        "| 12h | 2026-10-19 12:00 (UTC−03:00) | 2026-10-20 00:00 (UTC−03:00) | COMPLETO | 720/720 | 100 | 101 | 99 | 100 | 0.00% | 1.00% | -1.00% | 1.01% | 2026-10-19 12:00 (UTC−03:00) | 2026-10-19 12:00 (UTC−03:00) | 72000 | 1 |",
        "### Control de calidad",
        "| Símbolo | Resolución | Velas obtenidas | Velas esperadas | Volumen cero | Datos faltantes | Motivo | Primer timestamp | Último timestamp |",
        "|---|---|---:|---:|---:|---:|---|---|---|",
        "| COINBUSDT | 1m | 1440 | 1440 | 0 | 0 | OK | 2026-10-19 03:00:00 UTC | 2026-10-20 02:59:00 UTC |"
      ]
    }
  ],
  "resumenDiario": [
    {
      "name": "reporte_bstocks_resumen_diario_1030_1029_20260929_20260929_h1200_parte_000001.md",
      "lines": [
        "# bStocks · resumen diario 10:30–10:29 (Chile) — Parte 000001",
        "## [COINBUSDT](https://www.binance.com/en/trade/COINB_USDT?type=spot) — Coinbase",
        "### Resumen diario",
        "| Fecha inicial CL (10:30) | Estado | Apertura | Máximo | Mínimo | Cierre | Día % | Máx. subida desde apertura % | Máx. caída desde apertura % | Desde mínimo % | Desde máximo % | Rango mín→máx % | Hora(s) mínimo CL | Hora(s) máximo CL | Orden extremos | Volumen USDT | Días originales |",
        "|---|---|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|---|---|---|---:|---:|",
        "| 2026-09-29 | COMPLETO | 100 | 101 | 99 | 100 | 0.00% | 1.00% | -1.00% | 1.01% | -0.99% | 2.02% | 2026-09-29 10:30 (UTC−03:00) → 2026-09-30 10:29 (UTC−03:00) (1440 velas 1m) | 2026-09-29 10:30 (UTC−03:00) → 2026-09-30 10:29 (UTC−03:00) (1440 velas 1m) | NO_VERIFICABLE | 144000 | 1 |",
        "### Control de calidad",
        "| Símbolo | Resolución | Velas obtenidas | Velas esperadas | Volumen cero | Datos faltantes | Motivo | Primer timestamp | Último timestamp |",
        "|---|---|---:|---:|---:|---:|---|---|---|",
        "| COINBUSDT | 1m | 1440 | 1440 | 0 | 0 | OK | 2026-09-29 13:30:00 UTC | 2026-09-30 13:29:00 UTC |"
      ]
    }
  ],
  "general": [
    {
      "name": "reporte_bstocks_15s_20260929_20260929_h1200_parte_000001.md",
      "lines": [
        "# Reporte general de bStocks · OHLC 15s — Parte 000001",
        "## [COINBUSDT](https://www.binance.com/en/trade/COINB_USDT?type=spot) — Coinbase",
        "### Datos OHLC cada 15 segundos",
        "| Fecha Chile | Inicio Chile | Fin exclusivo Chile | Inicio UTC | Apertura (Open) | Máximo (High) | Mínimo (Low) | Cierre (Close) | Volumen base | Cobertura fuente | Estado | Primer máximo Chile / UTC | Primer mínimo Chile / UTC | Orden extremos (primera aparición) | Intervalos originales |",
        "|---|---|---|---|---:|---:|---:|---:|---:|---|---|---|---|---|---:|",
        "| 2026-09-29 | 09:30:00 | 2026-09-29 09:30:15 | 2026-09-29 12:30:00 UTC | 100 | 103 | 97 | 101 | 30 | 15/15 | COMPLETO | 2026-09-29 09:30:01 / 2026-09-29 12:30:01 UTC | 2026-09-29 09:30:01 / 2026-09-29 12:30:01 UTC | NO_DETERMINABLE_EN_1S | 1 |",
        "| 2026-09-29 | 09:30:15 | 2026-09-29 09:30:30 | 2026-09-29 12:30:15 UTC | 100 | 103 | 97 | 101 | 30 | 15/15 | COMPLETO | 2026-09-29 09:30:15 / 2026-09-29 12:30:15 UTC | 2026-09-29 09:30:15 / 2026-09-29 12:30:15 UTC | NO_DETERMINABLE_EN_1S | 1 |",
        "| 2026-09-29 | 09:30:30 | 2026-09-29 09:30:45 | 2026-09-29 12:30:30 UTC | 100 | 103 | 97 | 101 | 30 | 15/15 | COMPLETO | 2026-09-29 09:30:31 / 2026-09-29 12:30:31 UTC | 2026-09-29 09:30:31 / 2026-09-29 12:30:31 UTC | NO_DETERMINABLE_EN_1S | 1 |",
        "| 2026-09-29 | 09:30:45 | 2026-09-29 09:31:00 | 2026-09-29 12:30:45 UTC | 100 | 103 | 97 | 101 | 30 | 15/15 | COMPLETO | 2026-09-29 09:30:45 / 2026-09-29 12:30:45 UTC | 2026-09-29 09:30:45 / 2026-09-29 12:30:45 UTC | NO_DETERMINABLE_EN_1S | 1 |",
        "### Precios de referencia",
        "| Fecha | Hora CLT/CLST | Hora UTC | Open | High | Low | Close | Volumen |",
        "|---|---|---|---:|---:|---:|---:|---:|",
        "| 2026-09-29 | 02:00:00 | 2026-09-29 05:00:00 UTC | 100 | 102 | 98 | 101 | 2 |",
        "| 2026-09-29 | 04:30:00 | 2026-09-29 07:30:00 UTC | 100 | 102 | 98 | 101 | 2 |",
        "| 2026-09-29 | 10:00:00 | 2026-09-29 13:00:00 UTC | 100 | 102 | 98 | 101 | 2 |",
        "| 2026-09-29 | 10:30:00 | 2026-09-29 13:30:00 UTC | 100 | 102 | 98 | 101 | 2 |",
        "| 2026-09-29 | 10:35:00 | 2026-09-29 13:35:00 UTC | 100 | 102 | 98 | 101 | 2 |",
        "| 2026-09-29 | 10:45:00 | 2026-09-29 13:45:00 UTC | 100 | 102 | 98 | 101 | 2 |",
        "| 2026-09-29 | 11:30:00 | 2026-09-29 14:30:00 UTC | 100 | 102 | 98 | 101 | 2 |",
        "| 2026-09-29 | 12:30:00 | 2026-09-29 15:30:00 UTC | 100 | 102 | 98 | 101 | 2 |",
        "| 2026-09-29 | 12:45:00 | 2026-09-29 15:45:00 UTC | 100 | 102 | 98 | 101 | 2 |",
        "| 2026-09-29 | 13:00:00 | 2026-09-29 16:00:00 UTC | 100 | 102 | 98 | 101 | 2 |",
        "| 2026-09-29 | 13:20:00 | 2026-09-29 16:20:00 UTC | 100 | 102 | 98 | 101 | 2 |",
        "| 2026-09-29 | 16:00:00 | 2026-09-29 19:00:00 UTC | 100 | 102 | 98 | 101 | 2 |",
        "| 2026-09-29 | 17:00:00 | 2026-09-29 20:00:00 UTC | 100 | 102 | 98 | 101 | 2 |",
        "| 2026-09-29 | 22:00:00 | 2026-09-30 01:00:00 UTC | 100 | 102 | 98 | 101 | 2 |",
        "| 2026-09-29 | 22:30:00 | 2026-09-30 01:30:00 UTC | 100 | 102 | 98 | 101 | 2 |",
        "| 2026-09-29 | 22:45:00 | 2026-09-30 01:45:00 UTC | 100 | 102 | 98 | 101 | 2 |",
        "### Control de calidad",
        "| Símbolo | Resolución | Velas obtenidas | Velas esperadas | Volumen cero | Datos faltantes | Motivo | Primer timestamp | Último timestamp |",
        "|---|---|---:|---:|---:|---:|---|---|---|",
        "| COINBUSDT | 1m | 16 | 16 | 0 | 0 | OK | 2026-09-29 05:00:00 UTC | 2026-09-30 01:45:00 UTC |",
        "| COINBUSDT | 1s | 60 | 60 | 0 | 0 | OK | 2026-09-29 12:30:00 UTC | 2026-09-29 12:30:59 UTC |"
      ]
    }
  ],
  "crypto": [
    {
      "name": "reporte_crypto_20260929_20260929_h1200_parte_000001.md",
      "lines": [
        "# Reporte crypto + crypto proxies — Parte 000001",
        "## [COINBUSDT](https://www.binance.com/en/trade/COINB_USDT?type=spot) — Coinbase Global (COIN)",
        "### Datos minuto a minuto",
        "| Fecha | Hora CLT/CLST | Hora UTC | Open | High | Low | Close | Volumen | Fin exclusivo Chile | Fin exclusivo UTC | Filas originales | Agrupación |",
        "|---|---|---|---:|---:|---:|---:|---:|---|---|---:|---|",
        "### Precios de referencia",
        "| Fecha | Hora CLT/CLST | Hora UTC | Open | High | Low | Close | Volumen |",
        "|---|---|---|---:|---:|---:|---:|---:|",
        "| 2026-09-29 | 00:00:00 | 2026-09-29 03:00:00 UTC | - | - | - | - | - |",
        "| 2026-09-29 | 00:30:00 | 2026-09-29 03:30:00 UTC | - | - | - | - | - |",
        "| 2026-09-29 | 04:40:00 | 2026-09-29 07:40:00 UTC | - | - | - | - | - |",
        "| 2026-09-29 | 05:00:00 | 2026-09-29 08:00:00 UTC | - | - | - | - | - |",
        "| 2026-09-29 | 06:00:00 | 2026-09-29 09:00:00 UTC | - | - | - | - | - |",
        "| 2026-09-29 | 08:00:00 | 2026-09-29 11:00:00 UTC | - | - | - | - | - |",
        "| 2026-09-29 | 10:00:00 | 2026-09-29 13:00:00 UTC | - | - | - | - | - |",
        "| 2026-09-29 | 10:30:00 | 2026-09-29 13:30:00 UTC | - | - | - | - | - |",
        "| 2026-09-29 | 13:00:00 | 2026-09-29 16:00:00 UTC | - | - | - | - | - |",
        "| 2026-09-29 | 14:00:00 | 2026-09-29 17:00:00 UTC | - | - | - | - | - |",
        "| 2026-09-29 | 15:00:00 | 2026-09-29 18:00:00 UTC | - | - | - | - | - |",
        "| 2026-09-29 | 16:00:00 | 2026-09-29 19:00:00 UTC | - | - | - | - | - |",
        "| 2026-09-29 | 17:00:00 | 2026-09-29 20:00:00 UTC | - | - | - | - | - |",
        "| 2026-09-29 | 20:30:00 | 2026-09-29 23:30:00 UTC | - | - | - | - | - |",
        "| 2026-09-29 | 23:00:00 | 2026-09-30 02:00:00 UTC | - | - | - | - | - |",
        "### Control de calidad",
        "| Símbolo | Resolución | Velas obtenidas | Velas esperadas | Volumen cero | Datos faltantes | Motivo | Primer timestamp | Último timestamp |",
        "|---|---|---:|---:|---:|---:|---|---|---|",
        "| COINBUSDT | 1m | 0 | 370 | 0 | 370 | SIMBOLO_NO_LISTADO_EN_ESE_PERIODO | - | - |"
      ]
    }
  ],
  "sesionNocturna": [
    {
      "name": "reporte_bstocks_14400s_20260929_20260929_h1200_parte_000001.md",
      "lines": [
        "# Reporte general de bStocks · OHLC 14400s — Parte 000001",
        "## [COINBUSDT](https://www.binance.com/en/trade/COINB_USDT?type=spot) — Coinbase",
        "### Datos OHLC cada 14400 segundos",
        "| Fecha Chile | Inicio Chile | Fin exclusivo Chile | Inicio UTC | Apertura (Open) | Máximo (High) | Mínimo (Low) | Cierre (Close) | Volumen base | Cobertura fuente | Estado | Primer máximo Chile / UTC | Primer mínimo Chile / UTC | Orden extremos (primera aparición) | Intervalos originales |",
        "|---|---|---|---|---:|---:|---:|---:|---:|---|---|---|---|---|---:|",
        "| 2026-09-29 | 22:00:00 | 2026-09-30 02:00:00 | 2026-09-30 01:00:00 UTC | - | - | - | - | - | 0/14400 | SIN_DATOS | - | - | NO_VERIFICABLE | 1 |",
        "| 2026-09-30 | 02:00:00 | 2026-09-30 02:01:00 | 2026-09-30 05:00:00 UTC | - | - | - | - | - | 0/60 | SIN_DATOS | - | - | NO_VERIFICABLE | 1 |",
        "### Precios de referencia",
        "| Fecha | Hora CLT/CLST | Hora UTC | Open | High | Low | Close | Volumen |",
        "|---|---|---|---:|---:|---:|---:|---:|",
        "| 2026-09-29 | 02:00:00 | 2026-09-29 05:00:00 UTC | - | - | - | - | - |",
        "| 2026-09-29 | 04:30:00 | 2026-09-29 07:30:00 UTC | - | - | - | - | - |",
        "| 2026-09-29 | 10:00:00 | 2026-09-29 13:00:00 UTC | - | - | - | - | - |",
        "| 2026-09-29 | 10:30:00 | 2026-09-29 13:30:00 UTC | - | - | - | - | - |",
        "| 2026-09-29 | 10:35:00 | 2026-09-29 13:35:00 UTC | - | - | - | - | - |",
        "| 2026-09-29 | 10:45:00 | 2026-09-29 13:45:00 UTC | - | - | - | - | - |",
        "| 2026-09-29 | 11:30:00 | 2026-09-29 14:30:00 UTC | - | - | - | - | - |",
        "| 2026-09-29 | 12:30:00 | 2026-09-29 15:30:00 UTC | - | - | - | - | - |",
        "| 2026-09-29 | 12:45:00 | 2026-09-29 15:45:00 UTC | - | - | - | - | - |",
        "| 2026-09-29 | 13:00:00 | 2026-09-29 16:00:00 UTC | - | - | - | - | - |",
        "| 2026-09-29 | 13:20:00 | 2026-09-29 16:20:00 UTC | - | - | - | - | - |",
        "| 2026-09-29 | 16:00:00 | 2026-09-29 19:00:00 UTC | - | - | - | - | - |",
        "| 2026-09-29 | 17:00:00 | 2026-09-29 20:00:00 UTC | - | - | - | - | - |",
        "| 2026-09-29 | 22:00:00 | 2026-09-30 01:00:00 UTC | - | - | - | - | - |",
        "| 2026-09-29 | 22:30:00 | 2026-09-30 01:30:00 UTC | - | - | - | - | - |",
        "| 2026-09-29 | 22:45:00 | 2026-09-30 01:45:00 UTC | - | - | - | - | - |",
        "### Control de calidad",
        "| Símbolo | Resolución | Velas obtenidas | Velas esperadas | Volumen cero | Datos faltantes | Motivo | Primer timestamp | Último timestamp |",
        "|---|---|---:|---:|---:|---:|---|---|---|",
        "| COINBUSDT | 1m | 0 | 13 | 0 | 13 | SIMBOLO_NO_LISTADO_EN_ESE_PERIODO | - | - |",
        "| COINBUSDT | 1s | 0 | 14460 | 0 | 14460 | SIMBOLO_NO_LISTADO_EN_ESE_PERIODO | - | - |"
      ]
    }
  ],
  "tipoAntiguo": [
    {
      "name": "reporte_bstocks_0930_0931_1s_20260814_20260814_h1200_parte_000001.md",
      "lines": [
        "# bStocks 09:30–09:31 segundo a segundo — Parte 000001",
        "## [COINBUSDT](https://www.binance.com/en/trade/COINB_USDT?type=spot) — Coinbase",
        "### Datos segundo a segundo",
        "| Fecha | Hora CLT/CLST | Hora UTC | Open | High | Low | Close | Volumen | Fin exclusivo Chile | Fin exclusivo UTC | Filas originales | Agrupación |",
        "|---|---|---|---:|---:|---:|---:|---:|---|---|---:|---|",
        "| 2026-08-14 | 09:30:00 | 2026-08-14 13:30:00 UTC | 100 | 102 | 98 | 101 | 2 | 2026-08-14 09:30:01 | 2026-08-14 13:30:01 UTC | 1 | INDIVIDUAL |",
        "| 2026-08-14 | 09:30:01 | 2026-08-14 13:30:01 UTC | 101 | 103 | 97 | 101 | 2 | 2026-08-14 09:30:02 | 2026-08-14 13:30:02 UTC | 1 | INDIVIDUAL |",
        "### Control de calidad",
        "| Símbolo | Resolución | Velas obtenidas | Velas esperadas | Volumen cero | Datos faltantes | Motivo | Primer timestamp | Último timestamp |",
        "|---|---|---:|---:|---:|---:|---|---|---|",
        "| COINBUSDT | 1s | 2 | 60 | 0 | 58 | GAP_API | 2026-08-14 13:30:00 UTC | 2026-08-14 13:30:01 UTC |"
      ]
    }
  ]
};
const h03Flat = (at: number, size: number) => [at, '100', '101', '99', '100', '1', at + size - 1, '100', 1, '1', '50', '0'];
const h03Varying = (at: number, size: number, index = 0) => [at, String(100 + (index % 3)), String(102 + (index % 2)), String(98 - (index % 2)), '101', '2', at + size - 1, '200', 3, '1', '100', '0'];
const h03Sequence = (content: string) => content.split('\n').filter(line => line.startsWith('#') || line.startsWith('|'));

test('H03 salidas de referencia fijas para bloque, resumen diario, general, crypto, sesión nocturna y tipo antiguo', async () => {
  const originalCached = marketClient.cached, originalNow = Date.now;
  const now = chileToUtc('2026-10-20', '12:00');
  const catalog = { assets: [{ symbol: 'COINBUSDT', asset: 'COINB', underlying: 'Coinbase', conflict: false }], fetchedAt: 0, fallback: true };
  const base: HistoricalConfig = {
    types: ['bstocks'], periodDays: 'custom', start: '2026-09-29', end: '2026-09-29', weekends: 1,
    openingStartTime: '10:30', openingEndTime: '10:35', bstocksIntervalSeconds: 15,
    bstocksTimeRanges: [{ start: '09:30', end: '09:31' }], allAssets: false, separateBySymbol: false,
    symbols: ['COINBUSDT'], includeBTC: false, includeETH: false,
  };
  const mock = (kind: 'summary' | 'daily' | 'general' | 'crypto' | 'overnight' | 'legacy') => async (request: string) => {
    if (request === '/exchangeInfo') return { symbols: [{ symbol: 'COINBUSDT', baseAsset: 'COINB', quoteAsset: 'USDT', status: 'TRADING', isSpotTradingAllowed: true }] };
    if (request === '/ticker/24hr') return [{ symbol: 'COINBUSDT', lastPrice: '105.25' }];
    const url = new URL(request, 'https://example.test');
    if (url.pathname !== '/klines') throw new Error(`Unexpected request: ${request}`);
    const interval = url.searchParams.get('interval'), start = Number(url.searchParams.get('startTime')), end = Number(url.searchParams.get('endTime'));
    const size = interval === '1s' ? 1000 : 60000;
    if (kind === 'summary' || kind === 'daily') return Array.from({ length: Math.min(1000, Math.floor((end - start) / size) + 1) }, (_, index) => h03Flat(start + index * size, size));
    if (kind === 'overnight' || kind === 'crypto') return [];
    if (interval === '1s') {
      const count = kind === 'legacy' ? 2 : 60;
      return Array.from({ length: Math.min(count, Math.floor((end - start) / size) + 1) }, (_, index) => h03Varying(start + index * size, size, index));
    }
    if (start === end) return [h03Varying(start, size, 0)];
    return [];
  };
  const cases: Array<[keyof typeof H03_REFERENCE, HistoricalConfig, Parameters<typeof mock>[0]]> = [
    ['bloque', { ...base, types: ['bstocks_summary'], start: '2026-10-19', end: '2026-10-19', summaryMode: 'blocks', summaryBlockHours: 12, dayFilters: { bstocks_summary: 'all' } }, 'summary'],
    ['resumenDiario', { ...base, types: ['bstocks_daily'] }, 'daily'],
    ['general', { ...base, types: ['bstocks'], bstocksTimeRanges: [{ start: '09:30', end: '09:30' }] }, 'general'],
    ['crypto', { ...base, types: ['crypto'] }, 'crypto'],
    ['sesionNocturna', { ...base, types: ['bstocks'], bstocksIntervalSeconds: 14400, bstocksTimeRanges: [{ start: '22:00', end: '02:00' }] }, 'overnight'],
    ['tipoAntiguo', { ...base, types: ['bstocks_opening'], start: '2026-08-14', end: '2026-08-14', openingStartTime: '09:30', openingEndTime: '09:31' }, 'legacy'],
  ];
  Date.now = () => now;
  try {
    for (const [name, config, kind] of cases) {
      marketClient.cached = mock(kind) as typeof marketClient.cached;
      marketClient.releaseHistoryData();
      const files = await generateHistoricalReports(config, catalog, () => {}, new AbortController().signal);
      assert.deepEqual(files.map(file => ({ name: file.name, lines: h03Sequence(file.content) })), H03_REFERENCE[name], name);
    }
    const config = { ...base, types: ['bstocks'] as HistoricalConfig['types'], bstocksTimeRanges: [{ start: '09:30', end: '09:30' }] };
    marketClient.cached = mock('general') as typeof marketClient.cached;
    marketClient.releaseHistoryData();
    const generated = (await generateHistoricalReports(config, catalog, () => {}, new AbortController().signal))[0];
    const [job] = persistentReportPlan(config, catalog, now), pieces: string[] = [];
    let content = '', first = true;
    const { MarkdownSizeWriter } = await import('../src/historical/markdownSize');
    const writer = new MarkdownSizeWriter({
      open: async (_index, header) => { content = header; },
      write: async text => { content += text; },
      close: async () => { pieces.push(content); },
    });
    await streamHistoricalJob(job, catalog, now, new AbortController().signal, {
      write: async chunk => { if (first) { first = false; await writer.start(chunk); } else await writer.append(chunk); },
      asset: async () => {}, progress: () => {},
    });
    await writer.finish();
    assert.deepEqual(pieces, [generated.content], 'el archivo corto transmitido coincide byte a byte con la referencia generada');
  } finally {
    marketClient.cached = originalCached; Date.now = originalNow; marketClient.releaseHistoryData();
  }
});
