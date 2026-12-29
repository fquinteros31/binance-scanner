import { readPreference, writePreference } from '../services/preferences';

export type TableListViewMode = 'table' | 'list';

export const readStoredViews = (storageKey: string): Record<string, string> => readPreference(storageKey, value => value && typeof value === 'object' && !Array.isArray(value) ? value as Record<string, string> : undefined, {});

export const initialListView = (storageKey: string, key: string): TableListViewMode => {
  const saved = readStoredViews(storageKey)[key];
  if (saved === 'table' || saved === 'list') return saved;
  return typeof window !== 'undefined' && window.matchMedia('(max-width: 639px)').matches ? 'list' : 'table';
};

export const saveListView = (storageKey: string, key: string, mode: TableListViewMode) => { writePreference(storageKey, { ...readStoredViews(storageKey), [key]: mode }); };
