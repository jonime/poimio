begin;

create function public.usage_metrics()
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
  -- Each row is one contribution to a count or rate; dimensions also supply empty cells.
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

commit;
