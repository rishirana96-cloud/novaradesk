const fs=require('fs'),vm=require('vm'),assert=require('assert/strict');
const source=fs.readFileSync('index.html','utf8');const start=source.indexOf('(function () {\n    const nativeFetch = window.fetch.bind(window);');assert(start>0);const code=source.slice(start,source.indexOf('</script>',start));
const base='https://novara-cx-ai.rishi-rana96.workers.dev';
function scenario({preview=false,modoante=false,productionToken=null,demoToken=null}) {
 const requests=[];const local={getItem:key=>key==='novara_google_id_token'?productionToken:key==='novara_modoante_google_id_token'?demoToken:null};const empty={getItem:()=>null};
 const window={NOVARA_MODOANTE:modoante,NOVARA_DEMO_MODE:preview,NOVARA_PREVIEW_TOKEN_SOURCE:preview&&!productionToken&&demoToken?'modoante':undefined,NOVARA_AUTH_TOKEN_KEY:modoante?'novara_modoante_google_id_token':'novara_google_id_token',NOVARA_LOCAL_STORAGE:preview?empty:local,NOVARA_SESSION_STORAGE:empty,localStorage:local,sessionStorage:empty,NOVARA_DEMO_API:async()=>({mock:true}),fetch:async(input,options)=>{requests.push({url:String(input),token:options?.headers?.get?.('Authorization')});return {ok:true}}};
 const ctx={window,URL,Request,Headers,location:{href:'https://desk.novaracx.com/'}};vm.createContext(ctx);vm.runInContext(code,ctx);return {window,requests};
}
(async()=>{
 let env=scenario({preview:true,productionToken:'synthetic-main',demoToken:'synthetic-demo'});await env.window.fetch(base+'/ticket/ai-assist',{method:'POST'});assert.equal(env.requests[0].url,base+'/ticket/ai-assist');assert.equal(env.requests[0].token,'Bearer synthetic-main');assert((await env.window.fetch(base+'/tickets')).mock);
 env=scenario({preview:true,demoToken:'synthetic-demo'});await env.window.fetch(base+'/ticket/ai-assist',{method:'POST'});assert.equal(env.requests[0].url,base+'/demo/modoante/ticket/ai-assist');assert.equal(env.requests[0].token,'Bearer synthetic-demo');
 env=scenario({modoante:true,demoToken:'synthetic-demo'});await env.window.fetch(base+'/tickets');assert.equal(env.requests[0].url,base+'/demo/modoante/tickets');
 env=scenario({productionToken:'synthetic-main'});await env.window.fetch(base+'/tickets');assert.equal(env.requests[0].url,base+'/tickets');
 env=scenario({});await assert.rejects(env.window.fetch(base+'/tickets'),/Authentication required/);
 console.log('Passed: preview assist uses the verified account token; demo-only preview remains routed to its own backend; production and Modoante stay separate; unauthenticated API calls fail closed.');
})().catch(e=>{console.error(e);process.exitCode=1});
