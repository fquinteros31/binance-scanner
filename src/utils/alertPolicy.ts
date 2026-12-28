// Política pura de entrega de alertas: la familia decide si existe un evento válido;
// esta función decide los canales (historial, visual, audio, notificación, vibración).
export const DEFAULT_SOUND_COOLDOWN_MS = 10_000;

export type AlertEvent = {
  family: string;
  kind?: string;
  module?: string;
  symbol?: string;
  /** Un evento marcado como caducado no debe existir para el usuario. */
  stale?: boolean;
};

export type AlertPolicySettings = {
  sound: { enabled: boolean; muteAll: boolean };
  notifications: { browserPushEnabled: boolean; vibrateMobile: boolean };
  notificationPermission?: NotificationPermission | 'unsupported' | 'granted';
  /** La familia puede silenciar su propio audio (p. ej. control de sonido de Mercados abiertos). */
  familyAudioEnabled?: boolean;
  /** El evento puede ser solo visual por diseño. */
  soundAllowed?: boolean;
  soundCooldownMs?: number;
};

export type AlertDelivery = {
  record: boolean;
  visual: boolean;
  audio: boolean;
  notification: boolean;
  vibration: boolean;
  suppressedBy: string[];
};

const SUPPRESSION_ORDER = ['muteAll', 'audioDisabled', 'familyAudioDisabled', 'soundNotApplicable', 'soundCooldown', 'notificationsDisabled', 'permissionDenied'];

export function deliveryFor(event: AlertEvent | null | undefined, settings: AlertPolicySettings, now: number, lastSoundAt: number): AlertDelivery {
  if (!event || event.stale) return { record: false, visual: false, audio: false, notification: false, vibration: false, suppressedBy: ['noEvent'] };
  const suppressedBy: string[] = [];
  const muted = settings.sound?.muteAll === true;
  let audio = false;
  if (muted) suppressedBy.push('muteAll');
  else if (settings.sound?.enabled !== true) suppressedBy.push('audioDisabled');
  else if (settings.familyAudioEnabled === false) suppressedBy.push('familyAudioDisabled');
  else if (settings.soundAllowed === false) suppressedBy.push('soundNotApplicable');
  else if (!(now - lastSoundAt >= (settings.soundCooldownMs ?? DEFAULT_SOUND_COOLDOWN_MS))) suppressedBy.push('soundCooldown');
  else audio = true;

  let notification = false, vibration = false;
  if (!muted) {
    if (settings.notifications?.browserPushEnabled !== true) suppressedBy.push('notificationsDisabled');
    else {
      const permission = settings.notificationPermission ?? 'granted';
      if (permission !== 'granted') suppressedBy.push('permissionDenied');
      else { notification = true; vibration = settings.notifications.vibrateMobile === true; }
    }
  }
  suppressedBy.sort((a, b) => SUPPRESSION_ORDER.indexOf(a) - SUPPRESSION_ORDER.indexOf(b));
  return { record: true, visual: true, audio, notification, vibration, suppressedBy };
}
