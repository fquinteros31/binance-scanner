export function simulateSpot(investment: number, entry: number, gainPercent: number, lossPercent: number, costPercent: number) {
  if (![investment, entry, gainPercent, lossPercent, costPercent].every(Number.isFinite) || investment < 0 || entry <= 0 || gainPercent < 0 || lossPercent <= 0 || lossPercent >= 100 || costPercent < 0 || costPercent >= 100) return undefined;
  const cost = costPercent / 100;
  const quantity = investment / (entry * (1 + cost));
  const target = entry * (1 + gainPercent / 100), stop = entry * (1 - lossPercent / 100);
  const profit = quantity * target * (1 - cost) - investment;
  const loss = investment - quantity * stop * (1 - cost);
  return { quantity, target, stop, profit, loss, ratio: loss > 0 ? profit / loss : undefined };
}
