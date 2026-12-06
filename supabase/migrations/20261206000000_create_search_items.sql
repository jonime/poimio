begin;

alter table public.llm_usage
  drop constraint llm_usage_kind_check,
  add constraint llm_usage_kind_check
    check (kind in ('preferences', 'search'));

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

create or replace function public.usage_metrics()
returns jsonb
language sql
stable
security invoker
set search_path = ''
as $$
with
  bounds as (
    select pg_catalog.now() as until_at, pg_catalog.now() - interval '30 days' as since_at
  ),
  events as materialized (
    select e.*,
      lead(e.action) over item_events as next_action,
      lead(e.created_at) over item_events as next_at
    from public.feedback_events e, bounds b
    where e.created_at >= b.since_at and e.created_at <= b.until_at
    window item_events as (partition by e.user_id, e.item_id order by e.created_at, e.id)
  ),
  serves as materialized (
    select s.* from public.feed_served s, bounds b
    where s.served_at >= b.since_at and s.served_at <= b.until_at
  ),
  clicks as materialized (
    select c.* from public.item_clicks c, bounds b
    where c.clicked_at >= b.since_at and c.clicked_at <= b.until_at
  ),
  hidden as materialized (
    select h.* from public.hidden_sources h, bounds b
    where h.created_at >= b.since_at and h.created_at <= b.until_at
  ),
  reservations as materialized (
    select l.* from public.llm_usage l, bounds b
    where l.created_at >= b.since_at and l.created_at <= b.until_at
      and l.kind = 'preferences'
  ),
  users as (
    select user_id from events union select user_id from serves
    union select user_id from clicks union select user_id from hidden
    union select user_id from reservations
  ),
  user_count as (select count(*) as n from users),
  cards as materialized (
    select s.user_id, s.page_id, s.representative_id,
      min(s.served_at) as served_at,
      min(s.card_position) as card_position,
      (array_agg(s.reason order by (s.item_id = s.representative_id) desc, s.id))[1] as reason
    from serves s
    group by s.user_id, s.page_id, s.representative_id
  ),
  outcomes as (
    select e.user_id, e.item_id, e.created_at as happened_at, e.kind as outcome
    from events e
    where e.action = 'set' and e.kind in ('like', 'not_interested')
      and not (e.next_action = 'clear' and e.next_at <= e.created_at + interval '60 seconds') is true
    union all
    select c.user_id, c.item_id, c.clicked_at, 'opened' from clicks c
  ),
  credited as (
    select o.outcome, s.user_id, s.page_id, s.representative_id
    from outcomes o
    join lateral (
      select f.user_id, f.page_id, f.representative_id, f.served_at
      from public.feed_served f, bounds b
      where f.user_id = o.user_id and f.item_id = o.item_id
        and f.served_at >= b.since_at and f.served_at < o.happened_at
      order by f.served_at desc, f.id desc limit 1
    ) s on o.happened_at <= s.served_at + interval '24 hours'
  ),
  observed_cards as (
    select c.*,
      exists (select 1 from credited x where x.user_id = c.user_id and x.page_id = c.page_id
        and x.representative_id = c.representative_id and x.outcome = 'like') as liked,
      exists (select 1 from credited x where x.user_id = c.user_id and x.page_id = c.page_id
        and x.representative_id = c.representative_id and x.outcome = 'not_interested') as disliked,
      exists (select 1 from credited x where x.user_id = c.user_id and x.page_id = c.page_id
        and x.representative_id = c.representative_id and x.outcome = 'opened') as opened
    from cards c, bounds b where c.served_at <= b.until_at - interval '24 hours'
  ),
  contributions as (
    select 'activity' as section, 'feed_pages' as cell, p.user_id, false as hit
      from (select distinct user_id, page_id from serves) p
    union all select 'activity', 'cards_served', c.user_id, false from cards c
    union all select 'activity', 'clears', e.user_id, false from events e where e.action = 'clear'
    union all select 'activity', 'first_opens', c.user_id, false from clicks c
    union all select 'activity', 'hidden_sources', h.user_id, false from hidden h
    union all select 'activity', 'preference_calls', l.user_id, false from reservations l
    union all select 'sets_by_kind', e.kind, e.user_id, false from events e where e.action = 'set'
    union all select 'sets_by_via', e.via, e.user_id, false from events e where e.action = 'set'
    union all select 'quick_clear_by_kind', e.kind, e.user_id,
      coalesce(e.next_action = 'clear' and e.next_at <= e.created_at + interval '60 seconds', false)
      from events e, bounds b where e.action = 'set' and e.created_at <= b.until_at - interval '60 seconds'
    union all select 'quick_clear_by_via', e.via, e.user_id,
      coalesce(e.next_action = 'clear' and e.next_at <= e.created_at + interval '60 seconds', false)
      from events e, bounds b where e.action = 'set' and e.created_at <= b.until_at - interval '60 seconds'
    union all select 'position_' || outcome.name,
      case when c.card_position <= 5 then '1-5' when c.card_position <= 10 then '6-10'
        when c.card_position <= 20 then '11-20' when c.card_position <= 30 then '21-30' else '31+' end,
      c.user_id, outcome.hit
      from observed_cards c cross join lateral (values ('liked', c.liked), ('disliked', c.disliked), ('opened', c.opened)) outcome(name, hit)
    union all select 'reason_' || outcome.name, c.reason, c.user_id, outcome.hit
      from observed_cards c cross join lateral (values ('liked', c.liked), ('disliked', c.disliked), ('opened', c.opened)) outcome(name, hit)
  ),
  dimensions as (
    select 'activity' as section, unnest(array['feed_pages','cards_served','clears','first_opens','hidden_sources','preference_calls']) as cell, false as rate
    union all select s, k, false from unnest(array['sets_by_kind']) s cross join unnest(array['like','not_interested','seen']) k
    union all select s, v, false from unnest(array['sets_by_via']) s cross join unnest(array['button','swipe']) v
    union all select s, k, true from unnest(array['quick_clear_by_kind']) s cross join unnest(array['like','not_interested','seen']) k
    union all select s, v, true from unnest(array['quick_clear_by_via']) s cross join unnest(array['button','swipe']) v
    union all select 'position_' || o, p, true from unnest(array['liked','disliked','opened']) o cross join unnest(array['1-5','6-10','11-20','21-30','31+']) p
    union all select 'reason_' || o, r, true from unnest(array['liked','disliked','opened']) o cross join unnest(array['similar','preference','opened','recent','exploring']) r
  ),
  cells as (
    select d.section, d.cell, d.rate, count(c.user_id) as denominator,
      count(c.user_id) filter (where c.hit) as numerator, count(distinct c.user_id) as contributors
    from dimensions d left join contributions c on c.section = d.section and c.cell = d.cell
    group by d.section, d.cell, d.rate
  ),
  initial as (
    select *, (auth.uid() is null and contributors < 3) as private from cells
  ),
  complementary as (
    select *, count(*) filter (where private) over (partition by section) as private_count,
      row_number() over (partition by section order by private, denominator, cell) as candidate
    from initial
  ),
  sanitized as (
    select *, private or (section <> 'activity' and private_count = 1 and candidate = 1) as suppressed
    from complementary
  ),
  sections as (
    select section, jsonb_object_agg(cell,
      case when suppressed then jsonb_build_object('suppressed', true, 'value', null)
        when rate then jsonb_build_object('suppressed', false, 'value',
          case when denominator = 0 then null else numerator::numeric / denominator end,
          'denominator', denominator, 'low_n', denominator < 20)
        else jsonb_build_object('suppressed', false, 'value', denominator) end) as data
    from sanitized group by section
  )
select case when auth.uid() is null and (select n from user_count) < 3
  then jsonb_build_object('suppressed', true)
  else jsonb_build_object('suppressed', false, 'user_count_bucket',
    case when auth.uid() is not null then null when (select n from user_count) < 5 then '3–4'
      when (select n from user_count) < 10 then '5–9' else '10+' end,
    'sections', (select jsonb_object_agg(section, data) from sections)) end;
$$;

revoke all on function public.usage_metrics() from public, anon;
grant execute on function public.usage_metrics() to authenticated, service_role;

create function public.search_items(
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
    where scored.score >= 0.10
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

revoke all on function public.search_items(extensions.vector, integer) from public, anon, authenticated, service_role;
grant execute on function public.search_items(extensions.vector, integer) to authenticated;

commit;
