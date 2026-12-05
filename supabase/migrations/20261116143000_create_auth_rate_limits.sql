-- Failed sign-ins and reset emails, counted per account by the auth endpoints' service role.
create table public.auth_rate_limits (
  id bigint generated always as identity primary key,
  bucket text not null check (bucket in ('login_failure', 'password_reset')),
  -- SHA-256 of the normalised email address, so the table never holds the address itself.
  key_hash text not null check (key_hash ~ '^[0-9a-f]{64}$'),
  hit_at timestamptz not null default now()
);

create index auth_rate_limits_lookup_idx on public.auth_rate_limits (bucket, key_hash, hit_at);

alter table public.auth_rate_limits enable row level security;

revoke all on public.auth_rate_limits from anon, authenticated;
grant select, insert, delete on public.auth_rate_limits to service_role;

select cron.schedule(
  'purge-auth-rate-limits',
  '17 3 * * *',
  $job$ delete from public.auth_rate_limits where hit_at < now() - interval '1 day' $job$
);
