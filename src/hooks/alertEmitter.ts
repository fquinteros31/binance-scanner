import type { AlertHistoryInput } from '../utils/alertHistory';
import type { AlertDelivery, AlertEvent } from '../utils/alertPolicy';
import type { SoundTone } from '../types';

export type AlertDeliveryRequest = {
  title?: string; body?: string; tag?: string; tone?: SoundTone; volume?: number;
  familyAudioEnabled?: boolean; soundAllowed?: boolean; replaceAudio?: boolean;
  recordOnly?: string[]; history?: AlertHistoryInput | AlertHistoryInput[];
};
export type DeliverAlert = (event: AlertEvent, request?: AlertDeliveryRequest) => AlertDelivery;
