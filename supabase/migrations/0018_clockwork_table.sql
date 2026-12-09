-- The Clockwork Conjurer: its scores, its starting par and its place in the par list.
-- Starting pars are about half the average-player bot's median game (sim/balance.mjs level:
-- easy 3.8M, normal 4.1M, hard 3.2M), since the bot plays longer balls than most people; once a
-- level has 20 games in 30 days the par follows real play (arcade_par).

alter table public.pinball_scores drop constraint if exists pinball_scores_table_id_check;
alter table public.pinball_scores add constraint pinball_scores_table_id_check
  check (table_id in ('crown', 'manor', 'volcano', 'abyss', 'clockwork', 'derby'));

create or replace function public.arcade_start_par(p_table text, p_level public.difficulty) returns numeric
language sql immutable set search_path = public as $$
  select case p_table
    when 'manor'     then case p_level when 'easy' then 1200000 when 'normal' then 900000 else 500000 end
    when 'clockwork' then case p_level when 'easy' then 2000000 when 'normal' then 1800000 else 1500000 end
    else                  case p_level when 'easy' then 1000000 when 'normal' then 700000 else 400000 end
  end::numeric
$$;

create or replace function public.arcade_pars(p_today date default null)
returns table (table_id text, level public.difficulty, par numeric)
language sql stable security definer set search_path = public as $$
  select t, l, public.arcade_par(t, l, coalesce(p_today, (now() at time zone 'utc')::date))
    from unnest(array['crown', 'manor', 'volcano', 'abyss', 'clockwork']) t,
         unnest(array['easy', 'normal', 'hard']::public.difficulty[]) l
$$;
grant execute on function public.arcade_pars(date) to anon, authenticated;
