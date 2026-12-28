import type { ScannerModule, SoundConfig } from '../types';

export type AlarmProperty = 'dipAlarmEnabled' | 'pumpAlarmEnabled' | 'bottomAlarmEnabled' | 'opportunityAlarmEnabled' | 'paceAlarmEnabled';

// Tabla única módulo → propiedad de SoundConfig, usada al leer, escribir y migrar.
export const ALARM_PROPERTY: Record<ScannerModule, AlarmProperty> = {
  dips: 'dipAlarmEnabled',
  pumps: 'pumpAlarmEnabled',
  bottoms: 'bottomAlarmEnabled',
  opportunities: 'opportunityAlarmEnabled',
  pace: 'paceAlarmEnabled',
};

export function alarmEnabled(sound: SoundConfig, module: ScannerModule): boolean {
  if (module === 'pace') return sound.paceAlarmEnabled ?? sound.opportunityAlarmEnabled ?? true;
  const value = sound[ALARM_PROPERTY[module]];
  return value ?? true;
}

// Migración: las preferencias antiguas no tienen paceAlarmEnabled; heredan de Oportunidades una sola vez.
export function migrateSavedAlarm(raw: Partial<SoundConfig> | null | undefined): { paceAlarmEnabled: boolean; opportunityAlarmEnabled: boolean } {
  return {
    opportunityAlarmEnabled: raw?.opportunityAlarmEnabled ?? true,
    paceAlarmEnabled: raw?.paceAlarmEnabled ?? raw?.opportunityAlarmEnabled ?? true,
  };
}
