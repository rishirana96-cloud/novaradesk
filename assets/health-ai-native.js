(()=> {
 if(!window.NOVARA_HEALTH_MODE)return;
 const id=x=>document.getElementById(x),channel="novara-health-instructions-v1";
 const fields={identity_prompt:"Identity",objective_prompt:"Objective",company_prompt:"Workspace context",tone_prompt:"Voice and tone",response_rules:"Response rules",knowledge_rules:"Knowledge rules",escalation_rules:"Clarification rules",data_collection_rules:"Data collection",restriction_rules:"Restrictions",formatting_rules:"Formatting",custom_instructions:"Additional instructions"};
 const aliases={"Tone & style":"tone_prompt","Food & nutrition rules":"knowledge_rules","Response & clarification rules":"response_rules","Conditional rules":"custom_instructions","Company information":"company_prompt"};
 let peer=null,origin=null,configState=null,analytics=null,pending=new Map(),loaded=false,versionLoaded=false;
 const connected=()=>loaded&&peer&&!peer.closed&&!!configState;
 function validateOrigin(value){const u=new URL(value.trim());if(u.protocol!=="https:"||!u.hostname.endsWith(".chatgpt.site")||u.username||u.password||u.port)throw Error("Enter your private Task Studio address.");return u.origin;}
 function parsePrompt(text){
  const result=Object.fromEntries(Object.keys(fields).map(k=>[k,""]));let current="custom_instructions",native=/^## NovaraDesk: /m.test(String(text||""));
  for(const line of String(text||"").split("\n")){
   const match=line.match(/^## NovaraDesk: (.+)$/)||(!native&&line.match(/^## (Identity|Objective|Workspace context|Company information|Voice and tone|Tone & style|Response rules|Response & clarification rules|Food & nutrition rules|Knowledge rules|Clarification rules|Data collection|Restrictions|Formatting|Additional instructions)$/));
   const key=match&&(Object.keys(fields).find(k=>fields[k]===match[1])||aliases[match[1]]);
   if(key){current=key;continue}
   result[current]+=(result[current]?"\n":"")+line;
  }
  for(const k in result)result[k]=result[k].trim();return result;
 }
 function compile(prompt){return Object.keys(fields).filter(k=>String(prompt[k]||"").trim()).map(k=>"## NovaraDesk: "+fields[k]+"\n"+String(prompt[k]).trim()).join("\n\n");}
 function version(c,status="published",index=0){return {...parsePrompt(c.instructions),id:status==="draft"?-1:c.version,version_number:status==="draft"?c.version+1:c.version,status,compiled_prompt:c.instructions,change_summary:status==="draft"?"Unpublished Task Studio draft":"Task Studio instructions",published_at:c.updatedAt,created_at:c.updatedAt};}
 function request(action,data={}){
  if(!peer||peer.closed||!loaded)return Promise.reject(Error("Connect Task Studio first."));
  return new Promise((resolve,reject)=>{const requestId=crypto.randomUUID();const timer=setTimeout(()=>{pending.delete(requestId);reject(Error("Connection timed out. Reconnect Task Studio."))},60000);pending.set(requestId,{resolve,reject,timer});peer.postMessage({channel,id:requestId,action,...data},origin)});
 }
 function closePending(){for(const p of pending.values()){clearTimeout(p.timer);p.reject(Error("Editing connection closed."))}pending.clear()}
 function reset(){loaded=false;configState=null;analytics=null;versionLoaded=false;closePending();setConnected(false);renderAnalytics();}
 function status(text,error=false){const el=id("healthBridgeStatus");if(el){el.textContent=text;el.style.color=error?"#b42318":""}}
 async function reloadState(){configState=(await request("state")).state;setConnected(true);return configState;}
 async function reloadAnalytics(){try{analytics=(await request("analytics")).analytics;renderAnalytics()}catch(e){status(e.message,true)}}
 function setConnected(value){
  const button=id("healthConnectionButton");if(button){button.dataset.connected=String(value);button.querySelector("span:last-child").textContent=value?"Task Studio connected":"Connect Task Studio"}
  const p=id("panel-chatbot");if(p){p.classList.toggle("health-not-connected",!value);p.querySelectorAll(".admin-tab-panel").forEach(e=>e.inert=!value)}
  const h=id("healthHeaderStatus");if(h)h.textContent=value?"Private connection active":"Not connected";
  if(id("healthConnectStatus"))id("healthConnectStatus").textContent=value?"Connected to the private Task Studio account.":"Connect to load private instructions and actual usage.";
  if(id("healthAnalyticsRefresh"))id("healthAnalyticsRefresh").disabled=!value;
  if(id("chatbotHeaderStatus"))id("chatbotHeaderStatus").disabled=!value||!configState?.configured;
  if(!value&&id("promptDraftLabel")){id("promptDraftLabel").textContent="No connection";id("promptSaveStatus").textContent="Connect Task Studio to load instructions.";}
 }
 function connect(){
  try{origin=validateOrigin(id("healthSiteAddress").value);id("healthSiteAddress").value=origin;localStorage.setItem("novara_external_health_site",origin);if(peer&&!peer.closed)peer.close();reset();peer=window.open(origin+"/novaradesk-config","novara-health-"+crypto.randomUUID(),"popup,width=780,height=780");if(!peer)throw Error("Allow popups and try again.");status("Approve the connection in the private Task Studio window.");}
  catch(e){status(e.message,true)}
 }
 function connectDialog(){id("healthBridgeDialog").showModal();if(connected())status("Connected. You may disconnect from Settings.");}
 window.addEventListener("message",async ev=>{
  if(ev.origin!==origin||ev.source!==peer||ev.data?.channel!==channel)return;
  if(ev.data.action==="ready"){loaded=true;try{await reloadState();id("healthBridgeDialog")?.close();await Promise.allSettled([loadChatbotControlCentre(true),reloadAnalytics()]);status("Connected.")}catch(e){status(e.message,true)}return;}
  const p=pending.get(ev.data.id);if(!p)return;pending.delete(ev.data.id);clearTimeout(p.timer);if(ev.data.error)p.reject(Error(ev.data.error));else p.resolve(ev.data);
 });
 window.addEventListener("pagehide",()=>{if(peer&&!peer.closed)peer.close();closePending()});
 setInterval(()=>{if(loaded&&(!peer||peer.closed)){reset();status("Connection closed. Reconnect to continue.")}},1500);
 async function api(endpoint,options={}){
  if(!connected())throw Error("Connect Task Studio first.");
  const b=typeof options.body==="string"?JSON.parse(options.body):{};
  if(endpoint==="/admin/chatbot"){
    const st=await reloadState(),p=version(st.config),draft=st.draft&&st.draft.version===st.config.version?version(st.draft,"draft"):null;
    id("healthAllowEstimates").checked=!!(draft?st.draft:st.config).allowEstimates;
    return {success:true,profile:{id:1,name:"Task Studio Health AI",provider:"deepseek",model:"deepseek-flash",status:st.enabled?"active":"paused",temperature:.1,max_tokens:1800,timeout_ms:50000},published:p,draft,versions:[...(draft?[draft]:[]),...st.versions.map(x=>version(x,x.version===st.config.version?"published":"archived"))],channels:[{id:1,channel:"website",display_name:"Task Studio",status:st.configured?"connected":"disconnected",account_label:"Private health tracker",settings_json:"{}"}],connections:{deepseek:st.configured}};
  }
  if(endpoint==="/admin/chatbot/draft"){
    const c={instructions:compile(b.prompt||{}),allowEstimates:id("healthAllowEstimates").checked,version:configState.config.version};
    if(c.instructions.length>12000)throw Error("Instructions are limited to 12,000 characters.");
    const result=await request("draft",{config:c});configState.draft=result.draft;return {success:true,draftId:-1,versionNumber:c.version+1,compiledPrompt:c.instructions};
  }
  if(endpoint==="/admin/chatbot/publish"){
    const draft=configState.draft;if(!draft)throw Error("Save the draft before publishing.");const result=await request("publish",{config:draft});configState.config=result.config;configState.draft=null;return {success:true,versionNumber:result.config.version};
  }
  if(endpoint==="/admin/chatbot/rollback"){
    const old=configState.versions.find(v=>v.version===Number(b.versionId));if(!old)throw Error("Version not found.");
    const result=await request("draft",{config:{...old,version:configState.config.version}});configState.draft=result.draft;return {success:true,draftId:-1,versionNumber:configState.config.version+1};
  }
  if(endpoint==="/admin/chatbot/settings"){
    if(!configState.configured)throw Error("Connect your DeepSeek key in Task Studio first.");await request("toggle",{enabled:b.status!=="paused"});return {success:true};
  }
  if(endpoint==="/admin/chatbot/test"){
    const draft=b.useDraft?configState.draft:null;
    if(b.useDraft&&!draft)throw Error("Save your Health AI draft before testing it.");
    const result=(await request("test",{message:b.message,config:draft||undefined})).test;
    return {...result,promptVersion:draft?draft.version+1:configState.config.version};
  }
  throw Error("This operation isn't available in the private Health AI account.");
 }
 function renderAnalytics(){
  const host=id("healthNativeAnalytics");if(!host)return;
  const rows=analytics?.days?.slice(-Number(id("healthAnalyticsPeriod").value));const sum=k=>rows?rows.reduce((n,r)=>n+(Number(r[k])||0),0):null;const fmt=n=>n===null?"—":n.toLocaleString();
  const metrics=[["AI messages",fmt(sum("messages")),"Successful text requests"],["Entries saved",fmt(sum("saved")),"Confirmed health entries"],["Voice notes",fmt(sum("voiceNotes")),"Successful transcriptions"],["Avg. AI response",rows&&sum("parseRequests")?(sum("parseMs")/sum("parseRequests")/1000).toFixed(2)+"s":"—","Text request latency"],["Draft entries",fmt(sum("drafts")),"Proposed for review"],["Spoken replies",fmt(sum("spokenReplies")),"Voice responses"],["Request success",rows&&sum("requests")?Math.round(sum("successes")/sum("requests")*100)+"%":"—","All tracked operations"],["Errors",rows?fmt(sum("requests")-sum("successes")):"—","Failed requests"]];
  id("healthNativeMetrics").replaceChildren(...metrics.map(([label,value,sub])=>{const e=document.createElement("div");e.className="kpi-card";for(const [c,v] of [["kpi-label",label],["kpi-value",value],["kpi-sub",sub]]){const d=document.createElement("div");d.className=c;d.textContent=v;e.append(d)}return e}));
  const chart=id("healthNativeChart");chart.replaceChildren();const max=Math.max(1,...(rows||[]).map(r=>r.messages));for(const r of rows||[]){const col=document.createElement("div");col.className="health-native-bar-col";const bar=document.createElement("div");bar.className="health-native-bar";bar.style.height=Math.max(2,r.messages/max*140)+"px";bar.title=r.day+": "+r.messages;const d=document.createElement("small");d.textContent=rows.length<=7?r.day.slice(5):r.day.endsWith("01")?r.day.slice(5):"";col.append(bar,d);chart.append(col)}
  id("healthAnalyticsStatus").textContent=rows?sum("requests")?"Live usage · "+rows[0].day+" to "+rows.at(-1).day:"No tracked requests in this period.":"Connect Task Studio to view real usage.";
 }
 function navigate(workspace){
  if(!id("healthNativeAnalytics"))return;
  const page=workspace==="chatbot"?"chatbot":workspace==="settings"?"settings":"ai";
  document.querySelectorAll(".view-panel").forEach(p=>p.classList.remove("active"));id("panel-"+page).classList.add("active");
  document.querySelectorAll(".sidebar .nav-item,.test-inbox-nav-link").forEach(n=>n.classList.remove("active"));
  const navId=page==="ai"?"sidebarAiAgent":page==="chatbot"?"sidebarChatbot":"sidebarSettings";id(navId)?.classList.add("active");document.querySelector('[data-inbox-page="'+navId+'"]')?.classList.add("active");
  id("pageHeading").textContent=page==="ai"?"Analytics":page==="chatbot"?"AI Chatbot":"Settings";
  id("pageSubtitle").textContent=page==="ai"?"Monitor Health AI activity and real usage.":page==="chatbot"?"Configure, test and publish your personal Health AI.":"Manage the private Task Studio connection.";
  document.title="NovaraDesk — "+id("pageHeading").textContent;history.replaceState(null,"",location.pathname+location.search+"#"+(page==="ai"?"ai":page));
  id("chatbotStatusControl").classList.toggle("open",page==="chatbot"&&connected());
  if(page==="ai"&&connected())void reloadAnalytics();
  if(page==="chatbot"){if(!versionLoaded){document.querySelector('[data-chatbot-tab="instructions"]')?.click();versionLoaded=true;}if(connected())void loadChatbotControlCentre(true);}
  window.scrollTo({top:0});
 }
 function initialize(){
  if(id("healthNativeAnalytics"))return;document.body.classList.add("novara-health-mode");
  const action=document.querySelector(".topbar-actions"),button=document.createElement("button");button.type="button";button.id="healthConnectionButton";button.className="admin-btn";button.innerHTML='<span class="health-dot"></span><span>Connect Task Studio</span>';button.onclick=()=>{if(connected())navigate("settings");else connectDialog()};action?.append(button);
  const diag=document.createElement("dialog");diag.id="healthBridgeDialog";diag.innerHTML='<h3>Connect your private Task Studio</h3><p class="health-native-privacy">Your Google account is verified. Approve access to instructions and aggregate analytics in the private Task Studio window.</p><label class="admin-field"><span>Task Studio address</span><input id="healthSiteAddress" type="url" placeholder="https://your-workspace.chatgpt.site"></label><p id="healthBridgeStatus" role="status" class="admin-status"></p><div class="admin-command-actions"><button id="healthBridgeCancel" type="button" class="admin-btn">Cancel</button><button id="healthBridgeConnect" type="button" class="admin-btn primary">Connect</button></div>';document.body.append(diag);try{id("healthSiteAddress").value=localStorage.getItem("novara_external_health_site")||""}catch{}id("healthBridgeCancel").onclick=()=>diag.close();id("healthBridgeConnect").onclick=connect;
  const analyticsHost=document.createElement("div");analyticsHost.id="healthNativeAnalytics";analyticsHost.innerHTML='<div class="health-native-head"><span id="healthAnalyticsStatus" class="admin-status">Connect for actual usage.</span><div class="admin-command-actions"><select id="healthAnalyticsPeriod" aria-label="Analytics period"><option value="7">Last 7 days</option><option value="30">Last 30 days</option></select><button id="healthAnalyticsRefresh" class="admin-btn" type="button">Refresh</button></div></div><div class="kpi-grid" id="healthNativeMetrics"></div><article class="admin-card"><h3>AI activity</h3><p class="health-native-privacy">Successful text requests by day. Aggregate usage begins at analytics activation.</p><div id="healthNativeChart" class="health-native-bars"></div></article>';id("panel-ai").append(analyticsHost);id("healthAnalyticsRefresh").onclick=()=>reloadAnalytics();id("healthAnalyticsPeriod").onchange=renderAnalytics;
  const settings=document.createElement("div");settings.id="healthNativeSettings";settings.className="admin-workspace";settings.innerHTML='<article class="admin-card"><h3>Task Studio connection</h3><p id="healthConnectStatus" class="admin-status"></p><div class="admin-command-actions"><button id="healthSettingsConnect" type="button" class="admin-btn">Connect Task Studio</button><button id="healthSettingsDisconnect" type="button" class="admin-btn">Disconnect editing session</button></div><p class="health-native-privacy">Google sign-in is verified by NovaraDesk. Private data requires a separate owner-authorized Task Studio connection. No health records, API keys or existing conversations are shared.</p></article>';id("panel-settings").append(settings);id("healthSettingsConnect").onclick=connectDialog;id("healthSettingsDisconnect").onclick=()=>{if(peer&&!peer.closed)peer.close();peer=null;reset()};
  const estimates=document.createElement("label");estimates.id="healthEstimateSetting";estimates.innerHTML='<input type="checkbox" id="healthAllowEstimates"> Allow labelled nutrition estimates for foods missing from the glossary';id("promptSections").before(estimates);
  id("chatbotRulesTitle").parentElement.querySelector("p").textContent="Tell Health AI how to handle specific situations. First matching rule takes priority.";
  const pairs=[["handoff","Medication / symptoms",{condition:"The user asks for diagnosis or treatment.",action:"Do not diagnose or prescribe. Suggest discussing medical questions with a clinician."}],["refund","Unknown nutrition",{condition:"A food is missing from the glossary.",action:"Use an approximate estimate only when enabled, label the assumptions and ask the user to review."}],["clarify","Missing information",{condition:"A reported measurement is unclear.",action:"Ask one focused clarification; never save automatically."}]];
  for(const [key,label,rule] of pairs){const b=document.querySelector('[data-chatbot-rule-template="'+key+'"]');if(b)b.textContent=label;try{conditionalRuleTemplates[key]=rule}catch{}}
  const replacements={company_prompt:["Task Studio context","Approved personal-workspace context"],escalation_rules:["Clarification rules","When to ask a follow-up"],data_collection_rules:["Data collection","How to capture the reported health entry"],knowledge_rules:["Knowledge rules","Food glossary and factual sources"]};
  for(const [key,[name,description]] of Object.entries(replacements)){const head=document.querySelector('[data-prompt-field="'+key+'"]')?.parentElement?.querySelector(".prompt-section-head");if(head){head.querySelector("strong").textContent=name;head.querySelector("span").textContent=description}}
  const disclosure=document.createElement("p");disclosure.id="healthDisclosure";disclosure.textContent="These instructions apply only to Task Studio. Tests prepare a draft; your health log is never saved by a test.";id("instructionSearchStatus")?.parentElement?.after(disclosure);
  const starters=["I drank 250 ml of water","Lunch: 100 g rice","I walked for 30 minutes"];id("chatbotStarterPrompts").querySelectorAll("button").forEach((b,i)=>{if(starters[i]){b.textContent=starters[i];b.dataset.chatbotStarter=starters[i]}else b.hidden=true});
  id("chatbotTestInput").placeholder="Test a health update…";id("chatbotTestThread").innerHTML='<div class="test-message ai">Test a health update. Nothing is saved.</div>';
  const modelnote=document.createElement("p");modelnote.className="health-native-privacy";modelnote.textContent="The Health AI model is configured in Task Studio. You can change its operational status here.";id("chatbotTab-model").prepend(modelnote);
  for(const k of ["chatbotProvider","chatbotModel","chatbotTemperature","chatbotMaxTokens","chatbotTimeout","chatbotFallbackModel","chatbotRetryAttempts"]){const el=id(k);if(el)el.disabled=true;}
  document.querySelectorAll("[data-model-preset],[data-response-style]").forEach(e=>e.disabled=true);
  document.querySelectorAll('#chatbotTab-model .admin-btn:not(#saveModelSettings)').forEach(e=>{if(e.id!=="chatbotPauseBtn")e.disabled=true});
  id("saveModelSettings").textContent="Save operational status";
  // Channel details are informational; the actual credential is in Task Studio.
  id("chatbotTab-channels").addEventListener("click",e=>{if(e.target.closest("[data-channel-configure],[data-channel-save]")){e.stopImmediatePropagation();navigate("settings");}},true);
  setConnected(false);renderAnalytics();navigate(location.hash==="#ai"?"ai":location.hash==="#settings"?"settings":"chatbot");
 }
 window.NovaraHealthWorkspace={initialize,navigate,api,connected,draftEstimateMatches:()=>!!configState?.draft&&configState.draft.allowEstimates===id("healthAllowEstimates").checked};
})();
