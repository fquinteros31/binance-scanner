const zone='America/Santiago';
const formatter=new Intl.DateTimeFormat('en-CA',{timeZone:zone,year:'numeric',month:'2-digit',day:'2-digit',hour:'2-digit',minute:'2-digit',second:'2-digit',hourCycle:'h23'});
const parts=(time:number)=>Object.fromEntries(formatter.formatToParts(time).map(p=>[p.type,p.value]));
export const chileDate=(time:number)=>{const p=parts(time);return `${p.year}-${p.month}-${p.day}`;};
export const chileTime=(time:number,seconds=true)=>{const p=parts(time);return `${p.hour}:${p.minute}${seconds?`:${p.second}`:''}`;};
export const chileOffset=(time:number)=>{const p=parts(time),asUTC=Date.UTC(+p.year,+p.month-1,+p.day,+p.hour,+p.minute,+p.second);const minutes=Math.round((asUTC-Math.floor(time/1000)*1000)/60000);return `UTC${minutes>=0?'+':'−'}${String(Math.floor(Math.abs(minutes)/60)).padStart(2,'0')}:${String(Math.abs(minutes)%60).padStart(2,'0')}`;};
export function chileToUtc(date:string,time:string){const [y,m,d]=date.split('-').map(Number),[h,minute,second=0]=time.split(':').map(Number),wanted=Date.UTC(y,m-1,d,h,minute,second);let guess=wanted;for(let i=0;i<4;i++){const p=parts(guess),shown=Date.UTC(+p.year,+p.month-1,+p.day,+p.hour,+p.minute,+p.second);guess+=wanted-shown;}return guess;}
export function validChileLocal(date:string,time:string){const normalized=time.length===5?`${time}:00`:time,utc=chileToUtc(date,normalized);return chileDate(utc)===date&&chileTime(utc)===normalized;}
export const addDays=(date:string,days:number)=>{const [y,m,d]=date.split('-').map(Number),v=new Date(Date.UTC(y,m-1,d+days));return v.toISOString().slice(0,10);};
export const compareDate=(a:string,b:string)=>a.localeCompare(b);
export const datesBetween=(start:string,end:string)=>{const out:string[]=[];for(let d=start;d<=end;d=addDays(d,1))out.push(d);return out;};
export const weekday=(date:string)=>new Date(`${date}T12:00:00Z`).getUTCDay();
export const compactDate=(date:string)=>date.replaceAll('-','');
export const compactChileHour=(time:number)=>`h${chileTime(time,false).replace(':','')}`;
export const displayDate=(date:string)=>date.split('-').reverse().join('/');
export const utcLabel=(time:number)=>new Date(time).toISOString().replace('T',' ').replace('.000Z',' UTC');
