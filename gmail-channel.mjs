// Native NovaraDesk Gmail staging connector. No automatic sending or AI processing.
export const SCOPES = [
  "https://www.googleapis.com/auth/gmail.readonly",
  "https://www.googleapis.com/auth/gmail.send"
];
const encoder = new TextEncoder(), decoder = new TextDecoder();
const BASE = "https://gmail.googleapis.com/gmail/v1/users/me";
export function b64url(bytes) {
  return btoa(Array.from(bytes, b => String.fromCharCode(b)).join("")).replace(/\+/g,"-").replace(/\//g,"_").replace(/=+$/,"");
}
export function unb64(value) {
  return Uint8Array.from(atob(value.replace(/-/g,"+").replace(/_/g,"/")), c => c.charCodeAt(0));
}
const random = () => b64url(crypto.getRandomValues(new Uint8Array(32)));
const digest = async s => b64url(new Uint8Array(await crypto.subtle.digest("SHA-256",encoder.encode(s))));
async function key(secret) {
  const raw = unb64(secret);
  if (raw.length !== 32) throw new Error("Invalid encryption key");
  return crypto.subtle.importKey("raw",raw,"AES-GCM",false,["encrypt","decrypt"]);
}
export async function seal(secret, text, context) {
  const iv=crypto.getRandomValues(new Uint8Array(12));
  const encrypted=await crypto.subtle.encrypt({name:"AES-GCM",iv,additionalData:encoder.encode(context)},await key(secret),encoder.encode(text));
  return b64url(iv)+"."+b64url(new Uint8Array(encrypted));
}
export async function unseal(secret, value, context) {
  const [iv,data]=value.split(".");
  return decoder.decode(await crypto.subtle.decrypt({name:"AES-GCM",iv:unb64(iv),additionalData:encoder.encode(context)},await key(secret),unb64(data)));
}
export async function oauthRequest(env, values) {
  const body = new URLSearchParams({...values,client_id:env.GMAIL_CLIENT_ID,client_secret:env.GMAIL_CLIENT_SECRET});
  const response=await fetch("https://oauth2.googleapis.com/token",{method:"POST",body});
  if(!response.ok) throw new Error("Google authorization expired or failed");
  return response.json();
}
async function gmail(token,path,options={}) {
  const response=await fetch(BASE+path,{...options,headers:{Authorization:"Bearer "+token,"Content-Type":"application/json"}});
  if(!response.ok) throw new Error("Gmail request failed ("+response.status+")");
  return response.json();
}
const header=(p,n)=>(p.headers||[]).find(h=>h.name.toLowerCase()===n.toLowerCase())?.value||"";
function parts(p, result) {
  if(p.filename || p.body?.attachmentId) {
    result.attachments.push({name:p.filename||"Attachment",type:p.mimeType,size:p.body?.size||0,id:p.body?.attachmentId||null});
    return;
  }
  if(p.mimeType==="text/plain" && p.body?.data) result.plain.push(decoder.decode(unb64(p.body.data)));
  if(p.mimeType==="text/html" && p.body?.data) result.html=true;
  for(const part of p.parts||[]) parts(part,result);
}
export function normalizeMessage(m) {
  const p=m.payload||{}, body={plain:[],html:false,attachments:[]};
  parts(p,body);
  return {id:m.id,threadId:m.threadId,subject:header(p,"Subject"),from:header(p,"From"),
    replyTo:header(p,"Reply-To")||header(p,"From"),messageId:header(p,"Message-ID"),
    references:header(p,"References"),receivedAt:Number(m.internalDate),
    text:body.plain.join("\n").slice(0,50000)|| (body.html?"[HTML-only email: view in Gmail]":"[No plain-text body]"),
    attachments:body.attachments};
}
const noNewlines = value => {if(/[\r\n]/.test(value)) throw new Error("Invalid mail header");return value};
export function buildReply(original, content) {
  const to=noNewlines(original.replyTo);
  if(!to || !original.messageId || !original.threadId) throw new Error("The original email has no safe reply target");
  const subject=noNewlines(original.subject||"");
  const encodedSubject="=?UTF-8?B?"+btoa(String.fromCharCode(...encoder.encode(subject)))+"?=";
  const id=noNewlines(original.messageId), refs=noNewlines(original.references||"");
  const text64=btoa(Array.from(encoder.encode(content), b=>String.fromCharCode(b)).join("")).match(/.{1,76}/g)?.join("\r\n")||"";
  const mime=["To: "+to,"Subject: "+encodedSubject,"In-Reply-To: "+id,"References: "+[refs,id].filter(Boolean).join(" "),
    "MIME-Version: 1.0","Content-Type: text/plain; charset=UTF-8","Content-Transfer-Encoding: base64","",text64].join("\r\n");
  return {threadId:original.threadId,raw:b64url(encoder.encode(mime))};
}
export function eligible(message, connectedAt) {
  return message.receivedAt>=connectedAt && /^((re|fw|fwd):\s*)*\[NovaraDesk test\]/i.test(message.subject);
}
async function initialize(db) {
  await db.batch([
    db.prepare("CREATE TABLE IF NOT EXISTS gmail_oauth_states (state_hash TEXT PRIMARY KEY, workspace TEXT NOT NULL, user_id INTEGER NOT NULL, verifier TEXT NOT NULL, expires_at INTEGER NOT NULL)"),
    db.prepare("CREATE TABLE IF NOT EXISTS gmail_connections (workspace TEXT PRIMARY KEY, mailbox TEXT NOT NULL, refresh_cipher TEXT NOT NULL, connected_at INTEGER NOT NULL)"),
    db.prepare("CREATE TABLE IF NOT EXISTS gmail_messages (workspace TEXT NOT NULL, id TEXT NOT NULL, thread_id TEXT NOT NULL, payload TEXT NOT NULL, received_at INTEGER NOT NULL, PRIMARY KEY(workspace,id))"),
    db.prepare("CREATE TABLE IF NOT EXISTS gmail_reply_attempts (workspace TEXT NOT NULL, request_id TEXT NOT NULL, message_id TEXT NOT NULL, status TEXT NOT NULL, sent_id TEXT, PRIMARY KEY(workspace,request_id))"),
    db.prepare("CREATE TABLE IF NOT EXISTS gmail_outbound_messages (workspace TEXT NOT NULL,id TEXT NOT NULL,thread_id TEXT NOT NULL,payload TEXT NOT NULL,sent_at INTEGER NOT NULL,PRIMARY KEY(workspace,id))")
  ]);
}
// Auth must be supplied by NovaraDesk's active-session verifier.
// This is intentionally restricted to a single staging workspace and mailbox.
export async function handleGmail(request,env,user) {
  const url=new URL(request.url), action=url.pathname.split("/").pop(), db=env.GMAIL_DB;
  const response=(data,status=200)=>Response.json(data,{status,headers:{"Cache-Control":"no-store","Referrer-Policy":"no-referrer"}});
  if(env.GMAIL_STAGING!=="true" || !db || !env.GMAIL_CLIENT_ID || !env.GMAIL_CLIENT_SECRET || !env.GMAIL_TOKEN_KEY || !env.GMAIL_TEST_MAILBOX || !env.GMAIL_TEST_WORKSPACE || !env.GMAIL_REDIRECT_URI)
    return response({error:"Gmail staging is not configured"},503);
  if(url.origin!==new URL(env.GMAIL_REDIRECT_URI).origin) return response({error:"Invalid staging origin"},403);
  const callback=action==="callback"&&request.method==="GET";
  if(!callback && (!user || user.status!=="active" || user.role!=="admin" || user.workspace_id!==env.GMAIL_TEST_WORKSPACE))
    return response({error:"Staging administrator required"},403);
  if(!callback && request.method!=="POST") return response({error:"Method not allowed"},405);
  const workspace=env.GMAIL_TEST_WORKSPACE;
  try {
    await initialize(db);
    if(action==="start") {
      const state=random(), verifier=random();
      await db.prepare("DELETE FROM gmail_oauth_states WHERE expires_at < ?").bind(Date.now()).run();
      await db.prepare("INSERT INTO gmail_oauth_states VALUES(?,?,?,?,?)").bind(await digest(state),workspace,user.id,await seal(env.GMAIL_TOKEN_KEY,verifier,workspace+":state"),Date.now()+600000).run();
      const params=new URLSearchParams({client_id:env.GMAIL_CLIENT_ID,redirect_uri:env.GMAIL_REDIRECT_URI,response_type:"code",scope:SCOPES.join(" "),access_type:"offline",prompt:"consent",state,code_challenge:await digest(verifier),code_challenge_method:"S256",login_hint:env.GMAIL_TEST_MAILBOX});
      return response({url:"https://accounts.google.com/o/oauth2/v2/auth?"+params});
    }
    if(callback) {
      const state=url.searchParams.get("state"), code=url.searchParams.get("code");
      if(!state||!code) return response({error:"Authorization was not completed"},400);
      const row=await db.prepare("DELETE FROM gmail_oauth_states WHERE state_hash=? AND workspace=? AND expires_at>? RETURNING *").bind(await digest(state),workspace,Date.now()).first();
      if(!row) return response({error:"Invalid or expired authorization"},400);
      const grant=await oauthRequest(env,{code,grant_type:"authorization_code",redirect_uri:env.GMAIL_REDIRECT_URI,code_verifier:await unseal(env.GMAIL_TOKEN_KEY,row.verifier,workspace+":state")});
      if(!grant.refresh_token || !SCOPES.every(s=>String(grant.scope||"").split(" ").includes(s))) return response({error:"Both permission grants are required"},400);
      const profile=await gmail(grant.access_token,"/profile");
      if(profile.emailAddress.toLowerCase()!==env.GMAIL_TEST_MAILBOX.toLowerCase()) return response({error:"Wrong test mailbox"},403);
      await db.prepare("INSERT INTO gmail_connections VALUES(?,?,?,?) ON CONFLICT(workspace) DO UPDATE SET mailbox=excluded.mailbox, refresh_cipher=excluded.refresh_cipher, connected_at=excluded.connected_at").bind(workspace,profile.emailAddress,await seal(env.GMAIL_TOKEN_KEY,grant.refresh_token,workspace),Date.now()).run();
      return response({connected:true,notice:"Gmail connected. Return to the NovaraDesk staging window. No messages have been imported."});
    }
    const connection=await db.prepare("SELECT * FROM gmail_connections WHERE workspace=?").bind(workspace).first();
    if(action==="status") return response({connected:!!connection,mailbox:connection?.mailbox||null});
    if(!connection) return response({error:"Connect Gmail first"},409);
    if(action==="messages") {
      const rows=await db.prepare("SELECT payload FROM gmail_messages WHERE workspace=? ORDER BY received_at DESC LIMIT 200").bind(workspace).all();
      return response({messages:rows.results.map(r=>JSON.parse(r.payload))});
    }
    const refresh=await unseal(env.GMAIL_TOKEN_KEY,connection.refresh_cipher,workspace);
    if(action==="disconnect") {
      const revoke=await fetch("https://oauth2.googleapis.com/revoke",{method:"POST",body:new URLSearchParams({token:refresh})});
      if(!revoke.ok && revoke.status!==400) return response({error:"Google revocation failed; retry"},502);
      await db.batch(["gmail_connections","gmail_messages","gmail_reply_attempts","gmail_oauth_states","gmail_outbound_messages"].map(t=>db.prepare("DELETE FROM "+t+" WHERE workspace=?").bind(workspace)));
      return response({connected:false});
    }
    const grant=await oauthRequest(env,{refresh_token:refresh,grant_type:"refresh_token"});
    if(action==="sync") {
      // Deliberately import ONLY marked test email, never an existing personal inbox.
      const q=new URLSearchParams({q:"in:inbox subject:\"NovaraDesk test\" after:"+Math.floor(connection.connected_at/1000),maxResults:"100"});
      let imported=0, pages=0, token;
      do {
        if(token)q.set("pageToken",token);
        const list=await gmail(grant.access_token,"/messages?"+q);
        for(const item of list.messages||[]) {
          if(await db.prepare("SELECT id FROM gmail_messages WHERE workspace=? AND id=?").bind(workspace,item.id).first())continue;
          const m=normalizeMessage(await gmail(grant.access_token,"/messages/"+encodeURIComponent(item.id)+"?format=full"));
          if(!eligible(m,connection.connected_at)) continue;
          const result=await db.prepare("INSERT OR IGNORE INTO gmail_messages VALUES(?,?,?,?,?)").bind(workspace,m.id,m.threadId,JSON.stringify(m),m.receivedAt).run();
          imported+=result.meta.changes;
        }
        token=list.nextPageToken;
      }while(token&&++pages<10);
      return response({imported,truncated:!!token});
    }
    if(action==="reply") {
      const body=await request.json(), text=String(body.text||"").trim(), id=String(body.messageId||""), requestId=String(body.requestId||"");
      if(!text||text.length>20000||!id||!(/^[a-zA-Z0-9_-]{16,100}$/.test(requestId))) return response({error:"Message, reply text and unique request ID required"},400);
      const row=await db.prepare("SELECT payload FROM gmail_messages WHERE workspace=? AND id=?").bind(workspace,id).first();
      if(!row)return response({error:"Test message not found"},404);
      const raw=buildReply(JSON.parse(row.payload),text);
      const claim=await db.prepare("INSERT OR IGNORE INTO gmail_reply_attempts(workspace,request_id,message_id,status) VALUES(?,?,?,'pending')").bind(workspace,requestId,id).run();
      if(!claim.meta.changes)return response({error:"This reply was already attempted. Check Gmail before retrying."},409);
      // Ambiguous send failures remain pending, preventing duplicate sends on retry.
      const sent=await gmail(grant.access_token,"/messages/send",{method:"POST",body:JSON.stringify(raw)});
      const sentAt=Date.now();
      await db.batch([
        db.prepare("UPDATE gmail_reply_attempts SET status='sent',sent_id=? WHERE workspace=? AND request_id=?").bind(sent.id,workspace,requestId),
        db.prepare("INSERT OR IGNORE INTO gmail_outbound_messages VALUES(?,?,?,?,?)").bind(workspace,sent.id,sent.threadId,JSON.stringify({id:sent.id,threadId:sent.threadId,text}),sentAt)
      ]);
      return response({sent:true,id:sent.id,threadId:sent.threadId});
    }
    return response({error:"Unknown Gmail action"},404);
  }catch {
    return response({error:"Gmail operation failed. Check staging configuration or reconnect."},502);
  }
}
