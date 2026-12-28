import React from 'react';
import type { ProcessedCoin, DropMetric } from '../types';
import { ScannerTable } from './ScannerTable';
interface DipCardsProps {
  coins: ProcessedCoin[];
  selectedMetrics?: DropMetric[];
  onSelectCoin: (coin: ProcessedCoin) => void;
}


export const DipCards: React.FC<DipCardsProps> = props => <ScannerTable cards coins={props.coins} module="dips" metrics={props.selectedMetrics ?? ['24hChange']} timeframes={[]} maxDistance={0} now={Date.now()} onSelect={props.onSelectCoin} sortBy="quoteVolume24h" sortOrder="desc" onSort={() => {}} />;
