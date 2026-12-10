-- Local stack only: where the reminder cron job finds the Edge Function.
select vault.create_secret('http://kong:8000/functions/v1/send-notifications', 'reminder_sender_url');
select vault.create_secret('local-reminder-sender-secret', 'reminder_sender_secret');
