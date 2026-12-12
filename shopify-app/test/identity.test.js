import {test} from 'node:test';
import assert from 'node:assert/strict';
import {generateKeyPairSync,sign} from 'node:crypto';
import {DatabaseSync} from 'node:sqlite';
import {readFileSync} from 'node:fs';
import {verifyGoogle,identity} from '../identity/worker.js';
const {publicKey,privateKey}=generateKeyPairSync('rsa',{modulusLength:2048});
const jwk={...publicKey.export({format:'jwk'}),kid:'fixture-key'},now=Math.floor(Date.now()/1000);
function token(claims={},key=privateKey){const b=v=>Buffer.from(JSON.stringify(v)).toString('base64url'),p=b({alg:'RS256',kid:'fixture-key'})+'.'+b({aud:'fixture-client',iss:'https://accounts.google.com',exp:now+600,iat:now,sub:'fixture-sub',email:'fixture@gmail.com',email_verified:true,...claims});return p+'.'+sign('RSA-SHA256',Buffer.from(p),key).toString('base64url')}
const keys=async()=>Response.json({keys:[jwk]});
test('real RSA signature verifies Google issuer and audience',async()=>assert.deepEqual(await verifyGoogle(token(),'fixture-client',keys),{sub:'fixture-sub',email:'fixture@gmail.com'}));
for(const claims of [{aud:'wrong'},{iss:'https://attacker.invalid'},{exp:0},{exp:'99999999999'},{iat:now+3600},{email_verified:false},{email:'external@other.example'},{sub:''}])test('reject invalid identity '+JSON.stringify(claims),async()=>assert.rejects(verifyGoogle(token(claims),'fixture-client',keys)));
test('reject mismatched RSA signing key',async()=>{const other=generateKeyPairSync('rsa',{modulusLength:2048});await assert.rejects(verifyGoogle(token({},other.privateKey),'fixture-client',keys))});
function setup(){
 const db=new DatabaseSync(':memory:');
 db.exec(readFileSync(new URL('../identity/schema.sql',import.meta.url),'utf8'));
 const DB={prepare(sql){return {bind(...args){return {
  first:async()=>db.prepare(sql).get(...args),
  run:async()=>db.prepare(sql).run(...args)
 }}}}};
 return {db,env:{GOOGLE_CLIENT_ID:'fixture-client',DB}};
}
const req=t=>new Request('https://identity.internal/auth/me',{headers:{authorization:'Bearer '+t}});
test('unknown Gmail cannot self-enroll or choose a workspace',async()=>{const {env,db}=setup();assert.equal((await identity(req(token()),env,keys)).status,403);assert.equal(db.prepare('SELECT COUNT(*) n FROM staging_workspace_admins').get().n,0)});
test('only approved Gmail binds once to immutable subject and server-selected workspace',async()=>{const {env,db}=setup();db.prepare('INSERT INTO staging_workspace_admins(email,workspace_id,status) VALUES(?,?,?)').run('fixture@gmail.com','staging-workspace','active');const r=await identity(req(token()),env,keys);assert.equal(r.status,200);assert.equal((await r.json()).user.workspace_id,'staging-workspace');assert.equal(db.prepare('SELECT google_sub FROM staging_workspace_admins').get().google_sub,'fixture-sub');assert.equal((await identity(req(token({sub:'other-sub'})),env,keys)).status,403)});
test('blocked admin is denied even with a valid Google token',async()=>{const {env,db}=setup();db.prepare('INSERT INTO staging_workspace_admins(email,workspace_id,status) VALUES(?,?,?)').run('fixture@gmail.com','staging-workspace','blocked');assert.equal((await identity(req(token()),env,keys)).status,403)});
