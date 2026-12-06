begin;

alter table public.llm_usage
  drop constraint llm_usage_kind_check,
  add constraint llm_usage_kind_check
    check (kind in ('preferences', 'search', 'source_discovery'));

create or replace function public.reserve_llm_call(p_kind text)
returns boolean
language plpgsql
volatile
security invoker
set search_path = ''
as $$
declare
  caller_id uuid := (select auth.uid());
  daily_limit integer;
  recent_count integer;
begin
  if caller_id is null then
    raise exception 'Authentication required' using errcode = '28000';
  end if;

  if p_kind = 'preferences' then
    daily_limit := 10;
  elsif p_kind = 'search' then
    daily_limit := 30;
  elsif p_kind = 'source_discovery' then
    daily_limit := 5;
  else
    raise exception 'Unknown LLM usage kind' using errcode = '22023';
  end if;

  perform pg_catalog.pg_advisory_xact_lock(
    pg_catalog.hashtextextended('llm_usage:' || caller_id::text, 0)
  );

  select count(*)
  into recent_count
  from public.llm_usage
  where user_id = caller_id
    and kind = p_kind
    and created_at >= pg_catalog.now() - interval '24 hours';

  if recent_count >= daily_limit then
    return false;
  end if;

  insert into public.llm_usage (kind)
  values (p_kind);

  return true;
end;
$$;

revoke all on function public.reserve_llm_call(text) from public, anon, service_role;
grant execute on function public.reserve_llm_call(text) to authenticated;

alter table public.source_candidates add column llm_reason text check (llm_reason is null or char_length(llm_reason) <= 200);

create or replace function public.decide_source_candidate(p_candidate_id uuid, p_decision text)
returns text
language plpgsql
volatile
security invoker
set search_path = ''
as $$
declare
  candidate public.source_candidates%rowtype;
  source_feed_url text;
  inserted_id uuid;
begin
  if p_decision is null or p_decision not in ('approve', 'reject') then
    raise exception 'Invalid source candidate decision' using errcode = '22023';
  end if;
  select * into candidate from public.source_candidates where id = p_candidate_id for update;
  if not found then return 'not_found'; end if;
  if candidate.status <> 'pending' then
    if (p_decision = 'approve' and candidate.status = 'approved')
      or (p_decision = 'reject' and candidate.status = 'rejected') then return 'unchanged'; end if;
    return 'already_decided';
  end if;
  if candidate.origin not in ('catalog', 'manual', 'web_search') then return 'unsupported'; end if;
  if p_decision = 'reject' then
    update public.source_candidates set status = 'rejected', decided_at = pg_catalog.now() where id = candidate.id;
    return 'rejected';
  end if;
  if candidate.origin = 'catalog' then
    select feed_url into source_feed_url from public.sources where id = candidate.source_id for update;
    if not found or public.normalize_source_feed_url(source_feed_url) is distinct from candidate.feed_url then
      return 'stale';
    end if;
    update public.sources set is_active = true where id = candidate.source_id;
  else
    insert into public.sources (name, feed_url, site_url, kind, language, is_active)
    values (candidate.name, candidate.feed_url, candidate.site_url, candidate.kind, candidate.language, true)
    on conflict (feed_url) do nothing returning id into inserted_id;
    if inserted_id is null then return 'already_known'; end if;
  end if;
  update public.source_candidates set status = 'approved', decided_at = pg_catalog.now() where id = candidate.id;
  return 'approved';
end;
$$;

revoke all on function public.decide_source_candidate(uuid, text) from public, anon, authenticated;
grant execute on function public.decide_source_candidate(uuid, text) to service_role;

commit;
