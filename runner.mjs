import {createServer} from 'node:http';
import {once} from 'node:events';
import {chromium} from 'playwright-core';

// Independent shop implementation. No requirement model or expected values are available here.
function checkout(build,subtotal){
  const qualifies=build==='checkout-1'?subtotal>1000:subtotal>=1000;
  return {delivery:qualifies?0:build==='checkout-3'?75:50};
}
const form='<title>Test checkout</title><form action="/quote"><label>Subtotal<input name="subtotal" type="number" required min="0"></label><button>Calculate</button></form>';
function shop(build){
  return createServer((req,res)=>{
    const url=new URL(req.url,'http://localhost');
    if(req.method!=='GET'||!['/','/quote','/api'].includes(url.pathname)){res.writeHead(404);res.end();return;}
    if(url.pathname==='/'){res.end(form);return;}
    const input=url.searchParams.get('subtotal');
    if(!/^\d{1,7}$/.test(input)){res.writeHead(422);res.end();return;}
    const result=checkout(build,Number(input));
    if(url.pathname==='/api'){
      res.writeHead(200,{'Content-Type':'application/json'});
      res.end(JSON.stringify(result));
    }else res.end(form+'<output>Delivery charge '+result.delivery+'</output>');
  });
}

process.once('message',async ({method,build,inputs})=>{
  if(!['checkout-1','checkout-2','checkout-3'].includes(build)||!['API','Browser'].includes(method)||
    !Array.isArray(inputs)||inputs.length>24||inputs.some(n=>!Number.isSafeInteger(n)||n<0||n>1000000))throw Error('Unsupported test');
  const server=shop(build);
  server.listen(0,'127.0.0.1');
  await once(server,'listening');
  const origin='http://127.0.0.1:'+server.address().port;
  let browser,page;
  try{
    if(method==='Browser'){
      browser=await chromium.launch({chromiumSandbox:true,timeout:9000,...(process.env.BRIEFREADY_CHROME?
        {executablePath:process.env.BRIEFREADY_CHROME}:{channel:'chrome'})});
      page=await browser.newPage({serviceWorkers:'block'});
      page.setDefaultTimeout(3500);
      await page.route('**/*',route=>{
        const url=new URL(route.request().url());
        return url.origin===origin&&['/','/quote'].includes(url.pathname)&&route.request().method()==='GET'?route.continue():route.abort();
      });
      await page.goto(origin);
    }
    const results=[];
    for(const input of inputs){
      const start=performance.now();
      let delivery,status;
      if(page){
        await page.getByLabel('Subtotal').fill(String(input));
        const next=page.waitForResponse(origin+'/quote?subtotal='+input);
        await page.getByRole('button',{name:'Calculate'}).click();
        status=(await next).status();
        const output=page.locator('output');
        await output.waitFor({state:'visible'});
        const match=/^Delivery charge (\d+)$/.exec(await output.innerText());
        if(!match)throw Error('Unexpected output');
        delivery=Number(match[1]);
      }else{
        const response=await fetch(origin+'/api?subtotal='+input,{redirect:'error',signal:AbortSignal.timeout(2500)});
        status=response.status;
        delivery=(await response.json()).delivery;
      }
      results.push({delivery,status,ms:Math.round(performance.now()-start)});
    }
    process.send(results);
  }finally{
    await browser?.close();
    server.close();
    process.disconnect();
  }
});
