export const cryptoProxyPreset=[
  {symbol:'AGPUBUSDT',ticker:'AGPU',name:'Axe Compute'},
  {symbol:'BMNRBUSDT',ticker:'BMNR',name:'BitMine Immersion Technologies'},
  {symbol:'BNCBUSDT',ticker:'BNC',name:'CEA Industries'},
  {symbol:'COINBUSDT',ticker:'COIN',name:'Coinbase Global'},
  {symbol:'CRCLBUSDT',ticker:'CRCL',name:'Circle Internet Group'},
  {symbol:'CYPHBUSDT',ticker:'CYPH',name:'Cypherpunk Technologies'},
  {symbol:'DJTBUSDT',ticker:'DJT',name:'Trump Media & Technology Group'},
  {symbol:'HOODBUSDT',ticker:'HOOD',name:'Robinhood Markets'},
  {symbol:'IRENBUSDT',ticker:'IREN',name:'IREN Limited'},
  {symbol:'MSTRBUSDT',ticker:'MSTR',name:'Strategy'},
] as const;

export const cryptoProxySymbols=cryptoProxyPreset.map(asset=>asset.symbol);
export const cryptoProxyMetadata=new Map<string,{ticker:string;name:string}>(cryptoProxyPreset.map(asset=>[asset.symbol,asset]));
