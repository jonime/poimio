-- Spec 026: reuse comparison vectors and avoid rescanning the full sequence for ordinary picks.
begin;

create or replace function ranking_private.rank_items(
  p_candidate_ids uuid[],
  p_liked_ids uuid[],
  p_disliked_ids uuid[],
  p_as_of timestamptz,
  p_method text default 'blend',
  p_params jsonb default '{}'::jsonb,
  p_seed integer default 0,
  p_limit integer default 30,
  p_more_preference_ids uuid[] default '{}'::uuid[],
  p_less_preference_ids uuid[] default '{}'::uuid[],
  p_click_ids uuid[] default '{}'::uuid[]
)
returns table (
  item_id uuid,
  score double precision,
  because_item_id uuid,
  exploration boolean,
  because_preference_id uuid
)
language plpgsql
stable
security invoker
set search_path = ''
AS $function$
declare
  active_model constant text := 'text-embedding-3-small@512';
  parameters jsonb := coalesce(p_params, '{}'::jsonb);
  unknown_parameter text;
  lambda_value double precision := 0.5;
  recency_weight_value double precision := 0;
  dislike_threshold_value double precision := 0.4;
  article_half_life_hours double precision := 24;
  video_half_life_hours double precision := 168;
  centered_value boolean := true;
  top_m_value integer := 3;
  blend_alpha_value double precision := 0.5;
  diversity_value double precision := 0;
  exploration_value boolean := false;
