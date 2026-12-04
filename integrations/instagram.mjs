// Instagram support bridge. No credentials are stored in source.
export const INSTAGRAM_WEBHOOK_PATH = '/webhooks/instagram';
const encoder = new TextEncoder();
const json = (body, status=200) => new Response(JSON.stringify(body), {status,headers:{'Content-Type':'application/json','Cache-Control':'no-store'}});
export async function verifyInstagramSignature(raw, signature, secret) {
  if (!secret || !/^sha256=[a-f0-9]{64}$/.test(signature || '')) return false;
  const bytes = Uint8Array.from(signature.slice(7).match(/../g), x=>parseInt(x,16));
  const key = await crypto.subtle.importKey('raw',encoder.encode(secret),{name:'HMAC',hash:'SHA-256'},false,['verify']);
  return crypto.subtle.verify('HMAC',key,bytes,encoder.encode(raw));
}
async function instagramTables(db) {
  await db.batch([
    db.prepare(`CREATE TABLE IF NOT EXISTS instagram_events (event_id TEXT PRIMARY KEY, account_id TEXT NOT NULL, sender_id TEXT, kind TEXT NOT NULL, payload TEXT NOT NULL, status TEXT NOT NULL DEFAULT 'received', reply TEXT, provider_message_id TEXT, error TEXT, created_at TEXT DEFAULT CURRENT_TIMESTAMP, updated_at TEXT DEFAULT CURRENT_TIMESTAMP)`),
    db.prepare(`CREATE TABLE IF NOT EXISTS instagram_sessions (session_id TEXT PRIMARY KEY, account_id TEXT NOT NULL, sender_id TEXT NOT NULL, last_inbound_at INTEGER NOT NULL)`),
    db.prepare(`CREATE INDEX IF NOT EXISTS instagram_events_status ON instagram_events(status, created_at)`)
  ]);
}
export function instagramEvents(payload, account) {
  if (payload?.object !== 'instagram') return [];
  const events=[];
  for(const entry of payload.entry || []) {
    if(String(entry.id)!==account) continue;
    for(const event of entry.messaging || []) {
      if(!event.sender?.id || String(event.sender.id)===account || String(event.recipient?.id)!==account || !event.message?.mid || event.message.is_echo || event.message.is_deleted) continue;
      if(!event.message.text && !event.message.attachments?.length) continue;
      events.push({id:`dm:${account}:${event.message.mid}`,account,sender:String(event.sender.id),kind:'message',event});
    }
    for(const change of entry.changes || []) {
      if(change.field!=='comments' || !change.value?.id) continue;
      const value=change.value;
      if(String(value.from?.id)===account) continue;
      events.push({id:`comment:${account}:${value.id}`,account,sender:String(value.from?.id||''),kind:'comment',event:value});
    }
  }
  return events;
}
async function sendInstagram(env, sender, text) {
  const account=String(env.INSTAGRAM_ACCOUNT_ID || '');
  if(!/^\d+$/.test(account) || !env.INSTAGRAM_ACCESS_TOKEN) throw new Error('instagram_not_configured');
  const version=env.INSTAGRAM_GRAPH_VERSION || 'v27.0';
  if(!/^v\d+\.\d+$/.test(version)) throw new Error('invalid_graph_version');
  const response=await fetch(`https://graph.facebook.com/${version}/${account}/messages`,{method:'POST',headers:{Authorization:`Bearer ${env.INSTAGRAM_ACCESS_TOKEN}`,'Content-Type':'application/json'},body:JSON.stringify({recipient:{id:sender},message:{text:String(text).replace(/\[CSAT\]/gi,'').trim().slice(0,1000)}}),signal:AbortSignal.timeout(20000)});
  const data=await response.json();
  if(!response.ok || data.error || !data.message_id) throw new Error(`instagram_send_${response.status}_${Number(data.error?.code)||0}`);
  return data.message_id;
}
async function corePost(core, env, origin, path, body) {
  const response=await core.fetch(new Request(new URL(path,origin),{method:'POST',headers:{'Content-Type':'application/json','User-Agent':'Novara-Instagram-Connector'},body:JSON.stringify(body)}),env);
  const data=await response.json();
  if(!response.ok || data.error) throw new Error('instagram_workspace_write_failed');
  return data;
}
async function processInstagramEvent(item, env, core, origin) {
  const db=env.DB;
  const previous=await db.prepare('SELECT status FROM instagram_events WHERE event_id=?').bind(item.id).first();
  if(previous?.status!=='received') return;
  const claim=await db.prepare("UPDATE instagram_events SET status='processing', updated_at=CURRENT_TIMESTAMP WHERE event_id=? AND status='received'").bind(item.id).run();
  if(!claim.meta?.changes) return;
  try {
    const sessionId=`instagram_${item.account}_${item.sender}`;
    if(item.kind==='comment') {
      // Comments enter the human inbox. Never publish an unreviewed public reply.
      const body={sessionId:`instagram_comment_${item.account}_${item.event.id}`,name:item.event.from?.username || 'Instagram customer',browserId:`instagram_comment_${item.event.id}`,customerQuery:String(item.event.text||'[Instagram comment]'),lastAIReply:'Instagram comment received for human review.'};
      await corePost(core,env,origin,'/ticket/create',body);
      await db.prepare("UPDATE instagram_events SET status='stored', updated_at=CURRENT_TIMESTAMP WHERE event_id=?").bind(item.id).run();
      return;
    }
    const timestamp=Number(item.event.timestamp);
    if(!Number.isFinite(timestamp) || timestamp < Date.now()-24*60*60*1000 || timestamp>Date.now()+5*60*1000) {
      await db.prepare("UPDATE instagram_events SET status='expired', updated_at=CURRENT_TIMESTAMP WHERE event_id=?").bind(item.id).run();return;
    }
    await db.prepare(`INSERT INTO instagram_sessions(session_id,account_id,sender_id,last_inbound_at) VALUES(?,?,?,?) ON CONFLICT(session_id) DO UPDATE SET last_inbound_at=MAX(last_inbound_at,excluded.last_inbound_at)`).bind(sessionId,item.account,item.sender,timestamp).run();
    // Initialize the same schema as the website before checking for a handoff.
    await core.fetch(new Request(new URL('/health',origin)),env);
    const text=String(item.event.message.text || '[Instagram attachment received: please review in Instagram]');
    let ticket;
    try {ticket=await db.prepare("SELECT id,status FROM tickets WHERE session_id=? AND status!='resolved' ORDER BY id DESC LIMIT 1").bind(sessionId).first()} catch(error) {if(!String(error).includes('no such table')) throw error;}
    if(ticket) {
      await corePost(core,env,origin,'/ticket/customer-message',{sessionId,message:text});
      await db.prepare("UPDATE instagram_events SET status='stored', updated_at=CURRENT_TIMESTAMP WHERE event_id=?").bind(item.id).run();return;
    }
    let reply;
    if(!item.event.message.text) {
      await corePost(core,env,origin,'/ticket/create',{sessionId,name:'Instagram customer',browserId:sessionId,customerQuery:text,lastAIReply:'Attachment requires human review.'});
      reply='Your attachment has been passed to our support team for review.';
    } else {
      const data=await corePost(core,env,origin,'/',{sessionId,message:text});
      reply=data.reply;
      if(data.escalatedToHuman) await corePost(core,env,origin,'/ticket/create',{sessionId,name:'Instagram customer',browserId:sessionId,customerQuery:text,lastAIReply:reply});
    }
    if(!reply) throw new Error('instagram_empty_reply');
    // Persist generated output before sending; a failed send is visible and never silently acknowledged.
    await db.prepare("UPDATE instagram_events SET status='sending',reply=?, updated_at=CURRENT_TIMESTAMP WHERE event_id=?").bind(reply,item.id).run();
    const messageId=await sendInstagram(env,item.sender,reply);
    await db.prepare("UPDATE instagram_events SET status='sent',provider_message_id=?,updated_at=CURRENT_TIMESTAMP WHERE event_id=?").bind(messageId,item.id).run();
  } catch(error) {
    // Do not log raw provider responses, tokens or customer messages.
    const reason=/^instagram_[a-z0-9_]+$/.test(error.message)?error.message:'instagram_processing_failed';
    await db.prepare("UPDATE instagram_events SET status='failed',error=?,updated_at=CURRENT_TIMESTAMP WHERE event_id=?").bind(reason,item.id).run();
    console.error('Instagram event failed',reason);
  }
}
export async function instagramWebhook(request,env,ctx,core) {
  const url=new URL(request.url);
  if(request.method==='GET') {
    if(url.searchParams.get('hub.mode')==='subscribe' && env.INSTAGRAM_VERIFY_TOKEN && url.searchParams.get('hub.verify_token')===env.INSTAGRAM_VERIFY_TOKEN) return new Response(url.searchParams.get('hub.challenge')||'',{headers:{'Content-Type':'text/plain'}});
    return new Response('Verification failed',{status:403});
  }
  if(request.method!=='POST') return new Response('Method not allowed',{status:405});
  if(!env.INSTAGRAM_APP_SECRET || !env.INSTAGRAM_ACCOUNT_ID || !env.INSTAGRAM_ACCESS_TOKEN || !env.DB) return json({error:'Instagram is not configured.'},503);
  if(Number(request.headers.get('Content-Length')||0)>1024*1024) return new Response('Payload too large',{status:413});
  const raw=await request.text();
  if(encoder.encode(raw).length>1024*1024) return new Response('Payload too large',{status:413});
  if(!await verifyInstagramSignature(raw,request.headers.get('X-Hub-Signature-256'),env.INSTAGRAM_APP_SECRET)) return new Response('Invalid signature',{status:401});
  let payload;try{payload=JSON.parse(raw)}catch{return new Response('Invalid JSON',{status:400})}
  const items=instagramEvents(payload,String(env.INSTAGRAM_ACCOUNT_ID));
  if(!items.length) return new Response('EVENT_RECEIVED');
  await instagramTables(env.DB);
  for(const item of items) await env.DB.prepare('INSERT OR IGNORE INTO instagram_events(event_id,account_id,sender_id,kind,payload) VALUES(?,?,?,?,?)').bind(item.id,item.account,item.sender,item.kind,JSON.stringify(item.event)).run();
  const task=(async()=>{for(const item of items) await processInstagramEvent(item,env,core,request.url)})();
  if(ctx?.waitUntil) ctx.waitUntil(task); else await task;
  return new Response('EVENT_RECEIVED');
}
export async function instagramAgentReply(request,env,core) {
  // Core still performs authentication, permission checks and stores the agent reply.
  const body=await request.clone().json().catch(()=>null);
  let ticket;
  try{ticket=body?.ticketId?await env.DB.prepare('SELECT session_id FROM tickets WHERE id=?').bind(Number(body.ticketId)).first():null}catch{}
  if(!ticket?.session_id?.startsWith('instagram_')) return core.fetch(request,env);
  // Authenticate before exposing session details or sending to Meta.
  const auth=await core.fetch(new Request(new URL('/auth/me',request.url),{headers:request.headers}),env);
  if(!auth.ok) return auth;
  if(ticket.session_id.startsWith('instagram_comment_')) return json({error:'Reply to this public comment in Instagram. Public comment sending is not enabled.'},409);
  await instagramTables(env.DB);
  const session=await env.DB.prepare('SELECT * FROM instagram_sessions WHERE session_id=?').bind(ticket.session_id).first();
  if(!session || Date.now()-session.last_inbound_at>=24*60*60*1000) return json({error:'The Instagram reply window has expired. Ask the customer to message you again.'},409);
  if(String(session.account_id)!==String(env.INSTAGRAM_ACCOUNT_ID)) return json({error:'Instagram account mismatch.'},409);
  const response=await core.fetch(request,env);
  if(!response.ok) return response;
  const data=await response.clone().json();
  const id=`agent:${data.messageId}`;
  await env.DB.prepare("INSERT OR IGNORE INTO instagram_events(event_id,account_id,sender_id,kind,payload,status,reply) VALUES(?,?,?,'agent_reply','{}','sending',?)").bind(id,session.account_id,session.sender_id,String(body.message)).run();
  try {
    const mid=await sendInstagram(env,session.sender_id,body.message);
    await env.DB.prepare("UPDATE instagram_events SET status='sent',provider_message_id=? WHERE event_id=?").bind(mid,id).run();
    return json({...data,deliveryStatus:'sent',providerMessageId:mid});
  } catch(error) {
    await env.DB.prepare("UPDATE instagram_events SET status='failed',error='instagram_send_failed' WHERE event_id=?").bind(id).run();
    return json({error:'Reply saved in NovaraDesk but Instagram delivery failed. Check Instagram before resending.',messageId:data.messageId,deliveryStatus:'failed'},502);
  }
}
