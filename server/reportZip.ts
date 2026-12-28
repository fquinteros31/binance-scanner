import { createReadStream } from 'node:fs';
import type { ServerResponse } from 'node:http';

const crcTable=Array.from({length:256},(_,n)=>{let crc=n;for(let i=0;i<8;i++)crc=crc&1?0xedb88320^(crc>>>1):crc>>>1;return crc>>>0;});
const stamp=(date:Date)=>({time:(date.getHours()<<11)|(date.getMinutes()<<5)|(date.getSeconds()>>1),date:((date.getFullYear()-1980)<<9)|((date.getMonth()+1)<<5)|date.getDate()});
export async function streamReportZip(response:ServerResponse,files:{file:string;name:string;bytes:number}[]){
  if(files.length>65535||files.reduce((n,f)=>n+f.bytes+Buffer.byteLength(f.name)*2+100,22)>0xffffffff)throw new Error('El lote supera el límite ZIP de 4 GB; descarga los archivos por separado');
  const write=async(chunk:Buffer)=>{if(response.destroyed)throw new Error('Descarga cancelada');if(!response.write(chunk))await new Promise<void>((resolve,reject)=>{
    const cleanup=()=>{response.off('drain',drain);response.off('close',close);response.off('error',error);};
    const drain=()=>{cleanup();resolve();},close=()=>{cleanup();reject(new Error('Descarga cancelada'));},error=(cause:Error)=>{cleanup();reject(cause);};
    response.once('drain',drain);response.once('close',close);response.once('error',error);
  });};
  const central:Buffer[]=[];let offset=0;const date=stamp(new Date());
  for(const file of files){
    const name=Buffer.from(file.name),local=Buffer.alloc(30);local.writeUInt32LE(0x04034b50);local.writeUInt16LE(20,4);local.writeUInt16LE(0x0808,6);local.writeUInt16LE(date.time,10);local.writeUInt16LE(date.date,12);local.writeUInt16LE(name.length,26);
    await write(local);await write(name);let crc=0xffffffff,bytes=0;
    for await(const raw of createReadStream(file.file)){
      const chunk=raw as Buffer;for(const byte of chunk)crc=crcTable[(crc^byte)&0xff]^(crc>>>8);bytes+=chunk.length;await write(chunk);
    }
    crc=(crc^0xffffffff)>>>0;if(bytes!==file.bytes)throw new Error('El archivo cambió durante la descarga');
    const descriptor=Buffer.alloc(16);descriptor.writeUInt32LE(0x08074b50);descriptor.writeUInt32LE(crc,4);descriptor.writeUInt32LE(bytes,8);descriptor.writeUInt32LE(bytes,12);await write(descriptor);
    const entry=Buffer.alloc(46);entry.writeUInt32LE(0x02014b50);entry.writeUInt16LE(20,4);entry.writeUInt16LE(20,6);entry.writeUInt16LE(0x0808,8);entry.writeUInt16LE(date.time,12);entry.writeUInt16LE(date.date,14);entry.writeUInt32LE(crc,16);entry.writeUInt32LE(bytes,20);entry.writeUInt32LE(bytes,24);entry.writeUInt16LE(name.length,28);entry.writeUInt32LE(offset,42);central.push(entry,name);offset+=local.length+name.length+bytes+descriptor.length;
  }
  const centralSize=central.reduce((n,chunk)=>n+chunk.length,0);for(const chunk of central)await write(chunk);
  const end=Buffer.alloc(22);end.writeUInt32LE(0x06054b50);end.writeUInt16LE(files.length,8);end.writeUInt16LE(files.length,10);end.writeUInt32LE(centralSize,12);end.writeUInt32LE(offset,16);await write(end);response.end();
}
