import type { BottomTimeframe, DropMetric, ProcessedCoin, ScannerModule } from '../types';
import { triggeredMetrics, metricFields, metricLabels } from './scanner';
import { matchingLows } from './analysis';
import { displayPlanFor, displaySignalFor } from './displayMemory';
import { opportunityReasons, type OpportunityConfig } from './opportunities';
import { FRESHNESS_MS, isQuoteFresh } from './freshness';
import { formatPrice } from './binance';

export type ModuleSelectorConfig = {
  module: ScannerModule;
  now: number;
  minVolumeUSDT: number;
  searchQuery: string;
  dips: { metrics: DropMetric[]; threshold: number; onlyOversold: boolean; onlyRebounding: boolean };
  pumps: { metrics: DropMetric[]; threshold: number };
  bottoms: { timeframes: BottomTimeframe[]; distance: number; onlyRecovering: boolean };
  opportunities: OpportunityConfig;
  pace: { min: number; direction: 'both' | 'up' | 'down' };
};

export type SelectionExplanation = {
  title: string;
  symbol?: string | null;
  reasons: string[];
  excludedBy: string[];
  missingData: string[];
  pinned?: boolean;
};

export type ModuleEvaluation = {
  matches: boolean;
  reasons: string[];
  excludedBy: string[];
  missingData: string[];
};

export type ModuleSelectorResult = {
  matches: ProcessedCoin[];
  reasons: Record<string, string[]>;
  excludedBy: Record<string, string[]>;
  missingData: Record<string, string[]>;
};

const percent = (value: number) => `${value > 0 ? '+' : ''}${value.toFixed(2)}%`;
const volume = (value: number) => Number.isFinite(value) ? value.toLocaleString('es-CL') : 'sin dato';
const ageSeconds = (at: number | undefined, now: number) => typeof at === 'number' && Number.isFinite(at) ? Math.max(0, Math.floor((now - at) / 1000)) : undefined;

export function normalizeSearchQuery(query: string) {
  return query.toUpperCase().replace(/[-_/\s]/g, '');
}

export function bottomTimeframeLabel(tf: BottomTimeframe) {
  if (tf === '14d') return '14 días UTC';
  const months = Number(tf.slice(0, -1));
  return `${months} mes${months === 1 ? '' : 'es'}`;
}

const directionLabel = (direction: string | undefined) => direction === 'up' ? 'subiendo' : direction === 'down' ? 'bajando' : 'lateral';

