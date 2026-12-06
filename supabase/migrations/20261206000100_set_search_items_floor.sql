begin;

create or replace function public.search_items(
  p_query extensions.vector,
  p_limit integer default 20
)
returns table (
  id uuid,
  url text,
  title text,
  source_name text,
  language text,
  type text,
  published_at timestamptz,
  score double precision,
  feedback_kind text
)
language plpgsql
stable
security invoker
set search_path = ''
as $$
declare
  caller_id uuid := (select auth.uid());
  requested_limit integer := greatest(1, least(coalesce(p_limit, 20), 20));
  midpoint_mean extensions.vector(512);
  query_vector extensions.vector(512);
  accepted_vectors extensions.vector[] := array[]::extensions.vector[];
  accepted_vector extensions.vector;
  candidate record;
  duplicate boolean;
  item_feedback text;
begin
  if caller_id is null then
    raise exception 'Authentication required' using errcode = '28000';
  end if;

  if p_query is null or extensions.vector_dims(p_query) <> 512 then
    return;
  end if;

  select extensions.avg(means.mean)
  into midpoint_mean
  from public.embedding_language_means as means
  where means.embedding_model = 'text-embedding-3-small@512'
    and means.language in ('fi', 'en')
  having count(*) = 2;

  if midpoint_mean is null then
    return;
  end if;

  query_vector := p_query OPERATOR(extensions.-) midpoint_mean;
  if query_vector is null or extensions.vector_norm(query_vector) = 0 then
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
      where ci.embedding_model = 'text-embedding-3-small@512'
        and ci.embedding is not null
        and ci.enrichment_status = 'completed'
        and nullif(pg_catalog.btrim(ci.summary), '') is not null
        and ci.published_at >= now() - interval '30 days'
        and ci.published_at <= now()
        and not exists (
          select 1 from public.hidden_sources h
          where h.user_id = caller_id and h.source_id = ci.source_id
        )
    ), scored as materialized (
      select centered.*,
        case when extensions.vector_norm(centered.vector) = 0 then 0::double precision
          else 1::double precision - (centered.vector OPERATOR(extensions.<=>) query_vector)
        end as score
      from centered
    )
    select * from scored
    where scored.score >= 0.20
    order by scored.score desc, scored.id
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
      select f.kind into item_feedback
      from public.feedback f
      where f.user_id = caller_id and f.item_id = candidate.id;
      id := candidate.id;
      url := candidate.url;
      title := candidate.title;
      source_name := candidate.source_name;
      language := candidate.language;
      type := candidate.type;
      published_at := candidate.published_at;
      score := candidate.score;
      feedback_kind := item_feedback;
      return next;
      exit when pg_catalog.cardinality(accepted_vectors) >= requested_limit;
    end if;
  end loop;
end;
$$;

commit;
