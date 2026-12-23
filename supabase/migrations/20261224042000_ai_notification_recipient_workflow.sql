-- Harden notification recipient workflow: self-scoped RPCs and immutable lifecycle audit.
alter table public.concerns
  add constraint concerns_id_company_id_unique unique (id, company_id);

alter table public.ai_notifications
  add constraint ai_notifications_concern_company_match_fk
  foreign key (concern_id, company_id)
  references public.concerns(id, company_id)
  on delete restrict;

create or replace function public.ai_notification_audit_recipient_change()
returns trigger
language plpgsql
security definer
set search_path = public, pg_temp
as $$
begin
  if new.status is distinct from old.status
     or new.read_at is distinct from old.read_at
     or new.acknowledged_at is distinct from old.acknowledged_at then
    insert into public.ai_notification_events(notification_id,recipient_id,actor_user_id,event_type,event_data)
    values (
      new.notification_id,new.id,auth.uid(),
      case
        when old.read_at is null and new.read_at is not null then 'notification_read'
        when old.status is distinct from new.status then 'recipient_status_changed'
        else 'recipient_metadata_changed'
      end,
      jsonb_build_object(
        'old_status',old.status,'new_status',new.status,
        'old_read_at',old.read_at,'new_read_at',new.read_at,
        'old_acknowledged_at',old.acknowledged_at,'new_acknowledged_at',new.acknowledged_at
      )
    );
  end if;
  return new;
end;
$$;

drop trigger if exists ai_notification_recipient_audit_update on public.ai_notification_recipients;
create trigger ai_notification_recipient_audit_update
after update on public.ai_notification_recipients
for each row execute function public.ai_notification_audit_recipient_change();

create or replace function public.ai_notification_audit_comment_insert()
returns trigger
language plpgsql
security definer
set search_path = public, pg_temp
as $$
begin
  insert into public.ai_notification_events(notification_id,recipient_id,actor_user_id,event_type,event_data)
  values (
    new.notification_id,new.recipient_id,new.user_id,'comment_submitted',
    jsonb_build_object('comment_id',new.id,'action_type',new.action_type,'next_followup_at',new.next_followup_at)
  );
  return new;
end;
$$;

drop trigger if exists ai_notification_comment_audit_insert on public.ai_notification_comments;
create trigger ai_notification_comment_audit_insert
after insert on public.ai_notification_comments
for each row execute function public.ai_notification_audit_comment_insert();

create or replace function public.notification_mark_read(p_recipient_id uuid)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  recipient_row public.ai_notification_recipients%rowtype;
begin
  if auth.uid() is null then raise exception 'Authentication required'; end if;
  select * into recipient_row
  from public.ai_notification_recipients
  where id=p_recipient_id and user_id=auth.uid()
  for update;
  if not found then raise exception 'Notification recipient not found'; end if;

  if recipient_row.status='unread' then
    update public.ai_notification_recipients
    set status='read_comment_pending', read_at=now(), updated_at=now()
    where id=p_recipient_id;
    return jsonb_build_object('status','read_comment_pending','read_at',now());
  end if;
  return jsonb_build_object('status',recipient_row.status,'read_at',recipient_row.read_at);
end;
$$;

create or replace function public.notification_submit_comment(
  p_recipient_id uuid,
  p_action_type text,
  p_comment text,
  p_next_followup_at timestamptz default null
)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  recipient_row public.ai_notification_recipients%rowtype;
  inserted_comment_id uuid;
begin
  if auth.uid() is null then raise exception 'Authentication required'; end if;
  if p_comment is null or length(trim(p_comment))=0 then raise exception 'Comment is required'; end if;
  if p_action_type is null or length(trim(p_action_type))=0 then raise exception 'Action type is required'; end if;

  select * into recipient_row
  from public.ai_notification_recipients
  where id=p_recipient_id and user_id=auth.uid()
  for update;
  if not found then raise exception 'Notification recipient not found'; end if;
  if recipient_row.status in ('resolved','verified_closed') then
    raise exception 'Closed notification cannot receive a new action comment';
  end if;

  insert into public.ai_notification_comments(notification_id,recipient_id,user_id,action_type,comment,next_followup_at)
  values (recipient_row.notification_id,p_recipient_id,auth.uid(),trim(p_action_type),trim(p_comment),p_next_followup_at)
  returning id into inserted_comment_id;

  update public.ai_notification_recipients
  set status='acknowledged',
      read_at=coalesce(read_at,now()),
      acknowledged_at=now(),
      updated_at=now()
  where id=p_recipient_id;

  return jsonb_build_object('comment_id',inserted_comment_id,'status','acknowledged');
end;
$$;

revoke all on function public.notification_mark_read(uuid) from public, anon;
revoke all on function public.notification_submit_comment(uuid,text,text,timestamptz) from public, anon;
grant execute on function public.notification_mark_read(uuid) to authenticated;
grant execute on function public.notification_submit_comment(uuid,text,text,timestamptz) to authenticated;

revoke insert, update, delete on public.ai_notification_events from authenticated;
revoke update, delete on public.ai_notification_comments from authenticated;
revoke update, delete on public.ai_notifications from authenticated;
revoke insert, update, delete on public.ai_notification_recipients from authenticated;
