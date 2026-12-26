import { createClient } from "https://esm.sh/@supabase/supabase-js@2";
const cors={"Access-Control-Allow-Origin":"*","Access-Control-Allow-Headers":"authorization, apikey, content-type","Access-Control-Allow-Methods":"POST, OPTIONS"};
const reply=(data:Record<string,unknown>,status=200)=>Response.json(data,{status,headers:cors});
const str=(v:unknown,n=1000)=>typeof v==="string"?v.trim().slice(0,n):"";
Deno.serve(async(req)=>{
 if(req.method==="OPTIONS")return new Response("ok",{headers:cors});
 if(req.method!=="POST")return reply({error:"Method not allowed."},405);
 try{
  const url=Deno.env.get("SUPABASE_URL"),key=Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
  if(!url||!key)throw new Error("Supabase service is not configured.");
  const admin=createClient(url,key,{auth:{persistSession:false,autoRefreshToken:false}});
  const auth=req.headers.get("Authorization")||"";
  const jwt=auth.replace(/^Bearer\s+/i,"");
  const {data:{user},error:userError}=await admin.auth.getUser(jwt);
  if(userError||!user)return reply({error:"Authentication required."},401);
  const {data:assignments,error:assignmentError}=await admin.from("user_scope_assignments")
   .select("role,org_unit_id").eq("user_id",user.id).eq("is_active",true).eq("is_primary",true);
  if(assignmentError)throw assignmentError;
  const roles=(assignments||[]).map(x=>x.role);
  const isAdmin=roles.some(x=>["admin","system_admin","national_admin"].includes(x));
  const body=await req.json(),op=str(body.operation,48);
  const limit=op==="process_due_escalations"?5:op==="update_escalation_settings"?5:op==="list_alerts"?60:30;
  const {data:rateRows,error:rateError}=await admin.rpc("ims_consume_rate_limit",{
   p_bucket_key:"ims-device-alert-escalation:"+user.id+":"+op,p_limit:limit,p_window_seconds:60
  });
  if(rateError)throw rateError;
  const rate=Array.isArray(rateRows)?rateRows[0]:rateRows;
  if(!rate?.allowed)return reply({error:"IMS alert API rate limit exceeded.",retryAfterSeconds:rate?.retry_after_seconds||60},429);
  if(op==="list_alerts"){
   const {data:rows,error}=await admin.from("ims_device_alerts").select("*").order("opened_at",{ascending:false}).limit(100);
   if(error)throw error;
   const visible=[];
   for(const row of rows||[]){
    const {data:allowed,error:scopeErr}=await admin.rpc("ims_device_alert_scope_check",{p_actor_user_id:user.id,p_device_id:row.device_id});
    if(scopeErr)throw scopeErr;
    if(!allowed)continue;
    const {data:device}=await admin.from("ims_device_registry").select("employee_name_snapshot,employee_code_snapshot,role_snapshot,device_model,manufacturer").eq("id",row.device_id).maybeSingle();
    const {data:assignedUser}=row.assigned_to
      ?await admin.from("user_profiles").select("display_name,employee_code").eq("user_id",row.assigned_to).maybeSingle()
      :{data:null};
    visible.push({...row,device:device||null,assignedUser:assignedUser||null});
   }
   return reply({alerts:visible});
  }
  if(op==="update_escalation_settings"){
   if(!isAdmin)return reply({error:"Only Admin can change escalation timings."},403);
   const rsm=Number(body.rsmAfterMinutes),adminAfter=Number(body.adminAfterMinutes),repeat=Number(body.repeatAdminEveryMinutes);
   const offlineAfter=Number(body.offlineAfterMinutes??30);
   const healthCheckRaw=body.healthCheckIntervalMinutes;
   const healthCheck=healthCheckRaw===null||healthCheckRaw===""||healthCheckRaw===undefined?null:Number(healthCheckRaw);
   if(!Number.isInteger(rsm)||!Number.isInteger(adminAfter)||!Number.isInteger(repeat)||rsm<1||rsm>1440||adminAfter<=rsm||adminAfter>2880||repeat<5||repeat>1440
      ||!Number.isInteger(offlineAfter)||offlineAfter<5||offlineAfter>1440
      ||(healthCheck!==null&&(!Number.isInteger(healthCheck)||healthCheck<1||healthCheck>1440)))
    return reply({error:"Invalid escalation or health monitoring settings."},400);
   const {error}=await admin.from("ims_device_alert_escalation_settings").upsert({
    id:true,rsm_after_minutes:rsm,admin_after_minutes:adminAfter,repeat_admin_every_minutes:repeat,
    offline_after_minutes:offlineAfter,health_check_interval_minutes:healthCheck,
    updated_by:user.id,updated_at:new Date().toISOString()
   },{onConflict:"id"});
   if(error)throw error;
   const {data:openAlerts,error:openAlertsError}=await admin.from("ims_device_alerts")
    .select("id,opened_at,last_escalated_level").neq("status","resolved");
   if(openAlertsError)throw openAlertsError;
   for(const alert of openAlerts||[]){
    const nextAt=alert.last_escalated_level===0
      ?new Date(new Date(alert.opened_at).getTime()+rsm*60*1000)
      :alert.last_escalated_level===1
        ?new Date(new Date(alert.opened_at).getTime()+adminAfter*60*1000)
        :new Date(Date.now()+repeat*60*1000);
    const {error:rescheduleError}=await admin.from("ims_device_alerts")
      .update({next_escalation_at:nextAt.toISOString(),updated_at:new Date().toISOString()}).eq("id",alert.id);
    if(rescheduleError)throw rescheduleError;
   }
   return reply({saved:true,rsmAfterMinutes:rsm,adminAfterMinutes:adminAfter,repeatAdminEveryMinutes:repeat,offlineAfterMinutes:offlineAfter,healthCheckIntervalMinutes:healthCheck});
  }
  if(op==="get_escalation_settings"){
   if(!isAdmin)return reply({error:"Only Admin can view global escalation settings."},403);
   const {data,error}=await admin.from("ims_device_alert_escalation_settings").select("*").eq("id",true).single();
   if(error)throw error;
   return reply({rsmAfterMinutes:data.rsm_after_minutes,adminAfterMinutes:data.admin_after_minutes,repeatAdminEveryMinutes:data.repeat_admin_every_minutes,offlineAfterMinutes:data.offline_after_minutes??30,healthCheckIntervalMinutes:data.health_check_interval_minutes??null});
  }
  if(op==="process_due_escalations"){
   if(!isAdmin)return reply({error:"Only Admin can run the escalation processor."},403);
   const {data,error}=await admin.rpc("ims_escalate_due_device_alerts");
   if(error)throw error;
   return reply({processed:(data||[]).length,escalations:data||[]});
  }
  const alertId=str(body.alertId,64);
  if(!/^[0-9a-f-]{36}$/i.test(alertId))return reply({error:"A valid alert ID is required."},400);
  const {data:alert,error:alertError}=await admin.from("ims_device_alerts").select("id,device_id,org_unit_id,status").eq("id",alertId).maybeSingle();
  if(alertError)throw alertError;
  if(!alert)return reply({error:"Alert not found."},404);
  const {data:device,error:deviceError}=await admin.from("ims_device_registry").select("owner_user_id,org_unit_id,role_snapshot").eq("id",alert.device_id).single();
  if(deviceError)throw deviceError;
  const {data:scope,error:scopeError}=await admin.rpc("ims_device_alert_scope_check",{p_actor_user_id:user.id,p_device_id:alert.device_id});
  if(scopeError)throw scopeError;
  if(!scope)return reply({error:"You do not have access to this device alert."},403);
  if(op==="acknowledge_alert"){
   if(alert.status==="resolved")return reply({error:"Resolved alerts cannot be acknowledged."},409);
   const {data:ackRows,error}=await admin.rpc("ims_acknowledge_device_alert",{
    p_alert_id:alertId,p_actor_user_id:user.id,p_actor_role:roles[0]||"user",p_reason:str(body.reason,500)
   });
   if(error)throw error;
   const acknowledged=Array.isArray(ackRows)?ackRows[0]:ackRows;
   return reply({alertId,status:acknowledged?.status||"acknowledged"});
  }
  if(op==="start_work"){
   if(alert.status==="resolved")return reply({error:"Resolved alerts cannot be moved to in progress."},409);
   const {data:workRows,error}=await admin.rpc("ims_start_device_alert_work",{
    p_alert_id:alertId,p_actor_user_id:user.id,p_actor_role:roles[0]||"user",p_reason:str(body.reason,500)
   });
   if(error){
    if(/must be acknowledged|resolved|not found/i.test(error.message))return reply({error:error.message},409);
    throw error;
   }
   const working=Array.isArray(workRows)?workRows[0]:workRows;
   return reply({alertId,status:working?.status||"in_progress",assignedTo:working?.assigned_to||user.id,assignedAt:working?.assigned_at});
  }
  if(op==="resolve_alert"){
   if(body.recoveryVerified!==true)return reply({error:"Verified recovery is required before resolving an alert."},400);
   const evidence=body.evidence&&typeof body.evidence==="object"?body.evidence:{};
   const {data:resolvedRows,error}=await admin.rpc("ims_resolve_device_alert",{
    p_alert_id:alertId,p_actor_user_id:user.id,p_actor_role:roles[0]||"user",
    p_reason:str(body.reason,500),p_evidence:evidence
   });
   if(error){
    if(/does not verify recovery|already resolved|missing/i.test(error.message))return reply({error:error.message},409);
    throw error;
   }
   const resolved=Array.isArray(resolvedRows)?resolvedRows[0]:resolvedRows;
   return reply({alertId,status:resolved?.status||"resolved",recoveryVerified:true,verifiedAt:resolved?.verified_at});
  }
  return reply({error:"Unsupported operation."},400);
 }catch(error){console.error("IMS alert escalation error",error);return reply({error:error instanceof Error?error.message:"Unexpected server error."},500);}
});
