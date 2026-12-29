export type RangeSelection = { version: 2; date: string; start: string; end: string; revision: number };
export type RangeCoverage = 'complete' | 'partial';
export type RangeBaseReading = { low: number; at: number; start: number; end: number; coverage: RangeCoverage };
export type RangeReading = RangeBaseReading & { distance?: number };
export type RangeCounts = { complete: number; partial: number; failed: number; pending: number };
