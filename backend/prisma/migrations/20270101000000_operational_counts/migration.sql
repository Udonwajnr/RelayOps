-- Prisma cannot express partial indexes, so this one is maintained by hand.
CREATE INDEX "workflow_executions_unfinished" ON "workflow_executions" ("status")
  WHERE "status" IN ('QUEUED', 'RUNNING', 'WAITING');

-- Platform-wide numbers for monitoring. Only totals leave this function: it
-- returns no identifiers, and both scans use partial indexes.
CREATE FUNCTION operational_counts()
  RETURNS TABLE (queued integer, running integer, waiting integer,
                 unpublished_jobs integer, oldest_unpublished_seconds double precision)
  LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, pg_temp
  AS $$ SELECT w.queued, w.running, w.waiting, j.jobs, j.oldest
        FROM (
          SELECT count(*) FILTER (WHERE e.status = 'QUEUED')::integer AS queued,
                 count(*) FILTER (WHERE e.status = 'RUNNING')::integer AS running,
                 count(*) FILTER (WHERE e.status = 'WAITING')::integer AS waiting
          FROM public.workflow_executions e
          WHERE e.status IN ('QUEUED', 'RUNNING', 'WAITING')) w,
        (
          SELECT count(*)::integer AS jobs,
                 coalesce(greatest(0, extract(epoch FROM now() - min(b.updated_at))), 0)::double precision AS oldest
          FROM public.background_jobs b
          WHERE b.published_at IS NULL AND b.status = 'QUEUED') j $$;

REVOKE ALL ON FUNCTION operational_counts() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION operational_counts() TO relayops_app;
