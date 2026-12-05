import { createServer } from 'node:http';
import { readFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { timingSafeEqual } from 'node:crypto';
import { Store, runSummary as summary } from './store.js';
import { Session, loadPlayers, PLAYER_IDS } from './session.js';
import { BaselineAdapter, configuredAdapter, HTTPAdapter } from './adapters.js';
import { analyzeRun, interpretRun } from './research.js';

const root=new URL('../../web/dist/',import.meta.url);
const send=(res,status,value)=>res.writeHead(status,{'Content-Type':'application/json','Cache-Control':'no-store'}).end(JSON.stringify(value));
function authorized(req,token) {
  if(!token)return true;
  const provided=Buffer.from(req.headers.authorization||''),expected=Buffer.from(`Bearer ${token}`);
  return provided.length===expected.length&&timingSafeEqual(provided,expected);
}
async function body(req) {
  let data='';for await(const chunk of req){data+=chunk;if(Buffer.byteLength(data)>16384)throw Error('Request too large');}
  return JSON.parse(data||'{}');
}

export async function createService({directory=process.env.DATA_DIR||'data',env=process.env}={}) {
  const store=new Store(directory);let active=null,starting=false,researching=false,runPromise=null;
  // A process restart cannot silently label an interrupted model run as completed.
  for(const r of await store.list('runs')) {
    if(['running','reflecting','ready'].includes(r.status)) {r.status='interrupted';r.error='Runner restarted before completion';await store.put('runs',r.id,r);}
    await store.put('summaries',r.id,summary(r));
  }
  const server=createServer(async(req,res)=>{
    try {
      const url=new URL(req.url,'http://runner');
      if(url.pathname==='/healthz')return send(res,200,{ok:true});
      if(url.pathname.startsWith('/api/')) {
        if(!authorized(req,env.RUNNER_TOKEN))return send(res,401,{error:'Runner token required'});
        if(req.headers.origin&&req.headers.origin!==`http://${req.headers.host}`&&req.headers.origin!==`https://${req.headers.host}`)return send(res,403,{error:'Cross-origin requests are not allowed'});
        if(url.pathname==='/api/config'&&req.method==='GET')return send(res,200,{modelConfigured:!!env.MODEL_ENDPOINT,researchConfigured:!!env.MODEL_ENDPOINT&&env.MODEL_PROTOCOL!=='flue',model:env.MODEL_NAME||null,busy:!!active||starting,researching});
        if(url.pathname==='/api/players'&&req.method==='GET')return send(res,200,await loadPlayers(store,{},url.searchParams.get('mode')==='baseline'?'baseline-roster':'roster'));
        if(url.pathname==='/api/runs'&&req.method==='GET')return send(res,200,(await store.list('summaries')).sort((a,b)=>b.createdAt.localeCompare(a.createdAt)));
        if(url.pathname==='/api/runs'&&req.method==='POST') {
          if(active||starting)return send(res,409,{error:'This runner already has an active campaign'});
          starting=true;
          try {
            const input=await body(req);
            if(!['baseline','model'].includes(input.mode))return send(res,400,{error:'Choose baseline or model mode'});
            const adapter=input.mode==='baseline'?new BaselineAdapter():configuredAdapter(env);
            const rosterKey=input.mode==='baseline'?'baseline-roster':'roster';
            const players=await loadPlayers(store,input.personas||{},rosterKey),adapters={};
            if(input.mode==='model'&&env.PLAYER_MODELS) {
              const models=JSON.parse(env.PLAYER_MODELS);
              for(const id of PLAYER_IDS)if(models[id])adapters[id]=new HTTPAdapter({url:env.MODEL_ENDPOINT,token:env.MODEL_API_KEY||'',protocol:env.MODEL_PROTOCOL||'gateway',model:models[id]});
            }
            active=new Session({store,players,adapter,adapters,seed:input.seed??0,maxDecisions:input.maxDecisions??1200,rosterKey});
            await active.save();const session=active;
            runPromise=session.play().then(async r=>{await store.put('reports',r.id,analyzeRun(r));}).catch(error=>{console.error('Run storage failure:',error.message);}).finally(()=>{active=null;});
            return send(res,202,summary(session.record));
          } catch(error) {active=null;throw error;} finally {starting=false;}
        }
        const match=url.pathname.match(/^\/api\/runs\/([a-zA-Z0-9_-]+)(?:\/(cancel|frames|report|research|export))?$/);
        if(match) {
          const [,id,operation]=match;
          const run=active?.record.id===id?active.record:await store.get('runs',id);
          if(!run)return send(res,404,{error:'Run not found'});
          if(operation==='cancel'&&req.method==='POST') {
            if(active?.record.id!==id)return send(res,409,{error:'Run is not active'});
            active.cancel();return send(res,202,{status:'cancel requested'});
          }
          if(operation==='research'&&req.method==='POST') {
            if(researching)return send(res,409,{error:'Research is already running'});
            researching=true;
            try {const report=await interpretRun(run,configuredAdapter(env));await store.put('reports',id,report);return send(res,200,report);}
            finally{researching=false;}
          }
          if(req.method==='GET') {
            if(operation==='export')return send(res,200,run);
            if(operation==='report')return send(res,200,await store.get('reports',id)||analyzeRun(run));
            if(operation==='frames') {
              const index=url.searchParams.has('index')?Number(url.searchParams.get('index')):run.frames.length-1;
              if(!Number.isInteger(index)||index<0||index>=run.frames.length)return send(res,400,{error:'Frame index out of range'});
              return send(res,200,{...summary(run),frame:run.frames[index]});
            }
            return send(res,200,summary(run));
          }
        }
        return send(res,404,{error:'Unknown API route'});
      }
      if(req.method!=='GET')return send(res,405,{error:'Method not allowed'});
      const path=url.pathname==='/'?'index.html':['/sandbox','/sandbox/'].includes(url.pathname)?'sandbox/index.html':url.pathname.slice(1);
      if(!['index.html','sandbox/index.html'].includes(path)&&!/^assets\/[a-zA-Z0-9_.-]+\.(js|css)$/.test(path))return send(res,404,{error:'Not found'});
      try {
        const content=await readFile(new URL(path,root));
        res.writeHead(200,{'Content-Type':path.endsWith('.css')?'text/css':path.endsWith('.js')?'text/javascript':'text/html','X-Content-Type-Options':'nosniff'}).end(content);
      } catch(error) {if(error.code==='ENOENT')return send(res,404,{error:'UI not built. Run bun run build, or use the Vite dev server.'});throw error;}
    }catch(error){send(res,400,{error:error.message});}
  });
  return {server,store,stop:async()=>{active?.cancel();await runPromise;await new Promise(resolve=>server.close(resolve));}};
}

if(process.argv[1]===fileURLToPath(import.meta.url)) {
  const host=process.env.HOST||'127.0.0.1',port=Number(process.env.PORT||process.env.RUNNER_PORT||4180);
  const service=await createService();
  service.server.listen(port,host,()=>console.log(`Counterplay runner listening on ${host}:${port}`));
  for(const signal of ['SIGINT','SIGTERM'])process.once(signal,()=>service.stop().then(()=>process.exit(0)));
}
