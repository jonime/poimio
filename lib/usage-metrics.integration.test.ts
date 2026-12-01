import { execFileSync } from "node:child_process";
import { describe, expect, it } from "vitest";

const enabled = process.env.SUPABASE_INTEGRATION === "1";

// The deliberate exception rolls the entire fixture back, including deletion of any
// existing local telemetry. This also keeps service-role tests independent of it.
function scenario(body: string) {
  const query = `do $test$
    declare
      a uuid := gen_random_uuid(); b uuid := gen_random_uuid(); c uuid := gen_random_uuid();
      d uuid := gen_random_uuid(); e uuid := gen_random_uuid();
      src uuid := gen_random_uuid(); items uuid[] := array[]::uuid[];
      item uuid; p1 uuid := gen_random_uuid(); p2 uuid := gen_random_uuid();
      p3 uuid := gen_random_uuid(); result jsonb; i integer;
    begin
      delete from public.feedback_events;
      delete from public.feed_served;
      delete from public.item_clicks;
      delete from public.hidden_sources;
      delete from public.llm_usage;
      insert into auth.users (id) values (a), (b), (c), (d), (e);
      insert into public.sources (id, name, feed_url, kind, language, is_active)
        values (src, 'Metrics fixture', 'https://metrics.test/' || src, 'rss', 'en', true);
      for i in 1..8 loop
        item := gen_random_uuid(); items := array_append(items, item);
        insert into public.content_items (id, source_id, type, url, title, language, published_at)
          values (item, src, 'article', 'https://metrics.test/' || item, 'Fixture', 'en', now());
      end loop;
      ${body}
      raise exception '__usage_metrics_test_passed__';
    end $test$`;
  try {
    execFileSync("supabase", ["db", "query", "--local", "--output-format", "json", query], {
      encoding: "utf8",
      stdio: "pipe",
    });
    throw new Error("Fixture unexpectedly committed");
  } catch (error) {
    if (!(error instanceof Error) || !("stdout" in error) || !("stderr" in error)) throw error;
    const output = `${error.stdout} ${error.stderr}`;
    expect(output).toContain("__usage_metrics_test_passed__");
  }
}

