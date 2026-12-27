-- Resolve PL/pgSQL output-column ambiguity in the escalation worker.
-- Preserve the existing escalation, retry, recipient-scope and repeat-round behavior.
create or replace function public.ims_escalate_due_device_alerts()
returns table(alert_id uuid,device_id uuid,org_unit_id uuid,escalation_level smallint,target_role text)
language plpgsql security definer set search_path=''
as $ims$
declare
 v_settings public.ims_device_alert_escalation_settings%rowtype;
 v_alert public.ims_device_alerts%rowtype;
 v_level smallint; v_role text; v_round smallint; v_inserted integer;
begin
 update public.ims_reminder_jobs set status='scheduled',scheduled_for=now(),updated_at=now()
 where alert_type='device_escalation_voice' and status='failed' and updated_at<=now()-interval '5 minutes';
 select * into v_settings from public.ims_device_alert_escalation_settings where id=true;
 for v_alert in
   select a.* from public.ims_device_alerts as a
   where a.status <> 'resolved' and a.next_escalation_at is not null and a.next_escalation_at <= now()
   order by a.next_escalation_at for update skip locked
 loop
   if v_alert.last_escalated_level=0 then v_level:=1;v_role:='rsm';
   elsif v_alert.last_escalated_level=1 then v_level:=2;v_role:='admin';
   else v_level:=3;v_role:='admin'; end if;
   if v_level=3 then
     select coalesce(max(e.escalation_round),0)+1 into v_round
     from public.ims_device_alert_escalation_events as e
     where e.alert_id=v_alert.id and e.escalation_level=3;
   else v_round:=1; end if;
   insert into public.ims_device_alert_escalation_events(
     alert_id,escalation_level,escalation_round,target_role,recipient_user_id
   )
   select v_alert.id,v_level,v_round,v_role,a.user_id
   from public.user_scope_assignments as a
   where a.is_active and a.is_primary
     and ((v_role='rsm' and a.role in ('rsm','region_manager')
           and public.org_unit_is_descendant(v_alert.org_unit_id,a.org_unit_id))
       or (v_role='admin' and a.role in ('admin','system_admin','national_admin')))
   on conflict do nothing;
   get diagnostics v_inserted = row_count;
   if v_inserted=0 then
     update public.ims_device_alerts as a
     set next_escalation_at=now()+interval '5 minutes',updated_at=now()
     where a.id=v_alert.id;
     continue;
   end if;
   update public.ims_device_alerts as a
   set last_escalated_level=v_level,
     next_escalation_at=case
       when v_level=1 then v_alert.opened_at+make_interval(mins=>v_settings.admin_after_minutes)
       when v_level>=2 and v_settings.repeat_admin_every_minutes is not null
         then now()+make_interval(mins=>v_settings.repeat_admin_every_minutes)
       else null end,
     updated_at=now()
   where a.id=v_alert.id;
   return query select v_alert.id,v_alert.device_id,v_alert.org_unit_id,v_level,v_role;
 end loop;
 return;
end;
$ims$;
