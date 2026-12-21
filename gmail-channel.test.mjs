import test from "node:test";
import assert from "node:assert/strict";
import {b64url,unb64,seal,unseal,normalizeMessage,eligible,buildReply,handleGmail} from "./gmail-channel.mjs";
const enc=new TextEncoder(),dec=new TextDecoder();
const message={id:"m1",threadId:"t1",internalDate:"1700000000000",payload:{headers:[
  {name:"From",value:"Customer <customer@example.com>"},{name:"Subject",value:"[NovaraDesk test] Hello"},
  {name:"Message-ID",value:"<m1@example.com>"},{name:"References",value:"<old@example.com>"}],
  mimeType:"multipart/mixed",parts:[{mimeType:"text/plain",body:{data:b64url(enc.encode("Hello 👋"))}},
  {mimeType:"application/pdf",filename:"order.pdf",body:{attachmentId:"a1",size:100}}]}};
test("token encryption binds ciphertext to its workspace",async()=>{
 const key=b64url(crypto.getRandomValues(new Uint8Array(32)));
 const cipher=await seal(key,"refresh-secret","workspace-a");
 assert.equal(await unseal(key,cipher,"workspace-a"),"refresh-secret");
 await assert.rejects(unseal(key,cipher,"workspace-b"));
 assert.notEqual(cipher,await seal(key,"refresh-secret","workspace-a"));
});
test("MIME extraction stores text and attachment metadata only",()=>{
 const m=normalizeMessage(message);
 assert.equal(m.text,"Hello 👋");assert.equal(m.threadId,"t1");assert.equal(m.attachments[0].name,"order.pdf");
});
test("ordinary or pre-connection personal mail cannot be imported",()=>{
 const m=normalizeMessage(message);
 assert.equal(eligible(m,1700000000000),true);
 assert.equal(eligible({...m,subject:"Personal mail"},0),false);
 assert.equal(eligible(m,1700000000001),false);
});
test("reply preserves the original thread and uses safe encoded text",()=>{
 const reply=buildReply(normalizeMessage(message),"Hi 👋");
 assert.equal(reply.threadId,"t1"); const raw=dec.decode(unb64(reply.raw));
 assert.match(raw,/In-Reply-To: <m1@example.com>/);assert.match(raw,/References: <old@example.com> <m1@example.com>/);
 assert.ok(raw.includes("To: Customer <customer@example.com>"));
 assert.throws(()=>buildReply({...normalizeMessage(message),replyTo:"a@example.com\r\nBcc: b@example.com"},"Hi"));
});
test("unconfigured feature is disabled and non-admin or wrong workspace fails closed",async()=>{
 const request=new Request("https://staging.example/integrations/gmail/start",{method:"POST"});
 assert.equal((await handleGmail(request,{},null)).status,503);
 const env={GMAIL_STAGING:"true",GMAIL_DB:{},GMAIL_CLIENT_ID:"test",GMAIL_CLIENT_SECRET:"test",GMAIL_TOKEN_KEY:"test",GMAIL_TEST_MAILBOX:"test@example.com",GMAIL_TEST_WORKSPACE:"test",GMAIL_REDIRECT_URI:"https://staging.example/integrations/gmail/callback"};
 assert.equal((await handleGmail(request,env,{status:"active",role:"admin",workspace_id:"other"})).status,403);
 assert.equal((await handleGmail(request,env,{status:"active",role:"agent",workspace_id:"test"})).status,403);
});