describe.skipIf(!enabled)("usage metrics", () => {
  it("restricts execution and applies the user floor and complementary suppression", () => {
    scenario(`
      if has_function_privilege('anon', 'public.usage_metrics()', 'EXECUTE')
        or has_function_privilege('public', 'public.usage_metrics()', 'EXECUTE')
        or not has_function_privilege('authenticated', 'public.usage_metrics()', 'EXECUTE')
        or not has_function_privilege('service_role', 'public.usage_metrics()', 'EXECUTE') then
        raise exception 'incorrect function grants';
      end if;
      insert into public.feedback_events (user_id,item_id,action,kind,via,created_at)
        values (a,items[1],'set','like','button',now()-interval '2 hours'),
          (b,items[1],'set','like','button',now()-interval '2 hours');
      result := public.usage_metrics();
      if result <> '{"suppressed":true}'::jsonb then raise exception 'floor: %', result; end if;
      insert into public.feedback_events (user_id,item_id,action,kind,via,created_at)
        values (c,items[1],'set','like','button',now()-interval '2 hours'),
          (a,items[2],'set','seen','swipe',now()-interval '2 hours');
      result := public.usage_metrics();
      if result->>'user_count_bucket' <> '3–4'
        or result#>>'{sections,sets_by_kind,like,value}' <> '3'
        or result#>>'{sections,sets_by_kind,seen,suppressed}' <> 'true'
        or result#>>'{sections,sets_by_via,swipe,suppressed}' <> 'true'
        or result#>>'{sections,sets_by_via,button,suppressed}' <> 'true' then
        raise exception 'suppression: %', result;
      end if;
      insert into public.feedback_events (user_id,item_id,action,kind,via,created_at)
        values (d,items[1],'set','like','button',now()-interval '2 hours'),
          (e,items[1],'set','like','button',now()-interval '2 hours');
      result := public.usage_metrics();
      if result->>'user_count_bucket' <> '5–9' then raise exception 'bucket: %', result; end if;
      perform set_config('request.jwt.claims', json_build_object('sub',a,'role','authenticated')::text, true);
      perform set_config('role','authenticated',true);
      result := public.usage_metrics();
      if result#>>'{sections,sets_by_kind,like,value}' <> '1'
        or result#>>'{sections,sets_by_kind,seen,value}' <> '1'
        or result->>'user_count_bucket' is not null then raise exception 'own mode: %', result; end if;
    `);
  });

  it("computes quick clears, member outcomes, latest-serve attribution and observed windows", () => {
    scenario(`
      insert into public.feed_served (user_id,page_id,item_id,representative_id,card_position,reason,served_at)
        values (a,p1,items[1],items[1],1,'recent',now()-interval '3 days'),
          (a,p2,items[1],items[1],1,'similar',now()-interval '2 days'),
          (a,p2,items[2],items[1],1,'similar',now()-interval '2 days'),
          (a,p2,items[3],items[3],6,'exploring',now()-interval '2 days'),
          (a,p3,items[4],items[4],31,'recent',now()-interval '2 hours'),
          (b,gen_random_uuid(),items[1],items[1],1,'recent',now()-interval '2 days');
      insert into public.feedback_events (user_id,item_id,action,kind,via,created_at)
        values (a,items[2],'set','like','button',now()-interval '2 days'+interval '1 hour'),
          (a,items[3],'set','not_interested','button',now()-interval '2 days'+interval '25 hours'),
          (a,items[5],'set','like','button',now()-interval '1 day'),
          (a,items[5],'clear','like',null,now()-interval '1 day'),
          (a,items[6],'set','like','button',now()-interval '2 days'),
          (a,items[6],'set','seen','swipe',now()-interval '2 days'+interval '10 seconds'),
          (a,items[6],'set','like','button',now()-interval '2 days'+interval '20 seconds'),
          (a,items[7],'set','like','swipe',now()-interval '10 seconds'),
          (b,items[1],'set','seen','button',now()-interval '2 hours');
      insert into public.item_clicks (user_id,item_id,clicked_at)
        values (a,items[2],now()-interval '2 days'+interval '2 hours');
      perform set_config('request.jwt.claims', json_build_object('sub',a,'role','authenticated')::text, true);
      perform set_config('role','authenticated',true);
      result := public.usage_metrics();
      if (result#>>'{sections,quick_clear_by_kind,like,denominator}')::int <> 4
        or (result#>>'{sections,quick_clear_by_kind,like,value}')::numeric <> 0.25
        or (result#>>'{sections,quick_clear_by_kind,seen,value}')::numeric <> 0
        or result#>>'{sections,quick_clear_by_kind,like,low_n}' <> 'true'
        or (result#>>'{sections,position_liked,1-5,denominator}')::int <> 2
        or (result#>>'{sections,position_liked,1-5,value}')::numeric <> 0.5
        or (result#>>'{sections,position_opened,1-5,value}')::numeric <> 0.5
        or (result#>>'{sections,position_disliked,6-10,value}')::numeric <> 0
        or (result#>>'{sections,reason_liked,similar,value}')::numeric <> 1
        or (result#>>'{sections,reason_liked,recent,value}')::numeric <> 0
        or result#>>'{sections,position_liked,31+,value}' is not null
        or result#>>'{sections,activity,cards_served,value}' <> '4' then
        raise exception 'metric values: %', result;
      end if;
    `);
  });

  it("breaks tied serves by id and reports every position bucket and sufficient samples", () => {
    scenario(`
      insert into public.feed_served (user_id,page_id,item_id,representative_id,card_position,reason,served_at)
        values (a,p1,items[1],items[1],1,'preference',now()-interval '2 days'),
          (a,p2,items[1],items[1],11,'opened',now()-interval '2 days'),
          (a,p2,items[2],items[2],21,'similar',now()-interval '2 days'),
          (a,p2,items[3],items[3],31,'exploring',now()-interval '2 days');
      insert into public.feed_served (user_id,page_id,item_id,representative_id,card_position,reason,served_at)
        select a,gen_random_uuid(),items[4],items[4],6,'recent',now()-interval '2 days'
        from generate_series(1,20);
      insert into public.feedback_events (user_id,item_id,action,kind,via,created_at)
        values (a,items[1],'set','like','button',now()-interval '2 days'+interval '1 hour'),
          (a,items[2],'set','not_interested','button',now()-interval '2 days'+interval '1 hour'),
          (a,items[2],'clear','not_interested',null,now()-interval '2 days'+interval '1 hour 10 seconds');
      perform set_config('request.jwt.claims', json_build_object('sub',a,'role','authenticated')::text, true);
      perform set_config('role','authenticated',true);
      result := public.usage_metrics();
      if (result#>>'{sections,position_liked,1-5,value}')::numeric <> 0
        or (result#>>'{sections,position_liked,11-20,value}')::numeric <> 1
        or (result#>>'{sections,position_disliked,21-30,value}')::numeric <> 0
        or (result#>>'{sections,position_liked,31+,denominator}')::int <> 1
        or result#>>'{sections,position_liked,6-10,low_n}' <> 'false'
        or (result#>>'{sections,position_liked,6-10,denominator}')::int <> 20
        or (result#>>'{sections,reason_liked,opened,value}')::numeric <> 1
        or (result#>>'{sections,reason_liked,preference,value}')::numeric <> 0 then
        raise exception 'position and tie: %', result;
      end if;
    `);
  });
});
