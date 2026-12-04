'use strict';
const http=require('node:http');
const crypto=require('node:crypto');
const ids=['netnaija','movies123'];
function httpsUrl(raw){const u=new URL(raw);if(u.protocol!=='https:'||u.username||u.password)throw Error('HTTPS URL required');return u;}
function createResolver({token,frontend='https://klino-code.github.io',feeds={},mediaOrigins={},fetcher=fetch}={}){
 if(typeof token!=='string'||token.length<32)throw Error('Set a private resolver token of at least 32 characters.');
 const config={};for(const id of ids){if(!feeds[id])continue;config[id]={feed:httpsUrl(feeds[id]).href,origins:new Set((mediaOrigins[id]||[]).map(v=>httpsUrl(v).origin))};}
 const authorized=value=>{const a=Buffer.from(value||''),b=Buffer.from('Bearer '+token);return a.length===b.length&&crypto.timingSafeEqual(a,b)};
 let active=0;
 return async(req,res)=>{
 const origin=req.headers.origin;const headers={'Content-Type':'application/json; charset=utf-8','Cache-Control':'no-store','Vary':'Origin'};
 if(origin===frontend)Object.assign(headers,{'Access-Control-Allow-Origin':frontend,'Access-Control-Allow-Headers':'Authorization','Access-Control-Allow-Methods':'GET, OPTIONS'});
 const send=(status,data)=>{res.writeHead(status,headers);res.end(JSON.stringify(data))};
 if(origin&&origin!==frontend)return send(403,{error:'Origin not allowed'});
 if(req.method==='OPTIONS'){res.writeHead(204,headers);return res.end();}
 if(req.method!=='GET')return send(405,{error:'GET required'});
 const u=new URL(req.url,'http://localhost');if(u.pathname!=='/search')return send(404,{error:'Unknown route'});
 if(!authorized(req.headers.authorization))return send(401,{error:'Unauthorized'});
 const q=(u.searchParams.get('q')||'').trim().toLowerCase(),source=u.searchParams.get('source')||'all';
 if(!q||q.length>120||!['all',...ids].includes(source))return send(400,{error:'Invalid query'});
 const selected=ids.filter(id=>(source==='all'||source===id)&&config[id]);
 if(!selected.length)return send(503,{error:'No selected source configured'});
 if(active>=2)return send(429,{error:'Busy'});
 active++;try{
 const statuses=[],items=[];
 for(const id of selected){const c=config[id];try{
 const response=await fetcher(c.feed,{redirect:'error',signal:AbortSignal.timeout(12000),headers:{Accept:'application/json'}});
 if(!response.ok)throw Error('Feed unavailable');
 const reader=response.body.getReader();let size=0;const chunks=[];while(true){const {done,value}=await reader.read();if(done)break;size+=value.length;if(size>2000000){await reader.cancel();throw Error('Feed too large');}chunks.push(Buffer.from(value));}
 const data=JSON.parse(Buffer.concat(chunks).toString('utf8'));const rows=Array.isArray(data)?data:data.items;if(!Array.isArray(rows)||rows.length>5000)throw Error('Invalid feed');
 for(const row of rows){if(items.length>=100)break;try{if(typeof row.title!=='string'||!row.title.toLowerCase().includes(q))continue;const url=httpsUrl(row.source);if(!c.origins.has(url.origin))continue;const sub=row.subtitle?httpsUrl(row.subtitle):null;if(sub&&!c.origins.has(sub.origin))continue;items.push({title:row.title.slice(0,150),kind:row.kind==='Series'?'Series':'Movie',source:url.href,subtitle:sub?.href||'',credit:id==='netnaija'?'NetNaija':'123Movies',provider:id});}catch{}}
 statuses.push({source:id,status:'ok'});
 }catch{statuses.push({source:id,status:'unavailable'});}}
 return send(statuses.every(s=>s.status==='unavailable')?502:200,{items,statuses});
 }finally{active--;}
 };
}
module.exports={createResolver};
if(require.main===module){const env=process.env;const handler=createResolver({token:env.PERSONAL_RESOLVER_TOKEN,feeds:{netnaija:env.NETNAIJA_FEED_URL,movies123:env.MOVIES123_FEED_URL},mediaOrigins:{netnaija:(env.NETNAIJA_MEDIA_ORIGINS||'').split(',').filter(Boolean),movies123:(env.MOVIES123_MEDIA_ORIGINS||'').split(',').filter(Boolean)}});http.createServer(handler).listen(Number(env.PORT||8787),'127.0.0.1',()=>console.log('Personal resolver listening on loopback only'));}
