-- PostgreSQL / Supabase. Timestamps in the Prisma tables are UTC.
CREATE EXTENSION IF NOT EXISTS pg_cron;
-- step
ALTER TABLE public."Match" ADD COLUMN IF NOT EXISTS "soloSince" timestamp(3);
-- step
CREATE SCHEMA IF NOT EXISTS duel_internal;
-- step
CREATE OR REPLACE FUNCTION duel_internal.presence(mid text, visitor text DEFAULT NULL)
RETURNS text LANGUAGE plpgsql SET search_path = pg_catalog, public AS $$
DECLARE
  m public."Match"%ROWTYPE;
  oldest timestamp;
  newest timestamp;
  last_player text;
  t timestamp;
  both_missing boolean;
BEGIN
  SELECT * INTO m FROM public."Match" WHERE id=mid FOR UPDATE;
  IF NOT FOUND OR m.status NOT IN ('active','rps','choosing') THEN RETURN m.status; END IF;
  IF visitor IS NOT NULL AND NOT EXISTS (
    SELECT 1 FROM public."MatchPlayer" WHERE "matchId"=mid AND "userId"=visitor
  ) THEN RETURN NULL; END IF;
  t := clock_timestamp() AT TIME ZONE 'UTC';
  SELECT min("lastSeenAt"),max("lastSeenAt"),(array_agg("userId" ORDER BY "lastSeenAt" DESC))[1]
    INTO oldest,newest,last_player FROM public."MatchPlayer" WHERE "matchId"=mid HAVING count(*)=2;
  IF oldest IS NULL THEN RETURN m.status; END IF;
  both_missing := newest <= t - interval '20 seconds';
  IF newest <= t - interval '10 minutes' THEN
    UPDATE public."Match" SET status='cancelled', "currentPhase"='cancelled',
      "finishedAt"=t, "rpsDeadline"=NULL WHERE id=mid;
    RETURN 'cancelled';
  END IF;
  IF NOT both_missing AND greatest(oldest,m."soloSince") <= t - interval '3 minutes' THEN
    UPDATE public."Match" SET status='finished', "currentPhase"='finished',
      "finishedAt"=t, "rpsDeadline"=NULL,
      "engineState"=(coalesce(nullif("engineState",'null'::jsonb),'{}'::jsonb)
        - 'chain' - 'pendingChainSource' - 'ocgReplay')
        || jsonb_build_object('winnerId',last_player,'disconnectWin',true)
      WHERE id=mid;
    UPDATE public."MatchPlayer" SET result=CASE WHEN "userId"=last_player THEN 'win' ELSE 'loss' END
      WHERE "matchId"=mid;
    RETURN 'finished';
  END IF;
  IF visitor IS NOT NULL THEN
    IF both_missing THEN
      UPDATE public."Match" SET "soloSince"=t WHERE id=mid;
    END IF;
    UPDATE public."MatchPlayer" SET "lastSeenAt"=t WHERE "matchId"=mid AND "userId"=visitor;
  END IF;
  RETURN m.status;
END $$;
-- step
CREATE OR REPLACE FUNCTION duel_internal.sweep()
RETURNS void LANGUAGE plpgsql SET search_path = pg_catalog, public AS $$
DECLARE mid text;
BEGIN
  FOR mid IN SELECT m.id FROM public."Match" m
    WHERE m.status IN ('rps','choosing','active')
      AND EXISTS (SELECT 1 FROM public."MatchPlayer" p WHERE p."matchId"=m.id
        AND p."lastSeenAt" <= (now() AT TIME ZONE 'UTC') - interval '3 minutes')
    ORDER BY m.id FOR UPDATE SKIP LOCKED
  LOOP
    PERFORM duel_internal.presence(mid);
  END LOOP;
END $$;
-- step
REVOKE ALL ON SCHEMA duel_internal FROM PUBLIC, anon, authenticated;
-- step
SELECT cron.schedule('duel-presence-v1','10 seconds','SELECT duel_internal.sweep()');
