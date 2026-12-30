import { createServer } from 'node:http';
import { readFile } from 'node:fs/promises';
import { fixture } from './maintenance-fixture.mjs';
import { png } from './synthetic-photo.mjs';

const f=fixture();
const assets=new Set(['maintenance-cycle-console.mjs','maintenance-cycle-scope.mjs',
  'maintenance-cycle-editor.mjs','maintenance-cycle-progress.mjs','phase-file-availability.mjs','app.css']);
const server=createServer(async (req,res)=>{
  const url=new URL(req.url,'http://127.0.0.1');
  const send=(status,body,type='application/json')=>{
    res.writeHead(status,{'Content-Type':type,'Cache-Control':'no-store','X-Content-Type-Options':'nosniff'});
    res.end(type==='application/json'?JSON.stringify(body):body);
  };
  try {
    if (req.method==='GET' && (url.pathname==='/' || url.pathname==='/browser-harness.mjs')) {
      const file=url.pathname==='/'?'maintenance-browser.html':'maintenance-browser.mjs';
      return send(200,await readFile(new URL(file,import.meta.url)),url.pathname==='/'?'text/html; charset=utf-8':'text/javascript');
    }
    if (req.method==='GET' && url.pathname.startsWith('/assets/')) {
      const file=url.pathname.slice(8);
      if (!assets.has(file)) return send(404,{error:'Not found'});
      return send(200,await readFile(new URL('../web-v3/assets/'+file,import.meta.url)),
        file.endsWith('.css')?'text/css':'text/javascript');
    }
    let body='';
    for await (const chunk of req) {
      body+=chunk;
      if (body.length>65536) return send(413,{error:'Request too large'});
    }
    if (url.pathname==='/__test/rep/route' && req.method==='GET')
      return send(200,await f.rep.request('/api/rep/today-route'));
    if (url.pathname==='/__test/rep/start' && req.method==='POST') {
      const data=JSON.parse(body);
      const location={latitude:30,longitude:31,accuracy:5,updatedAt:new Date().toISOString()};
      return send(200,await f.rep.request('/api/rep/machines/'+data.cardId+'/start-work',{
        method:'POST',body:{visitUuid:data.visitUuid,location}}));
    }
    if (url.pathname==='/__test/rep/submit' && req.method==='POST') {
      const data=JSON.parse(body);
      const card=f.rep.workflow.route(2).find(c=>c.card_id===data.cardId);
      if (!card) return send(403,{error:'Card unavailable'});
      const visit={...f.visit(data.cardId),visitUuid:data.visitUuid,machineCode:card.machine_code};
      const result=await f.rep.request('/api/rep/sync-visit',{method:'POST',body:{
        visit:JSON.stringify(visit),files:[{fieldname:'beforePhoto',buffer:png(10)},{fieldname:'afterPhoto',buffer:png(20)}]}});
      if (data.loseResponse) return send(503,{error:'Simulated response loss after commit'});
      return send(200,result);
    }
    if (url.pathname.startsWith('/api/')) {
      if (url.pathname.endsWith('/content') && req.method==='GET') {
        const response=await f.api.authorizedFetch(url.pathname);
        return send(200,Buffer.from(await response.arrayBuffer()),response.headers.get('content-type'));
      }
      const result=await f.api.request(url.pathname+url.search,{method:req.method,body:body||undefined});
      return send(200,result);
    }
    return send(404,{error:'Not found'});
  } catch(error) {
    return send(error.status||500,{error:{message:error.message}});
  }
});
server.listen(Number(process.env.MADAR_PHASE_TEST_PORT||0),'127.0.0.1',()=>{
  process.stdout.write('TEST_ONLY http://127.0.0.1:'+server.address().port+'\n');
});
for (const signal of ['SIGINT','SIGTERM']) process.on(signal,()=>server.close(()=>{f.db.close();process.exit(0);}));
