begin;

create function public.get_similar_items(
  p_item_id uuid,
  p_limit integer default 5,
  p_exclude_ids uuid[] default '{}'::uuid[]
)
returns table (
  id uuid,
  url text,
  title text,
  source_name text,
  language text,
  type text,
  published_at timestamptz,
  similarity double precision
)
language plpgsql
stable
security invoker
set search_path = ''
as $$
declare
  caller_id uuid := (select auth.uid());
  requested_limit integer := greatest(1, least(coalesce(p_limit, 5), 10));
  excluded_ids uuid[] := coalesce(p_exclude_ids[1:20], '{}'::uuid[]);
  anchor_vector extensions.vector(512);
  accepted_vectors extensions.vector[] := array[]::extensions.vector[];
  accepted_vector extensions.vector;
  candidate record;
  duplicate boolean;
begin
  if caller_id is null then
    raise exception 'Authentication required' using errcode = '28000';
  end if;

  select ci.embedding OPERATOR(extensions.-) means.mean into anchor_vector
  from public.content_items as ci
  join public.embedding_language_means as means
    on means.embedding_model = ci.embedding_model and means.language = ci.language
  where ci.id = p_item_id
    and ci.embedding_model = 'text-embedding-3-small@512'
    and ci.embedding is not null
    and ci.enrichment_status = 'completed'
    and nullif(pg_catalog.btrim(ci.summary), '') is not null;

  if anchor_vector is null or extensions.vector_norm(anchor_vector) = 0 then
    return;
  end if;

  for candidate in
    with centered as materialized (
      select ci.id, ci.url, ci.title, s.name as source_name, ci.language, ci.type,
        ci.published_at, ci.embedding OPERATOR(extensions.-) means.mean as vector
      from public.content_items as ci
      join public.sources as s on s.id = ci.source_id and s.is_active
      join public.embedding_language_means as means
        on means.embedding_model = ci.embedding_model and means.language = ci.language
      where ci.id <> p_item_id
        and not exists (select 1 from pg_catalog.unnest(excluded_ids) as excluded(id) where excluded.id = ci.id)
        and ci.embedding_model = 'text-embedding-3-small@512'
        and ci.embedding is not null
        and ci.enrichment_status = 'completed'
        and nullif(pg_catalog.btrim(ci.summary), '') is not null
        and ci.published_at >= now() - interval '30 days'
        and ci.published_at <= now()
        and not exists (select 1 from public.hidden_sources h where h.user_id = caller_id and h.source_id = ci.source_id)
        and not exists (select 1 from public.feedback f where f.user_id = caller_id and f.item_id = ci.id)
        and not exists (select 1 from public.item_clicks c where c.user_id = caller_id and c.item_id = ci.id)
    ), scored as materialized (
      select centered.*, case when extensions.vector_norm(centered.vector) = 0 then 0::double precision
        else 1::double precision - (centered.vector OPERATOR(extensions.<=>) anchor_vector) end as score
      from centered
    )
    select * from scored where score >= 0.20 and score < 0.74
    order by score desc, scored.id
  loop
    duplicate := false;
    foreach accepted_vector in array accepted_vectors loop
      if 1::double precision - (candidate.vector OPERATOR(extensions.<=>) accepted_vector) >= 0.74 then
        duplicate := true;
        exit;
      end if;
    end loop;
    if not duplicate then
      accepted_vectors := pg_catalog.array_append(accepted_vectors, candidate.vector);
      id := candidate.id; url := candidate.url; title := candidate.title;
      source_name := candidate.source_name; language := candidate.language; type := candidate.type;
      published_at := candidate.published_at; similarity := candidate.score;
      return next;
      exit when pg_catalog.cardinality(accepted_vectors) >= requested_limit;
    end if;
  end loop;
end;
$$;

revoke all on function public.get_similar_items(uuid, integer, uuid[]) from public, anon, authenticated, service_role;
grant execute on function public.get_similar_items(uuid, integer, uuid[]) to authenticated;

commit;
