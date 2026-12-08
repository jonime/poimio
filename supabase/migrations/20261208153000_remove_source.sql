begin;

create function public.remove_source(p_source_id uuid)
returns boolean
language plpgsql volatile security invoker set search_path = ''
as $$
declare source_feed_url text;
begin
  select feed_url into source_feed_url from public.sources where id = p_source_id;
  if not found then return false; end if;

  -- Candidate decisions lock candidates before sources; use the same order.
  perform 1 from public.source_candidates
    where source_id = p_source_id or feed_url = source_feed_url for update;
  perform 1 from public.sources where id = p_source_id for update;
  if not found then return false; end if;

  -- Block new item references until all dependent rows have been removed.
  perform 1 from public.content_items where source_id = p_source_id for update;
  delete from public.feedback where item_id in (select id from public.content_items where source_id = p_source_id);
  delete from public.feed_served where representative_id in (select id from public.content_items where source_id = p_source_id);
  delete from public.content_items where source_id = p_source_id;
  delete from public.source_candidates where source_id = p_source_id or feed_url = source_feed_url;
  delete from public.sources where id = p_source_id;
  return true;
end;
$$;

revoke all on function public.remove_source(uuid) from public, anon, authenticated;
grant execute on function public.remove_source(uuid) to service_role;

commit;
