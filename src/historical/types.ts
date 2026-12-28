export type HistoricalReportType='bstocks'|'bstocks_summary'|'bstocks_daily'|'bstocks_opening'|'crypto'|'weekend';
export type OpeningEndTime=string;
export type HistoricalDayFilter='all'|'weekdays'|'weekends';
export type HistoricalTimeRange={start:string;end:string};
export type SummaryHours=number;
export type HistoricalConfig={summaryBlockHours?:SummaryHours;summaryHours?:SummaryHours[];summaryMode?:'recent'|'blocks';dayFilters?:Partial<Record<HistoricalReportType,HistoricalDayFilter>>;types:HistoricalReportType[];periodDays:'4h'|'16h'|1|2|5|10|15|20|30|'custom';start:string;end:string;weekends:'4h'|'16h'|1|3|5|10|15|20|'custom';openingStartTime?:string;openingEndTime:OpeningEndTime;bstocksIntervalSeconds?:number;bstocksTimeRanges?:HistoricalTimeRange[];allAssets:boolean;separateBySymbol?:boolean;symbols:string[];includeBTC:boolean;includeETH:boolean};
export type GeneratedHistoricalFile={name:string;title:string;start:string;end:string;content:string;generatedAt?:number};
export type HistoricalProgress={done:number;total:number;message:string;processed?:number;omitted?:number;failed?:number;savedFiles?:number};
