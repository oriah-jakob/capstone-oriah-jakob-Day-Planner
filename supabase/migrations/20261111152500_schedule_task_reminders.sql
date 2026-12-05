-- FR-20.1: the reminder goes out the owner's lead time before the task starts, in their own zone.
create function public.schedule_task_reminder(p_task_id uuid) returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  task record;
  starts_at timestamptz;
begin
  select t.owner_user_id, t.task_date, t.start_time, t.completion_status,
         coalesce(t.notification_override_minutes, p.notification_timer_minutes) as lead_minutes,
         p.timezone, p.notifications_enabled
    into task
    from public.tasks t
    join public.profiles p on p.id = t.owner_user_id
   where t.id = p_task_id;

  if not found then
    return;
  end if;

  starts_at := (task.task_date + task.start_time) at time zone task.timezone;

  if not task.notifications_enabled
     or task.completion_status = 'completed'
     or starts_at <= now()
  then
    update public.notification_queue
       set status = 'cancelled'
     where task_id = p_task_id and status = 'pending';
    return;
  end if;

  insert into public.notification_queue as q (task_id, recipient_user_id, scheduled_send_at)
  values (p_task_id, task.owner_user_id, starts_at - make_interval(mins => task.lead_minutes))
  on conflict (task_id) do update
     set scheduled_send_at = excluded.scheduled_send_at,
         status = 'pending',
         sent_at = null,
         attempts = 0,
         claimed_at = null,
         last_error = null
   -- A reminder already sent is only repeated if the new one is still in the future.
   where q.status = 'cancelled'
      or (q.scheduled_send_at is distinct from excluded.scheduled_send_at
          and (q.status <> 'sent' or excluded.scheduled_send_at > now()));
end;
$$;

create function public.tasks_schedule_reminder() returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  perform public.schedule_task_reminder(new.id);
  return null;
end;
$$;

create trigger tasks_schedule_reminder
after insert or update of task_date, start_time, completion_status, notification_override_minutes
on public.tasks
for each row
execute function public.tasks_schedule_reminder();

create function public.profiles_reschedule_reminders() returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  upcoming uuid;
begin
  -- One day of slack covers zones ahead of the server's date.
  for upcoming in
    select id from public.tasks where owner_user_id = new.id and task_date >= current_date - 1
  loop
    perform public.schedule_task_reminder(upcoming);
  end loop;
  return null;
end;
$$;

create trigger profiles_reschedule_reminders
after update of notification_timer_minutes, timezone, notifications_enabled
on public.profiles
for each row
when (
  old.notification_timer_minutes is distinct from new.notification_timer_minutes
  or old.timezone is distinct from new.timezone
  or old.notifications_enabled is distinct from new.notifications_enabled
)
execute function public.profiles_reschedule_reminders();

revoke execute on function public.schedule_task_reminder(uuid) from public, anon, authenticated;
revoke execute on function public.tasks_schedule_reminder() from public, anon, authenticated;
revoke execute on function public.profiles_reschedule_reminders() from public, anon, authenticated;
