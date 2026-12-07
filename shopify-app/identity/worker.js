// Internal-only staging identity adapter. Never bind to a production database.
const json=(body,status=200)=>Response.json(body,{status,headers:{'cache-control':'no-store'}});
const decode=value=>Uint8Array.from(atob(value.replace(/-/g,'+').replace(/_/g,'/')),c=>c.charCodeAt(0));
export async function verifyGoogle(token,audience,fetcher=fetch,now=Date.now()/1000){
 const parts=String(token||'').split('.');if(parts.length!==3||token.length>12000)throw Error('Invalid credential');
 const header=JSON.parse(new TextDecoder().decode(decode(parts[0])));
 if(header.alg!=='RS256'||typeof header.kid!=='string')throw Error('Invalid credential');
 const response=await fetcher('https://www.googleapis.com/oauth2/v3/certs',{signal:AbortSignal.timeout(10000),cf:{cacheTtl:3600,cacheEverything:true}});
 if(!response.ok)throw Error('Signing keys unavailable');
 const keys=await response.json(),jwk=keys.keys?.find(k=>k.kid===header.kid&&k.kty==='RSA');if(!jwk)throw Error('Invalid credential');
 const key=await crypto.subtle.importKey('jwk',jwk,{name:'RSASSA-PKCS1-v1_5',hash:'SHA-256'},false,['verify']);
 if(!await crypto.subtle.verify('RSASSA-PKCS1-v1_5',key,decode(parts[2]),new TextEncoder().encode(parts[0]+'.'+parts[1])))throw Error('Invalid credential');
 const c=JSON.parse(new TextDecoder().decode(decode(parts[1])));
 if(c.aud!==audience||!['https://accounts.google.com','accounts.google.com'].includes(c.iss)||!Number.isFinite(c.exp)||c.exp<=now||!Number.isFinite(c.iat)||c.iat>now+60||(c.nbf!==undefined&&(!Number.isFinite(c.nbf)||c.nbf>now+60))||typeof c.sub!=='string'||!c.sub||c.email_verified!==true||typeof c.email!=='string')throw Error('Invalid credential');
 const email=c.email.toLowerCase();
 // Staging bootstrap by email is limited to Gmail, where Google is authoritative.
 if(!/^[^@\s]+@gmail\.com$/.test(email))throw Error('Use the approved staging Gmail account');
 return {sub:c.sub,email};
}
export async function identity(request,env,fetcher=fetch){
 if(new URL(request.url).pathname!=='/auth/me'||request.method!=='GET')return json({error:'Not found'},404);
 if(!env.DB||!env.GOOGLE_CLIENT_ID)return json({error:'Identity service is not configured'},503);
 let profile;
 try{profile=await verifyGoogle((request.headers.get('authorization')||'').replace(/^Bearer /,''),env.GOOGLE_CLIENT_ID,fetcher)}catch{return json({error:'Sign-in could not be verified'},401)}
 try{
 const admin=await env.DB.prepare("SELECT id,google_sub,email,workspace_id FROM staging_workspace_admins WHERE email=? AND status='active'").bind(profile.email).first();
 if(!admin||(admin.google_sub&&admin.google_sub!==profile.sub))return json({error:'Staging workspace access has not been approved'},403);
 await env.DB.prepare('UPDATE staging_workspace_admins SET google_sub=? WHERE id=? AND google_sub IS NULL').bind(profile.sub,admin.id).run();
 const bound=await env.DB.prepare("SELECT id,workspace_id FROM staging_workspace_admins WHERE id=? AND google_sub=? AND status='active'").bind(admin.id,profile.sub).first();
 if(!bound)return json({error:'Staging workspace access has not been approved'},403);
 return json({success:true,user:{id:bound.id,workspace_id:bound.workspace_id,role:'admin',status:'active'}});
 }catch{return json({error:'Identity service temporarily unavailable'},503)}
}
export default {fetch(request,env){return identity(request,env)}};
