-- Coordinate ingestion and catalog scans with deliberate deactivation.
begin;

create function public.reject_deactivated_source_write()
returns trigger language plpgsql security invoker set search_path = '' as $$
declare source_disabled boolean;
begin
  if tg_table_name = 'source_candidates' and (new.source_id is null or new.status not in ('pending', 'failed')) then
    return new;
  end if;
  select deactivated_at is not null into source_disabled
    from public.sources where id = new.source_id for share;
  if source_disabled then
    raise exception 'Source is deactivated' using errcode = '23514';
  end if;
  return new;
end;
$$;
revoke all on function public.reject_deactivated_source_write() from public, anon, authenticated;

create trigger content_items_reject_deactivated_source
before insert on public.content_items for each row execute function public.reject_deactivated_source_write();
create trigger source_candidates_reject_deactivated_source
before insert or update on public.source_candidates for each row execute function public.reject_deactivated_source_write();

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
    select feed_url into source_feed_url from public.sources where id = candidate.source_id and deactivated_at is null for update;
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


commit;
