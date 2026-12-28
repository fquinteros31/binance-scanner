import { createServer } from 'node:http';
import { once } from 'node:events';
import type { Page } from '@playwright/test';

// Chrome downloads need an actual response stream, rather than a synthetic route.fulfill body.
export async function downloadFixture(page:Page,read:(url:URL)=>Promise<{name:string;type:string;body:Buffer|string}>){
  const server=createServer((request,response)=>{void read(new URL(request.url!,'http://localhost')).then(file=>{
    response.writeHead(200,{'Content-Type':file.type,'Content-Disposition':`attachment; filename="${file.name}"`,'Content-Length':Buffer.byteLength(file.body)});response.end(file.body);
  }).catch(()=>{response.statusCode=404;response.end();});});
  server.listen(0,'127.0.0.1');await once(server,'listening');server.unref();
  const origin=`http://127.0.0.1:${(server.address() as any).port}`;
  // Download requests cannot be synthesized/continued through Chrome's Fetch routing.
  // Keep API metadata mocked, and send download anchors straight to the fixture HTTP stream.
  await page.addInitScript(({origin})=>{
    const rewrite=()=>document.querySelectorAll<HTMLAnchorElement>('a[download][href]').forEach(anchor=>{
      const url=new URL(anchor.href);
      if(url.pathname.startsWith('/api/historical-reports/'))anchor.href=origin+'/download'+url.pathname.slice('/api/historical-reports'.length)+url.search;
    });
    new MutationObserver(rewrite).observe(document,{subtree:true,childList:true,attributes:true,attributeFilter:['href','download']});
  },{origin});
  page.once('close',()=>{server.closeAllConnections();server.close();});
  return origin;
}
