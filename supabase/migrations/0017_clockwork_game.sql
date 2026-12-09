-- The Clockwork Conjurer joins the Speed & skill games (stage 5, 2026-12-09).
-- New enum values must be committed before they are used: the rest is in 0018.
alter type public.game_id add value if not exists 'clockwork';
