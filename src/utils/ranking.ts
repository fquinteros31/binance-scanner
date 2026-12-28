import type { Momentum } from './momentum';
import type { DecisionState } from './entry';
export const intensity = (value?: number, half = .5) => value === undefined || !Number.isFinite(value) ? undefined : Math.round(100 * Math.max(0, value) / (Math.max(0, value) + half));
export const paceScore = (range?: number) => intensity(range);
export const unusualScore = (ratio?: number) => intensity(ratio, 1);
export const decisionScore = (state?: DecisionState) => state ? ({ confirmed: 100, waiting: 50, extended: 20, invalidated: 0, unavailable: undefined })[state] : undefined;
export const momentumScore = (m?: Momentum) => m?.net === undefined ? undefined : Math.round((intensity(Math.max(0, m.net), 1) ?? 0) * Math.max(0, Math.min(1, m.efficiency ?? 0)));
