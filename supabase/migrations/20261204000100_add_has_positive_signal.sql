-- Spec 032: cold-start check matching the scorer's eligible like and more-preference predicates.
begin;

create function public.has_positive_signal()
returns boolean
language sql
stable
security invoker
set search_path = ''
as $$
  select exists (
    select 1
    from public.feedback as f
    join public.content_items as ci on ci.id = f.item_id
    join public.embedding_language_means as means
      on means.embedding_model = ci.embedding_model
      and means.language = ci.language
    where f.user_id = (select auth.uid())
      and f.kind = 'like'
      and ci.embedding_model = 'text-embedding-3-small@512'
      and ci.embedding is not null
      and ci.enrichment_status = 'completed'
      and nullif(pg_catalog.btrim(ci.summary), '') is not null
  )
  or exists (
    select 1
    from public.feed_preferences as pref
    left join public.embedding_language_means as means_fi
      on means_fi.embedding_model = pref.embedding_model
      and means_fi.language = 'fi'
    left join public.embedding_language_means as means_en
      on means_en.embedding_model = pref.embedding_model
      and means_en.language = 'en'
    where pref.user_id = (select auth.uid())
      and pref.direction = 'more'
      and pref.embedding_model = 'text-embedding-3-small@512'
      and (means_fi.mean is not null or means_en.mean is not null)
  );
$$;

revoke all on function public.has_positive_signal() from public, anon, authenticated, service_role;
grant execute on function public.has_positive_signal() to authenticated;

commit;