begin
  if p_method not in (
    'nearest_liked', 'average_vector', 'top_m_mean', 'blend', 'newest_first', 'random'
  ) then
    raise exception 'Unknown ranking method: %', p_method;
  end if;

  if jsonb_typeof(parameters) <> 'object' then
    raise exception 'Ranking parameters must be a JSON object';
  end if;

  select key
  into unknown_parameter
  from jsonb_object_keys(parameters) as parameter_keys(key)
  where key not in (
    'lambda',
    'recency_weight',
    'dislike_threshold',
    'article_half_life_hours',
    'video_half_life_hours',
    'centered',
    'top_m',
    'blend_alpha',
    'diversity',
    'exploration'
  )
  limit 1;
  if unknown_parameter is not null then
    raise exception 'Unknown ranking parameter: %', unknown_parameter;
  end if;

  if parameters ? 'top_m' then
    if jsonb_typeof(parameters -> 'top_m') <> 'number'
      or (parameters ->> 'top_m')::numeric <> trunc((parameters ->> 'top_m')::numeric)
      or (parameters ->> 'top_m')::numeric not between 1 and 10
    then
      raise exception 'Ranking parameter top_m must be an integer from 1 to 10';
    end if;
    top_m_value := (parameters ->> 'top_m')::integer;
  end if;

  if parameters ? 'blend_alpha' then
    if jsonb_typeof(parameters -> 'blend_alpha') <> 'number'
      or (parameters ->> 'blend_alpha')::numeric not between 0 and 1
    then
      raise exception 'Ranking parameter blend_alpha must be a number from 0 to 1';
    end if;
    blend_alpha_value := (parameters ->> 'blend_alpha')::double precision;
  end if;

  if parameters ? 'diversity' then
    if jsonb_typeof(parameters -> 'diversity') <> 'number'
      or (parameters ->> 'diversity')::numeric not between 0 and 1
    then
      raise exception 'Ranking parameter diversity must be a number from 0 to 1';
    end if;
    diversity_value := (parameters ->> 'diversity')::double precision;
  end if;

  if parameters ? 'exploration' then
    if jsonb_typeof(parameters -> 'exploration') <> 'boolean' then
      raise exception 'Ranking parameter exploration must be a boolean';
    end if;
    exploration_value := (parameters ->> 'exploration')::boolean;
  end if;

  lambda_value := coalesce((parameters ->> 'lambda')::double precision, lambda_value);
  recency_weight_value := coalesce((parameters ->> 'recency_weight')::double precision, recency_weight_value);
  dislike_threshold_value := coalesce((parameters ->> 'dislike_threshold')::double precision, dislike_threshold_value);
  article_half_life_hours := coalesce((parameters ->> 'article_half_life_hours')::double precision, article_half_life_hours);
  video_half_life_hours := coalesce((parameters ->> 'video_half_life_hours')::double precision, video_half_life_hours);
  centered_value := coalesce((parameters ->> 'centered')::boolean, centered_value);

  if article_half_life_hours <= 0 or video_half_life_hours <= 0 then
    raise exception 'Ranking half-lives must be positive';
  end if;
  if exists (
    select more_id
    from unnest(coalesce(p_more_preference_ids, '{}'::uuid[])) as more_id
    intersect
    select less_id
    from unnest(coalesce(p_less_preference_ids, '{}'::uuid[])) as less_id
  ) then
    raise exception 'A preference cannot be both more and less' using errcode = '22023';
  end if;
  if exists (
    select click_id
    from unnest(coalesce(p_click_ids, '{}'::uuid[])) as click_id
    intersect
    select signal_id
    from (
      select unnest(coalesce(p_liked_ids, '{}'::uuid[])) as signal_id
      union
      select unnest(coalesce(p_disliked_ids, '{}'::uuid[]))
    ) as explicit_signals
  ) then
    raise exception 'A clicked item cannot also be liked or disliked' using errcode = '22023';
  end if;

  -- Materialize the comparison vectors once per item or signal, not once per pair.
  return query
  with recursive likes as materialized (
    select ci.id, ci.source_id,
      case when centered_value then ci.embedding OPERATOR(extensions.-) means.mean
        else ci.embedding
      end as embedding
    from public.content_items as ci
    join public.embedding_language_means as means
      on means.embedding_model = ci.embedding_model
      and means.language = ci.language
    where ci.id = any(coalesce(p_liked_ids, '{}'::uuid[]))
      and ci.embedding_model = active_model
      and ci.embedding is not null
      and ci.enrichment_status = 'completed'
      and nullif(btrim(ci.summary), '') is not null
  ),
  dislikes as materialized (
    select ci.id,
      case when centered_value then ci.embedding OPERATOR(extensions.-) means.mean
        else ci.embedding
      end as embedding
    from public.content_items as ci
    join public.embedding_language_means as means
      on means.embedding_model = ci.embedding_model
      and means.language = ci.language
    where ci.id = any(coalesce(p_disliked_ids, '{}'::uuid[]))
      and ci.embedding_model = active_model
      and ci.embedding is not null
      and ci.enrichment_status = 'completed'
      and nullif(btrim(ci.summary), '') is not null
  ),
  clicks as materialized (
    select ci.id,
      case when centered_value then ci.embedding OPERATOR(extensions.-) means.mean
        else ci.embedding
      end as embedding
    from public.content_items as ci
    join public.embedding_language_means as means
      on means.embedding_model = ci.embedding_model
      and means.language = ci.language
    where ci.id = any(coalesce(p_click_ids, '{}'::uuid[]))
      and ci.embedding_model = active_model
      and ci.embedding is not null
      and ci.enrichment_status = 'completed'
      and nullif(btrim(ci.summary), '') is not null
  ),

  eligible_more as materialized (
    select
      pref.id,
      case when centered_value then pref.embedding_fi OPERATOR(extensions.-) means_fi.mean
        else pref.embedding_fi
      end as embedding_fi,
      case when centered_value then pref.embedding_en OPERATOR(extensions.-) means_en.mean
        else pref.embedding_en
      end as embedding_en,
      (means_fi.mean is not null) as fi_ok,
      (means_en.mean is not null) as en_ok
    from public.feed_preferences as pref
    left join public.embedding_language_means as means_fi
      on means_fi.embedding_model = pref.embedding_model
      and means_fi.language = 'fi'
    left join public.embedding_language_means as means_en
      on means_en.embedding_model = pref.embedding_model
      and means_en.language = 'en'
    where pref.id = any(coalesce(p_more_preference_ids, '{}'::uuid[]))
      and pref.embedding_model = active_model
      and (means_fi.mean is not null or means_en.mean is not null)
  ),
  eligible_less as materialized (
    select
      pref.id,
      case when centered_value then pref.embedding_fi OPERATOR(extensions.-) means_fi.mean
        else pref.embedding_fi
      end as embedding_fi,
      case when centered_value then pref.embedding_en OPERATOR(extensions.-) means_en.mean
        else pref.embedding_en
      end as embedding_en,
      (means_fi.mean is not null) as fi_ok,
      (means_en.mean is not null) as en_ok
    from public.feed_preferences as pref
    left join public.embedding_language_means as means_fi
      on means_fi.embedding_model = pref.embedding_model
      and means_fi.language = 'fi'
    left join public.embedding_language_means as means_en
      on means_en.embedding_model = pref.embedding_model
      and means_en.language = 'en'
    where pref.id = any(coalesce(p_less_preference_ids, '{}'::uuid[]))
      and pref.embedding_model = active_model
      and (means_fi.mean is not null or means_en.mean is not null)
  ),
  profile as (
    select
      exists (select 1 from likes) as has_likes,
      exists (select 1 from likes) or exists (select 1 from eligible_more) as has_positive,
      exists (select 1 from dislikes) or exists (select 1 from eligible_less) as has_negative
  ),
  -- An empty profile uses only recency and source order. It needs no comparison vectors.
  eligible_items as materialized (
    select ci.id, ci.source_id, ci.type, ci.published_at,
      case
        when not (profile.has_positive or profile.has_negative) then null::extensions.vector
        when centered_value then ci.embedding OPERATOR(extensions.-) means.mean
        else ci.embedding
      end as embedding
    from public.content_items as ci
    join public.embedding_language_means as means
      on means.embedding_model = ci.embedding_model
      and means.language = ci.language
    cross join profile
    where ci.id = any(coalesce(p_candidate_ids, '{}'::uuid[]))
      and ci.embedding_model = active_model
      and ci.embedding is not null
      and ci.enrichment_status = 'completed'
      and nullif(btrim(ci.summary), '') is not null
  ),
  positive_vectors as (
    select
      liked.embedding as vector
    from likes as liked
    union all
    select preference_vector.vector
    from eligible_more as pref
    cross join lateral (
      select extensions.avg(language_vector.vector) as vector
      from (
        select
          pref.embedding_fi as vector
        where pref.fi_ok
        union all
        select
          pref.embedding_en as vector
        where pref.en_ok
      ) as language_vector
    ) as preference_vector
  ),
  average_signal as (
    select extensions.avg(weighted_signal.vector) as vector
    from (
      select signal.vector
      from positive_vectors as signal
      where not exists (select 1 from clicks)
      union all
      select
        signal.vector
      from positive_vectors as signal
      cross join generate_series(1, 10)
      where exists (select 1 from clicks)
      union all
      select
        clicked.embedding as vector
      from clicks as clicked
      cross join generate_series(1, 3)
      where exists (select 1 from positive_vectors)
    ) as weighted_signal
  ),
  candidate_scores as (
    select
      candidate.*,
      profile.has_likes,
      profile.has_positive,
      closest_like.id as like_because_item_id,
      greatest(
        case
        when closest_more.similarity is null then closest_like.similarity
        when closest_like.similarity is null then closest_more.similarity
        else greatest(closest_like.similarity, closest_more.similarity)
        end,
        closest_click.similarity
      ) as liked_similarity,
      case
        when exists (select 1 from clicks) then positive_top_m.similarity
        when not exists (select 1 from eligible_more) then closest_like.top_m_similarity
        else positive_top_m.similarity
      end as top_m_similarity,
      explanation.because_item_id,
      explanation.because_preference_id,
      case
        when closest_less.similarity is null then coalesce(closest_dislike.similarity, 0)
        when closest_dislike.similarity is null then closest_less.similarity
        else greatest(closest_dislike.similarity, closest_less.similarity)
      end as disliked_similarity,
      average_score.similarity as average_similarity
    from eligible_items as candidate
    cross join profile
    cross join average_signal
    left join lateral (
      select
        (array_agg(ranked_like.id) filter (where ranked_like.like_rank = 1))[1] as id,
        max(ranked_like.similarity) as similarity,
        avg(ranked_like.similarity) filter (where ranked_like.like_rank <= top_m_value)
          as top_m_similarity
      from (
        select
          scored_like.id,
          scored_like.similarity,
          row_number() over (
            order by scored_like.similarity desc, scored_like.id
          ) as like_rank
        from (
          select
            liked.id,
            case
              when extensions.vector_norm(candidate.embedding) = 0
                or extensions.vector_norm(liked.embedding) = 0
                then 0::double precision
              else 1::double precision
                - (candidate.embedding OPERATOR(extensions.<=>) liked.embedding)
            end as similarity
          from likes as liked
        ) as scored_like
      ) as ranked_like
    ) as closest_like on true
    left join lateral (
      select max(clicked_score.value) as similarity
      from (
        select
          0.3::double precision * click_similarity.similarity as value
        from clicks as clicked
        cross join lateral (
          select case
            when extensions.vector_norm(candidate.embedding) = 0
              or extensions.vector_norm(clicked.embedding) = 0
              then 0::double precision
            else 1::double precision
              - (candidate.embedding OPERATOR(extensions.<=>) clicked.embedding)
          end as similarity
        ) as click_similarity
        where click_similarity.similarity > 0
      ) as clicked_score
    ) as closest_click on true
    left join lateral (
      select max(case
        when extensions.vector_norm(candidate.embedding) = 0
          or extensions.vector_norm(disliked.embedding) = 0
          then 0::double precision
        else 1::double precision
          - (candidate.embedding OPERATOR(extensions.<=>) disliked.embedding)
      end) as similarity
      from dislikes as disliked
    ) as closest_dislike on true

    left join lateral (
      select max(preference_score.similarity) as similarity
      from eligible_more as pref
      cross join lateral (

        select max(language_score.similarity) as similarity
        from (
          select case
            when not pref.fi_ok then null::double precision
            when extensions.vector_norm(candidate.embedding) = 0
              or extensions.vector_norm(pref.embedding_fi) = 0
              then 0::double precision
            else 1::double precision
              - (candidate.embedding OPERATOR(extensions.<=>) pref.embedding_fi)
          end as similarity
          union all
          select case
            when not pref.en_ok then null::double precision
            when extensions.vector_norm(candidate.embedding) = 0
              or extensions.vector_norm(pref.embedding_en) = 0
              then 0::double precision
            else 1::double precision
              - (candidate.embedding OPERATOR(extensions.<=>) pref.embedding_en)
          end as similarity
        ) as language_score
      ) as preference_score
    ) as closest_more on true
    left join lateral (
      select max(preference_score.similarity) as similarity
      from eligible_less as pref
      cross join lateral (

        select max(language_score.similarity) as similarity
        from (
          select case
            when not pref.fi_ok then null::double precision
            when extensions.vector_norm(candidate.embedding) = 0
              or extensions.vector_norm(pref.embedding_fi) = 0
              then 0::double precision
            else 1::double precision
              - (candidate.embedding OPERATOR(extensions.<=>) pref.embedding_fi)
          end as similarity
          union all
          select case
            when not pref.en_ok then null::double precision
            when extensions.vector_norm(candidate.embedding) = 0
              or extensions.vector_norm(pref.embedding_en) = 0
              then 0::double precision
            else 1::double precision
              - (candidate.embedding OPERATOR(extensions.<=>) pref.embedding_en)
          end as similarity
        ) as language_score
      ) as preference_score
    ) as closest_less on true
    left join lateral (
      select avg(signal.similarity) filter (where signal.signal_rank <= top_m_value) as similarity
      from (
        select
          scored.similarity,
          row_number() over (
            order by scored.similarity desc, scored.signal_kind desc, scored.signal_id
          ) as signal_rank
        from (
          select
            liked.id as signal_id,
            2 as signal_kind,
            case
              when extensions.vector_norm(candidate.embedding) = 0
                or extensions.vector_norm(liked.embedding) = 0
                then 0::double precision
              else 1::double precision
                - (candidate.embedding OPERATOR(extensions.<=>) liked.embedding)
            end as similarity
          from likes as liked
          union all
          select pref.id, 1, preference_score.similarity
          from eligible_more as pref
          cross join lateral (
            select max(language_score.similarity) as similarity
            from (
              select case
                when not pref.fi_ok then null::double precision
                when extensions.vector_norm(candidate.embedding) = 0
                  or extensions.vector_norm(pref.embedding_fi) = 0
                  then 0::double precision
                else 1::double precision
                  - (candidate.embedding OPERATOR(extensions.<=>) pref.embedding_fi)
              end as similarity
              union all
              select case
                when not pref.en_ok then null::double precision
                when extensions.vector_norm(candidate.embedding) = 0
                  or extensions.vector_norm(pref.embedding_en) = 0
                  then 0::double precision
                else 1::double precision
                  - (candidate.embedding OPERATOR(extensions.<=>) pref.embedding_en)
              end as similarity
            ) as language_score
          ) as preference_score
          union all
          select
            clicked.id,
            0,
            0.3::double precision * click_similarity.similarity
          from clicks as clicked
          cross join lateral (
            select case
              when extensions.vector_norm(candidate.embedding) = 0
                or extensions.vector_norm(clicked.embedding) = 0
                then 0::double precision
              else 1::double precision
                - (candidate.embedding OPERATOR(extensions.<=>) clicked.embedding)
            end as similarity
          ) as click_similarity
          where click_similarity.similarity > 0
        ) as scored
      ) as signal
    ) as positive_top_m on true
    left join lateral (
      select
        case when winner.signal_kind in (2, 0) then winner.signal_id
          else null::uuid
        end as because_item_id,
        case when winner.signal_kind = 1 then winner.signal_id
          else null::uuid
        end as because_preference_id
      from (
        select scored.signal_id, scored.signal_kind
        from (
          select
            liked.id as signal_id,
            2 as signal_kind,
            case
              when extensions.vector_norm(candidate.embedding) = 0
                or extensions.vector_norm(liked.embedding) = 0
                then 0::double precision
              else 1::double precision
                - (candidate.embedding OPERATOR(extensions.<=>) liked.embedding)
            end as similarity
          from likes as liked
          union all
          select pref.id, 1, preference_score.similarity
          from eligible_more as pref
          cross join lateral (
            select max(language_score.similarity) as similarity
            from (
              select case
                when not pref.fi_ok then null::double precision
                when extensions.vector_norm(candidate.embedding) = 0
                  or extensions.vector_norm(pref.embedding_fi) = 0
                  then 0::double precision
                else 1::double precision
                  - (candidate.embedding OPERATOR(extensions.<=>) pref.embedding_fi)
              end as similarity
              union all
              select case
                when not pref.en_ok then null::double precision
                when extensions.vector_norm(candidate.embedding) = 0
                  or extensions.vector_norm(pref.embedding_en) = 0
                  then 0::double precision
                else 1::double precision
                  - (candidate.embedding OPERATOR(extensions.<=>) pref.embedding_en)
              end as similarity
            ) as language_score
          ) as preference_score
          union all
          select
            clicked.id,
            0,
            0.3::double precision * click_similarity.similarity
          from clicks as clicked
          cross join lateral (
            select case
              when extensions.vector_norm(candidate.embedding) = 0
                or extensions.vector_norm(clicked.embedding) = 0
                then 0::double precision
              else 1::double precision
                - (candidate.embedding OPERATOR(extensions.<=>) clicked.embedding)
            end as similarity
          ) as click_similarity
          where click_similarity.similarity > 0
        ) as scored
        order by scored.similarity desc, scored.signal_kind desc, scored.signal_id
        limit 1
      ) as winner
    ) as explanation on true
    left join lateral (
      select case
        when average_signal.vector is null then null::double precision
        when extensions.vector_norm(candidate.embedding) = 0
          or extensions.vector_norm(average_signal.vector) = 0
          then 0::double precision
        else 1::double precision
          - (candidate.embedding OPERATOR(extensions.<=>) average_signal.vector)
      end as similarity
    ) as average_score on true
  ),
  ranked_candidates as (
    select
      candidate_scores.*,
      case
        when candidate_scores.has_positive then
          case p_method
            when 'average_vector'
              then coalesce(candidate_scores.average_similarity, 0)
            when 'top_m_mean'
              then coalesce(candidate_scores.top_m_similarity, 0)
            when 'blend'
              then blend_alpha_value * coalesce(candidate_scores.liked_similarity, 0)
                + (1 - blend_alpha_value) * coalesce(candidate_scores.average_similarity, 0)
            else coalesce(candidate_scores.liked_similarity, 0)
          end
          - lambda_value * candidate_scores.disliked_similarity
          + recency_weight_value * power(
            0.5::double precision,
            greatest(extract(epoch from (p_as_of - candidate_scores.published_at)), 0)
            / case when candidate_scores.type = 'video'
                then video_half_life_hours * 3600
              else article_half_life_hours * 3600
            end
          )
        else power(
          0.5::double precision,
          greatest(extract(epoch from (p_as_of - candidate_scores.published_at)), 0)
          / case when candidate_scores.type = 'video'
              then video_half_life_hours * 3600
            else article_half_life_hours * 3600
          end
        )
      end as final_score,
      case
        when not candidate_scores.has_positive
          and candidate_scores.disliked_similarity >= dislike_threshold_value
          then 1
        else 0
      end as cold_start_dislike_order,
      row_number() over (
        partition by candidate_scores.source_id,
          case
            when not candidate_scores.has_positive
              and candidate_scores.disliked_similarity >= dislike_threshold_value
              then 1
            else 0
          end
        order by candidate_scores.published_at desc, candidate_scores.id
      ) as source_position
    from candidate_scores
  ),
  score_order as (
    select
      ranked_candidates.*,
      row_number() over (
        order by
          case when p_method = 'random'
            then md5(ranked_candidates.id::text || coalesce(p_seed, 0)::text)
          end,
          case when p_method = 'newest_first' then ranked_candidates.published_at end desc,
          case when p_method = 'newest_first' then ranked_candidates.id end,
          case when p_method not in ('newest_first', 'random')
              and ranked_candidates.has_positive
            then ranked_candidates.final_score
          end desc nulls last,
          case when p_method not in ('newest_first', 'random')
              and not ranked_candidates.has_positive
            then ranked_candidates.cold_start_dislike_order
          end,
          case when p_method not in ('newest_first', 'random')
              and not ranked_candidates.has_positive
            then ranked_candidates.source_position
          end,
          case when p_method not in ('newest_first', 'random')
              and not ranked_candidates.has_positive
            then ranked_candidates.source_id
          end,
          ranked_candidates.published_at desc,
          ranked_candidates.id
      )::integer as score_rank
    from ranked_candidates
  ),
  mmr_picks(picked_ids, item_id, pick_position) as (
    select array[first.id], first.id, 1
    from score_order as first
    cross join profile
    where first.score_rank = 1
      and diversity_value > 0
      and profile.has_likes
      and p_method in ('nearest_liked', 'average_vector', 'top_m_mean', 'blend')

    union all

    select
      mmr_picks.picked_ids || next_candidate.id,
      next_candidate.id,
      mmr_picks.pick_position + 1
    from mmr_picks
    cross join lateral (
      select candidate.id
      from score_order as candidate
      where candidate.score_rank <= 100
        and not (candidate.id = any(mmr_picks.picked_ids))
      order by
        (1 - diversity_value) * candidate.final_score
          - diversity_value * (
            select max(case
              when extensions.vector_norm(candidate.embedding) = 0
                or extensions.vector_norm(selected.embedding) = 0
                then 0::double precision
              else 1::double precision
                - (candidate.embedding OPERATOR(extensions.<=>) selected.embedding)
            end)
            from score_order as selected
            where selected.id = any(mmr_picks.picked_ids)
          ) desc,
        candidate.final_score desc,
        candidate.published_at desc,
        candidate.id
      limit 1
    ) as next_candidate
    where mmr_picks.pick_position < 30
  ),
  mmr_pool_size as (
    select count(*)::integer as pick_count from mmr_picks
  ),
  mmr_top as (
    select
      score_order.*,
      mmr_picks.pick_position as sequence_position
    from mmr_picks
    join score_order on score_order.id = mmr_picks.item_id

    union all

    select
      score_order.*,
      mmr_pool_size.pick_count + row_number() over (
        order by score_order.final_score desc, score_order.published_at desc, score_order.id
      ) as sequence_position
    from score_order
    cross join mmr_pool_size
    where score_order.score_rank <= 100
      and not exists (
        select 1 from mmr_picks where mmr_picks.item_id = score_order.id
      )
  ),
  mmr_sequence as (
    select mmr_top.*
    from mmr_top
    union all
    select score_order.*, score_order.score_rank::integer as sequence_position
    from score_order
    where score_order.score_rank > 100
  ),
  main_sequence as (
    select
      ordered.*,
      row_number() over (order by ordered.sequence_position)::integer as main_position_final
    from (
      select
        score_order.*,
        score_order.score_rank::integer as sequence_position
      from score_order
      where diversity_value = 0
        or not score_order.has_likes
        or p_method not in ('nearest_liked', 'average_vector', 'top_m_mean', 'blend')

      union all

      select mmr_sequence.*
      from mmr_sequence
      where diversity_value > 0
        and exists (select 1 from profile where profile.has_likes)
        and p_method in ('nearest_liked', 'average_vector', 'top_m_mean', 'blend')
    ) as ordered
  ),
  liked_sources as (
    select distinct source_id from likes
  ),
  -- Without an eligible exploration slot, taking the sequence prefix needs no recursion.
  placement_mode as (
    select
      greatest(coalesce(p_limit, 30), 0) as page_size,
      exploration_value
        and p_method in ('nearest_liked', 'average_vector', 'top_m_mean', 'blend')
        and exists (select 1 from profile where profile.has_likes)
        and greatest(coalesce(p_limit, 30), 0) >= 5 as can_explore
  ),
  -- At position N, at most N-1 items are already placed, so the first page-size
  -- main items always contain a fallback. Exploration still searches the full sequence.
  main_prefix as materialized (
    select main_sequence.id, main_sequence.main_position_final
    from main_sequence
    where main_sequence.main_position_final <= (select page_size from placement_mode)
  ),
  output_rows(output_position, item_id, placed_ids, is_exploration) as (
    select 0, null::uuid, '{}'::uuid[], false
    where (select can_explore from placement_mode)

    union all

    select
      output_rows.output_position + 1,
      selected.item_id,
      output_rows.placed_ids || selected.item_id,
      selected.is_exploration
    from output_rows
    cross join lateral (
      select choice.item_id, choice.is_exploration
      from (
        select
          main_sequence.id as item_id,
          true as is_exploration,
          0 as choice_priority,
          main_sequence.final_score as choice_score,
          main_sequence.published_at,
          main_sequence.main_position_final
        from main_sequence
        where exploration_value
          and main_sequence.has_likes
          and p_method in ('nearest_liked', 'average_vector', 'top_m_mean', 'blend')
          and output_rows.output_position + 1 in (5, 15, 25)
          and not (main_sequence.source_id in (select source_id from liked_sources))
          and not (main_sequence.id = any(output_rows.placed_ids))

        union all

        select
          main_prefix.id,
          false,
          1,
          null::double precision,
          null::timestamptz,
          main_prefix.main_position_final
        from main_prefix
        where not (main_prefix.id = any(output_rows.placed_ids))
      ) as choice
      order by
        choice.choice_priority,
        case when choice.choice_priority = 0 then choice.choice_score end desc,
        case when choice.choice_priority = 0 then choice.published_at end desc,
        choice.main_position_final,
        choice.item_id
      limit 1
    ) as selected
    where output_rows.output_position < (select page_size from placement_mode)
      and output_rows.output_position < (select count(*) from main_sequence)
  ),
  placements as (
    select output_rows.output_position, output_rows.item_id, output_rows.is_exploration
    from output_rows
    where output_rows.output_position > 0

    union all

    select main_prefix.main_position_final, main_prefix.id, false
    from main_prefix
    where (select can_explore is not true from placement_mode)
  )
  select
    placements.item_id,
    case when p_method in ('newest_first', 'random') then null::double precision
      else main_sequence.final_score
    end,
    case
      when p_method in ('newest_first', 'random') then
        case when main_sequence.has_likes then main_sequence.like_because_item_id
          else null::uuid
        end
      when main_sequence.has_positive then main_sequence.because_item_id
      else null::uuid
    end,
    placements.is_exploration,
    case
      when p_method in ('newest_first', 'random') or not main_sequence.has_positive
        then null::uuid
      else main_sequence.because_preference_id
    end
  from placements
  join main_sequence on main_sequence.id = placements.item_id
  order by placements.output_position;
end;
$function$;

commit;
