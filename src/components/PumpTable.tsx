import React from 'react';
import type { ProcessedCoin, DropMetric, FilterConfig } from '../types';
import { ScannerTable } from './ScannerTable';
interface PumpTableProps {
  coins: ProcessedCoin[];
  selectedMetrics?: DropMetric[];
  selectedPumpMetrics?: DropMetric[];
  onTogglePumpMetric?: (metric: DropMetric) => void;
  onSelectAllPumpMetrics?: () => void;
  onSelectFastPumpMetrics?: () => void;
  onSelectSwingPumpMetrics?: () => void;
  onSelectOnly24hPumpMetric?: () => void;
  sortBy?: FilterConfig['sortBy'];
  sortOrder?: 'asc' | 'desc';
  onToggleSort?: (field: FilterConfig['sortBy']) => void;
  onResetSort?: () => void;
  onSelectCoin: (coin: ProcessedCoin) => void;
  onOpenOrderPlanner: (coin: ProcessedCoin) => void;
  minPumpPercent: number;
  onChangeMinPumpPercent: (val: number) => void;
  isPumpAlarmEnabled?: boolean;
  onTogglePumpAlarm?: () => void;
}


export const PumpTable: React.FC<PumpTableProps> = props => <ScannerTable coins={props.coins} module="pumps" metrics={props.selectedPumpMetrics ?? props.selectedMetrics ?? ["24hChange"]} timeframes={[]} maxDistance={0} now={Date.now()} onSelect={props.onSelectCoin} sortBy={props.sortBy ?? 'quoteVolume24h'} sortOrder={props.sortOrder ?? 'desc'} onSort={field => props.onToggleSort?.(field as FilterConfig['sortBy'])} />;
