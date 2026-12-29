// Regular NYSE calendar rules. America/New_York supplies DST. Unexpected closures/halts cannot be inferred.
export const calendarSource = 'https://www.nyse.com/trade/hours-calendars';
const holidays = new Set([
  '2026-01-01','2026-01-19','2026-02-16','2026-04-03','2026-05-25','2026-06-19','2026-07-03','2026-09-07','2026-11-26','2026-12-25',
  '2027-01-01','2027-01-18','2027-02-15','2027-03-26','2027-05-31','2027-06-18','2027-07-05','2027-09-06','2027-11-25','2027-12-24',
  '2028-01-17','2028-02-21','2028-04-14','2028-05-29','2028-06-19','2028-07-04','2028-09-04','2028-11-23','2028-12-25',
]);
const early = new Set(['2026-11-27','2026-12-24','2027-11-26','2028-07-03','2028-11-24']);
function observed(year:number,month:number,day:number){const d=new Date(Date.UTC(year,month,day)),w=d.getUTCDay();if(w===6)d.setUTCDate(day-1);if(w===0)d.setUTCDate(day+1);return d.toISOString().slice(0,10);}
function nthWeekday(year:number,month:number,weekday:number,n:number){const d=new Date(Date.UTC(year,month,1));d.setUTCDate(1+(weekday-d.getUTCDay()+7)%7+(n-1)*7);return d.toISOString().slice(0,10);}
function lastMonday(year:number,month:number){const d=new Date(Date.UTC(year,month+1,0));d.setUTCDate(d.getUTCDate()-(d.getUTCDay()+6)%7);return d.toISOString().slice(0,10);}
function easter(year:number){const a=year%19,b=Math.floor(year/100),c=year%100,d=Math.floor(b/4),e=b%4,f=Math.floor((b+8)/25),g=Math.floor((b-f+1)/3),h=(19*a+b-d-g+15)%30,i=Math.floor(c/4),k=c%4,l=(32+2*e+2*i-h-k)%7,m=Math.floor((a+11*h+22*l)/451),month=Math.floor((h+l-7*m+114)/31)-1,day=(h+l-7*m+114)%31+1;return new Date(Date.UTC(year,month,day));}
function calendar(year:number){const h=new Set<string>();h.add(observed(year,0,1));h.add(nthWeekday(year,0,1,3));h.add(nthWeekday(year,1,1,3));const good=easter(year);good.setUTCDate(good.getUTCDate()-2);h.add(good.toISOString().slice(0,10));h.add(lastMonday(year,4));h.add(observed(year,5,19));h.add(observed(year,6,4));h.add(nthWeekday(year,8,1,1));h.add(nthWeekday(year,10,4,4));h.add(observed(year,11,25));return h;}
function previousDate(date:string){const d=new Date(`${date}T12:00:00Z`);d.setUTCDate(d.getUTCDate()-1);return d.toISOString().slice(0,10);}
function nextDate(date:string){const d=new Date(`${date}T12:00:00Z`);d.setUTCDate(d.getUTCDate()+1);return d.toISOString().slice(0,10);}
function earlyCalendar(year:number){
  const days=new Set<string>([nextDate(nthWeekday(year,10,4,4))]); // Friday after Thanksgiving.
  const julyEve=previousDate(observed(year,6,4));
  const christmasEve=`${year}-12-24`;
  for(const date of [julyEve,christmasEve]){const d=new Date(`${date}T12:00:00Z`);if(d.getUTCDay()>0&&d.getUTCDay()<6&&!calendar(year).has(date))days.add(date);}
  return days;
}
const formatter = new Intl.DateTimeFormat('en-CA', { timeZone: 'America/New_York', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hourCycle: 'h23', weekday: 'short' });
const cache = new Map<number, ReturnType<typeof calculate>>();
function calculate(time: number) {
  const p = Object.fromEntries(formatter.formatToParts(time).map(x => [x.type, x.value]));
  const date = `${p.year}-${p.month}-${p.day}`, minute = +p.hour * 60 + +p.minute;
  const known = +p.year >= 2020 && +p.year <= 2100;
  const weekend = ['Sat', 'Sun'].includes(p.weekday);
  const explicitHoliday = holidays.has(date), ruleHoliday = calendar(+p.year).has(date);
  const explicitEarly = early.has(date), ruleEarly = earlyCalendar(+p.year).has(date);
  const businessDay = !weekend && !explicitHoliday && !ruleHoliday;
  const closeMinute = explicitEarly || ruleEarly ? 780 : 960;
  const calendarBasis = !known ? 'unknown' : weekend ? 'weekend' : explicitHoliday || explicitEarly ? 'explicit' : 'rule';
  const regular = known && businessDay && minute >= 570 && minute < closeMinute;
  return { date, minute, closeMinute, known, regular, businessDay, calendarBasis, label: !known ? 'Calendario sin verificar' : !businessDay ? 'Fin de semana / feriado EE. UU.' : regular ? 'Sesión regular EE. UU.' : minute < 570 ? 'Antes de apertura EE. UU.' : 'Después de cierre EE. UU.' };
}
export function usSession(time: number) {
  const minute = Math.floor(time / 60_000);
  let result = cache.get(minute);
  if (!result) { result = calculate(time); if (cache.size > 6000) cache.clear(); cache.set(minute, result); }
  return result;
}
