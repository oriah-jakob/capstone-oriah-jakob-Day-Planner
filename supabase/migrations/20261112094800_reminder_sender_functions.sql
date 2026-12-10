-- Called by the send-notifications Edge Function with the service role; never by users.
create function public.claim_due_reminders(p_limit int default 50)
returns table (
  id uuid,
  claimed_at timestamptz,
  email text,
  first_name text,
  title text,
  note text,
  task_date date,
  start_time time,
  end_time time
)
language plpgsql
security definer
set search_path = ''
as $$
begin
  -- A reminder for a task that has already ended is no use to anyone.
  update public.notification_queue q
     set status = 'cancelled'
    from public.tasks t
    join public.profiles p on p.id = t.owner_user_id
   where q.task_id = t.id
     and q.status = 'pending'
     and q.scheduled_send_at <= now()
     and (t.task_date + t.end_time) at time zone p.timezone <= now();

  return query
  with due as (
    select q.id
      from public.notification_queue q
     where q.status = 'pending'
       and q.scheduled_send_at <= now()
       and (q.claimed_at is null or q.claimed_at < now() - interval '5 minutes')
     order by q.scheduled_send_at
     limit p_limit
     for update skip locked
  )
  update public.notification_queue q
     set claimed_at = now(), attempts = q.attempts + 1
    from due, public.tasks t, public.profiles p
   where q.id = due.id and t.id = q.task_id and p.id = q.recipient_user_id
  returning q.id, q.claimed_at, p.email::text, p.first_name, t.title, t.note, t.task_date,
            t.start_time, t.end_time;
end;
$$;

-- The claim time acts as a token, so a reminder rescheduled mid-send is left pending.
create function public.finish_reminder(p_id uuid, p_claimed_at timestamptz, p_error text default null)
returns void
language sql
security definer
set search_path = ''
as $$
  update public.notification_queue
     set status = case
                    when p_error is null then 'sent'
                    when attempts >= 3 then 'failed'
                    else 'pending'
                  end,
         sent_at = case when p_error is null then now() end,
         last_error = left(p_error, 500)
   where id = p_id and claimed_at = p_claimed_at;
$$;

revoke execute on function public.claim_due_reminders(int) from public, anon, authenticated;
revoke execute on function public.finish_reminder(uuid, timestamptz, text) from public, anon, authenticated;
grant execute on function public.claim_due_reminders(int) to service_role;
grant execute on function public.finish_reminder(uuid, timestamptz, text) to service_role;
