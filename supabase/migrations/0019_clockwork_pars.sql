-- The Clockwork Conjurer got harder (2026-12-10): the Containment scoop opens only when the
-- reactor is fully charged and two locks start multiball, so multiball is rarer. The
-- average-player bot's median game fell to easy 1.3M, normal 2.0M, hard 1.3M (sim/balance.mjs
-- level, 40 games each). Starting pars follow, about half of it, easy above normal above hard
-- (people gain more from Easy's slower ball than the bot does). Other tables are unchanged.

create or replace function public.arcade_start_par(p_table text, p_level public.difficulty) returns numeric
language sql immutable set search_path = public as $$
  select case p_table
    when 'manor'     then case p_level when 'easy' then 1200000 when 'normal' then 900000 else 500000 end
    when 'clockwork' then case p_level when 'easy' then 1200000 when 'normal' then 1000000 else 800000 end
    else                  case p_level when 'easy' then 1000000 when 'normal' then 700000 else 400000 end
  end::numeric
$$;