function evaluateModuleCriteria(coin: ProcessedCoin, config: ModuleSelectorConfig, reasons: string[], excludedBy: string[], missingData: string[]): boolean {
  const { module, now } = config;
  if (module === 'pace') {
    const pace = coin.pace;
    const fresh = !!pace?.closedMinute && typeof pace.updatedAt === 'number' && now - pace.updatedAt <= FRESHNESS_MS.closedMinutePace;
    if (!fresh) {
      missingData.push(pace?.closedMinute ? `Ritmo de minuto cerrado desactualizado (${ageSeconds(pace.updatedAt, now) ?? '?'} s; máximo ${FRESHNESS_MS.closedMinutePace / 1000} s).` : 'Sin ritmo de minuto cerrado disponible.');
      return false;
    }
    if (typeof pace?.range !== 'number' || !Number.isFinite(pace.range)) {
      missingData.push('Sin rango medido en el minuto cerrado.');
      return false;
    }
    let ok = true;
    if (pace.range < config.pace.min) {
      excludedBy.push(`Ritmo ${percent(pace.range)} en el minuto cerrado no alcanza el mínimo ${config.pace.min}%.`);
      ok = false;
    } else {
      reasons.push(`Ritmo ${percent(pace.range)} ≥ mínimo ${config.pace.min}% en el minuto cerrado.`);
    }
    if (config.pace.direction !== 'both' && pace.direction !== config.pace.direction) {
      excludedBy.push(`Dirección ${directionLabel(pace.direction)} no coincide con el filtro ${config.pace.direction === 'up' ? 'subiendo' : 'bajando'}.`);
      ok = false;
    } else if (config.pace.direction !== 'both') {
      reasons.push(`Dirección ${directionLabel(pace.direction)} coincide con el filtro.`);
    }
    return ok;
  }

  if (module === 'opportunities') {
    const cfg = config.opportunities;
    const plan = displayPlanFor(coin, 'opportunities', [], now);
    const signal = displaySignalFor(coin, now);
    const active = [cfg.momentum, cfg.confirmed, cfg.unusual, cfg.strong].filter(Boolean).length;
    if (!active) {
      missingData.push('Sin motivos activos para Oportunidades.');
      return false;
    }
    let any = false;
    if (cfg.momentum) {
      if (['early', 'sustained', 'extended'].includes(coin.momentum?.stage ?? '')) { reasons.push(coin.momentum?.stage === 'extended' ? 'Subida extendida' : 'Subida sostenida'); any = true; }
      else if (coin.momentum?.stage === 'measuring') excludedBy.push('Impulso aún midiendo.');
      else excludedBy.push('Sin subida sostenida (impulso insuficiente).');
    }
    if (cfg.confirmed) {
      if (plan.confirmed) { reasons.push('Entrada confirmada'); any = true; }
      else excludedBy.push(`Sin entrada confirmada (estado: ${plan.state}).`);
    }
    if (cfg.unusual) {
      if (coin.unusual?.events.length) { reasons.push('Movimiento inusual'); any = true; }
      else excludedBy.push('Sin movimiento inusual activo.');
    }
    if (cfg.strong) {
      if (Number.isFinite(cfg.minScore) && signal.status === 'recovering' && (signal.score ?? -1) >= cfg.minScore && (signal.risk ?? 100) < 60 && plan.state !== 'invalidated' && plan.state !== 'unavailable') {
        reasons.push(`Fuerza alta: ${signal.score}/100`); any = true;
      } else if (signal.status === 'insufficient') {
        missingData.push(`Sin fuerza técnica suficiente: ${signal.reasons[0] ?? 'datos pendientes'}.`);
      } else {
        excludedBy.push(`Fuerza alta no cumple: ${signal.score ?? 'sin puntuación'}/100 (mínimo ${cfg.minScore}) con señal ${signal.status} y estado ${plan.state}.`);
      }
    }
    return any;
  }

  if (module === 'bottoms') {
    const cfg = config.bottoms;
    const labels = cfg.timeframes.map(bottomTimeframeLabel).join(', ');
    const complete = cfg.timeframes.map(tf => ({ tf, window: coin.history?.windows[tf] })).filter(item => item.window?.complete && Number.isFinite(item.window.distance));
    if (!complete.length) {
      missingData.push(`Sin cobertura completa para los plazos seleccionados (${labels || 'ninguno'}).`);
      return false;
    }
    const windows = matchingLows(coin.history, cfg.timeframes, cfg.distance);
    let ok = windows.length > 0;
    if (windows.length) {
      for (const tf of windows) {
        const window = coin.history!.windows[tf]!;
        reasons.push(`Mínimo ${bottomTimeframeLabel(tf)}: mínimo ${formatPrice(window.low)}, distancia ${percent(window.distance)} (máximo ${cfg.distance}%).`);
      }
    } else {
      for (const { tf, window } of complete) excludedBy.push(`Distancia al mínimo de ${bottomTimeframeLabel(tf)} ${percent(window!.distance)} supera el máximo ${cfg.distance}%.`);
    }
    if (cfg.onlyRecovering) {
      const technical = displaySignalFor(coin, now).status;
      const daily = coin.history?.dailySignal.status;
      if (technical === 'recovering' && daily === 'recovering') reasons.push('Cumple «solo recuperación»: señal técnica y diaria en recuperación.');
      else { excludedBy.push(`Filtro «solo recuperación»: señal técnica ${technical} y señal diaria ${daily ?? 'sin dato'} (se requiere recuperación en ambas).`); ok = false; }
    }
    return ok;
  }

  const isDips = module === 'dips';
  const cfg = isDips ? config.dips : config.pumps;
  const metrics = cfg.metrics;
  let flagsOk = true;
  if (isDips && config.dips.onlyOversold) {
    if (coin.rsi14 === undefined || !Number.isFinite(coin.rsi14)) missingData.push('Sin RSI 14 disponible para el filtro de sobreventa.');
    else if (coin.rsi14 < 30) reasons.push(`RSI 14 ${coin.rsi14.toFixed(1)} < 30 (sobreventa).`);
    else { excludedBy.push(`RSI 14 ${coin.rsi14.toFixed(1)} no está bajo 30.`); flagsOk = false; }
  }
  if (isDips && config.dips.onlyRebounding) {
    const status = displaySignalFor(coin, now).status;
    if (status === 'recovering') reasons.push('Señal técnica en recuperación.');
    else { excludedBy.push(`La señal técnica está en estado ${status}; se requiere recuperación.`); flagsOk = false; }
  }
  if (!metrics.length) {
    missingData.push('Sin períodos activos para comparar.');
    return false;
  }
  if (!(Number.isFinite(cfg.threshold) && cfg.threshold > 0)) {
    excludedBy.push('Umbral no válido: debe ser mayor que 0.');
    return false;
  }
  const triggered = triggeredMetrics(coin, metrics, cfg.threshold, module);
  if (triggered.length) {
    for (const metric of triggered) {
      const value = coin[metricFields[metric]] as number;
      reasons.push(`${isDips ? 'Caída' : 'Subida'} de ${percent(value)} en ${metricLabels[metric]} (umbral ${isDips ? '-' : '+'}${cfg.threshold}%).`);
    }
    return flagsOk;
  }
  for (const metric of metrics) {
    if (metric === 'abnormalVolatility' && !coin.isAbnormalDrop) { excludedBy.push('No marcada como caída atípica 24 h.'); continue; }
    const raw = coin[metricFields[metric]];
    if (typeof raw !== 'number' || !Number.isFinite(raw)) { missingData.push(`Sin dato de ${metricLabels[metric]}.`); continue; }
    excludedBy.push(`${isDips ? 'Caída' : 'Subida'} de ${percent(raw)} en ${metricLabels[metric]} no alcanza el umbral ${isDips ? '-' : '+'}${cfg.threshold}%.`);
  }
  return false;
}

