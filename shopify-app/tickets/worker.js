// Internal-only, read-only synthetic ticket workspace for Shopify staging.
const json=(body,status=200)=>Response.json(body,{status,headers:{'cache-control':'no-store','x-content-type-options':'nosniff'}});
export async function ticketService(request,env){
 try{
  const url=new URL(request.url);
  if(url.hostname!=='novara-tickets.internal'||request.method!=='GET'||!['/auth/me','/ticket-detail'].includes(url.pathname))return json({error:'Not found'},404);
  if(!env.DB||!env.NOVARA_IDENTITY||!env.WORKSPACE_ID)return json({error:'Ticket workspace is not configured'},503);
  const credential=request.headers.get('authorization')||'';
  if(!credential.startsWith('Bearer ')||credential.length>12007)return json({error:'Sign-in required'},401);
  const response=await env.NOVARA_IDENTITY.fetch(new Request('https://novara-identity.internal/auth/me',{headers:{authorization:credential},signal:AbortSignal.timeout(10000)}));
  if(!response.ok)return json({error:'Workspace sign-in could not be verified'},[401,403].includes(response.status)?response.status:502);
  const identity=await response.json(),user=identity.user;
  if(identity.success!==true||user?.status!=='active'||user.role!=='admin'||user.workspace_id!==env.WORKSPACE_ID)return json({error:'Workspace administrator required'},403);
  if(url.pathname==='/auth/me')return json({success:true,user:{id:user.id,role:user.role,status:user.status,workspace_id:user.workspace_id}});
  const id=url.searchParams.get('id')||'';
  if(!/^[1-9][0-9]{0,14}$/.test(id))return json({error:'Valid ticket ID required'},400);
  const ticket=await env.DB.prepare('SELECT id,workspace_id,subject,status,priority FROM tickets WHERE id=? AND workspace_id=? LIMIT 1').bind(Number(id),user.workspace_id).first();
  return ticket?json({ticket}):json({error:'Ticket not found'},404);
 }catch{return json({error:'Ticket workspace temporarily unavailable'},502)}
}
export default {fetch(request,env){return ticketService(request,env)}};
