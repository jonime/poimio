begin;

create table public.feedback_events (
  id bigint generated always as identity primary key,
  user_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
  item_id uuid not null references public.content_items (id) on delete cascade,
  action text not null check (action in ('set', 'clear')),
  kind text not null check (kind in ('like', 'not_interested', 'seen')),
  via text,
  created_at timestamptz not null default now(),
  check ((action = 'set' and via in ('button', 'swipe') and via is not null)
    or (action = 'clear' and via is null))
);

create table public.feed_served (
  id bigint generated always as identity primary key,
  user_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
  page_id uuid not null,
  item_id uuid not null references public.content_items (id) on delete cascade,
  card_position integer not null,
  representative_id uuid not null,
  reason text not null,
  served_at timestamptz not null,
  unique (user_id, page_id, item_id)
);

create index feedback_events_created_at_idx on public.feedback_events (created_at);
create index feedback_events_user_item_created_idx on public.feedback_events (user_id, item_id, created_at, id);
create index feed_served_served_at_idx on public.feed_served (served_at);
create index feed_served_user_item_served_idx on public.feed_served (user_id, item_id, served_at);

alter table public.feedback_events enable row level security;
alter table public.feed_served enable row level security;
revoke all on public.feedback_events, public.feed_served from public, anon, authenticated;
grant select, insert (item_id, action, kind, via) on public.feedback_events to authenticated;
grant select, insert (page_id, item_id, card_position, representative_id, reason, served_at)
  on public.feed_served to authenticated;
grant all on public.feedback_events, public.feed_served to service_role;

create policy "Users can read their own feedback events" on public.feedback_events
  for select to authenticated using (user_id = (select auth.uid()));
create policy "Users can insert their own feedback events" on public.feedback_events
  for insert to authenticated with check (user_id = (select auth.uid()));
create policy "Users can read their own served feed" on public.feed_served
  for select to authenticated using (user_id = (select auth.uid()));
create policy "Users can insert their own served feed" on public.feed_served
  for insert to authenticated with check (user_id = (select auth.uid()));

create function public.log_feedback_event()
returns trigger
language plpgsql
security invoker
set search_path = ''
as $$
begin
  if tg_op = 'DELETE' then
    if (select auth.uid()) is not null and (select auth.uid()) = old.user_id then
      insert into public.feedback_events (item_id, action, kind, via)
      values (old.item_id, 'clear', old.kind, null);
    end if;
    return old;
  elsif tg_op = 'INSERT' then
    if (select auth.uid()) is not null and (select auth.uid()) = new.user_id then
      insert into public.feedback_events (item_id, action, kind, via)
      values (new.item_id, 'set', new.kind, new.via);
    end if;
  elsif tg_op = 'UPDATE' then
    if (select auth.uid()) is not null and (select auth.uid()) = new.user_id
      and (new.kind is distinct from old.kind or new.via is distinct from old.via) then
      insert into public.feedback_events (item_id, action, kind, via)
      values (new.item_id, 'set', new.kind, new.via);
    end if;
  end if;
  return new;
end;
$$;
revoke all on function public.log_feedback_event() from public, anon, authenticated;
create trigger feedback_event after insert or update or delete on public.feedback
  for each row execute function public.log_feedback_event();

create function public.prune_usage_logs()
returns void
language plpgsql
security invoker
set search_path = ''
as $$
begin
  delete from public.feedback_events where id in (
    select id from public.feedback_events where created_at < now() - interval '30 days'
    order by created_at, id limit 10000
  );
  delete from public.feed_served where id in (
    select id from public.feed_served where served_at < now() - interval '30 days'
    order by served_at, id limit 10000
  );
end;
$$;
revoke all on function public.prune_usage_logs() from public, anon, authenticated;
grant execute on function public.prune_usage_logs() to service_role;

commit;
