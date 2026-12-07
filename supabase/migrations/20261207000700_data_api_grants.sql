-- =============================================================================
-- DineOS · Data API table grants
--
-- Newer Supabase projects no longer grant table privileges to the API roles by
-- default: tables created in `public` give `authenticated` and `service_role`
-- only REFERENCES/TRIGGER/TRUNCATE, so every PostgREST read or write failed with
-- "permission denied" (the dashboard showed 404 for every restaurant).
--
-- Row-level security (enabled on every table, see 0009) decides which rows a
-- signed-in user can see or change; these grants only let the API roles reach
-- the tables at all. `anon` keeps no access: guests go through server route
-- handlers and service-role RPCs.
-- =============================================================================

grant select, insert, update, delete on all tables in schema public to authenticated, service_role;
grant usage, select on all sequences in schema public to authenticated, service_role;

-- Tables and sequences added by later migrations get the same grants.
alter default privileges in schema public grant select, insert, update, delete on tables to authenticated, service_role;
alter default privileges in schema public grant usage, select on sequences to authenticated, service_role;
