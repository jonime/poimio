begin;

alter table public.source_candidates drop constraint source_candidates_origin_check;
alter table public.source_candidates drop constraint source_candidates_check;
alter table public.source_candidates add constraint source_candidates_origin_check
  check (origin in ('catalog', 'web_search', 'manual'));
alter table public.source_candidates add constraint source_candidates_origin_source_check
  check ((origin = 'catalog' and source_id is not null) or (origin in ('web_search', 'manual') and source_id is null));

commit;
