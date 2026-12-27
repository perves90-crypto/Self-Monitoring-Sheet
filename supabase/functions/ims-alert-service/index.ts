// CI validation refresh: re-check the current IMS alert-service source on this feature branch.
import { createClient, type SupabaseClient } from "https://esm.sh/@supabase/supabase-js@2";
import { getSoReminderStage, isWithinSoReminderWindow, soReminderElapsedMinutes } from "./schedule.ts";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type, x-ims-device-credential",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};
type Device = { id:string; owner_user_id:string; org_unit_id:string|null; role_snapshot:string; installation_type:string; installation_id:string; status:string; health_state:string };
type Unit = { id:string; parent_id:string|null; unit_type:string; code:string; name:string; is_active:boolean };
type Job = { id:string; alert_type:string; scheduled_for:string; payload:Record<string,unknown> };
const textValue=(value:unknown,max=180)=>typeof value==="string"?value.trim().slice(0,max):"";
function deviceProofFromRequest(req:Request) {
  const clientInfo=req.headers.get("x-client-info")||"";
  const proof=/ims-device-proof=([0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12})\.([0-9]{13})\.([0-9a-f]{64})/i.exec(clientInfo);
  return {installationId:proof?.[1]||"",timestamp:proof?.[2]||"",signature:proof?.[3]||""};
}
function response(body:Record<string,unknown>,status=200){return Response.json(body,{status,headers:corsHeaders});}
function dateShift(date:string,days:number){const d=new Date(date+"T12:00:00Z");d.setUTCDate(d.getUTCDate()+days);return d.toISOString().slice(0,10);}
function minutesUntil(parts:{hour:number;minute:number},targetHour:number,targetMinute=0){let current=parts.hour*60+parts.minute;let target=targetHour*60+targetMinute;if(target<=current)target+=1440;return Math.max(1,target-current);}
function dhakaParts(date:Date){
  const parts=new Intl.DateTimeFormat("en-GB",{timeZone:"Asia/Dhaka",year:"numeric",month:"2-digit",day:"2-digit",hour:"2-digit",minute:"2-digit",hourCycle:"h23"}).formatToParts(date);
  const get=(type:string)=>parts.find(part=>part.type===type)?.value||"00";
  return {date:get("year")+"-"+get("month")+"-"+get("day"),hour:Number(get("hour")),minute:Number(get("minute"))};
}
async function sha256(value:string){
  const digest=await crypto.subtle.digest("SHA-256",new TextEncoder().encode(value));
  return Array.from(new Uint8Array(digest)).map(byte=>byte.toString(16).padStart(2,"0")).join("");
}
async function loadDevice(admin:SupabaseClient,deviceId:string){
  const {data,error}=await admin.from("ims_device_registry").select("id,owner_user_id,org_unit_id,role_snapshot,installation_type,installation_id,status,health_state").eq("id",deviceId).maybeSingle();
  if(error)throw error;return data as Device|null;
}
async function loadUnits(admin:SupabaseClient){
  const {data,error}=await admin.from("org_units").select("id,parent_id,unit_type,code,name,is_active");
  if(error)throw error;
  return (data||[]) as Unit[];
}
function ancestors(unitId:string|null,units:Unit[]){
  const map=new Map(units.map(unit=>[unit.id,unit]));
  const result:Record<string,Unit>={};
  let current=unitId?map.get(unitId):undefined;
  for(let depth=0;current&&depth<8;depth++){
    result[current.unit_type]=current;
    current=current.parent_id?map.get(current.parent_id):undefined;
  }
  return result;
}
function isUnder(unitId:string,ancestorId:string,units:Unit[]){
  const map=new Map(units.map(unit=>[unit.id,unit]));
  let current=map.get(unitId);
  for(let depth=0;current&&depth<8;depth++){
    if(current.id===ancestorId)return true;
    current=current.parent_id?map.get(current.parent_id):undefined;
  }
  return false;
}
async function createJob(admin:SupabaseClient,device:Device,reportDate:string,alertType:"so_ims_reminder"|"asm_pending_so_voice"|"rsm_pending_approval_voice",keySuffix:string,message:string,payload:Record<string,unknown>){
  const idempotencyKey=[device.id,reportDate,alertType,keySuffix].join(":");
  const scheduledFor=new Date().toISOString();
  const {data,error}=await admin.from("ims_reminder_jobs").upsert({
    device_id:device.id,owner_user_id:device.owner_user_id,reporting_date:reportDate,
    alert_type:alertType,scheduled_for:scheduledFor,idempotency_key:idempotencyKey,
    payload:{...payload,message},status:"scheduled",
  },{onConflict:"idempotency_key",ignoreDuplicates:true}).select("id,alert_type,scheduled_for,payload").maybeSingle();
  if(error)throw error;
  if(data)return data as Job|null;

  // A job may have been created just before Android lost power, network, or its
  // foreground service. Re-queue failed/skipped jobs and stale unacknowledged
  // scheduled jobs, while never replaying a confirmed delivery.
  const {data:existing,error:existingError}=await admin.from("ims_reminder_jobs")
    .select("id,status,updated_at").eq("idempotency_key",idempotencyKey).maybeSingle();
  if(existingError)throw existingError;
  if(!existing||existing.status==="delivered")return null;
  const ageMs=Date.now()-new Date(existing.updated_at).getTime();
  const retryable=["failed","skipped"].includes(existing.status)
    ||(existing.status==="scheduled"&&ageMs>=5*60*1000);
  if(!retryable)return null;
  // Claim the retry atomically. Concurrent device polls must not both receive
  // the same job; only the request that changes the old status/timestamp wins.
  let retryQuery=admin.from("ims_reminder_jobs")
    .update({status:"scheduled",scheduled_for:scheduledFor,payload:{...payload,message},updated_at:scheduledFor})
    .eq("id",existing.id).neq("status","delivered");
  if(["failed","skipped"].includes(existing.status)){
    retryQuery=retryQuery.in("status",["failed","skipped"]);
  }else{
    retryQuery=retryQuery.eq("status","scheduled")
      .lt("updated_at",new Date(Date.now()-5*60*1000).toISOString());
  }
  const {data:retried,error:retryError}=await retryQuery
    .select("id,alert_type,scheduled_for,payload").maybeSingle();
  if(retryError)throw retryError;
  return retried as Job|null;
}
async function recordCalendarException(admin:SupabaseClient,device:Device,reportDate:string,alertType:"so_ims_reminder"|"asm_pending_so_voice"|"rsm_pending_approval_voice",reason:string){
  const idempotencyKey=[device.id,reportDate,"calendar_unknown"].join(":");
  await admin.from("ims_reminder_jobs").upsert({
    device_id:device.id,owner_user_id:device.owner_user_id,reporting_date:reportDate,
    alert_type:alertType,scheduled_for:new Date().toISOString(),idempotency_key:idempotencyKey,
    payload:{skipReason:reason},status:"skipped",
  },{onConflict:"idempotency_key",ignoreDuplicates:true});
  const {data:existing}=await admin.from("ims_device_audit_events").select("id").eq("device_id",device.id).eq("action","reminder_calendar_unknown").contains("after_data",{reporting_date:reportDate}).limit(1);
  if(!existing?.length){
    await admin.from("ims_device_audit_events").insert({
      device_id:device.id,actor_user_id:null,actor_role:"system",action:"reminder_calendar_unknown",
      reason,after_data:{reporting_date:reportDate},
    });
  }
}
async function submittedSoUnits(admin:SupabaseClient,reportDate:string,areaId:string){
  const {data,error}=await admin.from("sales_entry_reports").select("so_unit_id,status")
    .eq("report_date",reportDate).eq("area_unit_id",areaId).in("status",["pending_approval","approved"]);
  if(error)throw error;
  return new Set((data||[]).map((row:{so_unit_id:string})=>row.so_unit_id));
}
async function buildAsmAlerts(admin:SupabaseClient,device:Device,reportDate:string,units:Unit[]):Promise<{alerts:Job[];hasMore:boolean}>{
  const areaId=device.org_unit_id;
  if(!areaId)return {alerts:[],hasMore:false};
  const area=units.find(unit=>unit.id===areaId);
  if(!area||area.unit_type!=="asm_area"||!area.is_active)return {alerts:[],hasMore:false};
  const candidateSoUnits=units.filter(unit=>unit.unit_type==="so"&&unit.is_active&&isUnder(unit.id,areaId,units));
  if(!candidateSoUnits.length)return {alerts:[],hasMore:false};
  const candidateIds=candidateSoUnits.map(unit=>unit.id);
  const {data:assignments,error:assignmentError}=await admin.from("user_scope_assignments")
    .select("user_id,org_unit_id").in("role",["so","sales_officer"]).eq("is_active",true).eq("is_primary",true).in("org_unit_id",candidateIds);
  if(assignmentError)throw assignmentError;
  const userIds=[...new Set((assignments||[]).map((item:{user_id:string})=>item.user_id))];
  const {data:profiles,error:profileError}=userIds.length?await admin.from("user_profiles")
    .select("user_id,display_name,employee_code,is_active").in("user_id",userIds):{data:[],error:null};
  if(profileError)throw profileError;
  const profileMap=new Map((profiles||[])
    .filter((profile:{is_active:boolean})=>profile.is_active===true)
    .map((profile:{user_id:string;display_name:string;employee_code:string;is_active:boolean})=>[profile.user_id,profile]));
  // Count distinct active account owners, not assignment rows: legacy role aliases
  // can otherwise make one valid SO look ambiguous or let inactive owners block it.
  const assignmentByUnit=new Map<string,string[]>();
  for(const assignment of assignments||[]){
    if(!profileMap.has(assignment.user_id))continue;
    const ids=assignmentByUnit.get(assignment.org_unit_id)||[];
    if(!ids.includes(assignment.user_id))ids.push(assignment.user_id);
    assignmentByUnit.set(assignment.org_unit_id,ids);
  }
  // Only alert for a uniquely assigned, active SO account; vacant or ambiguous
  // org units must not generate false employee reminders.
  const soUnits=candidateSoUnits.filter(unit=>(assignmentByUnit.get(unit.id)||[]).length===1);
  if(!soUnits.length)return {alerts:[],hasMore:false};
  const submitted=await submittedSoUnits(admin,reportDate,areaId);
  const pending=soUnits.filter(unit=>!submitted.has(unit.id));
  if(!pending.length)return {alerts:[],hasMore:false};
  const {data:processedJobs,error:processedError}=await admin.from("ims_reminder_jobs").select("payload,status")
    .eq("device_id",device.id).eq("reporting_date",reportDate).eq("alert_type","asm_pending_so_voice");
  if(processedError)throw processedError;
  const processedIds=new Set((processedJobs||[]).filter((job:{status:string})=>job.status==="delivered")
    .map((job:{payload:Record<string,unknown>})=>String(job.payload?.soUnitId||"")));
  const remaining=pending.filter(unit=>!processedIds.has(unit.id));
  const batch=remaining.slice(0,10);
  const alerts:Job[]=[];
  const map=new Map(units.map(unit=>[unit.id,unit]));
  for(const so of batch){
    const db=so.parent_id?map.get(so.parent_id):undefined;
    const ownerId=(assignmentByUnit.get(so.id)||[])[0];
    const profile=profileMap.get(ownerId);
    if(!profile)continue;
    const name=profile.display_name||so.name;
    const code=profile?.employee_code||so.code;
    const message="IMS pending for Sales Officer "+name+(code?" ("+code+")":"")+". DB Point "+(db?.name||"not assigned")+".";
    const messageBn="ASM সতর্কতা। "+name+" ("+code+")। "+area.name+" এলাকার "+(db?.name||"") +" ডিবি পয়েন্টের Sales Officer এখনো IMS জমা দেননি.";
    const job=await createJob(admin,device,reportDate,"asm_pending_so_voice",so.id,message,{soUnitId:so.id,employeeName:name,employeeCode:code,dbPoint:db?.name||"",areaName:area.name,message_bn:messageBn});
    if(job)alerts.push(job);
  }
  // Keep polling while any pending SO alert remains unconfirmed; failed,
  // skipped, or stale scheduled jobs will be retried by createJob().
  return {alerts,hasMore:remaining.length>0};
}
async function buildRsmAlerts(admin:SupabaseClient,device:Device,reportDate:string){
  const regionId=device.org_unit_id;
  if(!regionId)return [];
  const {data:region,error:regionError}=await admin.from("org_units").select("name").eq("id",regionId).maybeSingle();
  if(regionError)throw regionError;
  const regionName=region?.name||"your region";
  const {data:reports,error}=await admin.from("sales_entry_reports")
    .select("id,area_unit_id").eq("report_date",reportDate).eq("region_unit_id",regionId).eq("status","pending_approval");
  if(error)throw error;
  const counts=new Map<string,number>();
  for(const report of reports||[]){if(report.area_unit_id)counts.set(report.area_unit_id,(counts.get(report.area_unit_id)||0)+1);}
  if(!counts.size)return [];
  const areaIds=[...counts.keys()];
  const {data:assignments,error:assignmentError}=await admin.from("user_scope_assignments")
    .select("user_id,org_unit_id").eq("role","asm").eq("is_active",true).eq("is_primary",true).in("org_unit_id",areaIds);
  if(assignmentError)throw assignmentError;
  const userIds=[...new Set((assignments||[]).map((item:{user_id:string})=>item.user_id))];
  const {data:profiles,error:profileError}=userIds.length?await admin.from("user_profiles")
    .select("user_id,display_name,employee_code,is_active").in("user_id",userIds):{data:[],error:null};
  if(profileError)throw profileError;
  // A disabled ASM account must not receive or be named in a live voice alert.
  const profileMap=new Map((profiles||[])
    .filter((profile:{is_active:boolean})=>profile.is_active===true)
    .map((profile:{user_id:string;display_name:string;employee_code:string;is_active:boolean})=>[profile.user_id,profile]));
  const assignmentByArea=new Map<string,string[]>();
  for(const assignment of assignments||[]){
    if(!profileMap.has(assignment.user_id))continue;
    const ids=assignmentByArea.get(assignment.org_unit_id)||[];
    if(!ids.includes(assignment.user_id))ids.push(assignment.user_id);
    assignmentByArea.set(assignment.org_unit_id,ids);
  }
  const alerts:Job[]=[];
  for(const [areaId,count] of counts){
    const owners=assignmentByArea.get(areaId)||[];
    if(owners.length!==1)continue;
    const profile=profileMap.get(owners[0]);
    if(!profile)continue;
    const name=profile.display_name||"Assigned ASM";
    const code=profile.employee_code||"";
    const message="ASM "+name+(code?" ("+code+")":"")+" has "+count+" pending IMS approval record"+(count===1?"":"s")+".";
    const messageBn="RSM সতর্কতা। "+regionName+" অঞ্চলে ASM "+name+"-এর অধীনে "+count+"টি IMS অনুমোদনের অপেক্ষায় রয়েছে.";
    const job=await createJob(admin,device,reportDate,"rsm_pending_approval_voice",owners[0],message,{asmUserId:owners[0],asmName:name,asmCode:code,pendingCount:count,areaUnitId:areaId,message_bn:messageBn});
    if(job)alerts.push(job);
  }
  return alerts;
}

