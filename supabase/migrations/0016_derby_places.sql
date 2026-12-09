-- Midway Derby: every finished race counts, not only wins (Noam, 2026-12-03:
-- "I am playing the derby and the score stays the same").
--   1st: level base x speed factor (as before)
--   2nd: 60% of base, 3rd: 40%, 4th to 6th: 20%
-- The best race of the day is the contest entry. The board still lists
-- fastest wins only.
alter table public.pinball_scores add column if not exists place smallint not null default 1
  check (place between 1 and 6);

create or replace function public.derby_points(p_level public.difficulty, p_ms bigint, p_place smallint) returns integer
language sql stable set search_path = public as $$
  select case when coalesce(p_place, 1) <= 1
    then public.arcade_points('derby', p_level, p_ms, null)
    else round((case p_level when 'easy' then 100 when 'normal' then 200 else 300 end)
               * (case p_place when 2 then 0.6 when 3 then 0.4 else 0.2 end))::int
  end
$$;

create or replace function public.pinball_to_contest() returns trigger
language plpgsql security definer set search_path = public as $$
declare
  tbl text := coalesce(new.table_id, 'crown');
  pts integer;
  won boolean := coalesce(new.place, 1) = 1;
  play_seed text := (case tbl when 'crown' then 'pinball' else tbl end) || ':' || new.played_on || ':' || new.level;
begin
  if new.score <= 0 then return new; end if;
  if tbl = 'derby' and new.score < 8000 then return new; end if;
  pts := case when tbl = 'derby' then public.derby_points(new.level, new.score, new.place)
              else public.arcade_points(tbl, new.level, new.score, new.played_on) end;
  perform set_config('pb.merging', 'on', true);
  insert into public.plays (user_id, game_id, seed, difficulty, mode, puzzle_date, started_at, completed_at,
                            duration_ms, status, score, best_ms, best_hints, attempts, contest, last_solved_at)
  values (new.user_id, public.arcade_game(tbl), play_seed, new.level, 'daily', new.played_on,
          new.created_at, new.created_at, case when tbl = 'derby' and won then new.score::int else 0 end, 'solved', pts,
          case when tbl = 'derby' and won then new.score::int else 0 end, 0, 1, true, new.created_at)
  on conflict (user_id, seed) do update
     set score = greatest(coalesce(public.plays.score, 0), excluded.score),
         best_ms = case when excluded.score > coalesce(public.plays.score, 0) then excluded.best_ms else public.plays.best_ms end,
         attempts = public.plays.attempts + 1,
         last_solved_at = excluded.last_solved_at;
  perform set_config('pb.merging', 'off', true);
  return new;
end $$;
revoke all on function public.pinball_to_contest() from public, anon, authenticated;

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
       and s.place = 1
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
