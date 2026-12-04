begin;

drop index public.feedback_events_created_at_idx;
create index feedback_events_created_at_idx
  on public.feedback_events (created_at, id);

drop index public.feed_served_served_at_idx;
create index feed_served_served_at_idx
  on public.feed_served (served_at, id);

commit;
