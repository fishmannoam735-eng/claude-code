-- Speed & skill games in the contest (Noam, 2026-12-03).
--
-- Each table and the derby is its own game in the contest, like each puzzle:
-- the player's best game of the day on it is one contest entry.
--
-- Pinball tables (Crown Quest, Hollow Manor, Volcano Expedition, Abyss Dive):
--   points = level base (easy 100, normal 200, hard 300)
--            x sqrt(score / par), kept between 0.1 and 1.5
--   par    = the middle (median) score of everyone's games on that table and
--            level in the last 30 days, once there are 20 of them; until then
--            a starting par. So a typical game on any table is worth the same
--            as a puzzle at par, whatever that table's scoring looks like, and
--            the par follows how people really play each table.
-- Midway Derby (a race, kept in score as the winning time in milliseconds):
--   only a win counts; points = level base x speed factor like a puzzle,
--   1.5 - 0.5 x (time / par), kept between 0.5 and 1.5, par easy 50 s,
--   normal 40 s, hard 30 s (about the rivals' finishing times).
--
-- Every pinball game and every derby race is a fresh game (the derby picks a
-- new race each time), so each one is eligible.

alter table public.pinball_scores add column if not exists table_id text not null default 'crown'
  check (table_id in ('crown', 'manor', 'volcano', 'abyss', 'derby'));
create index if not exists pinball_scores_table_board on public.pinball_scores (table_id, level, played_on);

-- The contest game for each table. Crown Quest keeps 'pinball' so its history stays.
create or replace function public.arcade_game(p_table text) returns public.game_id
language sql immutable set search_path = public as $$
  select (case p_table when 'crown' then 'pinball' else p_table end)::public.game_id
$$;

create or replace function public.arcade_start_par(p_table text, p_level public.difficulty) returns numeric
language sql immutable set search_path = public as $$
  select case p_table
    when 'manor' then case p_level when 'easy' then 1200000 when 'normal' then 900000 else 500000 end
    else              case p_level when 'easy' then 1000000 when 'normal' then 700000 else 400000 end
  end::numeric
$$;

-- Par for a pinball table and level on a given day.
create or replace function public.arcade_par(p_table text, p_level public.difficulty, p_day date) returns numeric
language sql stable security definer set search_path = public as $$
  with recent as (
    select s.score from public.pinball_scores s
     where s.table_id = p_table and s.level = p_level and s.score > 0
       and s.played_on between p_day - 29 and p_day
  )
  select case when (select count(*) from recent) >= 20
              then greatest(1, (select percentile_cont(0.5) within group (order by score) from recent))::numeric
              else public.arcade_start_par(p_table, p_level) end
$$;

create or replace function public.arcade_points(p_table text, p_level public.difficulty, p_score bigint, p_day date) returns integer
language plpgsql stable security definer set search_path = public as $$
declare base numeric := case p_level when 'easy' then 100 when 'normal' then 200 else 300 end;
        par numeric;
begin
  if p_score is null or p_score <= 0 then return 0; end if;
  if p_table = 'derby' then
    par := case p_level when 'easy' then 50000 when 'normal' then 40000 else 30000 end;
    return round(base * least(1.5, greatest(0.5, 1.5 - 0.5 * (p_score::numeric / par))))::int;
  end if;
  par := public.arcade_par(p_table, p_level, p_day);
  return round(base * least(1.5, greatest(0.1, sqrt(p_score::numeric / par))))::int;
end $$;

-- A derby win under 8 seconds is not a person; it earns nothing.
create or replace function public.pinball_to_contest() returns trigger
language plpgsql security definer set search_path = public as $$
declare
  tbl text := coalesce(new.table_id, 'crown');
  pts integer;
  play_seed text := (case tbl when 'crown' then 'pinball' else tbl end) || ':' || new.played_on || ':' || new.level;
begin
  if new.score <= 0 then return new; end if;
  if tbl = 'derby' and new.score < 8000 then return new; end if;
  pts := public.arcade_points(tbl, new.level, new.score, new.played_on);
  perform set_config('pb.merging', 'on', true);
  insert into public.plays (user_id, game_id, seed, difficulty, mode, puzzle_date, started_at, completed_at,
                            duration_ms, status, score, best_ms, best_hints, attempts, contest, last_solved_at)
  values (new.user_id, public.arcade_game(tbl), play_seed, new.level, 'daily', new.played_on,
          new.created_at, new.created_at, case when tbl = 'derby' then new.score::int else 0 end, 'solved', pts,
          case when tbl = 'derby' then new.score::int else 0 end, 0, 1, true, new.created_at)
  on conflict (user_id, seed) do update
     set score = greatest(coalesce(public.plays.score, 0), excluded.score),
         best_ms = case when excluded.score > coalesce(public.plays.score, 0) then excluded.best_ms else public.plays.best_ms end,
         attempts = public.plays.attempts + 1,
         last_solved_at = excluded.last_solved_at;
  perform set_config('pb.merging', 'off', true);
  return new;
end $$;
revoke all on function public.pinball_to_contest() from public, anon, authenticated;

-- High scores for one table and level: each player's best game in the period
-- (for the derby: fastest winning time, lowest first).
create or replace function public.arcade_board(p_table text, p_level public.difficulty, p_period text, p_today date default null, p_limit integer default 50)
returns table (rank integer, nickname text, avatar smallint, score bigint, games integer, is_me boolean, photo text)
language sql stable security definer set search_path = public as $$
  with d as (select coalesce(p_today, (now() at time zone 'utc')::date) as today),
  mine as (
    select s.user_id,
           case when p_table = 'derby' then min(s.score) else max(s.score) end as score,
           count(*)::int as games
      from public.pinball_scores s, d
     where s.table_id = p_table and s.level = p_level and s.score > (case when p_table = 'derby' then 7999 else 0 end)
       and case p_period
             when 'day'  then s.played_on = d.today
             when 'week' then s.played_on between d.today - 6 and d.today
             else true end
     group by s.user_id
  ),
  ranked as (
    select (rank() over (order by case when p_table = 'derby' then m.score else -m.score end))::int as rank, m.* from mine m
  )
  select r.rank, pr.nickname, pr.avatar, r.score, r.games, r.user_id = auth.uid(), pr.photo
    from ranked r join public.profiles pr on pr.id = r.user_id
   where r.rank <= p_limit or r.user_id = auth.uid()
   order by r.rank, pr.nickname
$$;
grant execute on function public.arcade_board(text, public.difficulty, text, date, integer) to anon, authenticated;

-- What a game would earn right now, for the table's level sheet.
create or replace function public.arcade_pars(p_today date default null)
returns table (table_id text, level public.difficulty, par numeric)
language sql stable security definer set search_path = public as $$
  select t, l, public.arcade_par(t, l, coalesce(p_today, (now() at time zone 'utc')::date))
    from unnest(array['crown', 'manor', 'volcano', 'abyss']) t,
         unnest(array['easy', 'normal', 'hard']::public.difficulty[]) l
$$;
grant execute on function public.arcade_pars(date) to anon, authenticated;
