import type { ReactNode } from 'react';
import type { MarketViewTab } from './marketSession';

export function MarketSection({ tab, label, children }: { tab: MarketViewTab; label: string; children: ReactNode }) {
  return <section id={`market-panel-${tab}`} role="tabpanel" aria-labelledby={`market-tab-${tab}`} aria-label={`Submódulo ${label}`} data-market-section={tab} className="min-w-0 space-y-4">
    {children}
  </section>;
}
