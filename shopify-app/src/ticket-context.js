// Read-only, operator-selected context. Never treats an order number as customer proof.
const json=(body,status=200)=>Response.json(body,{status,headers:{'cache-control':'no-store','x-content-type-options':'nosniff'}});
const idPattern=/^[1-9][0-9]{0,14}$/;
const orderPattern=/^#?[0-9]{1,20}$/;
async function upstream(env,path,credential){
 // The deployment must pin this service binding to a dedicated workspace DB.
 // No caller-supplied hostname, service, workspace or destination is forwarded.
 return env.NOVARA_TICKETS.fetch(new Request('https://novara-tickets.internal'+path,{
  headers:{authorization:'Bearer '+credential},signal:AbortSignal.timeout(10000)
 }));
}
export async function ticketContext(request,env,identity,readOrders){
 const url=new URL(request.url),ticketId=url.searchParams.get('ticket')||'',number=url.searchParams.get('order')||'';
 if(!idPattern.test(ticketId)||!orderPattern.test(number))return json({error:'Enter a valid ticket ID and numeric order number.'},400);
 // Refuse to connect a generic/shared ticket service based only on app_users metadata.
 if(!env.NOVARA_TICKETS||!env.TICKET_WORKSPACE_ID)return json({error:'The isolated ticket workspace is not configured.'},503);
 if(env.TICKET_WORKSPACE_ID!==identity.user.workspace_id)return json({error:'This ticket service does not belong to your workspace.'},403);
 const authResponse=await upstream(env,'/auth/me',identity.credential);
 if(!authResponse.ok)return json({error:'Ticket workspace sign-in could not be verified.'},authResponse.status===401||authResponse.status===403?authResponse.status:502);
 const auth=await authResponse.json(),user=auth.user;
 if(auth.success!==true||user?.status!=='active'||user.role!=='admin'||user.workspace_id!==identity.user.workspace_id)return json({error:'An active administrator of the linked ticket workspace is required.'},403);
 const response=await upstream(env,'/ticket-detail?id='+ticketId,identity.credential);
 if(response.status===404)return json({error:'Ticket not found in the linked workspace.'},404);
 if(!response.ok)return json({error:'The ticket workspace is temporarily unavailable.'},502);
 const detail=await response.json(),ticket=detail.ticket;
 if(!ticket||String(ticket.id)!==ticketId||(ticket.workspace_id!==undefined&&ticket.workspace_id!==identity.user.workspace_id))return json({error:'Ticket not found in the linked workspace.'},404);
 const orderResponse=await readOrders(request);
 if(!orderResponse.ok)return orderResponse;
 const data=await orderResponse.json();
 if(data.shop!==identity.shop||!Array.isArray(data.orders))return json({error:'Order context could not be verified.'},502);
 const matches=data.orders.filter(o=>typeof o.name==='string'&&o.name.replace(/^#/,'')===number.replace(/^#/,''));
 if(matches.length!==1)return json({error:matches.length?'The order number is ambiguous.':'That exact order was not found.'},matches.length?409:404);
 // Discard customer messages, notes and conversation history returned by the backend.
 return json({shop:identity.shop,workspace:identity.user.workspace_id,
  ticket:{id:String(ticket.id),subject:String(ticket.subject||'').slice(0,300),status:String(ticket.status||''),priority:String(ticket.priority||'')},
  orders:matches,association:'operator-selected',customerVerified:false});
}
