import {test} from 'node:test';
import assert from 'node:assert/strict';
import {ticketService} from '../tickets/worker.js';
const user={id:1,workspace_id:'novara-shopify-staging',role:'admin',status:'active'};
function fixture(overrides={}){
 const calls=[];
 const env={WORKSPACE_ID:user.workspace_id,NOVARA_IDENTITY:{fetch:async request=>{calls.push(request);return Response.json({success:true,user})}},DB:{prepare:sql=>({bind:(...args)=>({first:async()=>{calls.push({sql,args});return args[0]===1?{id:1,workspace_id:args[1],subject:'Synthetic',status:'open',priority:'normal'}:null}})})},...overrides};
 return {env,calls};
}
const request=(path='/ticket-detail?id=1',host='novara-tickets.internal',method='GET')=>new Request('https://'+host+path,{method,headers:{authorization:'Bearer test-credential'}});
test('ticket service returns only a ticket in the authenticated workspace',async()=>{
 const {env,calls}=fixture(),response=await ticketService(request(),env);
 assert.equal(response.status,200);assert.equal((await response.json()).ticket.workspace_id,user.workspace_id);
 assert.equal(calls[0].url,'https://novara-identity.internal/auth/me');assert.equal(calls[0].headers.get('authorization'),'Bearer test-credential');
 assert.deepEqual(calls[1].args,[1,user.workspace_id]);assert.match(calls[1].sql,/WHERE id=\? AND workspace_id=\?/);
});
test('ticket service rejects public hosts and mutations',async()=>{
 const {env,calls}=fixture();
 assert.equal((await ticketService(request('/auth/me','public.workers.dev'),env)).status,404);
 assert.equal((await ticketService(request('/auth/me','novara-tickets.internal','POST'),env)).status,404);assert.equal(calls.length,0);
});
test('ticket service fails closed without bindings or credential',async()=>{
 assert.equal((await ticketService(request(),{})).status,503);
 const {env,calls}=fixture();assert.equal((await ticketService(new Request('https://novara-tickets.internal/auth/me'),env)).status,401);assert.equal(calls.length,0);
});
test('ticket service rejects inactive, staff and cross-workspace identities before DB access',async()=>{
 for(const delta of [{status:'blocked'},{role:'agent'},{workspace_id:'other'}]){
  const {env,calls}=fixture({NOVARA_IDENTITY:{fetch:async()=>Response.json({success:true,user:{...user,...delta}})}});
  assert.equal((await ticketService(request(),env)).status,403);assert.equal(calls.length,0);
 }
});
test('ticket service rejects malformed IDs and missing tickets',async()=>{
 const {env}=fixture();assert.equal((await ticketService(request('/ticket-detail?id=1%20OR%201'),env)).status,400);
 assert.equal((await ticketService(request('/ticket-detail?id=2'),env)).status,404);
});
test('ticket service provides minimal administrator identity',async()=>{
 const {env}=fixture();assert.deepEqual(await (await ticketService(request('/auth/me'),env)).json(),{success:true,user});
});
test('ticket service conceals upstream failures',async()=>{
 const {env}=fixture({NOVARA_IDENTITY:{fetch:async()=>{throw Error('private upstream details')}}});
 const response=await ticketService(request(),env);assert.equal(response.status,502);assert.doesNotMatch(await response.text(),/private/);
});
