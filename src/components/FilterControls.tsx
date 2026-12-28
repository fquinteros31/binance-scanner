import React from 'react';
import {
  Search,
  TrendingDown,
  LayoutGrid,
  Table as TableIcon,
  RefreshCw,
  Clock,
  Flame,
  Zap,
  ShieldCheck,
  ArrowUpDown,
  ArrowUp,
  ArrowDown,
} from 'lucide-react';
import { FilterConfig, DropMetric } from '../types';

interface FilterControlsProps {
  filterConfig: FilterConfig;
  setFilterConfig: React.Dispatch<React.SetStateAction<FilterConfig>>;
  viewMode: 'table' | 'cards';
  setViewMode: (mode: 'table' | 'cards') => void;
  onRefreshManual: () => void;
  isRefreshing: boolean;
  refreshDisabled?: boolean;
}

export const FilterControls: React.FC<FilterControlsProps> = ({
  filterConfig,
  setFilterConfig,
  viewMode,
  setViewMode,
  onRefreshManual,
  isRefreshing,
  refreshDisabled = false,
}) => {
  const presetThresholds = [-3, -5, -10, -15, -20, -25, -30, -40, -50];

  const activeMetrics = (filterConfig.selectedMetrics && filterConfig.selectedMetrics.length > 0)
    ? filterConfig.selectedMetrics
    : [filterConfig.dropMetric];

  const handleMetricToggle = (metric: DropMetric) => {
    setFilterConfig((prev) => {
      const current = prev.selectedMetrics && prev.selectedMetrics.length > 0
        ? prev.selectedMetrics
        : [prev.dropMetric];

      let next: DropMetric[];
      if (current.includes(metric)) {
        if (current.length > 1) {
          next = current.filter((m) => m !== metric);
        } else {
          return prev; // keep at least one
        }
      } else {
        next = [...current, metric];
      }

      return {
        ...prev,
        selectedMetrics: next,
        dropMetric: next[0],
      };
    });
  };

  const handleSelectFast = () => {
    setFilterConfig((prev) => ({
      ...prev,
      selectedMetrics: ['15mChange', '30mChange', '1hChange'],
      dropMetric: '15mChange',
    }));
  };

  const handleSelectAll = () => {
    setFilterConfig((prev) => ({
      ...prev,
      selectedMetrics: [
        '5mChange',
        '15mChange',
        '30mChange',
        '1hChange',
        '2hChange',
        '4hChange',
        '8hChange',
        '12hChange',
        '24hChange',
        '4dChange',
        '7dChange',
        '14dChange',
        'dropFromHigh',
      ],
      dropMetric: '15mChange',
    }));
  };

  const handleSelectOnly24h = () => {
    setFilterConfig((prev) => ({
      ...prev,
      selectedMetrics: ['24hChange'],
      dropMetric: '24hChange',
    }));
  };

  const handleThresholdChange = (val: number) => {
    setFilterConfig((prev) => ({ ...prev, minDropPercent: val }));
  };

  return (
    <div className="bg-slate-900/90 border border-slate-800 rounded-2xl p-4 shadow-xl space-y-4 mb-4">
      {/* Top Row: Search, Drop Timeframe Metrics & View Toggle */}
      <div className="flex flex-col lg:flex-row items-start lg:items-center justify-between gap-4">
        {/* Search Input */}
        <div className="relative w-full lg:w-64 shrink-0">
          <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
          <input
            id="input-search-coin"
            type="text"
            placeholder="Buscar moneda Spot (ej: BTC, SOL)..."
            value={filterConfig.searchQuery}
            onChange={(e) => setFilterConfig((prev) => ({ ...prev, searchQuery: e.target.value }))}
            className="w-full bg-slate-950/80 border border-slate-800 focus:border-amber-500 rounded-xl pl-9 pr-3 py-2 text-xs text-white placeholder-slate-500 focus:outline-none transition"
          />
        </div>

        {/* Timeframe & Drop Metric Multi-Selector: 30m, 1h, 2h, 4h, 12h, 24h, 7d, Peak */}
        <div className="flex flex-col sm:flex-row items-start sm:items-center gap-2 w-full lg:w-auto">
          <div className="flex flex-wrap items-center gap-1 bg-slate-950 p-1 rounded-xl border border-slate-800">
            <span className="text-[10px] text-slate-400 font-semibold px-2 " title="Selecciona una o varias temporalidades a la vez">
              Filtrar por (cualquiera):
            </span>

            {/* 5m */}
            <button
              id="btn-metric-5m"
              onClick={() => handleMetricToggle('5mChange')}
              className={`px-2.5 py-1.5 rounded-lg text-xs font-mono font-bold whitespace-nowrap transition cursor-pointer flex items-center gap-1 ${
                activeMetrics.includes('5mChange')
                  ? 'bg-rose-500 text-white shadow-md ring-1 ring-rose-300/30'
                  : 'text-slate-400 hover:text-slate-200 hover:bg-slate-900'
              }`}
              title="Click para activar/desactivar 5 minutos. Detectará caídas en 5m."
            >
              {activeMetrics.includes('5mChange') && <span className="text-[10px]">✓</span>}
              5m
            </button>

            {/* 15m */}
            <button
              id="btn-metric-15m"
              onClick={() => handleMetricToggle('15mChange')}
              className={`px-2.5 py-1.5 rounded-lg text-xs font-mono font-bold whitespace-nowrap transition cursor-pointer flex items-center gap-1 ${
                activeMetrics.includes('15mChange')
                  ? 'bg-rose-500 text-white shadow-md ring-1 ring-rose-300/30'
                  : 'text-slate-400 hover:text-slate-200 hover:bg-slate-900'
              }`}
              title="Click para activar/desactivar 15 minutos. Detectará caídas en 15m."
            >
              {activeMetrics.includes('15mChange') && <span className="text-[10px]">✓</span>}
              15m
            </button>

            {/* 30m */}
            <button
              id="btn-metric-30m"
              onClick={() => handleMetricToggle('30mChange')}
              className={`px-2.5 py-1.5 rounded-lg text-xs font-mono font-bold whitespace-nowrap transition cursor-pointer flex items-center gap-1 ${
                activeMetrics.includes('30mChange')
                  ? 'bg-rose-500 text-white shadow-md ring-1 ring-rose-300/30'
                  : 'text-slate-400 hover:text-slate-200 hover:bg-slate-900'
              }`}
              title="Click para activar/desactivar 30 minutos. Detectará caídas en 30m."
            >
              {activeMetrics.includes('30mChange') && <span className="text-[10px]">✓</span>}
              30m
            </button>

            {/* 1h */}
            <button
              id="btn-metric-1h"
              onClick={() => handleMetricToggle('1hChange')}
              className={`px-2.5 py-1.5 rounded-lg text-xs font-mono font-bold whitespace-nowrap transition cursor-pointer flex items-center gap-1 ${
                activeMetrics.includes('1hChange')
                  ? 'bg-rose-500 text-white shadow-md ring-1 ring-rose-300/30'
                  : 'text-slate-400 hover:text-slate-200 hover:bg-slate-900'
              }`}
              title="Click para activar/desactivar 1 hora. Detectará caídas en 1h."
            >
              {activeMetrics.includes('1hChange') && <span className="text-[10px]">✓</span>}
              1h
            </button>

            {/* 2h */}
            <button
              id="btn-metric-2h"
              onClick={() => handleMetricToggle('2hChange')}
              className={`px-2.5 py-1.5 rounded-lg text-xs font-mono font-bold whitespace-nowrap transition cursor-pointer flex items-center gap-1 ${
                activeMetrics.includes('2hChange')
                  ? 'bg-rose-500 text-white shadow-md ring-1 ring-rose-300/30'
                  : 'text-slate-400 hover:text-slate-200 hover:bg-slate-900'
              }`}
              title="Click para activar/desactivar 2 horas. Detectará caídas en 2h."
            >
              {activeMetrics.includes('2hChange') && <span className="text-[10px]">✓</span>}
              2h
            </button>

            {/* 4h */}
            <button
              id="btn-metric-4h"
              onClick={() => handleMetricToggle('4hChange')}
              className={`px-2.5 py-1.5 rounded-lg text-xs font-mono font-bold whitespace-nowrap transition cursor-pointer flex items-center gap-1 ${
                activeMetrics.includes('4hChange')
                  ? 'bg-rose-500 text-white shadow-md ring-1 ring-rose-300/30'
                  : 'text-slate-400 hover:text-slate-200 hover:bg-slate-900'
              }`}
              title="Click para activar/desactivar 4 horas. Detectará caídas en 4h."
            >
              {activeMetrics.includes('4hChange') && <span className="text-[10px]">✓</span>}
              4h
            </button>

            {/* 8h */}
            <button
              id="btn-metric-8h"
              onClick={() => handleMetricToggle('8hChange')}
              className={`px-2.5 py-1.5 rounded-lg text-xs font-mono font-bold whitespace-nowrap transition cursor-pointer flex items-center gap-1 ${
                activeMetrics.includes('8hChange')
                  ? 'bg-rose-500 text-white shadow-md ring-1 ring-rose-300/30'
                  : 'text-slate-400 hover:text-slate-200 hover:bg-slate-900'
              }`}
              title="Click para activar/desactivar 8 horas. Detectará caídas en 8h."
            >
              {activeMetrics.includes('8hChange') && <span className="text-[10px]">✓</span>}
              8h
            </button>

            {/* 12h */}
            <button
              id="btn-metric-12h"
              onClick={() => handleMetricToggle('12hChange')}
              className={`px-2.5 py-1.5 rounded-lg text-xs font-mono font-bold whitespace-nowrap transition cursor-pointer flex items-center gap-1 ${
                activeMetrics.includes('12hChange')
                  ? 'bg-rose-500 text-white shadow-md ring-1 ring-rose-300/30'
                  : 'text-slate-400 hover:text-slate-200 hover:bg-slate-900'
              }`}
              title="Click para activar/desactivar 12 horas. Detectará caídas en 12h."
            >
              {activeMetrics.includes('12hChange') && <span className="text-[10px]">✓</span>}
              12h
            </button>

            {/* 24h */}
            <button
              id="btn-metric-24h"
              onClick={() => handleMetricToggle('24hChange')}
              className={`px-2.5 py-1.5 rounded-lg text-xs font-semibold whitespace-nowrap transition cursor-pointer flex items-center gap-1 ${
                activeMetrics.includes('24hChange')
                  ? 'bg-rose-500 text-white shadow-md ring-1 ring-rose-300/30 font-bold'
                  : 'text-slate-400 hover:text-slate-200 hover:bg-slate-900'
              }`}
              title="Click para activar/desactivar 24 horas. Detectará caídas en 24h."
            >
              {activeMetrics.includes('24hChange') && <span className="text-[10px]">✓</span>}
              24h
            </button>

            {/* 4d */}
            <button
              id="btn-metric-4d"
              onClick={() => handleMetricToggle('4dChange')}
              className={`px-2.5 py-1.5 rounded-lg text-xs font-mono font-bold whitespace-nowrap transition cursor-pointer flex items-center gap-1 ${
                activeMetrics.includes('4dChange')
                  ? 'bg-amber-600 text-white shadow-md ring-1 ring-amber-300/30'
                  : 'text-slate-400 hover:text-slate-200 hover:bg-slate-900'
              }`}
              title="Click para activar/desactivar 4 días (caída acumulada)."
            >
              {activeMetrics.includes('4dChange') && <span className="text-[10px]">✓</span>}
              4d
            </button>

            {/* 7d */}
            <button
              id="btn-metric-7d"
              onClick={() => handleMetricToggle('7dChange')}
              className={`px-2.5 py-1.5 rounded-lg text-xs font-mono font-bold whitespace-nowrap transition cursor-pointer flex items-center gap-1 ${
                activeMetrics.includes('7dChange')
                  ? 'bg-amber-600 text-white shadow-md ring-1 ring-amber-300/30'
                  : 'text-slate-400 hover:text-slate-200 hover:bg-slate-900'
              }`}
              title="Click para activar/desactivar 7 días (caída acumulada)."
            >
              {activeMetrics.includes('7dChange') && <span className="text-[10px]">✓</span>}
              7d
            </button>

            {/* 14d */}
            <button
              id="btn-metric-14d"
              onClick={() => handleMetricToggle('14dChange')}
              className={`px-2.5 py-1.5 rounded-lg text-xs font-mono font-bold whitespace-nowrap transition cursor-pointer flex items-center gap-1 ${
                activeMetrics.includes('14dChange')
                  ? 'bg-amber-600 text-white shadow-md ring-1 ring-amber-300/30'
                  : 'text-slate-400 hover:text-slate-200 hover:bg-slate-900'
              }`}
              title="Click para activar/desactivar 14 días (caída acumulada)."
            >
              {activeMetrics.includes('14dChange') && <span className="text-[10px]">✓</span>}
              14d
            </button>

            {/* De Máximo */}
            <button
              id="btn-metric-peak"
              onClick={() => handleMetricToggle('dropFromHigh')}
              className={`px-2.5 py-1.5 rounded-lg text-xs font-semibold whitespace-nowrap transition cursor-pointer flex items-center gap-1 ${
                activeMetrics.includes('dropFromHigh')
                  ? 'bg-amber-500 text-slate-950 font-bold shadow-md ring-1 ring-amber-300/30'
                  : 'text-slate-400 hover:text-slate-200 hover:bg-slate-900'
              }`}
              title="Click para activar/desactivar caída desde el máximo de 24h."
            >
              {activeMetrics.includes('dropFromHigh') && <span className="text-[10px]">✓</span>}
              De Máx
            </button>
          </div>

          {/* Quick presets for multi-selection */}
          <div className="flex items-center gap-1 shrink-0">
            <button
              id="btn-quick-fast"
              onClick={handleSelectFast}
              className={`px-2 py-1 rounded-lg text-[11px] font-semibold transition cursor-pointer border ${
                activeMetrics.length === 3 &&
                activeMetrics.includes('15mChange') &&
                activeMetrics.includes('30mChange') &&
                activeMetrics.includes('1hChange')
                  ? 'bg-rose-500/20 text-rose-300 border-rose-500/40'
                  : 'bg-slate-950/60 border-slate-800 text-slate-400 hover:text-slate-200 hover:border-slate-700'
              }`}
              title="Seleccionar 15m, 30m y 1h juntas simultáneamente"
            >
              ⚡ 15m+30m+1h
            </button>

            <button
              id="btn-quick-all"
              onClick={handleSelectAll}
              className={`px-2 py-1 rounded-lg text-[11px] font-semibold transition cursor-pointer border ${
                activeMetrics.length >= 8
                  ? 'bg-amber-500/20 text-amber-300 border-amber-500/40'
                  : 'bg-slate-950/60 border-slate-800 text-slate-400 hover:text-slate-200 hover:border-slate-700'
              }`}
              title="Seleccionar todas las temporalidades juntas (15m, 30m, 1h, 2h, 4h, 12h, 24h, 7d, De Máx)"
            >
              🌐 Todas
            </button>

            <button
              id="btn-quick-24h"
              onClick={handleSelectOnly24h}
              className="px-2 py-1 rounded-lg text-[11px] font-semibold transition cursor-pointer bg-slate-950/60 border border-slate-800 text-slate-400 hover:text-slate-200 hover:border-slate-700"
              title="Dejar únicamente 24h seleccionada"
            >
              Solo 24h
            </button>
          </div>
        </div>

        {/* View Switcher & Refresh Button */}
        <div className="flex items-center gap-2 self-end lg:self-center shrink-0">
          <button
            id="btn-refresh-manual"
            onClick={onRefreshManual}
            disabled={isRefreshing || refreshDisabled}
            className="p-2 rounded-xl bg-slate-950 border border-slate-800 hover:border-slate-700 text-slate-300 hover:text-white transition cursor-pointer active:scale-95 flex items-center gap-1.5 disabled:opacity-40 disabled:cursor-not-allowed"
            title={refreshDisabled ? 'Disponible cuando termine la pausa de Binance' : 'Actualizar datos de Binance Spot manualmente'}
          >
            <RefreshCw className={`w-4 h-4 ${isRefreshing ? 'animate-spin text-amber-400' : ''}`} />
            <span className="text-[11px] font-mono text-amber-400 hidden sm:inline">Spot Live</span>
          </button>

          <div className="flex items-center bg-slate-950 border border-slate-800 rounded-xl p-0.5">
            <button
              id="btn-view-table"
              onClick={() => setViewMode('table')}
              className={`p-1.5 rounded-lg text-xs transition cursor-pointer ${
                viewMode === 'table' ? 'bg-slate-800 text-white shadow-sm' : 'text-slate-400 hover:text-slate-200'
              }`}
              title="Vista de Tabla Detallada"
            >
              <TableIcon className="w-4 h-4" />
            </button>
            <button
              id="btn-view-cards"
              onClick={() => setViewMode('cards')}
              className={`p-1.5 rounded-lg text-xs transition cursor-pointer ${
                viewMode === 'cards' ? 'bg-slate-800 text-white shadow-sm' : 'text-slate-400 hover:text-slate-200'
              }`}
              title="Vista de Tarjetas de Oportunidad"
            >
              <LayoutGrid className="w-4 h-4" />
            </button>
          </div>
        </div>
      </div>

      {/* Second Row: Threshold Slider, Presets & Sort options */}
      <div className="pt-3 border-t border-slate-800/80 grid grid-cols-1 md:grid-cols-12 gap-4 items-center">
        {/* Drop Percentage Slider & Presets (Span 6) */}
        <div className="md:col-span-6 flex flex-col gap-2">
          <div className="flex items-center justify-between flex-wrap gap-1">
            <span className="text-xs font-semibold text-slate-300 flex items-center gap-1.5 flex-wrap">
              <TrendingDown className="w-3.5 h-3.5 text-rose-400 shrink-0" />
              <span>Umbral de Caída Mínimo:</span>
              <span className="font-mono text-rose-400 font-bold ml-1 bg-rose-500/10 px-2 py-0.5 rounded border border-rose-500/20">
                {filterConfig.minDropPercent}%
              </span>
            </span>
            <span className="text-[11px] text-slate-400">
              (Cualquiera de:{' '}
              <span className="text-rose-300 font-mono font-bold">
                {activeMetrics
                  .map((m) => m.replace('Change', '').replace('dropFromHigh', 'De Máx'))
                  .join(', ')}
              </span>{' '}
              &le; {filterConfig.minDropPercent}%)
            </span>
          </div>

          <div className="flex flex-wrap sm:flex-nowrap items-center gap-2">
            {/* Slider */}
            <input
              id="slider-min-drop"
              type="range"
              min="-70"
              max="-3"
              step="1"
              value={filterConfig.minDropPercent}
              onChange={(e) => handleThresholdChange(Number(e.target.value))}
              className="w-full min-w-0 flex-1 accent-rose-500 cursor-pointer h-2 bg-slate-950 rounded-lg"
            />
            {/* Quick preset buttons */}
            <div className="flex flex-wrap items-center gap-1 min-w-0">
              {presetThresholds.map((preset) => (
                <button
                  key={preset}
                  onClick={() => handleThresholdChange(preset)}
                  className={`px-1.5 py-0.5 rounded text-[10px] font-mono font-semibold transition cursor-pointer ${
                    filterConfig.minDropPercent === preset
                      ? 'bg-rose-500 text-white shadow-sm'
                      : 'bg-slate-950 border border-slate-800 text-slate-400 hover:text-slate-200'
                  }`}
                >
                  {preset}%
                </button>
              ))}
            </div>
          </div>
        </div>

        {/* Sort selector, Quote Asset Filter & Min Volume Filter (Span 6) */}
        <div className="md:col-span-6 flex flex-wrap items-center justify-between md:justify-end gap-2.5">
          {/* Sort By Dropdown */}
          <div className="flex items-center gap-1.5">
            <span className="text-[11px] text-slate-400 font-medium">Ordenar:</span>
            <select
              id="select-sort-by"
              value={filterConfig.sortBy}
              onChange={(e) => {
                const newField = e.target.value as FilterConfig['sortBy'];
                const defaultOrder: 'asc' | 'desc' = newField === 'tableEnteredAt' || newField === 'symbol' || newField.startsWith('priceChange') || newField === 'dropFromHighPercent' ? 'asc' : 'desc';
                setFilterConfig((prev) => ({ ...prev, sortBy: newField, sortOrder: defaultOrder }));
              }}
              className="bg-slate-950 border border-slate-800 rounded-lg px-2 py-1 text-xs text-slate-200 focus:outline-none focus:border-amber-500 cursor-pointer font-mono"
            >
              <option value="tableEnteredAt">Orden de llegada (nuevas al final)</option>
              <option value="symbol">Criptomoneda (A-Z)</option>
              <option value="lastPrice">Precio</option>
              <option value="unusual">Movimiento inusual</option>
              <option value="pace">Ritmo en 60 s</option>
              <option value="decision">Estado de entrada</option>
              <option value="entryDistance">Distancia a entrada</option>
              <option value="score">Fuerza técnica</option>
              <option value="priceChangePercent">Mayor Caída 24h</option>
              <option value="priceChange12h">Mayor Caída 12h</option>
              <option value="priceChange8h">Mayor Caída 8h</option>
              <option value="priceChange7d">Mayor Caída 7d (Lenta)</option>
              <option value="priceChange4h">Mayor Caída 4h</option>
              <option value="priceChange2h">Mayor Caída 2h</option>
              <option value="priceChange1h">Mayor Caída 1h</option>
              <option value="priceChange30m">Mayor Caída 30m</option>
              <option value="priceChange5m">Mayor Caída 5m</option>
              <option value="priceChange15m">Mayor Caída 15m</option>
              <option value="dropFromHighPercent">Mayor Caída de Máximo</option>
              <option value="reboundFromLowPercent">Mayor Rebote de Mínimo</option>
              <option value="reboundProbability">⚡ Mayor fuerza técnica</option>
              <option value="suggestedSlPercent">🛡️ Stop Loss Más Ajustado</option>
              <option value="quoteVolume24h">Mayor Volumen USDT</option>
            </select>

            {filterConfig.sortBy !== 'tableEnteredAt' && (
              <button
                type="button"
                id="btn-toggle-sort-order"
                onClick={() =>
                  setFilterConfig((prev) => ({
                    ...prev,
                    sortOrder: prev.sortOrder === 'asc' ? 'desc' : 'asc',
                  }))
                }
                className="px-2 py-1 bg-slate-900 hover:bg-slate-800 text-amber-400 border border-slate-800 rounded-lg text-xs font-mono flex items-center gap-1 transition cursor-pointer"
                title={`Orden actual: ${filterConfig.sortOrder === 'asc' ? 'Menor a mayor' : 'Mayor a menor'}. Clic para invertir.`}
              >
                {filterConfig.sortOrder === 'asc' ? (
                  <>
                    <ArrowUp className="w-3 h-3 stroke-[2.5]" />
                    <span className="text-[10px]">Menor a Mayor</span>
                  </>
                ) : (
                  <>
                    <ArrowDown className="w-3 h-3 stroke-[2.5]" />
                    <span className="text-[10px]">Mayor a Menor</span>
                  </>
                )}
              </button>
            )}
          </div>

          {/* Market filter */}
          <div className="flex items-center gap-1">
            <span className="text-[11px] text-slate-400 font-medium mr-1">Mercado:</span>
            <select
              id="select-market"
              value={filterConfig.market}
              onChange={(e) => setFilterConfig((prev) => ({ ...prev, market: e.target.value as 'Global' | 'US' }))}
              className="bg-slate-950 border border-slate-800 rounded-lg px-2 py-1 text-xs text-slate-200 focus:outline-none focus:border-amber-500 cursor-pointer font-mono"
            >
              <option value="Global">Global</option>
              
            </select>
          </div>

          {/* Quote asset filter - Locked to USDT Spot for optimal efficiency */}
          <div
            className="flex items-center gap-1.5 bg-emerald-500/10 border border-emerald-500/30 rounded-lg px-2.5 py-1"
            title="Monitoreo exclusivo y optimizado para pares USDT Spot de Binance"
          >
            <span className="text-[10px] text-emerald-400 font-bold uppercase tracking-wider">Par:</span>
            <span className="text-xs font-mono font-bold text-emerald-300">USDT Spot</span>
          </div>

          {/* Min Volume Dropdown */}
          <div className="flex items-center gap-1">
            <span className="text-[11px] text-slate-400 font-medium">Vol:</span>
            <select
              id="select-min-volume"
              value={filterConfig.minVolumeUSDT}
              onChange={(e) => setFilterConfig((prev) => ({ ...prev, minVolumeUSDT: Number(e.target.value) }))}
              className="bg-slate-950 border border-slate-800 rounded-lg px-2 py-1 text-xs text-slate-200 focus:outline-none focus:border-amber-500 cursor-pointer"
            >
              <option value="0">Cualquier Volumen</option>
              <option value="100000">&gt; $100K USDT</option>
              <option value="200000">&gt; $200K USDT</option>
              <option value="500000">&gt; $500K USDT</option>
              <option value="1000000">&gt; $1M USDT</option>
              <option value="5000000">&gt; $5M USDT</option>
            </select>
          </div>
        </div>
      </div>
    </div>
  );
};
