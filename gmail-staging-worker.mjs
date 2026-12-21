import { handleGmail, seal, unseal, b64url, oauthRequest } from './gmail-channel.mjs';
import { handleGmailTickets, syncGmailTickets } from './gmail-ticket-inbox.mjs';
import { ticketInboxPage } from './gmail-ticket-page.mjs';
// Isolated test harness only. No production identity, tickets or background sync.
const encoder=new TextEncoder();
const random=()=>b64url(crypto.getRandomValues(new Uint8Array(32)));
const hash=async s=>b64url(new Uint8Array(await crypto.subtle.digest('SHA-256',encoder.encode(s))));
const cookie=(r,name)=>r.headers.get('Cookie')?.split(';').map(s=>s.trim()).find(s=>s.startsWith(name+'='))?.slice(name.length+1);
const setCookie=(name,value,seconds)=>`${name}=${value}; Path=/; Max-Age=${seconds}; Secure; HttpOnly; SameSite=Lax`;
const headers={'Cache-Control':'no-store','Referrer-Policy':'no-referrer','X-Content-Type-Options':'nosniff','X-Frame-Options':'DENY'};
const redirect=(location,cookies=[])=>{const h=new Headers({...headers,Location:location});for(const c of cookies)h.append('Set-Cookie',c);return new Response(null,{status:303,headers:h});};
const error=(message,status)=>new Response(message,{status,headers});
async function decodeCookie(req,env,name){try{const value=JSON.parse(await unseal(env.GMAIL_TOKEN_KEY,cookie(req,name),name));return value.exp>Date.now()?value:null;}catch{return null;}}
// Strict referrer policy can make navigation POST Origin null; Fetch Metadata still authenticates the browser's same-origin context.
const sameOrigin=(req,url)=>{const origin=req.headers.get('Origin');return origin===url.origin||((!origin||origin==='null')&&req.headers.get('Sec-Fetch-Site')==='same-origin');};
function page(){
  const nonce=random();
  const html=`<!doctype html><html lang="en"><meta charset="UTF-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>NovaraDesk · Gmail staging</title><style nonce="${nonce}">*{box-sizing:border-box}body{margin:0;background:#f3f6f3;font:15px system-ui,sans-serif;color:#18352a}header{background:#fff;padding:22px 5%;border-bottom:1px solid #dce6df;font-size:21px;font-weight:650}main{max-width:680px;margin:45px auto;padding:24px;background:white;border:1px solid #dce6df;border-radius:14px}button{border:0;border-radius:8px;background:#285c47;color:white;padding:10px 15px;cursor:pointer}p{line-height:1.55}</style><header>NovaraDesk <small>· Gmail staging</small></header><main><h1>Gmail channel test</h1><p>Sign in using the approved test Gmail account. Google will request email identity only at sign-in. Gmail permissions are requested separately when connecting the channel.</p><p>Only new emails beginning with <strong>[NovaraDesk test]</strong> are imported. Nothing is sent automatically.</p><form method="POST" action="/auth/start"><button>Sign in with Google</button></form></main></html>`;
  return new Response(html,{headers:{...headers,'Content-Type':'text/html; charset=utf-8','Content-Security-Policy':`default-src 'none'; script-src 'nonce-${nonce}'; style-src 'nonce-${nonce}'; connect-src 'self'; form-action 'self' https://accounts.google.com; base-uri 'none'; frame-ancestors 'none'`}});
}
export default {async scheduled(controller,env,ctx){if(env.GMAIL_AUTO_SYNC==='true'&&env.GMAIL_STAGING==='true')ctx.waitUntil(syncGmailTickets(env,{scheduled:true}).catch(()=>{}));},async fetch(req,env){
  const url=new URL(req.url);
  if(!env.GMAIL_REDIRECT_URI || url.origin!==new URL(env.GMAIL_REDIRECT_URI).origin)return error('Invalid staging origin',403);
  if(url.pathname==='/health')return Response.json({service:'novaradesk-gmail-staging',ready:env.GMAIL_STAGING==='true'&&!!(env.GMAIL_DB&&env.GMAIL_TOKEN_KEY&&env.GMAIL_CLIENT_ID&&env.GMAIL_CLIENT_SECRET&&env.GMAIL_TEST_MAILBOX&&env.GMAIL_TEST_WORKSPACE)},{headers});
  if(env.GMAIL_STAGING!=='true'||!env.GMAIL_TOKEN_KEY)return error('Gmail staging is disabled',503);
  const session=await decodeCookie(req,env,'gmail_stage_session');
  const signedIn=session?.email===env.GMAIL_TEST_MAILBOX.toLowerCase();
  if(req.method==='POST'&&!sameOrigin(req,url))return error('Invalid origin',403);
  if(url.pathname==='/'&&req.method==='GET')return signedIn?ticketInboxPage():page(false);
  if(url.pathname==='/auth/start'&&req.method==='POST'){
    const state='signin.'+random(),verifier=random(),data=await seal(env.GMAIL_TOKEN_KEY,JSON.stringify({state,verifier,exp:Date.now()+600000}),'gmail_stage_login');
    const params=new URLSearchParams({client_id:env.GMAIL_CLIENT_ID,redirect_uri:env.GMAIL_REDIRECT_URI,response_type:'code',scope:'openid email',state,code_challenge:await hash(verifier),code_challenge_method:'S256',prompt:'select_account',login_hint:env.GMAIL_TEST_MAILBOX});
    return redirect('https://accounts.google.com/o/oauth2/v2/auth?'+params,[setCookie('gmail_stage_login',data,600)]);
  }
  if(url.pathname==='/auth/logout'&&req.method==='POST')return redirect('/',[setCookie('gmail_stage_session','',0)]);
  if(url.pathname==='/integrations/gmail/callback'&&req.method==='GET'&&url.searchParams.get('state')?.startsWith('signin.')){
    const state=await decodeCookie(req,env,'gmail_stage_login'),code=url.searchParams.get('code');
    if(!state||state.state!==url.searchParams.get('state')||!code)return error('Sign-in expired or cancelled. Return to the staging home page.',400);
    try{const grant=await oauthRequest(env,{grant_type:'authorization_code',code,redirect_uri:env.GMAIL_REDIRECT_URI,code_verifier:state.verifier});const r=await fetch('https://openidconnect.googleapis.com/v1/userinfo',{headers:{Authorization:'Bearer '+grant.access_token}});if(!r.ok)throw new Error();const profile=await r.json();if(profile.email_verified!==true||String(profile.email).toLowerCase()!==env.GMAIL_TEST_MAILBOX.toLowerCase())return error('Only the approved Gmail test account can sign in.',403);const session=await seal(env.GMAIL_TOKEN_KEY,JSON.stringify({email:profile.email.toLowerCase(),exp:Date.now()+3600000}),'gmail_stage_session');return redirect('/',[setCookie('gmail_stage_login','',0),setCookie('gmail_stage_session',session,3600)]);}catch{return error('Google sign-in failed. Return to the staging home page.',502);}
  }
  const ticketRoutes=new Set(['/tickets','/ticket-detail','/ticket/reply-target','/ticket/update','/ticket/agent-message','/integrations/gmail/sync','/integrations/gmail/sync-status','/integrations/gmail/disconnect']);
  if(ticketRoutes.has(url.pathname)){
    if(!signedIn)return error('Sign in to Gmail staging first.',403);
    return handleGmailTickets(req,env,{status:'active',role:'admin',id:1,workspace_id:env.GMAIL_TEST_WORKSPACE});
  }
  if(url.pathname.startsWith('/integrations/gmail/')){
    if(!signedIn)return error('Sign in to Gmail staging first.',403);
    if(url.pathname==='/integrations/gmail/reply')return error('Reply from the ticket inbox.',409);
    const result=await handleGmail(req,env,{status:'active',role:'admin',id:1,workspace_id:env.GMAIL_TEST_WORKSPACE});
    if(url.pathname.endsWith('/callback')&&result.ok)return redirect('/');
    return result;
  }
  return error('Not found',404);
}};
