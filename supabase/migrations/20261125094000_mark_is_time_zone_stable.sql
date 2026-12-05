-- The zone list can change with a server update, so the check is stable rather than immutable.
alter function public.is_time_zone(text) stable;
