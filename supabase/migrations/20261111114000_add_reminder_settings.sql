-- F6-02: users can switch reminder emails off entirely.
alter table public.profiles add column notifications_enabled boolean not null default true;

create function public.is_time_zone(zone text) returns boolean
language plpgsql
immutable
set search_path = ''
as $$
begin
  perform now() at time zone zone;
  return true;
exception when invalid_parameter_value then
  return false;
end;
$$;

-- Reminder times are computed in this zone, so an unknown name must never be stored.
alter table public.profiles
  add constraint profiles_timezone_valid check (public.is_time_zone(timezone));
