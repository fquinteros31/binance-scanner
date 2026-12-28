import type { GeneratedHistoricalFile } from './types';

const encoder=new TextEncoder();
const table=(()=>{const values=new Uint32Array(256);for(let n=0;n<256;n++){let c=n;for(let k=0;k<8;k++)c=(c&1)?0xedb88320^(c>>>1):c>>>1;values[n]=c>>>0;}return values;})();
const crc32=(data:Uint8Array)=>{let crc=0xffffffff;for(const byte of data)crc=table[(crc^byte)&0xff]^(crc>>>8);return (crc^0xffffffff)>>>0;};
const header=(length:number)=>new Uint8Array(length);
const u16=(view:DataView,offset:number,value:number)=>view.setUint16(offset,value,true);
const u32=(view:DataView,offset:number,value:number)=>view.setUint32(offset,value,true);
const dosDateTime=(date=new Date())=>({time:(date.getHours()<<11)|(date.getMinutes()<<5)|(date.getSeconds()>>1),date:((date.getFullYear()-1980)<<9)|((date.getMonth()+1)<<5)|date.getDate()});

export function historicalZip(files:GeneratedHistoricalFile[]){
  const pieces:BlobPart[]=[],central:Uint8Array[]=[];let offset=0,centralSize=0;const stamp=dosDateTime();
  for(const file of files){const name=encoder.encode(file.name),data=encoder.encode(file.content),crc=crc32(data),local=header(30),lv=new DataView(local.buffer);u32(lv,0,0x04034b50);u16(lv,4,20);u16(lv,6,0x0800);u16(lv,8,0);u16(lv,10,stamp.time);u16(lv,12,stamp.date);u32(lv,14,crc);u32(lv,18,data.length);u32(lv,22,data.length);u16(lv,26,name.length);u16(lv,28,0);
    const directory=header(46),dv=new DataView(directory.buffer);u32(dv,0,0x02014b50);u16(dv,4,20);u16(dv,6,20);u16(dv,8,0x0800);u16(dv,10,0);u16(dv,12,stamp.time);u16(dv,14,stamp.date);u32(dv,16,crc);u32(dv,20,data.length);u32(dv,24,data.length);u16(dv,28,name.length);u16(dv,30,0);u16(dv,32,0);u16(dv,34,0);u16(dv,36,0);u32(dv,38,0);u32(dv,42,offset);pieces.push(local,name,data);central.push(directory,name);offset+=local.length+name.length+data.length;centralSize+=directory.length+name.length;
  }
  if(offset+centralSize>0xffffffff||files.length>0xffff)throw new Error('El conjunto supera el tamaño admitido por ZIP. Descarga las partes por separado.');
  pieces.push(...central);const end=header(22),ev=new DataView(end.buffer);u32(ev,0,0x06054b50);u16(ev,4,0);u16(ev,6,0);u16(ev,8,files.length);u16(ev,10,files.length);u32(ev,12,centralSize);u32(ev,16,offset);u16(ev,20,0);pieces.push(end);return new Blob(pieces,{type:'application/zip'});
}