Deno.serve(async(req)=>{
  if(req.method==="OPTIONS")return new Response("ok",{headers:corsHeaders});
  if(req.method!=="POST")return response({error:"Method not allowed."},405);
  try{
    const url=Deno.env.get("SUPABASE_URL");
    const serviceKey=Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
    if(!url||!serviceKey)throw new Error("IMS alert service is not configured.");
    const credential=textValue(req.headers.get("x-ims-device-credential"),128);
    if(credential.length!==64)return response({error:"Device credential is missing or invalid."},401);
    const tokenHash=await sha256(credential);
    const admin=createClient(url,serviceKey,{auth:{persistSession:false,autoRefreshToken:false}});
    const {data:credentialRow,error:credentialError}=await admin.from("ims_device_alert_credentials")
      .select("id,device_id,expires_at,revoked_at,last_used_at").eq("token_hash",tokenHash).is("revoked_at",null).maybeSingle();
    if(credentialError)throw credentialError;
    if(!credentialRow)return response({error:"Device credential is invalid or revoked."},401);
    if(credentialRow.expires_at&&new Date(credentialRow.expires_at).getTime()<=Date.now())return response({error:"Device credential has expired. Sign in to renew it."},401);
    const device=await loadDevice(admin,credentialRow.device_id);
    if(!device||device.status!=="approved_active"||device.installation_type!=="native_android")return response({error:"This device is not an approved active native Android installation."},403);
    const deviceProof=deviceProofFromRequest(req);
    const proofInstallationId=deviceProof.installationId;
    const proofTimestamp=deviceProof.timestamp;
    const proofSignature=deviceProof.signature;
    if(proofInstallationId!==device.installation_id||!/^\d{13}$/.test(proofTimestamp)||!/^([0-9a-f]{64})$/i.test(proofSignature))
      return response({error:"Native device proof is missing or invalid."},403);
    const {data:proofValid,error:proofError}=await admin.rpc("ims_verify_device_proof",{
      p_owner_user_id:device.owner_user_id,p_installation_id:device.installation_id,
      p_timestamp_ms:Number(proofTimestamp),p_signature:proofSignature
    });
    if(proofError)throw proofError;
    if(!proofValid)return response({error:"This request was not signed by the registered Android installation."},403);
    const {data:ownerProfile,error:ownerProfileError}=await admin.from("user_profiles").select("is_active").eq("user_id",device.owner_user_id).maybeSingle();
    if(ownerProfileError)throw ownerProfileError;
    if(!ownerProfile?.is_active)return response({error:"The employee profile is inactive; alerts are disabled."},403);
    if(["so","asm","rsm"].includes(device.role_snapshot)){
      const {data:currentAssignment,error:assignmentError}=await admin.from("user_scope_assignments").select("id")
        .eq("user_id",device.owner_user_id).in("role",device.role_snapshot==="rsm"?["rsm","region_manager"]:device.role_snapshot==="so"?["so","sales_officer"]:[device.role_snapshot]).eq("org_unit_id",device.org_unit_id).eq("is_active",true).eq("is_primary",true).limit(1);
      if(assignmentError)throw assignmentError;
      if(!currentAssignment?.length)return response({error:"The employee's active role or organizational scope no longer matches this device registration."},403);
    }
    const body=await req.json();
    const operation=textValue(body?.operation,32);
    const rateLimit=operation==="renew_credential"?5:operation==="poll"?30:120;
    const rateWindow=operation==="renew_credential"?600:60;
    const {data:rateRows,error:rateError}=await admin.rpc("ims_consume_rate_limit",{
      p_bucket_key:"ims-alert-service:"+device.id+":"+operation,p_limit:rateLimit,p_window_seconds:rateWindow
    });
    if(rateError)throw rateError;
    const rate=Array.isArray(rateRows)?rateRows[0]:rateRows;
    if(!rate?.allowed)return response({error:"IMS device API rate limit exceeded.",retryAfterSeconds:rate?.retry_after_seconds||60},429);
    const now=new Date();
    if(operation==="renew_credential"){
      const expiresAt=new Date(Date.now()+90*24*60*60*1000).toISOString();
      const {data:renewed,error:renewError}=await admin.from("ims_device_alert_credentials")
        .update({expires_at:expiresAt})
        .eq("id",credentialRow.id).eq("token_hash",tokenHash).is("revoked_at",null)
        .select("id").maybeSingle();
      if(renewError)throw renewError;
      if(!renewed)return response({error:"Device credential could not be renewed."},409);
      const {error:auditError}=await admin.from("ims_device_audit_events").insert({
        device_id:device.id,actor_user_id:device.owner_user_id,actor_role:device.role_snapshot,
        action:"alert_credential_renewed",
        reason:"Existing alert credential lifetime extended after signed Android installation proof.",
        after_data:{expires_at:expiresAt,renewal_method:"device_proof"}
      });
      if(auditError)console.error("IMS credential renewal audit write failed",auditError.message);
      return response({renewed:true,expiresAt});
    }

    let telemetryWarning="";
    const {data:healthSettings,error:healthSettingsError}=await admin.from("ims_device_alert_escalation_settings")
      .select("health_check_interval_minutes").eq("id",true).maybeSingle();
    if(healthSettingsError)throw healthSettingsError;
    const healthCheckInterval=healthSettings && Number.isInteger(healthSettings.health_check_interval_minutes)
      ?healthSettings.health_check_interval_minutes as number:null;
    const pollNext=(minutes:number)=>healthCheckInterval===null?minutes:Math.min(minutes,healthCheckInterval);
    if(operation==="poll"){
      if(credentialRow.last_used_at&&Date.now()-new Date(credentialRow.last_used_at).getTime()<30000)return response({error:"Device polling rate limit exceeded."},429);
      await admin.from("ims_device_alert_credentials").update({last_used_at:now.toISOString()}).eq("id",credentialRow.id);
      const battery=Number.isInteger(body?.batteryPercent)&&body.batteryPercent>=0&&body.batteryPercent<=100?body.batteryPercent:null;
      const networkConnected=typeof body?.networkConnected==="boolean"?body.networkConnected:null;
      const internetReachable=typeof body?.internetReachable==="boolean"?body.internetReachable:null;
      const notificationPermission=typeof body?.notificationPermission==="boolean"?body.notificationPermission:null;
      const exactAlarmAllowed=typeof body?.exactAlarmAllowed==="boolean"?body.exactAlarmAllowed:null;
      const backgroundRestricted=typeof body?.backgroundRestricted==="boolean"?body.backgroundRestricted:null;
      const ttsAvailable=typeof body?.ttsAvailable==="boolean"?body.ttsAvailable:null;
      const reminderServiceAvailable=typeof body?.reminderServiceAvailable==="boolean"?body.reminderServiceAvailable:null;
      const healthState=networkConnected===false||internetReachable===false?"offline"
        :notificationPermission===false||exactAlarmAllowed===false||ttsAvailable===false?"permission_blocked"
        :battery!==null&&battery<20||backgroundRestricted===true||reminderServiceAvailable===false?"warning"
        :battery===null||networkConnected===null||internetReachable===null||notificationPermission===null||exactAlarmAllowed===null||ttsAvailable===null||reminderServiceAvailable===null?"unknown":"healthy";
      const {error:telemetryError}=await admin.rpc("ims_submit_device_telemetry",{
        p_device_id:device.id,p_owner_user_id:device.owner_user_id,p_battery_percent:battery,
        p_is_charging:typeof body?.isCharging==="boolean"?body.isCharging:null,
        p_network_type:textValue(body?.networkType,24)||"unknown",
        p_network_connected:networkConnected,p_internet_reachable:internetReachable,
        p_notification_permission:notificationPermission,p_exact_alarm_allowed:exactAlarmAllowed,
        p_background_restricted:backgroundRestricted,p_tts_available:ttsAvailable,
        p_reminder_service_available:reminderServiceAvailable,
        p_os_version:textValue(body?.osVersion,80),p_app_version:textValue(body?.appVersion,40),
        p_health_state:healthState,p_sync_successful:false
      });
      if(telemetryError){telemetryWarning="Device telemetry could not be stored.";console.error("IMS telemetry write failed",telemetryError.message);}
    }

    if(operation==="record_delivery"){
      const jobId=textValue(body.jobId,64);
      const channel=textValue(body.channel,32);
      const result=textValue(body.result,32);
      if(!/^[0-9a-f-]{36}$/i.test(jobId)||!["local_notification","local_tts"].includes(channel)||!["attempted","delivered","failed","permission_blocked","device_offline","unknown"].includes(result)){
        return response({error:"Invalid delivery event."},400);
      }
      const {data:deliveryRows,error:deliveryError}=await admin.rpc("ims_record_alert_delivery",{
        p_job_id:jobId,p_device_id:device.id,p_owner_user_id:device.owner_user_id,
        p_delivery_channel:channel,p_result:result,p_reason:textValue(body.reason,500),
      });
      if(deliveryError){
        if(/does not belong|does not exist/i.test(deliveryError.message))return response({error:"Alert job not found for this device."},404);
        throw deliveryError;
      }
      const delivery=Array.isArray(deliveryRows)?deliveryRows[0]:deliveryRows;
      return response({recorded:true,jobId,status:delivery?.status||"unknown"});
    }

    if(operation!=="poll")return response({error:"Unsupported IMS alert operation."},400);
    // Escalation deliveries are role-independent and take priority over routine IMS reminders.
    const {data:escalationJobs,error:escalationError}=await admin.from("ims_reminder_jobs")
      .select("id,alert_type,scheduled_for,payload")
      .eq("device_id",device.id).eq("alert_type","device_escalation_voice")
      .eq("status","scheduled").lte("scheduled_for",now.toISOString())
      .order("scheduled_for",{ascending:true}).limit(10);
    if(escalationError)throw escalationError;
    if(escalationJobs?.length){
      return response({alerts:escalationJobs,timezone:"Asia/Dhaka",observedAt:now.toISOString(),
        nextPollMinutes:1,deliveryPriority:"device_escalation"});
    }
    const units=await loadUnits(admin);
    const parts=dhakaParts(now);
    const reportingDate=parts.hour<9?dateShift(parts.date,-1):parts.date;
    const type=device.role_snapshot==="so"?"so_ims_reminder":device.role_snapshot==="asm"?"asm_pending_so_voice":device.role_snapshot==="rsm"?"rsm_pending_approval_voice":null;
    if(!type)return response({alerts:[],reportingDate,offlineSchedule:null,skipReason:"This device role does not receive IMS voice reminders."});
    const {data:calendar,error:calendarError}=await admin.from("sales_work_calendar").select("day_status").eq("work_date",reportingDate).maybeSingle();
    if(calendarError){
      await recordCalendarException(admin,device,reportingDate,type,"Work Calendar could not be read; alerts were safely skipped.");
      return response({alerts:[],reportingDate,nextPollMinutes:device.role_snapshot==="so"?pollNext(minutesUntil(parts,20)):device.role_snapshot==="asm"?pollNext(minutesUntil(parts,7)):pollNext(minutesUntil(parts,8)),offlineSchedule:device.role_snapshot==="so"?{reportingDate,workingDay:false,submitted:false}:undefined,skipReason:"Work Calendar could not be read; no alert was scheduled."});
    }
    // Per system policy, dates absent from sales_work_calendar are Working Days.
    // Only an explicit weekly_off or holiday suppresses alerts; unknown values fail safe.
    const dayStatus=calendar?.day_status ?? "working_day";
    if(!["working_day","holiday","weekly_off"].includes(dayStatus)){
      await recordCalendarException(admin,device,reportingDate,type,"Work Calendar contains an unknown day status; alerts were safely skipped.");
      return response({alerts:[],reportingDate,nextPollMinutes:device.role_snapshot==="so"?pollNext(minutesUntil(parts,20)):device.role_snapshot==="asm"?pollNext(minutesUntil(parts,7)):pollNext(minutesUntil(parts,8)),offlineSchedule:device.role_snapshot==="so"?{reportingDate,workingDay:false,submitted:false}:undefined,skipReason:"Work Calendar status is unknown; no alert was scheduled."});
    }
    if(dayStatus!=="working_day")return response({alerts:[],reportingDate,nextPollMinutes:device.role_snapshot==="so"?pollNext(minutesUntil(parts,20)):device.role_snapshot==="asm"?pollNext(minutesUntil(parts,7)):pollNext(minutesUntil(parts,8)),offlineSchedule:device.role_snapshot==="so"?{reportingDate,workingDay:false,submitted:false}:undefined,skipReason:"The reporting date is not a working day."});

    let alerts:Job[]=[];
    if(device.role_snapshot==="so"){
      const scope=ancestors(device.org_unit_id,units);
      if(!scope.region)return response({alerts:[],reportingDate,nextPollMinutes:pollNext(minutesUntil(parts,20)),offlineSchedule:null,skipReason:"SO Region mapping is missing."});
      const {data:policyRows,error:policyError}=await admin.rpc("ims_get_effective_reminder_policy",{p_region_unit_id:scope.region.id});
      if(policyError)throw policyError;
      const policy=Array.isArray(policyRows)?policyRows[0]:policyRows;
      const interval=policy?.reminder_interval_minutes||10;
      const {data:profile}=await admin.from("user_profiles").select("display_name,employee_code").eq("user_id",device.owner_user_id).maybeSingle();
      const name=profile?.display_name||"Sales Officer";
      const offlineSchedule={reportingDate,soUnitId:device.org_unit_id,workingDay:true,intervalMinutes:interval,policyVersion:policy?.policy_version||1,
        policySource:policy?.source||"unknown",submitted:false,employeeName:name};
      if(policy?.is_enabled===false)return response({alerts:[],reportingDate,nextPollMinutes:pollNext(minutesUntil(parts,20)),offlineSchedule:{...offlineSchedule,workingDay:false},policySource:policy?.source||"unknown",skipReason:"SO reminders are disabled by the effective Global / Regional policy."});
      const locallySubmitted=Array.isArray(body?.offlineSubmittedReportDates)&&body.offlineSubmittedReportDates.some((item:any)=>item?.reportDate===reportingDate&&item?.soUnitId===device.org_unit_id);
      if(locallySubmitted){
        const {error:cancelError}=await admin.from("ims_reminder_jobs").update({status:"cancelled",updated_at:now.toISOString()})
          .eq("device_id",device.id).eq("reporting_date",reportingDate).eq("alert_type","so_ims_reminder")
          .in("status",["scheduled","failed","skipped"]);
        if(cancelError)throw cancelError;
        return response({alerts:[],reportingDate,nextPollMinutes:pollNext(minutesUntil(parts,20)),offlineSchedule:{...offlineSchedule,submitted:true},skipReason:"A locally persisted offline IMS submission is waiting for central synchronization."});
      }
      const {data:submitted,error:reportError}=await admin.from("sales_entry_reports").select("id")
        .eq("so_unit_id",device.org_unit_id).eq("report_date",reportingDate).in("status",["pending_approval","approved"]).limit(1);
      if(reportError)throw reportError;
      if(submitted?.length)return response({alerts:[],reportingDate,nextPollMinutes:pollNext(minutesUntil(parts,20)),offlineSchedule:{...offlineSchedule,submitted:true},skipReason:"IMS submission is already recorded."});
      if(!isWithinSoReminderWindow(parts.hour,parts.minute))return response({alerts:[],reportingDate,nextPollMinutes:pollNext(minutesUntil(parts,20)),offlineSchedule,skipReason:"Outside the SO reminder window."});
      const elapsed=parts.hour>=20?parts.hour*60+parts.minute-1200:soReminderElapsedMinutes(parts.hour,parts.minute);
      const stageInfo=getSoReminderStage(elapsed);
      const slot=Math.floor(stageInfo.stageElapsedMinutes/interval);
      const stageLabel=stageInfo.stage==="normal"?"Reminder":stageInfo.stage==="urgent"?"Urgent reminder":"Final warning";
      const stageLabelBn=stageInfo.stage==="normal"?"স্মরণবার্তা":stageInfo.stage==="urgent"?"জরুরি সতর্কবার্তা":"চূড়ান্ত সতর্কবার্তা";
      const message=stageInfo.stage==="normal"
        ?"Reminder. "+name+", your IMS entry for "+reportingDate+" has not been submitted. Please complete your IMS entry now."
        :stageInfo.stage==="urgent"
          ?"Urgent reminder. "+name+", your IMS entry is still pending after 30 minutes. Submit it immediately."
          :"Final warning. "+name+", your IMS entry is still not submitted after 60 minutes. Submit it now and contact your ASM if you need help.";
      const messageBn=stageInfo.stage==="normal"
        ?"প্রিয় "+name+", "+reportingDate+" তারিখের IMS এখনো জমা হয়নি। অনুগ্রহ করে IMS এন্ট্রি সম্পন্ন করুন."
        :stageInfo.stage==="urgent"
          ?"জরুরি সতর্কবার্তা, "+name+", ৩০ মিনিট পার হলেও IMS জমা হয়নি। অনুগ্রহ করে এখনই জমা দিন."
          :"চূড়ান্ত সতর্কবার্তা, "+name+", ৬০ মিনিট পার হলেও IMS জমা হয়নি। এখনই জমা দিন এবং সহায়তা প্রয়োজন হলে ASM-কে জানান.";
      const job=await createJob(admin,device,reportingDate,"so_ims_reminder",stageInfo.stage+":"+String(slot),message,{
        employeeName:name,reportDate:reportingDate,intervalMinutes:interval,slot,stage:stageInfo.stage,
        stageLabel,stageLabelBn,elapsedMinutes:elapsed,message_bn:messageBn,
      });
      if(job)alerts=[job];
      return response({alerts,reportingDate,timezone:"Asia/Dhaka",observedAt:now.toISOString(),nextPollMinutes:pollNext(interval),offlineSchedule,policySource:policy?.source||"unknown",policyVersion:policy?.policy_version||1,telemetryWarning:telemetryWarning||undefined,skipReason:alerts.length?undefined:"This reminder slot was already processed."});
    }else if(device.role_snapshot==="asm"){
      if(parts.hour<7||parts.hour>=8)return response({alerts:[],reportingDate,nextPollMinutes:pollNext(minutesUntil(parts,7)),skipReason:"ASM pending-SO voice alerts run from 7:00 AM to 8:00 AM."});
      const asmBatch=await buildAsmAlerts(admin,device,reportingDate,units);
      alerts=asmBatch.alerts;
      return response({alerts,reportingDate,timezone:"Asia/Dhaka",observedAt:now.toISOString(),nextPollMinutes:pollNext(asmBatch.hasMore?1:minutesUntil(parts,7)),telemetryWarning:telemetryWarning||undefined,skipReason:alerts.length?undefined:"No pending SO IMS records were found or today's alerts were already processed."});
    }else if(device.role_snapshot==="rsm"){
      // Keep a short catch-up window until the 9 AM reporting-date rollover so a delayed
      // reboot/alarm does not silently miss the 8 AM RSM voice alert. Job idempotency
      // keys still ensure each ASM area is announced at most once per reporting date.
      if(parts.hour<8||parts.hour>=9)return response({alerts:[],reportingDate,nextPollMinutes:pollNext(minutesUntil(parts,8)),skipReason:"RSM pending-approval voice alert catch-up window is 8:00 AM–9:00 AM."});
      alerts=await buildRsmAlerts(admin,device,reportingDate);
      return response({alerts,reportingDate,timezone:"Asia/Dhaka",observedAt:now.toISOString(),nextPollMinutes:pollNext(Math.min(5,minutesUntil(parts,9))),telemetryWarning:telemetryWarning||undefined,skipReason:alerts.length?undefined:"No pending ASM approval records were found or today's alert was already processed."});
    }
    return response({alerts,reportingDate,timezone:"Asia/Dhaka",observedAt:now.toISOString()});
  }catch(error){
    return response({error:error instanceof Error?error.message:"IMS alert request failed."},500);
  }
});
