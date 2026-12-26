-- Sezon analizinin veri dökümü (yalnızca okur). Her satır bir JSON nesnesidir; `season.ts` okur.
--
--   psql -qAtX -v since=2026-12-25 < packages/engine/src/cli/season-export.sql > sezon.jsonl
--
-- `since`: bu günden (İstanbul) itibaren oynanan maçlar. DİKKAT: çıktı gizli değer (potansiyel,
-- gelişim katsayısı) içerir; repoya girmez, paylaşılmaz, iş bitince silinir.
begin transaction isolation level repeatable read read only;

select json_build_object('kind', 'meta', 'since', :'since', 'exportedAt', now(),
  'fixtures', (select jsonb_agg(x) from (
    select competition, status::text, forfeit, count(*)::int as count from fixtures
    where scheduled_at >= (:'since')::timestamp at time zone 'Europe/Istanbul' and scheduled_at < now()
    group by 1, 2, 3) x));

select json_build_object('kind', 'match', 'id', f.id, 'competition', f.competition, 'round', f.round,
  'season', f.season, 'scheduledAt', f.scheduled_at, 'derby', f.derby, 'seed', f.seed,
  'engineVersion', m.engine_version, 'input', coalesce(i.input, m.engine_input::jsonb),
  'liveOrders', m.live_orders, 'score', json_build_object('home', m.home_score, 'away', m.away_score),
  'stats', m.stats, 'ratings', m.ratings, 'lineups', m.lineups,
  'condition', m.condition, 'positions', m.positions,
  'events', (select jsonb_agg(jsonb_build_array(e.t, e.type, e.side, e.player_id, e.target_player_id,
      e.xg, e.minute, e.shot_kind, e.woodwork, e.difficulty) order by e.seq) from match_events e where e.fixture_id = f.id))
from fixtures f join matches m on m.fixture_id = f.id left join match_inputs i on i.fixture_id = f.id
where f.status = 'played' and not f.forfeit
  and f.scheduled_at >= (:'since')::timestamp at time zone 'Europe/Istanbul'
order by f.scheduled_at, f.id;

-- Gelişim: `since`ten önceki son kayıt (yoksa ilk kayıt) ile son kayıt.
select json_build_object('kind', 'player', 'id', p.id, 'name', p.first_name || ' ' || p.last_name,
  'squad', p.squad, 'age', p.age, 'position', p.position, 'potential', p.potential,
  'growthRate', p.growth_rate, 'from', a.r, 'to', b.r,
  'trained', (select coalesce(json_object_agg(attribute, n), '{}') from (
    select attribute, count(*)::int n from attribute_training_results t
    where t.player_id = p.id and t.outcome = 'improved' and t.day >= (:'since')::date group by 1) x),
  'bigMoments', (select count(*)::int from big_moments g
    where g.player_id = p.id and g.created_at >= (:'since')::timestamp at time zone 'Europe/Istanbul'))
from players p
cross join lateral (select json_build_object('day', h.day, 'attributes', h.attributes) r
  from player_history h where h.player_id = p.id
  order by (h.day < (:'since')::date) desc nulls last,
    case when h.day < (:'since')::date then h.id end desc, h.id limit 1) a
cross join lateral (select json_build_object('day', h.day, 'attributes', h.attributes) r
  from player_history h where h.player_id = p.id order by h.id desc limit 1) b
where p.club_id is not null;

commit;
