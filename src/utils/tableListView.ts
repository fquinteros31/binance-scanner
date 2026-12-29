export type TableListViewMode = 'table' | 'list';

export const readStoredViews = (storageKey: string): Record<string, string> => {
  try {
    const value = JSON.parse(localStorage.getItem(storageKey) ?? '{}');
    return value && typeof value === 'object' ? value as Record<string, string> : {};
  } catch {
    return {};
  }
};

export const initialListView = (storageKey: string, key: string): TableListViewMode => {
  const saved = readStoredViews(storageKey)[key];
  if (saved === 'table' || saved === 'list') return saved;
  return typeof window !== 'undefined' && window.matchMedia('(max-width: 639px)').matches ? 'list' : 'table';
};

export const saveListView = (storageKey: string, key: string, mode: TableListViewMode) => {
  try {
    localStorage.setItem(storageKey, JSON.stringify({ ...readStoredViews(storageKey), [key]: mode }));
  } catch {
    // La preferencia de vista es opcional.
  }
};
