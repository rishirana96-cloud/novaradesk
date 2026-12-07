// Both identities are independently verified; no workspace/shop supplied by the browser is trusted.
const json=(body,status=200)=>Response.json(body,{status,headers:{'cache-control':'no-store','x-content-type-options':'nosniff'}});
const hash=async value=>Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',new TextEncoder().encode(value))),b=>b.toString(16).padStart(2,'0')).join('');
const failure=(message,status)=>{throw json({error:message},status)};
async function input(request){
 if(request.headers.get('origin')!==new URL(request.url).origin)failure('Open this page directly from NovaraDesk.',403);
 if(!(request.headers.get('content-type')||'').startsWith('application/json'))failure('JSON required',415);
 const raw=await request.text();if(raw.length>16384)failure('Request too large',413);
 try{return JSON.parse(raw)}catch{failure('Invalid JSON',400)}
}
export async function workspaceIdentity(env,token){
 if(!env.NOVARA_IDENTITY)failure('Workspace connection is not configured.',503);
 if(typeof token!=='string'||token.length<20||token.length>12000)failure('Sign in to your workspace.',401);
 // Cloudflare service binding only. Never forward credentials to a caller-controlled URL.
 const response=await env.NOVARA_IDENTITY.fetch(new Request('https://novara-identity.internal/auth/me',{headers:{authorization:'Bearer '+token},signal:AbortSignal.timeout(10000)}));
 if(!response.ok)failure('Your workspace sign-in could not be verified.',response.status===403?403:401);
 const data=await response.json(),u=data.user;
 if(data.success!==true||u?.status!=='active'||u.role!=='admin'||!u.id||typeof u.workspace_id!=='string'||!u.workspace_id||u.workspace_id.length>128)failure('An active workspace administrator must approve this connection.',403);
 return u;
}
async function pending(env,code){
 if(typeof code!=='string'||!/^([a-f0-9]{64})$/.test(code))failure('Connection request is invalid or expired.',410);
 const digest=await hash(code);
 const row=await env.DB.prepare('SELECT shop FROM workspace_link_requests WHERE code_hash=? AND expires_at>?').bind(digest,Date.now()).first();
 if(!row)failure('Connection request is invalid or expired.',410);
 return {shop:row.shop,digest};
}
export async function linking(request,env,owner){
 const path=new URL(request.url).pathname;
 if(path==='/api/link'&&request.method==='GET'){
  const shop=await owner(false);const link=await env.DB.prepare('SELECT workspace_id FROM workspace_links WHERE shop=?').bind(shop).first();
  return json({shop,connected:Boolean(link)});
 }
 const body=await input(request);
 if(path==='/api/link/start'&&request.method==='POST'){
  if(!env.NOVARA_IDENTITY||!env.GOOGLE_CLIENT_ID)failure('Workspace connection is not configured.',503);
  const shop=await owner(true);
  if(await env.DB.prepare('SELECT shop FROM workspace_links WHERE shop=?').bind(shop).first())failure('Disconnect the existing workspace first.',409);
  const bytes=crypto.getRandomValues(new Uint8Array(32)),code=Array.from(bytes,b=>b.toString(16).padStart(2,'0')).join('');
  await env.DB.batch([
   env.DB.prepare('DELETE FROM workspace_link_requests WHERE shop=? OR expires_at<=?').bind(shop,Date.now()),
   env.DB.prepare('INSERT INTO workspace_link_requests(code_hash,shop,expires_at) VALUES(?,?,?)').bind(await hash(code),shop,Date.now()+600000)
  ]);
  // Fragment stays out of HTTP logs and referrers. Only a hash is stored in D1.
  return json({connectPath:'/connect#'+code,expiresIn:600});
 }
 if(path==='/api/link/details'&&request.method==='POST'){
  const p=await pending(env,body.code);return json({shop:p.shop});
 }
 if(path==='/api/link/complete'&&request.method==='POST'){
  const p=await pending(env,body.code),user=await workspaceIdentity(env,body.credential);
  const results=await env.DB.batch([
   env.DB.prepare(`INSERT OR IGNORE INTO workspace_links(shop,workspace_id,approved_by,linked_at)
    SELECT shop,?,?,? FROM workspace_link_requests WHERE code_hash=? AND expires_at>?`)
    .bind(user.workspace_id,String(user.id),new Date().toISOString(),p.digest,Date.now()),
   env.DB.prepare('DELETE FROM workspace_link_requests WHERE code_hash=?').bind(p.digest)
  ]);
  if(results[0]?.meta?.changes!==1)failure('Connection request was already used. Start again from Shopify.',409);
  return json({connected:true,shop:p.shop,workspace:user.workspace_id});
 }
 if(path==='/api/link'&&request.method==='DELETE'){
  const shop=await owner(true);
  await env.DB.batch([
   env.DB.prepare('DELETE FROM workspace_links WHERE shop=?').bind(shop),
   env.DB.prepare('DELETE FROM workspace_link_requests WHERE shop=?').bind(shop)
  ]);return json({connected:false});
 }
 return json({error:'Not found'},404);
}
export async function cleanup(env){
 await env.DB.batch([
  env.DB.prepare('DELETE FROM workspace_link_requests WHERE expires_at<=?').bind(Date.now()),
  env.DB.prepare("DELETE FROM webhook_receipts WHERE received_at < datetime('now','-30 days')").bind()
 ]);
}
export function connectPage(clientId){
 const safe=String(clientId||'').replace(/[^a-zA-Z0-9_.-]/g,'');
 return `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="google-client-id" content="${safe}"><title>Connect NovaraDesk workspace</title><script src="/connect.js" defer></script></head><body><main><h1>Connect your NovaraDesk workspace</h1><p id="shop">Checking the store…</p><p>Sign in as an existing NovaraDesk workspace administrator. Confirm below to connect the displayed store to that workspace.</p><div id="google"></div><button id="confirm" disabled>Connect this store to my workspace</button><p role="status" aria-live="polite"></p></main></body></html>`;
}
export const connectClient=`const code=location.hash.slice(1);history.replaceState(null,'','/connect');
const status=document.querySelector('[role=status]'),confirm=document.querySelector('#confirm');let credential='';
async function post(path,body){const response=await fetch(path,{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify(body)});const data=await response.json();if(!response.ok)throw Error(data.error||'Connection failed');return data}
async function init(){try{const data=await post('/api/link/details',{code});document.querySelector('#shop').textContent='Shopify store: '+data.shop;
const script=document.createElement('script');script.src='https://accounts.google.com/gsi/client';script.async=true;script.onload=()=>{google.accounts.id.initialize({client_id:document.querySelector('meta[name=google-client-id]').content,auto_select:false,callback:response=>{credential=response.credential;confirm.disabled=false;status.textContent='Sign-in received. Confirm the store connection below.'}});google.accounts.id.renderButton(document.querySelector('#google'),{type:'standard',theme:'outline',size:'large'})};script.onerror=()=>{status.textContent='Google sign-in could not load. Refresh and try again.'};document.head.append(script);
}catch(e){status.textContent=e.message}}
confirm.addEventListener('click',async()=>{confirm.disabled=true;try{const data=await post('/api/link/complete',{code,credential});credential='';status.textContent='Connected '+data.shop+' to workspace '+data.workspace+'. Return to Shopify and refresh connection status.'}catch(e){status.textContent=e.message;confirm.disabled=false}});init();`;
