-- FR-20: one reminder email per task, written only by database functions.

create table public.notification_queue (
  id uuid primary key default gen_random_uuid(),
  task_id uuid not null unique references public.tasks (id) on delete cascade,
  recipient_user_id uuid not null references public.profiles (id) on delete cascade,
  scheduled_send_at timestamptz not null,
  sent_at timestamptz,
  status text not null default 'pending'
    check (status in ('pending', 'sent', 'failed', 'cancelled')),

  -- Delivery bookkeeping for the sender: a claim expires so a crashed run is retried.
  attempts int not null default 0,
  claimed_at timestamptz,
  last_error text,

  created_at timestamptz not null default now()
);

create index notification_queue_due_idx
  on public.notification_queue (status, scheduled_send_at)
  where status = 'pending';

create index notification_queue_recipient_idx on public.notification_queue (recipient_user_id);

alter table public.notification_queue enable row level security;

create policy notification_queue_select_own on public.notification_queue
for select to authenticated
using ((select auth.uid()) = recipient_user_id);

revoke all on public.notification_queue from anon, authenticated;
grant select on public.notification_queue to authenticated;
grant select, insert, update, delete on public.notification_queue to service_role;
