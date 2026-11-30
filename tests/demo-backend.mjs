import {DatabaseSync} from 'node:sqlite';
import assert from 'node:assert/strict';
import worker from '../backend-worker.mjs';
const stores=[];
function d1(){const db=new DatabaseSync(':memory:');stores.push(db);return {prepare(sql){let args=[];const wrap={bind(...values){args=values;return wrap},async all(){return {results:db.prepare(sql).all(...args)}},async first(){return db.prepare(sql).get(...args)||null},async run(){const stmt=db.prepare(sql);if(stmt.columns().length)return {results:stmt.all(...args),meta:{}};const r=stmt.run(...args);return {success:true,meta:{last_row_id:Number(r.lastInsertRowid),changes:r.changes}}}};return wrap},async batch(items){return Promise.all(items.map(s=>s.run()))}}}
const env={DB:d1(),MODOANTE_DB:d1(),DEEPSEEK_API_KEY:'synthetic-test-key'};
const base='https://novara-cx-ai.rishi-rana96.workers.dev';
async function call(path,init={}){return worker.fetch(new Request(base+path,init),env,{})}
// The original health route and demo health route initialise separate stores.
assert.equal((await call('/health')).status,200);
assert.equal((await call('/demo/modoante/health')).status,200);
assert.equal(stores[0].prepare('select count(*) as n from chat_logs').get().n,0);
assert.equal(stores[1].prepare('select count(*) as n from chat_logs').get().n,0);
for(const path of ['/analytics','/tickets','/conversations','/admin/chatbot','/reports/sql'])assert.ok([401,403].includes((await call('/demo/modoante'+path)).status),path);
assert.equal((await call('/demo/modoante/health',{headers:{Origin:'https://modoante-novara-demo.rishi-rana96.chatgpt.site'}})).headers.get('access-control-allow-origin'),'https://modoante-novara-demo.rishi-rana96.chatgpt.site');
assert.notEqual((await call('/demo/modoante/health',{headers:{Origin:'https://evil.example'}})).headers.get('access-control-allow-origin'),'https://evil.example');
assert.equal((await call('/demo/modoante/webhooks/meta')).status,403);
// Establish test sessions through the same schema the original worker uses.
for(const method of ['ensure']){
await call('/demo/modoante/auth/me',{headers:{Authorization:'Bearer novara_invalid'}});
}
stores[1].exec(`CREATE TABLE IF NOT EXISTS app_users(id INTEGER PRIMARY KEY,google_sub TEXT,email TEXT,name TEXT,picture TEXT,role TEXT,status TEXT,workspace_id TEXT,created_at TEXT);

INSERT INTO app_users(id,google_sub,email,name,role,status,workspace_id) VALUES(2,'synthetic-other','other@example.com','Other','admin','active','modoante-demo');`);
async function session(token,id){const hash=Buffer.from(await crypto.subtle.digest('SHA-256',new TextEncoder().encode(token))).toString('hex');stores[1].prepare('INSERT INTO app_sessions(token_hash,user_id,expires_at) VALUES(?,?,?)').run(hash,id,Math.floor(Date.now()/1000)+3600)}
await session('novara_test_owner',1);await session('novara_test_other',2);
const owner={Authorization:'Bearer novara_test_owner'};
const me=await call('/demo/modoante/auth/me',{headers:owner});assert.equal(me.status,200);assert.equal((await me.json()).user.company_name,'Modoante Demo');
assert.equal((await call('/demo/modoante/tickets',{headers:{Authorization:'Bearer novara_test_other'}})).status,403);
assert.equal((await call('/demo/modoante/tickets',{headers:owner})).status,200);
assert.equal((await call('/tickets',{headers:owner})).status,401,'demo token cannot enter production');
const config=await call('/demo/modoante/admin/chatbot',{headers:owner});assert.equal(config.status,200);const configText=JSON.stringify(await config.json());assert.ok(configText.includes('Modoante'));assert.ok(!configText.includes('Fractional Head of CX'));
const oldFetch=globalThis.fetch;let llmMessages;
globalThis.fetch=async(url,options)=>{if(String(url).includes('api.deepseek.com')){llmMessages=JSON.parse(options.body).messages;return new Response(JSON.stringify({choices:[{message:{content:'You can explore study options at https://www.modoante.com/academy . Which subject interests you?'}}]}),{headers:{'Content-Type':'application/json'}})}return oldFetch(url,options)};
const reply=await call('/demo/modoante/',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({sessionId:'synthetic_modoante_test',message:'I want to explore master’s studies in Finland'})});assert.equal(reply.status,200,await reply.clone().text());assert.ok(llmMessages[0].content.includes('Modoante'));assert.ok(!llmMessages[0].content.includes('₹60,000'));
assert.equal(stores[1].prepare('SELECT COUNT(*) as n FROM chat_logs').get().n,1);
assert.equal(stores[0].prepare('SELECT COUNT(*) as n FROM chat_logs').get().n,0,'demo conversations never enter production');
const handover=await call('/demo/modoante/ticket/create',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({sessionId:'synthetic_modoante_test',name:'Demo Visitor',browserId:'synthetic_browser',customerQuery:'Help me explore master’s studies',lastAIReply:'Which subject interests you?'})});assert.equal(handover.status,200,await handover.clone().text());const handoverData=await handover.json();assert.ok(handoverData.success,JSON.stringify(handoverData));
assert.equal(stores[1].prepare('SELECT COUNT(*) as n FROM tickets').get().n,1);
assert.equal(stores[0].prepare('SELECT COUNT(*) as n FROM tickets').get().n,0);
const ticket=stores[1].prepare('SELECT * FROM tickets LIMIT 1').get();
const detail=await call('/demo/modoante/ticket-detail?id='+ticket.id,{headers:owner});
assert.equal(detail.status,200,await detail.clone().text());
assert.equal((await detail.json()).ticket.id,ticket.id);
const sql=await call('/demo/modoante/reports/sql',{method:'POST',headers:{...owner,'Content-Type':'application/json'},body:JSON.stringify({sql:'SELECT status, COUNT(*) AS count FROM tickets GROUP BY status'})});
assert.equal(sql.status,200,await sql.clone().text());assert.equal((await sql.json()).rows[0].count,1);
for(const table of ['conversations','messages','chat_logs','ticket_messages','ticket_notes']) {
 const result=await call('/demo/modoante/reports/sql',{method:'POST',headers:{...owner,'Content-Type':'application/json'},body:JSON.stringify({sql:'SELECT COUNT(*) AS total FROM '+table})});assert.equal(result.status,200,await result.clone().text());
}
const invalid=await call('/demo/modoante/reports/sql',{method:'POST',headers:{...owner,'Content-Type':'application/json'},body:JSON.stringify({sql:'DELETE FROM tickets'})});assert.equal(invalid.status,400);
for(const mode of ['suggest','refine','empathetic','concise','professional','simplify']) {
 const assist=await call('/demo/modoante/ticket/ai-assist',{method:'POST',headers:{...owner,'Content-Type':'application/json'},body:JSON.stringify({ticketId:ticket.id,mode,draft:mode==='suggest'?'':'We are reviewing your study preferences.'})});
 assert.equal(assist.status,200,await assist.clone().text());assert.ok((await assist.json()).suggestion);
}
const previewAssist=await call('/demo/modoante/ticket/ai-assist',{method:'POST',headers:{...owner,'Content-Type':'application/json'},body:JSON.stringify({ticketId:9999,preview:true,mode:'suggest',context:{originalQuery:'My fictional order arrived damaged',latestHumanMessages:[{sender:'customer',message:'Please help with the damaged item'}]}})});
assert.equal(previewAssist.status,200,await previewAssist.clone().text());assert.ok(llmMessages[1].content.includes('fictional order'));assert.ok(!llmMessages[1].content.includes('synthetic_modoante_test'));
const agentReply=await call('/demo/modoante/ticket/agent-message',{method:'POST',headers:{...owner,'Content-Type':'application/json'},body:JSON.stringify({ticketId:ticket.id,message:'This is the synthetic demo support reply.'})});assert.equal(agentReply.status,200,await agentReply.clone().text());
const poll=await call('/demo/modoante/ticket-status?session=synthetic_modoante_test');assert.equal(poll.status,200);assert.ok((await poll.text()).includes('synthetic demo support reply'));
globalThis.fetch=oldFetch;
assert.equal((await worker.fetch(new Request(base+'/demo/modoante/health'),{...env,MODOANTE_DB:undefined},{})).status,503);
console.log('Passed: DB isolation, owner access, wrong-account denial, token separation, CORS, prompt grounding, chat logging, fail-closed configuration.');
