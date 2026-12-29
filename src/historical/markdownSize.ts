// Count the actual UTF-8 bytes, including repeated headings, in every file.
export const historicalFileByteLimit=10*1024*1024;
const encoder=new TextEncoder();
export const markdownBytes=(text:string)=>encoder.encode(text).length;
export const reportPartLabel=(index:number)=>String(index).padStart(6,'0');

type Output={open:(index:number,header:string)=>Promise<void>;write:(text:string)=>Promise<void>;close:()=>Promise<void>};
export class MarkdownSizeWriter{
  private index=0;
  private bytes=0;
  private header='';
  private symbol='';
  private section='';
  private table='';
  private fragments:string[]=[];
  private pendingBytes=0;
  private hasContent=false;
  constructor(private output:Output,private limit=historicalFileByteLimit){
    if(!Number.isSafeInteger(limit)||limit<=0)throw new Error('Tamaño de archivo inválido');
  }
  private async flush(){if(this.fragments.length){await this.output.write(this.fragments.join(''));this.fragments=[];this.pendingBytes=0;}}
  private rowLimitError(size:number,line:string){
    const preview=line.trim().slice(0,120);
    return new Error(`Una fila supera el tamaño máximo del archivo (${size} B > ${this.limit} B). Reduce el intervalo o la longitud de la fila; inicio: ${preview}${line.trim().length>120?'…':''}`);
  }
  private async open(continuation=''){
    const header=this.header.replace(/^(# .*?)(\s[—-])\s*Parte .*$/m,(_,title,dash)=>`${title}${dash} Parte ${reportPartLabel(++this.index)}`)+'\n'+continuation;
    this.bytes=markdownBytes(header);this.hasContent=false;
    if(this.bytes>=this.limit)throw new Error(`Los encabezados superan el tamaño máximo del archivo (${this.bytes} B >= ${this.limit} B). Acorta el encabezado o aumenta el límite.`);
    await this.output.open(this.index,header);
  }
  async start(header:string){this.header=header;await this.open();}
  async append(text:string){
    if(!this.index)throw new Error('Falta el encabezado del reporte');
    const lines=text.match(/[^\n]*\n|[^\n]+$/g)??[];
    for(let i=0;i<lines.length;i++){
      let line=lines[i];
      const heading=line.startsWith('|')&&/^\|[\s:|-]+\|\s*$/.test((lines[i+1]??'').trim());
      if(heading)line+=lines[++i]; // Keep a table's heading and separator together.
      const size=markdownBytes(line);
      // Only carry context needed by this line; a new section supplies its own.
      const newSymbol=line.startsWith('## '),newSection=line.startsWith('### ');
      const continuation=[newSymbol?'':this.symbol,newSymbol||newSection?'':this.section,
        !newSymbol&&!newSection&&!heading&&line.startsWith('|')?this.table:''].filter(Boolean).join('');
      if(this.bytes+size>this.limit){
        if(!this.hasContent)throw this.rowLimitError(size,line);
        await this.flush();await this.output.close();await this.open(continuation);
      }
      if(this.bytes+size>this.limit)throw this.rowLimitError(size,line);
      if(newSymbol){this.symbol=line;this.section='';this.table='';}
      else if(newSection){this.section=line;this.table='';}
      if(heading)this.table=line;
      this.fragments.push(line);this.bytes+=size;this.pendingBytes+=size;this.hasContent=true;
      if(this.pendingBytes>=128*1024)await this.flush();
    }
  }
  async finish(){await this.flush();await this.output.close();}
}
