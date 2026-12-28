import React from 'react';
import type { ProcessedCoin, DropMetric, FilterConfig } from '../types';
import { ScannerTable } from './ScannerTable';
interface DipTableProps {
  coins: ProcessedCoin[];
  selectedMetrics?: DropMetric[];
  sortBy?: FilterConfig['sortBy'];
  sortOrder?: 'asc' | 'desc';
  onToggleSort?: (field: FilterConfig['sortBy']) => void;
  onResetSort?: () => void;
  onSelectCoin: (coin: ProcessedCoin) => void;
  onOpenOrderPlanner: (coin: ProcessedCoin) => void;
  onResetFilters?: () => void;
}


export const DipTable: React.FC<DipTableProps> = props => <ScannerTable coins={props.coins} module="dips" metrics={props.selectedMetrics ?? ["24hChange"]} timeframes={[]} maxDistance={0} now={Date.now()} onSelect={props.onSelectCoin} sortBy={props.sortBy ?? 'quoteVolume24h'} sortOrder={props.sortOrder ?? 'desc'} onSort={field => props.onToggleSort?.(field as FilterConfig['sortBy'])} />;