export function evaluateModuleCoin(coin: ProcessedCoin, config: ModuleSelectorConfig): ModuleEvaluation {
  const reasons: string[] = [];
  const excludedBy: string[] = [];
  const missingData: string[] = [];
  let gatesOk = true;
  if (coin.quoteVolume24h < config.minVolumeUSDT) {
    excludedBy.push(`Volumen 24 h ${volume(coin.quoteVolume24h)} USDT inferior al mínimo ${volume(config.minVolumeUSDT)} USDT.`);
    gatesOk = false;
  } else {
    reasons.push(`Volumen 24 h ${volume(coin.quoteVolume24h)} USDT ≥ mínimo ${volume(config.minVolumeUSDT)} USDT.`);
  }
  const query = normalizeSearchQuery(config.searchQuery.trim());
  if (query && !coin.symbol.includes(query)) {
    excludedBy.push(`No coincide con la búsqueda «${config.searchQuery.trim()}».`);
    gatesOk = false;
  }
  if (!isQuoteFresh(coin.priceUpdatedAt, config.now, FRESHNESS_MS.quoteAcrossModules)) {
    const age = ageSeconds(coin.priceUpdatedAt, config.now);
    missingData.push(age === undefined ? 'Sin hora de cotización para verificar frescura.' : `Cotización desactualizada hace ${age} s (máximo ${FRESHNESS_MS.quoteAcrossModules / 1000} s).`);
    gatesOk = false;
  }
  let modulePass = false;
  if (gatesOk) modulePass = evaluateModuleCriteria(coin, config, reasons, excludedBy, missingData);
  return { matches: gatesOk && modulePass, reasons, excludedBy, missingData };
}

export function selectModuleCoins(universe: readonly ProcessedCoin[], config: ModuleSelectorConfig): ModuleSelectorResult {
  const matches: ProcessedCoin[] = [];
  const reasons: Record<string, string[]> = {};
  const excludedBy: Record<string, string[]> = {};
  const missingData: Record<string, string[]> = {};
  for (const coin of universe) {
    const evaluation = evaluateModuleCoin(coin, config);
    reasons[coin.symbol] = evaluation.reasons;
    excludedBy[coin.symbol] = evaluation.excludedBy;
    missingData[coin.symbol] = evaluation.missingData;
    if (!evaluation.matches) continue;
    if (config.module === 'opportunities') {
      const opportunityReasonsList = opportunityReasons(coin, config.opportunities, config.now);
      matches.push({ ...coin, opportunityReasons: opportunityReasonsList });
    } else if (config.module === 'bottoms') {
      const windows = matchingLows(coin.history, config.bottoms.timeframes, config.bottoms.distance);
      matches.push({ ...coin, nearestBottomDistance: Math.min(...windows.map(tf => coin.history!.windows[tf]!.distance)) });
    } else if (config.module === 'dips' || config.module === 'pumps') {
      const cfg = config.module === 'dips' ? config.dips : config.pumps;
      matches.push({ ...coin, triggeredMetrics: triggeredMetrics(coin, cfg.metrics, cfg.threshold, config.module) });
    } else {
      matches.push(coin);
    }
  }
  return { matches, reasons, excludedBy, missingData };
}
