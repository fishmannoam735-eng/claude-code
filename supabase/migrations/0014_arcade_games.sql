-- Every Speed & skill game joins the contest (Noam, 2026-12-03: "Add all speed
-- and skill mini games to the score"). Crown Quest already counts as game
-- 'pinball'; the other tables and the derby get their own game ids here.
-- (New enum values must be committed before they are used: see 0015.)
alter type public.game_id add value if not exists 'manor';
alter type public.game_id add value if not exists 'volcano';
alter type public.game_id add value if not exists 'abyss';
alter type public.game_id add value if not exists 'derby';
