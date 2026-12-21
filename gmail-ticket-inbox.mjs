// Gmail-only ticket projection for an isolated D1 workspace. Uses the same
// ticket/message shapes as NovaraDesk's dashboard; never bind this to production.
import {handleGmail} from './gmail-channel.mjs';
const asDate=ms=>new Date(ms).toISOString().replace('T',' ').slice(0,19);
const result=(data,status=200)=>Response.json(data,{status,headers:{'Cache-Control':'no-store','Referrer-Policy':'no-referrer'}});
const allowed=env=>env.GMAIL_STAGING==='true'&&!!env.GMAIL_DB&&env.GMAIL_TEST_WORKSPACE==='novara-gmail-staging'&&(!env.DB||env.DB!==env.GMAIL_DB);
const serviceUser=env=>({id:1,status:'active',role:'admin',workspace_id:env.GMAIL_TEST_WORKSPACE});
const internalRequest=(env,action,body={})=>new Request(new URL('/integrations/gmail/'+action,env.GMAIL_REDIRECT_URI),{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(body)});
async function schema(db){
  await db.batch([
    db.prepare(`CREATE TABLE IF NOT EXISTS gmail_outbound_messages(workspace TEXT NOT NULL,id TEXT NOT NULL,thread_id TEXT NOT NULL,payload TEXT NOT NULL,sent_at INTEGER NOT NULL,PRIMARY KEY(workspace,id))`),
    db.prepare(`CREATE TABLE IF NOT EXISTS tickets(id INTEGER PRIMARY KEY AUTOINCREMENT, ticket_number TEXT,workspace_id TEXT NOT NULL,channel TEXT NOT NULL,external_thread_id TEXT NOT NULL,session_id TEXT NOT NULL,subject TEXT NOT NULL,customer_query TEXT,customer_name TEXT,customer_email TEXT,status TEXT NOT NULL DEFAULT 'open',priority TEXT NOT NULL DEFAULT 'normal',agent_name TEXT,created_at TEXT NOT NULL,updated_at TEXT NOT NULL,resolved_at TEXT,first_response_at TEXT,reopened_at TEXT,last_inbound_at INTEGER NOT NULL DEFAULT 0,last_outbound_at INTEGER NOT NULL DEFAULT 0,UNIQUE(workspace_id,channel,external_thread_id))`),
    db.prepare(`CREATE TABLE IF NOT EXISTS ticket_messages(id INTEGER PRIMARY KEY AUTOINCREMENT, ticket_id INTEGER NOT NULL REFERENCES tickets(id),session_id TEXT NOT NULL,workspace_id TEXT NOT NULL,external_message_id TEXT NOT NULL,sender_type TEXT NOT NULL,sender_name TEXT,message TEXT NOT NULL,created_at TEXT NOT NULL,external_message_at INTEGER NOT NULL,UNIQUE(workspace_id,external_message_id))`),
    db.prepare(`CREATE TABLE IF NOT EXISTS gmail_sync_status(workspace TEXT PRIMARY KEY,last_attempt INTEGER,last_success INTEGER,imported INTEGER,error TEXT)`),
    db.prepare(`CREATE TABLE IF NOT EXISTS gmail_sync_leases(workspace TEXT PRIMARY KEY,lease_id TEXT NOT NULL,expires_at INTEGER NOT NULL)`)
  ]);
}
const senderIdentity=value=>{
  const m=String(value||'').match(/^(.*?)\s*<([^>]+)>\s*$/);
  return m ? {name:m[1].trim().replace(/^"|"$/g,'')||m[2],email:m[2]} : {name:String(value||'Customer'),email:String(value||'')};
};
export async function projectGmailTickets(env){
  if(!allowed(env))throw new Error('Isolated Gmail ticket database required');
  const db=env.GMAIL_DB,ws=env.GMAIL_TEST_WORKSPACE;
  await schema(db);
  // Source tables may not exist before the connector is first used. Create
  // the same connector table shape, but never read or transfer unmarked mail.
  await db.prepare('CREATE TABLE IF NOT EXISTS gmail_messages (workspace TEXT NOT NULL, id TEXT NOT NULL, thread_id TEXT NOT NULL, payload TEXT NOT NULL, received_at INTEGER NOT NULL, PRIMARY KEY(workspace,id))').run();
  const inbound=await db.prepare(`SELECT g.payload,g.received_at AS event_at FROM gmail_messages g WHERE workspace=? AND NOT EXISTS(SELECT 1 FROM ticket_messages tm WHERE tm.workspace_id=g.workspace AND tm.external_message_id='in:'||g.id) ORDER BY event_at,g.id LIMIT 500`).bind(ws).all();
  const outbound=await db.prepare(`SELECT g.payload,g.sent_at AS event_at FROM gmail_outbound_messages g WHERE workspace=? AND NOT EXISTS(SELECT 1 FROM ticket_messages tm WHERE tm.workspace_id=g.workspace AND tm.external_message_id='out:'||g.id) ORDER BY event_at,g.id LIMIT 500`).bind(ws).all();
  const events=[...inbound.results.map(r=>({ ...r,kind:'in'})),...outbound.results.map(r=>({...r,kind:'out'}))].sort((a,b)=>a.event_at-b.event_at||(a.kind==='in'?-1:1));
  let projected=0;
  for(const event of events){
    const m=JSON.parse(event.payload),when=asDate(event.event_at),key=event.kind+':'+m.id;
    if(!m.id||!m.threadId||!Number.isFinite(event.event_at))continue;
    const session='gmail:'+m.threadId;
    if(event.kind==='in'){
      const sender=senderIdentity(m.from);
      const batch=await db.batch([
        db.prepare(`INSERT OR IGNORE INTO tickets(workspace_id,channel,external_thread_id,session_id,subject,customer_query,customer_name,customer_email,created_at,updated_at) VALUES(?,'email',?,?,?,?,?,?,?,?)`).bind(ws,m.threadId,session,m.subject||'(No subject)',m.text,sender.name,sender.email,when,when),
        db.prepare(`UPDATE tickets SET ticket_number=COALESCE(ticket_number,'NX-'||printf('%04d',id)),customer_query=CASE WHEN last_inbound_at<=? THEN ? ELSE customer_query END,customer_name=CASE WHEN last_inbound_at<=? THEN ? ELSE customer_name END,customer_email=CASE WHEN last_inbound_at<=? THEN ? ELSE customer_email END,status=CASE WHEN ?>last_outbound_at AND ?>last_inbound_at THEN 'open' ELSE status END,reopened_at=CASE WHEN status='resolved' AND ?>last_outbound_at AND ?>last_inbound_at THEN ? ELSE reopened_at END,resolved_at=CASE WHEN ?>last_outbound_at AND ?>last_inbound_at THEN NULL ELSE resolved_at END,last_inbound_at=MAX(last_inbound_at,?),updated_at=MAX(updated_at,?) WHERE workspace_id=? AND channel='email' AND external_thread_id=? AND NOT EXISTS(SELECT 1 FROM ticket_messages WHERE workspace_id=? AND external_message_id=?)`).bind(event.event_at,m.text,event.event_at,sender.name,event.event_at,sender.email,event.event_at,event.event_at,event.event_at,event.event_at,when,event.event_at,event.event_at,event.event_at,when,ws,m.threadId,ws,key),
        db.prepare(`INSERT OR IGNORE INTO ticket_messages(ticket_id,session_id,workspace_id,external_message_id,sender_type,sender_name,message,created_at,external_message_at) SELECT id,session_id,workspace_id,?,'customer',?,?,?,? FROM tickets WHERE workspace_id=? AND channel='email' AND external_thread_id=?`).bind(key,sender.name,m.text,when,event.event_at,ws,m.threadId)
      ]);projected+=batch[2].meta.changes;
    }else{
      // A successful Gmail send is the only source of a projected agent message.
      const batch=await db.batch([
        db.prepare(`UPDATE tickets SET status=CASE WHEN status!='resolved' AND ?>=last_inbound_at AND ?>=last_outbound_at THEN 'in_progress' ELSE status END,agent_name='Novara CX Support',first_response_at=COALESCE(first_response_at,?),last_outbound_at=MAX(last_outbound_at,?),updated_at=MAX(updated_at,?) WHERE workspace_id=? AND channel='email' AND external_thread_id=? AND NOT EXISTS(SELECT 1 FROM ticket_messages WHERE workspace_id=? AND external_message_id=?)`).bind(event.event_at,event.event_at,when,event.event_at,when,ws,m.threadId,ws,key),
        db.prepare(`INSERT OR IGNORE INTO ticket_messages(ticket_id,session_id,workspace_id,external_message_id,sender_type,sender_name,message,created_at,external_message_at) SELECT id,session_id,workspace_id,?,'agent','Novara CX Support',?,?,? FROM tickets WHERE workspace_id=? AND channel='email' AND external_thread_id=?`).bind(key,m.text,when,event.event_at,ws,m.threadId)
      ]);projected+=batch[1].meta.changes;
    }
  }
  return projected;
}
async function claimSyncLease(db,ws){
  const id=crypto.randomUUID(),now=Date.now();
  const row=await db.prepare(`INSERT INTO gmail_sync_leases VALUES(?,?,?) ON CONFLICT(workspace) DO UPDATE SET lease_id=excluded.lease_id,expires_at=excluded.expires_at WHERE gmail_sync_leases.expires_at<? RETURNING lease_id`).bind(ws,id,now+10*60*1000,now).first();
  return row?.lease_id===id?id:null;
}
async function releaseSyncLease(db,ws,id){
  await db.prepare('DELETE FROM gmail_sync_leases WHERE workspace=? AND lease_id=?').bind(ws,id).run();
}
export async function syncGmailTickets(env,{scheduled=false}={}){
  if(!allowed(env))return result({error:'Gmail staging is not configured'},503);
  await schema(env.GMAIL_DB);const db=env.GMAIL_DB,ws=env.GMAIL_TEST_WORKSPACE,attempted=Date.now();
  const lease=await claimSyncLease(db,ws);
  if(!lease)return result({error:'A sync is already running'},409);
  try{
    if(scheduled){
      const status=await handleGmail(internalRequest(env,'status'),env,serviceUser(env));
      if(!status.ok||!(await status.json()).connected)return result({skipped:true});
      const previous=await db.prepare('SELECT last_attempt,error FROM gmail_sync_status WHERE workspace=?').bind(ws).first();
      if(previous?.error&&attempted-previous.last_attempt<3600000)return result({skipped:true});
    }
    const response=await handleGmail(internalRequest(env,'sync'),env,serviceUser(env));
    const data=await response.json();
    if(!response.ok){await db.prepare(`INSERT INTO gmail_sync_status(workspace,last_attempt,error) VALUES(?,?,'Sync unavailable; reconnect if needed') ON CONFLICT(workspace) DO UPDATE SET last_attempt=excluded.last_attempt,error=excluded.error`).bind(ws,attempted).run();return result(data,response.status);}
    const projected=await projectGmailTickets(env);
    await db.prepare(`INSERT INTO gmail_sync_status(workspace,last_attempt,last_success,imported,error) VALUES(?,?,?,?,NULL) ON CONFLICT(workspace) DO UPDATE SET last_attempt=excluded.last_attempt,last_success=excluded.last_success,imported=excluded.imported,error=NULL`).bind(ws,attempted,Date.now(),data.imported).run();
    return result({...data,projected});
  }finally{await releaseSyncLease(db,ws,lease);}
}
export async function handleGmailTickets(req,env,user){
  if(!allowed(env))return result({error:'Gmail staging is not configured'},503);
  if(!user||user.status!=='active'||user.role!=='admin'||user.workspace_id!==env.GMAIL_TEST_WORKSPACE)return result({error:'Staging administrator required'},403);
  const path=new URL(req.url).pathname,db=env.GMAIL_DB,ws=env.GMAIL_TEST_WORKSPACE,url=new URL(req.url);
  try{
    await schema(db);
    if(path==='/integrations/gmail/sync'&&req.method==='POST')return syncGmailTickets(env);
    if(path==='/integrations/gmail/sync-status'&&req.method==='POST'){
      const row=await db.prepare('SELECT last_attempt,last_success,imported,error FROM gmail_sync_status WHERE workspace=?').bind(ws).first();return result({automatic:env.GMAIL_AUTO_SYNC==='true',...row});
    }
    if(path==='/tickets'&&req.method==='GET'){
      await projectGmailTickets(env);
      const tickets=(await db.prepare(`SELECT *,CASE WHEN last_inbound_at>last_outbound_at AND status!='resolved' THEN 1 ELSE 0 END AS needs_reply FROM tickets WHERE workspace_id=? AND channel='email' ORDER BY updated_at DESC,id DESC LIMIT 200`).bind(ws).all()).results;
      return result({tickets});
    }
    if(path==='/ticket-detail'&&req.method==='GET'){
      const ticket=await db.prepare(`SELECT * FROM tickets WHERE workspace_id=? AND channel='email' AND id=?`).bind(ws,Number(url.searchParams.get('id'))).first();
      if(!ticket)return result({error:'Ticket not found'},404);
      const messages=(await db.prepare('SELECT id,sender_type,sender_name,message,created_at FROM ticket_messages WHERE workspace_id=? AND ticket_id=? ORDER BY external_message_at,id').bind(ws,ticket.id).all()).results;
      return result({ticket,messages,conversation:[],notes:[]});
    }
    if(path==='/ticket/update'&&req.method==='POST'){
      const body=await req.json();if(!['open','in_progress','pending','resolved'].includes(body.status))return result({error:'Invalid status'},400);
      const row=await db.prepare(`UPDATE tickets SET status=?,resolved_at=CASE WHEN ?='resolved' THEN CURRENT_TIMESTAMP ELSE NULL END,reopened_at=CASE WHEN status='resolved' AND ?!='resolved' THEN CURRENT_TIMESTAMP ELSE reopened_at END,updated_at=CURRENT_TIMESTAMP WHERE workspace_id=? AND channel='email' AND id=? RETURNING id`).bind(body.status,body.status,body.status,ws,Number(body.ticketId)).first();
      return row?result({success:true}):result({error:'Ticket not found'},404);
    }
    if(path==='/ticket/agent-message'&&req.method==='POST'){
      const body=await req.json();
      const ticket=await db.prepare(`SELECT * FROM tickets WHERE workspace_id=? AND channel='email' AND id=?`).bind(ws,Number(body.ticketId)).first();
      if(!ticket)return result({error:'Ticket not found'},404);
      if(ticket.status==='resolved')return result({error:'Reopen the ticket before replying'},409);
      const latest=await db.prepare(`SELECT id,payload FROM gmail_messages WHERE workspace=? AND thread_id=? ORDER BY received_at DESC,id DESC LIMIT 1`).bind(ws,ticket.external_thread_id).first();
      if(!latest)return result({error:'No safe inbound reply target'},409);
      // Prevent sending if another inbound email arrived while composing.
      if(String(body.inboundMessageId)!==latest.id)return result({error:'New email arrived. Refresh the ticket and review before sending.'},409);
      const response=await handleGmail(internalRequest(env,'reply',{messageId:latest.id,text:body.message,requestId:body.requestId}),env,user);
      if(response.ok)await projectGmailTickets(env);
      return response;
    }
    if(path==='/ticket/reply-target'&&req.method==='GET'){
      const row=await db.prepare(`SELECT gm.id,gm.payload FROM gmail_messages gm JOIN tickets t ON t.workspace_id=gm.workspace AND t.external_thread_id=gm.thread_id AND t.channel='email' WHERE t.workspace_id=? AND t.id=? ORDER BY gm.received_at DESC,gm.id DESC LIMIT 1`).bind(ws,Number(url.searchParams.get('id'))).first();
      if(!row)return result({error:'No safe inbound reply target'},404);
      return result({messageId:row.id,replyTo:JSON.parse(row.payload).replyTo});
    }
    if(path==='/integrations/gmail/disconnect'&&req.method==='POST'){
      const lease=await claimSyncLease(db,ws);
      if(!lease)return result({error:'Wait for the active sync to finish before disconnecting'},409);
      try{
        const response=await handleGmail(req,env,user);
        if(response.ok)await db.batch([
          db.prepare('DELETE FROM ticket_messages WHERE workspace_id=?').bind(ws),
          db.prepare("DELETE FROM tickets WHERE workspace_id=? AND channel='email'").bind(ws),
          db.prepare('DELETE FROM gmail_sync_status WHERE workspace=?').bind(ws)
        ]);
        return response;
      }finally{await releaseSyncLease(db,ws,lease);}
    }
    return result({error:'Unknown Gmail ticket route'},404);
  }catch{return result({error:'Gmail ticket operation failed; do not retry a send blindly'},502);}
}
