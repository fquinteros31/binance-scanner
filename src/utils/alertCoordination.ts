import type { AlertHistoryInput } from './alertHistory';
import type { AlertEvent } from './alertPolicy';

export const AUDIO_CLAIMS_KEY = 'binance_scanner_audio_claims_v1';
// Ventana amplia para absorber relojes/entrega desfasados entre pestañas; el precio y los motivos separan episodios nuevos.
export const AUDIO_CLAIM_WINDOW_MS = 300_000;
export const ALERT_HISTORY_BUCKET_MS = 60_000;
export type AudioClaim = { duplicate: boolean; coordinated: boolean };

export type AlertIdentityRequest = {
  history?: AlertHistoryInput | AlertHistoryInput[];
  title?: string;
  tag?: string;
};

function histories(request: AlertIdentityRequest): AlertHistoryInput[] {
  return request.history ? (Array.isArray(request.history) ? request.history : [request.history]) : [];
}

function hash(text: string): string {
  let first = 0x811c9dc5, second = 0x9e3779b9;
  for (let index = 0; index < text.length; index++) {
    const code = text.charCodeAt(index);
    first = Math.imul(first ^ code, 16777619);
    second = Math.imul(second ^ code, 2246822519);
  }
  return `${(first >>> 0).toString(16).padStart(8, '0')}${(second >>> 0).toString(16).padStart(8, '0')}`;
}

// Identidad estable entre pestañas: no usa el instante local de detección ni el orden de llegada.
// Incluye familia, módulo, símbolo, episodio, códigos de motivos y precio para separar un episodio nuevo del anterior.
export function alertDeliveryId(event: AlertEvent, request: AlertIdentityRequest = {}): string {
  const items = histories(request).map(input => [
    input.source, input.module ?? '', input.kind ?? '', input.symbol.toUpperCase(), input.episode ?? '',
    [...new Set(input.reasons.map(reason => reason.code))].sort().join(','),
    (input.unusualWindows ?? []).map(window => `${window.period}:${window.direction}:${Number.isFinite(window.change) ? window.change.toFixed(2) : ''}`).sort().join(','),
    typeof input.priceAtTrigger === 'number' && Number.isFinite(input.priceAtTrigger) ? Math.round(input.priceAtTrigger * 1e8) : '',
  ].join('~')).sort();
  const payload = JSON.stringify({
    family: event.family, kind: event.kind ?? '', module: event.module ?? '', symbol: event.symbol?.toUpperCase() ?? '',
    items, fallback: items.length ? '' : `${request.tag ?? ''}|${request.title ?? ''}`,
  });
  return `alert-${hash(payload)}`;
}

// ID estable para una entrada de historial: mismo episodio y minuto comparten ID entre pestañas,
// aunque el reloj de recepción difiera en milisegundos; un episodio posterior o distinto cambia de ID.
export function alertHistoryId(event: AlertEvent, input: AlertHistoryInput): string {
  const anchor = input.quoteAt !== undefined && Number.isFinite(input.quoteAt) ? input.quoteAt : (input.observedAt ?? 0);
  const bucket = Math.floor(anchor / ALERT_HISTORY_BUCKET_MS);
  const price = input.priceAtTrigger !== undefined && Number.isFinite(input.priceAtTrigger) ? Math.round(input.priceAtTrigger * 1e8) : '';
  const payload = JSON.stringify([
    event.family, input.source, input.module ?? '', input.kind ?? '', input.symbol.toUpperCase(), input.episode ?? '',
    [...new Set(input.reasons.map(reason => reason.code))].sort(),
    (input.unusualWindows ?? []).map(window => `${window.period}:${window.direction}`).sort(), price, bucket,
  ]);
  return `alert-${hash(payload)}`;
}

function storage(): Storage | null {
  try { return typeof localStorage === 'undefined' ? null : localStorage; } catch { return null; }
}

export function alertCoordinationAvailable(): boolean {
  const store = storage();
  if (!store) return false;
  const probe = 'binance_scanner_coordination_probe';
  try {
    const previous = store.getItem(probe);
    store.setItem(probe, '1');
    if (previous === null) store.removeItem(probe);
    return true;
  } catch { return false; }
}

// Reclamo local por episodio: la primera pestaña gana el audio; la otra conserva historial y aviso visual.
// Si localStorage no está disponible, devuelve coordinated=false para que la interfaz avise que dos pestañas pueden sonar.
export function claimAudioDelivery(id: string, now = Date.now()): AudioClaim {
  const store = storage();
  if (!store) return { duplicate: false, coordinated: false };
  try {
    const raw = store.getItem(AUDIO_CLAIMS_KEY);
    const claims: Record<string, number> = {};
    if (raw) {
      try {
        const parsed = JSON.parse(raw) as unknown;
        if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
          for (const [key, value] of Object.entries(parsed)) {
            if (typeof value === 'number' && Number.isFinite(value) && Math.abs(now - value) < AUDIO_CLAIM_WINDOW_MS) claims[key] = value;
          }
        }
      } catch { /* Reclamos dañados: se reemplazan por un mapa vacío. */ }
    }
    if (claims[id] !== undefined) return { duplicate: true, coordinated: true };
    claims[id] = now;
    const kept = Object.entries(claims).sort((a, b) => b[1] - a[1]).slice(0, 80);
    store.setItem(AUDIO_CLAIMS_KEY, JSON.stringify(Object.fromEntries(kept)));
    return { duplicate: false, coordinated: true };
  } catch {
    return { duplicate: false, coordinated: false };
  }
}
