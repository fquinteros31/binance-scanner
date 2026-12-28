import type { UnusualReading } from './unusual';

export type UnusualAlertMode='both'|'up'|'down'|'off';
export const unusualModeLabels:Record<UnusualAlertMode,string>={both:'Avisar subidas y bajadas',up:'Avisar solo subidas',down:'Avisar solo bajadas',off:'No avisar inusuales'};
export const validUnusualMode=(value:unknown):value is UnusualAlertMode=>value==='both'||value==='up'||value==='down'||value==='off';

export function unusualForMode(reading:UnusualReading|undefined,mode:UnusualAlertMode):UnusualReading|undefined{
  if(!reading)return reading;
  const allowed=mode==='both'?reading.windows:mode==='off'?[]:reading.windows.filter(w=>w.direction===mode);
  const events=allowed.filter(w=>w.unusual);
  return {...reading,events,maxRatio:allowed.length?Math.max(...allowed.map(w=>w.ratio)):0};
}
