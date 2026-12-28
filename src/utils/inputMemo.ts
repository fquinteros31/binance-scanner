// Per-symbol memoization. The caller supplies time too, so freshness still expires on schedule.
export class InputMemo {
  private entries=new Map<string,{inputs:readonly unknown[];value:unknown}>();
  constructor(private onRead?:(reused:boolean)=>void,private limit=500) {}
  clear(){this.entries.clear();}
  get<T>(key:string,inputs:readonly unknown[],calculate:()=>T):T {
    const previous=this.entries.get(key);
    if(previous&&inputs.length===previous.inputs.length&&inputs.every((input,index)=>Object.is(input,previous.inputs[index]))){
      this.onRead?.(true);return previous.value as T;
    }
    this.onRead?.(false);
    const value=calculate();this.entries.set(key,{inputs,value});
    if(this.entries.size>this.limit)this.entries.delete(this.entries.keys().next().value!);
    return value;
  }
}
