import { page } from './page.js';
import {ticketContext} from './ticket-context.js';
import {linking, cleanup, connectPage, connectClient, workspaceIdentity} from './linking.js';
const enc = new TextEncoder();
const shopPattern = /^[a-z0-9][a-z0-9-]*\.myshopify\.com$/;
const topics = new Set(['app/uninstalled','customers/data_request','customers/redact','shop/redact']);
const decode = s => Uint8Array.from(atob(s.replace(/-/g,'+').replace(/_/g,'/')), c=>c.charCodeAt(0));
const json = (data,status=200) => new Response(JSON.stringify(data),{status,headers:{'content-type':'application/json','cache-control':'no-store','x-content-type-options':'nosniff'}});
async function key(secret){ return crypto.subtle.importKey('raw',enc.encode(secret),{name:'HMAC',hash:'SHA-256'},false,['verify']); }
export async function authenticate(token, env, now=Date.now()/1000){
 try {
  const parts = token.split('.'); if(parts.length!==3) throw Error();
  const [h,p,s]=parts; const header=JSON.parse(new TextDecoder().decode(decode(h)));
  if(header.alg!=='HS256') throw Error();
  if(!await crypto.subtle.verify('HMAC',await key(env.SHOPIFY_API_SECRET),decode(s),enc.encode(`${h}.${p}`))) throw Error();
  const c=JSON.parse(new TextDecoder().decode(decode(p)));
  if(!Number.isFinite(c.exp)||!Number.isFinite(c.nbf)||c.exp<=now||c.nbf>now||c.aud!==env.SHOPIFY_API_KEY||!c.sub) throw Error();
  const dest=new URL(c.dest), issuer=new URL(c.iss);
  if(dest.protocol!=='https:'||issuer.protocol!=='https:'||!shopPattern.test(dest.hostname)||dest.origin!==issuer.origin||dest.href!==`${dest.origin}/`||issuer.pathname!=='/admin'||dest.port||dest.username||dest.password||issuer.search||issuer.hash) throw Error();
  return dest.hostname;
 } catch { throw new Response('Invalid Shopify session',{status:401,headers:{'X-Shopify-Retry-Invalid-Session-Request':'1','cache-control':'no-store'}}); }
}
export async function verifyWebhook(raw,signature,secret){
 try{return await crypto.subtle.verify('HMAC',await key(secret),decode(signature),raw);}catch{return false;}
}
async function webhook(request,env){
 const raw=await request.arrayBuffer();
 if(!await verifyWebhook(raw,request.headers.get('x-shopify-hmac-sha256')||'',env.SHOPIFY_API_SECRET)) return json({error:'Invalid signature'},401);
 const shop=request.headers.get('x-shopify-shop-domain'), topic=request.headers.get('x-shopify-topic'), id=request.headers.get('x-shopify-webhook-id');
 if(!shopPattern.test(shop||'')||!topics.has(topic)||!id||id.length>200) return json({error:'Invalid webhook headers'},400);
 // Payloads are deliberately discarded, including customer identifiers.
 // Batch mutation and receipt together: failures return 503 so Shopify retries.
 const statements=[];
 if(topic==='app/uninstalled'||topic==='shop/redact'){
 statements.push(env.DB.prepare('DELETE FROM workspace_links WHERE shop=?').bind(shop));
 statements.push(env.DB.prepare('DELETE FROM workspace_link_requests WHERE shop=?').bind(shop));
 }
 if(topic==='app/uninstalled'||topic==='shop/redact') statements.push(env.DB.prepare('DELETE FROM shops WHERE shop = ?').bind(shop));
 if(topic==='shop/redact') statements.push(env.DB.prepare('DELETE FROM webhook_receipts WHERE shop = ?').bind(shop));
 else statements.push(env.DB.prepare('INSERT OR IGNORE INTO webhook_receipts(shop,id,topic) VALUES(?,?,?)').bind(shop,id,topic));
 await env.DB.batch(statements);
 return json({accepted:true});
}
async function onlineAccess(token,shop,env,fetcher){
 const exchange=await fetcher(`https://${shop}/admin/oauth/access_token`,{method:'POST',headers:{'content-type':'application/x-www-form-urlencoded'},body:new URLSearchParams({client_id:env.SHOPIFY_API_KEY,client_secret:env.SHOPIFY_API_SECRET,grant_type:'urn:ietf:params:oauth:grant-type:token-exchange',subject_token:token,subject_token_type:'urn:ietf:params:oauth:token-type:id_token',requested_token_type:'urn:shopify:params:oauth:token-type:online-access-token'}),signal:AbortSignal.timeout(10000)});
 if(exchange.status===400||exchange.status===401) throw new Response('Reopen NovaraDesk from Shopify',{status:401,headers:{'X-Shopify-Retry-Invalid-Session-Request':'1'}});
 if(!exchange.ok) throw json({error:'Shopify authentication temporarily unavailable'},502);
 const access=await exchange.json();
 if(!access.access_token) throw json({error:'Shopify authentication failed'},502);
 return access;
}
async function orders(request,env,fetcher){
 const token=(request.headers.get('authorization')||'').replace(/^Bearer /,'');
 const shop=await authenticate(token,env);
 const q=new URL(request.url).searchParams.get('order')||'';
 if(q&&!/^#?[0-9]{1,20}$/.test(q)) return json({error:'Enter a numeric order number'},400);
 const access=await onlineAccess(token,shop,env,fetcher);
 if(!(access.associated_user_scope||'').split(',').includes('read_orders')) return json({error:'Your Shopify staff account needs order access'},403);
 const result=await fetcher(`https://${shop}/admin/api/${env.SHOPIFY_API_VERSION}/graphql.json`,{method:'POST',headers:{'content-type':'application/json','X-Shopify-Access-Token':access.access_token},body:JSON.stringify({query:'query Orders($query:String!){ orders(first:20,sortKey:CREATED_AT,reverse:true,query:$query){nodes{id name createdAt displayFinancialStatus displayFulfillmentStatus currentTotalPriceSet{shopMoney{amount currencyCode}}}}}',variables:{query:q?`name:${q.replace(/^#/,'')}`:''}}),signal:AbortSignal.timeout(10000)});
 if(result.status===429) return json({error:'Shopify is busy. Please retry shortly.'},429);
 if(!result.ok) return json({error:'Unable to read orders. Check Shopify permissions.'},502);
 const data=await result.json();
 if(data.errors) return json({error:'Shopify could not return orders. Check app access approval.'},502);
 await env.DB.prepare('INSERT OR IGNORE INTO shops(shop,installed_at) VALUES(?,?)').bind(shop,new Date().toISOString()).run();
 return json({shop,orders:data.data.orders.nodes});
}
export async function handle(request,env,fetcher=fetch){
 try{
 const url=new URL(request.url);
 if(url.pathname==='/health') return json({service:'novaradesk-shopify',status:'ok'});
 if(!env.SHOPIFY_API_KEY||!env.SHOPIFY_API_SECRET||!env.DB||!/^\d{4}-(01|04|07|10)$/.test(env.SHOPIFY_API_VERSION||'')) return json({error:'Shopify staging configuration required'},503);
 if(['/api/workspace/orders','/api/workspace/session','/api/workspace/ticket-order'].includes(url.pathname)&&request.method==='GET'){
 const shop=await authenticate((request.headers.get('authorization')||'').replace(/^Bearer /,''),env);
 const user=await workspaceIdentity(env,request.headers.get('x-novara-credential'));
 const link=await env.DB.prepare('SELECT workspace_id FROM workspace_links WHERE shop=?').bind(shop).first();
 if(!link||link.workspace_id!==user.workspace_id)return json({error:'This store is not connected to your workspace.'},403);
 if(url.pathname==='/api/workspace/ticket-order')return await ticketContext(request,env,{shop,user,credential:request.headers.get('x-novara-credential')},r=>orders(r,env,fetcher));
 if(url.pathname==='/api/workspace/session'){
 const access=await onlineAccess((request.headers.get('authorization')||'').replace(/^Bearer /,''),shop,env,fetcher);
 if(!(access.associated_user_scope||'').split(',').includes('read_orders'))return json({error:'Your Shopify staff account needs order access'},403);
 return json({verified:true,shop,workspace:user.workspace_id});
 }
 return await orders(request,env,fetcher);
 }
 if(url.pathname.startsWith('/api/link')) return await linking(request,env,async requireOwner=>{
 const token=(request.headers.get('authorization')||'').replace(/^Bearer /,'');
 const shop=await authenticate(token,env);const access=await onlineAccess(token,shop,env,fetcher);
 if(requireOwner&&access.associated_user?.account_owner!==true)throw json({error:'The Shopify store owner must approve this action.'},403);
 return shop;
 });
 if(url.pathname==='/connect'&&request.method==='GET')return new Response(connectPage(env.GOOGLE_CLIENT_ID),{headers:{
 'content-type':'text/html;charset=utf-8','cache-control':'no-store','referrer-policy':'no-referrer',
 'cross-origin-opener-policy':'same-origin-allow-popups',
 'content-security-policy':"default-src 'self'; script-src 'self' https://accounts.google.com/gsi/client; frame-src https://accounts.google.com; connect-src 'self' https://accounts.google.com; style-src 'self' https://accounts.google.com; frame-ancestors 'none'; base-uri 'none'; object-src 'none'"
 }});
 if(url.pathname==='/connect.js'&&request.method==='GET')return new Response(connectClient,{headers:{'content-type':'text/javascript','cache-control':'no-store'}});
 if(url.pathname==='/webhooks'&&request.method==='POST') return await webhook(request,env);
 if(url.pathname==='/api/orders'&&request.method==='GET') return await orders(request,env,fetcher);
 if(url.pathname==='/'&&request.method==='GET'){
 const shop=url.searchParams.get('shop');
 const csp=`default-src 'self'; script-src 'self' https://cdn.shopify.com https://accounts.google.com/gsi/client; style-src 'self' 'unsafe-inline' https://accounts.google.com; frame-src https://accounts.google.com; connect-src 'self' https://*.shopify.com https://*.myshopify.com https://accounts.google.com; frame-ancestors https://admin.shopify.com${shopPattern.test(shop||'')?' https://'+shop:''}; base-uri 'none'; object-src 'none'`;
 return new Response(page(env.SHOPIFY_API_KEY,env.GOOGLE_CLIENT_ID),{headers:{'content-type':'text/html;charset=utf-8','cache-control':'no-store','content-security-policy':csp,'referrer-policy':'no-referrer','x-content-type-options':'nosniff'}});
 }
 if(url.pathname==='/app.js'&&request.method==='GET') return new Response(client,{headers:{'content-type':'text/javascript','cache-control':'no-store'}});
 return json({error:'Not found'},404);
 }catch(e){if(e instanceof Response)return e; return json({error:'Service temporarily unavailable. Please retry.'},503);}
}
const client = `let workspaceCredential='';
const form=document.querySelector('form'), status=document.querySelector('#order-status'), body=document.querySelector('tbody'),ticketSummary=document.querySelector('#ticket-summary');
async function load(event){event?.preventDefault();const button=form.querySelector('button');button.disabled=true;status.textContent='Loading orders…';body.replaceChildren();ticketSummary.textContent='';
try {if(!window.shopify)throw Error('Open NovaraDesk from your Shopify admin.');const ticket=form.elements.ticket.value.trim();if(ticket&&!workspaceCredential)throw Error('Verify workspace access before looking up ticket context.');const token=await shopify.idToken();const response=await fetch((ticket?'/api/workspace/ticket-order':workspaceCredential?'/api/workspace/orders':'/api/orders')+'?order='+encodeURIComponent(form.elements.order.value)+(ticket?'&ticket='+encodeURIComponent(ticket):''),{headers:{Authorization:'Bearer '+token,...(workspaceCredential?{'x-novara-credential':workspaceCredential}:{})}});const data=await response.json();if(!response.ok)throw Error(data.error||'Unable to load orders');if(data.ticket)ticketSummary.textContent='Ticket '+data.ticket.id+': '+data.ticket.subject+' · '+data.ticket.status+' · Manually selected order; customer identity has not been verified.';for(const o of data.orders){const row=document.createElement('tr');for(const value of [o.name,new Date(o.createdAt).toLocaleDateString(),o.displayFinancialStatus,o.displayFulfillmentStatus,o.currentTotalPriceSet.shopMoney.amount+' '+o.currentTotalPriceSet.shopMoney.currencyCode]){const td=document.createElement('td');td.textContent=value;row.append(td)}body.append(row)}status.textContent=data.orders.length+' orders · '+data.shop;}catch(e){status.textContent=e.message}finally{button.disabled=false}}
form.addEventListener('submit',load);load();
const workspaceStatus=document.querySelector('#workspace-access-status'),clearWorkspace=document.querySelector('#clear-workspace');
clearWorkspace.addEventListener('click',()=>{workspaceCredential='';clearWorkspace.disabled=true;workspaceStatus.textContent='Workspace access cleared.';body.replaceChildren();ticketSummary.textContent='';status.textContent='Use Find orders to load Shopify order context.'});
async function verifyWorkspace(response){workspaceCredential='';clearWorkspace.disabled=true;body.replaceChildren();try{
 const token=await shopify.idToken();const result=await fetch('/api/workspace/session',{headers:{Authorization:'Bearer '+token,'x-novara-credential':response.credential}});const data=await result.json();
 if(!result.ok)throw Error(data.error||'Workspace access could not be verified');workspaceCredential=response.credential;clearWorkspace.disabled=false;workspaceStatus.textContent='Workspace access verified for '+data.shop+'. Order queries now check both accounts.';await load();
}catch(e){workspaceStatus.textContent=e.message;status.textContent='Workspace access was not verified.'}}
const googleClient=document.querySelector('meta[name=google-client-id]').content;
if(window.shopify&&googleClient){const script=document.createElement('script');script.src='https://accounts.google.com/gsi/client';script.async=true;script.onload=()=>{google.accounts.id.initialize({client_id:googleClient,auto_select:false,callback:verifyWorkspace});google.accounts.id.renderButton(document.querySelector('#workspace-google'),{type:'standard',theme:'outline',size:'large'})};script.onerror=()=>{workspaceStatus.textContent='Google sign-in could not load. Refresh and try again.'};document.head.append(script)}else{workspaceStatus.textContent=window.shopify?'Workspace sign-in is not configured.':'Open NovaraDesk from your Shopify admin.'}

const connectionStatus=document.querySelector('#connection-status'),connectLink=document.querySelector('#connect-link');
async function connection(path='/api/link',method='GET'){
 if(!window.shopify)throw Error('Open NovaraDesk from your Shopify admin.');
 const token=await shopify.idToken();const response=await fetch(path,{method,headers:{Authorization:'Bearer '+token,...(method==='GET'?{}:{'content-type':'application/json'})},...(method==='GET'?{}:{body:'{}'})});
 const data=await response.json();if(!response.ok)throw Error(data.error||'Connection failed');return data;
}
async function refreshConnection(){try{const data=await connection();connectionStatus.textContent=data.connected?'Workspace connected.':'No workspace connected.';document.querySelector('#connect').disabled=data.connected;document.querySelector('#disconnect').disabled=!data.connected}catch(e){connectionStatus.textContent=e.message}}
document.querySelector('#connect').addEventListener('click',async()=>{try{connectLink.hidden=true;const data=await connection('/api/link/start','POST');connectLink.href=data.connectPath;connectLink.hidden=false;connectionStatus.textContent='Continue in a new tab to sign in and approve. This request expires in 10 minutes.'}catch(e){connectionStatus.textContent=e.message}});
document.querySelector('#refresh-connection').addEventListener('click',refreshConnection);
document.querySelector('#disconnect').addEventListener('click',async()=>{if(!window.confirm('Disconnect this Shopify store from its NovaraDesk workspace?'))return;try{await connection('/api/link','DELETE');connectLink.hidden=true;await refreshConnection()}catch(e){connectionStatus.textContent=e.message}});refreshConnection();`;
// Cloudflare supplies ExecutionContext as the third argument; keep it out of the injected HTTP client.
export default {fetch(request, env) { return handle(request, env); }, scheduled(event,env,ctx){ctx.waitUntil(cleanup(env));}};

