-- fo14: drop three zero-scan, non-unique, non-constraint indexes on public.users (fewer index writes on every users update).
-- Evidence: production catalog read 2026-11-27 07:46 UTC. pg_stat_database.stats_reset is NULL, so the window is counted
-- from the last restart (2026-11-13 04:05:56 UTC): 14.15 days at the read, 20 days on the apply date (a lower bound).
--   idx_users_onboarding_completed_at     idx_scan 0   16 kB   partial (IS NOT NULL); admin readers filter IS NULL, which it cannot serve
--   idx_users_telegram_chat_id_confirmed  idx_scan 0   16 kB   partial (telegram_id NOT NULL AND confirmed IS NULL); no code path filters on it
--   idx_users_telegram_id                 idx_scan 1   16 kB   duplicate of unique users_telegram_id_key (same column, same 1 scan); the unique one stays
-- Kept on purpose: users_referred_by_idx (0 scans) backs the referred_by foreign key; unique, primary and constraint indexes.
-- Rollback: reports/backlog-out/a-fo-14-profile-1125/rollback-fo14.sql (CREATE INDEX CONCURRENTLY IF NOT EXISTS, outside a transaction).
begin;
set local lock_timeout = '2s';
DROP INDEX IF EXISTS public.idx_users_onboarding_completed_at;
DROP INDEX IF EXISTS public.idx_users_telegram_chat_id_confirmed;
DROP INDEX IF EXISTS public.idx_users_telegram_id;
commit;
