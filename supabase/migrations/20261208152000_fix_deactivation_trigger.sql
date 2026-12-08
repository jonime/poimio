begin;

create or replace function public.reject_deactivated_source_write()
returns trigger language plpgsql security invoker set search_path = '' as $$
declare source_disabled boolean;
begin
  if tg_table_name = 'source_candidates' then
    if new.source_id is null or new.status not in ('pending', 'failed') then
      return new;
    end if;
  end if;
  select deactivated_at is not null into source_disabled
    from public.sources where id = new.source_id for share;
  if source_disabled then
    raise exception 'Source is deactivated' using errcode = '23514';
  end if;
  return new;
end;
$$;

commit;
