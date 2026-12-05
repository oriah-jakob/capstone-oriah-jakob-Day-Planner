create extension if not exists pg_cron with schema pg_catalog;
create extension if not exists pg_net with schema extensions;

-- Every minute, but the Edge Function is only called when a reminder is due. The URL and secret
-- live in Vault per environment; without them the job does nothing.
select cron.schedule(
  'send-due-reminders',
  '* * * * *',
  $job$
  select net.http_post(
    url := url.decrypted_secret,
    headers := jsonb_build_object(
      'Content-Type', 'application/json',
      'Authorization', 'Bearer ' || secret.decrypted_secret
    ),
    body := '{}'::jsonb,
    timeout_milliseconds := 30000
  )
  from vault.decrypted_secrets url, vault.decrypted_secrets secret
  where url.name = 'reminder_sender_url'
    and secret.name = 'reminder_sender_secret'
    and exists (
      select 1 from public.notification_queue
      where status = 'pending' and scheduled_send_at <= now()
    )
  $job$
);
