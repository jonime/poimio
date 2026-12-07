-- The Auth admin API performs deletion; only the minimum columns needed to
-- find a bounded batch are exposed to the server-side service role.
grant select (id, is_anonymous, created_at) on auth.users to service_role;

create function public.expired_anonymous_user_ids()
returns table (id uuid)
language sql
stable
security invoker
set search_path = ''
as $$
  select users.id
  from auth.users as users
  where users.is_anonymous is true
    and users.created_at < now() - interval '30 days'
  order by users.created_at, users.id
  limit 50;
$$;

revoke all on function public.expired_anonymous_user_ids() from public, anon, authenticated;
grant execute on function public.expired_anonymous_user_ids() to service_role;
