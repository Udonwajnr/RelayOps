-- CreateEnum
CREATE TYPE "JobStatus" AS ENUM ('QUEUED', 'ACTIVE', 'COMPLETED', 'FAILED', 'CANCELLED');

-- AlterEnum
-- This migration adds more than one value to an enum.
-- With PostgreSQL versions 11 and earlier, this is not possible
-- in a single migration. This can be worked around by creating
-- multiple migrations, each migration adding only one value to
-- the enum.


ALTER TYPE "ExecutionTrigger" ADD VALUE 'JOB';
ALTER TYPE "ExecutionTrigger" ADD VALUE 'SCHEDULE';

-- CreateTable
CREATE TABLE "background_jobs" (
    "id" UUID NOT NULL,
    "organization_id" UUID NOT NULL,
    "queue" TEXT NOT NULL,
    "type" TEXT NOT NULL,
    "status" "JobStatus" NOT NULL DEFAULT 'QUEUED',
    "integration_id" UUID,
    "webhook_event_id" UUID,
    "execution_id" UUID,
    "schedule_id" UUID,
    "input_ciphertext" TEXT,
    "key_version" INTEGER,
    "idempotency_key" TEXT,
    "request_fingerprint" TEXT,
    "attempts" INTEGER NOT NULL DEFAULT 0,
    "max_attempts" INTEGER NOT NULL,
    "error_code" TEXT,
    "error_message" TEXT,
    "requested_by_id" UUID,
    "request_id" TEXT,
    "scheduled_for" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "published_at" TIMESTAMPTZ(3),
    "started_at" TIMESTAMPTZ(3),
    "finished_at" TIMESTAMPTZ(3),
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "background_jobs_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "job_schedules" (
    "id" UUID NOT NULL,
    "organization_id" UUID NOT NULL,
    "integration_id" UUID NOT NULL,
    "name" TEXT NOT NULL,
    "pattern" TEXT NOT NULL,
    "timezone" TEXT NOT NULL,
    "input_ciphertext" TEXT NOT NULL,
    "key_version" INTEGER NOT NULL,
    "fingerprint" TEXT NOT NULL,
    "created_by_id" UUID,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "job_schedules_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "background_jobs_organization_id_id_idx" ON "background_jobs"("organization_id", "id");

-- CreateIndex
CREATE INDEX "background_jobs_organization_id_status_id_idx" ON "background_jobs"("organization_id", "status", "id");

-- CreateIndex
CREATE INDEX "background_jobs_organization_id_integration_id_id_idx" ON "background_jobs"("organization_id", "integration_id", "id");

-- CreateIndex
CREATE INDEX "background_jobs_organization_id_webhook_event_id_idx" ON "background_jobs"("organization_id", "webhook_event_id");

-- CreateIndex
CREATE UNIQUE INDEX "background_jobs_organization_id_idempotency_key_key" ON "background_jobs"("organization_id", "idempotency_key");

-- CreateIndex
CREATE INDEX "job_schedules_organization_id_id_idx" ON "job_schedules"("organization_id", "id");

-- CreateIndex
CREATE INDEX "job_schedules_organization_id_integration_id_idx" ON "job_schedules"("organization_id", "integration_id");

-- CreateIndex
CREATE INDEX "job_schedules_key_version_idx" ON "job_schedules"("key_version");

-- CreateIndex
CREATE UNIQUE INDEX "job_schedules_organization_id_fingerprint_key" ON "job_schedules"("organization_id", "fingerprint");

-- AddForeignKey
ALTER TABLE "background_jobs" ADD CONSTRAINT "background_jobs_organization_id_fkey" FOREIGN KEY ("organization_id") REFERENCES "organizations"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "background_jobs" ADD CONSTRAINT "background_jobs_organization_id_integration_id_fkey" FOREIGN KEY ("organization_id", "integration_id") REFERENCES "integrations"("organization_id", "id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "background_jobs" ADD CONSTRAINT "background_jobs_organization_id_webhook_event_id_fkey" FOREIGN KEY ("organization_id", "webhook_event_id") REFERENCES "webhook_events"("organization_id", "id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "job_schedules" ADD CONSTRAINT "job_schedules_organization_id_fkey" FOREIGN KEY ("organization_id") REFERENCES "organizations"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "job_schedules" ADD CONSTRAINT "job_schedules_organization_id_integration_id_fkey" FOREIGN KEY ("organization_id", "integration_id") REFERENCES "integrations"("organization_id", "id") ON DELETE CASCADE ON UPDATE CASCADE;


-- Everything below is maintained by hand: Prisma cannot express it.

-- History never holds request input, not even encrypted.
ALTER TABLE "background_jobs" ADD CONSTRAINT "background_jobs_input_erased"
  CHECK ("status" IN ('QUEUED', 'ACTIVE') OR "input_ciphertext" IS NULL);

CREATE INDEX "background_jobs_unpublished" ON "background_jobs" ("id")
  WHERE "published_at" IS NULL AND "status" = 'QUEUED';
CREATE INDEX "background_jobs_unfinished" ON "background_jobs" ("id")
  WHERE "status" IN ('QUEUED', 'ACTIVE');
CREATE INDEX "background_jobs_finished_at" ON "background_jobs" ("finished_at")
  WHERE "finished_at" IS NOT NULL;
CREATE INDEX "integration_executions_running" ON "integration_executions" ("started_at")
  WHERE "status" = 'RUNNING';
CREATE INDEX "refresh_tokens_expires_at" ON "refresh_tokens" ("expires_at");

GRANT SELECT, INSERT, UPDATE ON "background_jobs" TO relayops_app;
GRANT SELECT, INSERT, UPDATE, DELETE ON "job_schedules" TO relayops_app;

ALTER TABLE "background_jobs" ENABLE ROW LEVEL SECURITY;
CREATE POLICY organization_scope ON "background_jobs"
  USING (organization_id = app_organization_id())
  WITH CHECK (organization_id = app_organization_id());
ALTER TABLE "job_schedules" ENABLE ROW LEVEL SECURITY;
CREATE POLICY organization_scope ON "job_schedules"
  USING (organization_id = app_organization_id())
  WITH CHECK (organization_id = app_organization_id());

-- The worker serves every organization. These functions are its only access
-- across them. They return identifiers and timing, never input or results.

CREATE FUNCTION list_unpublished_jobs(p_limit integer)
  RETURNS TABLE (id uuid, organization_id uuid, queue text, type text,
                 max_attempts integer, scheduled_for timestamptz, request_id text)
  LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, pg_temp
  AS $$ SELECT j.id, j.organization_id, j.queue, j.type, j.max_attempts, j.scheduled_for, j.request_id
        FROM public.background_jobs j
        WHERE j.published_at IS NULL AND j.status = 'QUEUED'
        ORDER BY j.id LIMIT p_limit $$;

CREATE FUNCTION mark_jobs_published(p_ids uuid[]) RETURNS void
  LANGUAGE sql VOLATILE SECURITY DEFINER SET search_path = pg_catalog, pg_temp
  AS $$ UPDATE public.background_jobs SET published_at = now()
        WHERE id = ANY (p_ids) AND published_at IS NULL $$;

-- Jobs that should be in Redis and have not changed for a while.
CREATE FUNCTION list_unfinished_jobs(p_before timestamptz, p_after uuid, p_limit integer)
  RETURNS TABLE (id uuid, organization_id uuid, queue text)
  LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, pg_temp
  AS $$ SELECT j.id, j.organization_id, j.queue FROM public.background_jobs j
        WHERE j.status IN ('QUEUED', 'ACTIVE') AND j.published_at < p_before
          AND j.updated_at < p_before AND j.scheduled_for < p_before
          AND (p_after IS NULL OR j.id > p_after)
        ORDER BY j.id LIMIT p_limit $$;

CREATE FUNCTION list_job_schedules(p_after uuid, p_limit integer)
  RETURNS TABLE (id uuid, organization_id uuid, pattern text, timezone text)
  LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, pg_temp
  AS $$ SELECT s.id, s.organization_id, s.pattern, s.timezone FROM public.job_schedules s
        WHERE p_after IS NULL OR s.id > p_after ORDER BY s.id LIMIT p_limit $$;

-- Whether the request reached the service is unknown, and the message says so.
CREATE FUNCTION fail_interrupted_executions(p_before timestamptz) RETURNS integer
  LANGUAGE sql VOLATILE SECURITY DEFINER SET search_path = pg_catalog, pg_temp
  AS $$ WITH failed AS (
          UPDATE public.integration_executions
          SET status = 'FAILED', finished_at = now(), error_code = 'INTERRUPTED',
              error_message = 'RelayOps stopped before the result was recorded. The request may have been sent'
          WHERE status = 'RUNNING' AND started_at < least(p_before, now() - interval '2 minutes')
          RETURNING 1)
        SELECT count(*)::integer FROM failed $$;

-- Deletes one batch. The minimum age is fixed here, not left to the caller.
CREATE FUNCTION purge_expired_records(p_jobs_before timestamptz, p_limit integer)
  RETURNS TABLE (jobs integer, refresh_tokens integer)
  LANGUAGE sql VOLATILE SECURITY DEFINER SET search_path = pg_catalog, pg_temp
  AS $$ WITH deleted_jobs AS (
          DELETE FROM public.background_jobs WHERE id IN (
            SELECT j.id FROM public.background_jobs j
            WHERE j.finished_at < least(p_jobs_before, now() - interval '1 day') LIMIT p_limit)
          RETURNING 1),
        deleted_tokens AS (
          DELETE FROM public.refresh_tokens WHERE id IN (
            SELECT t.id FROM public.refresh_tokens t
            WHERE t.expires_at < now() - interval '1 day' LIMIT p_limit)
          RETURNING 1)
        SELECT (SELECT count(*) FROM deleted_jobs)::integer,
               (SELECT count(*) FROM deleted_tokens)::integer $$;

DO $$
DECLARE signature text;
BEGIN
  FOREACH signature IN ARRAY ARRAY[
    'list_unpublished_jobs(integer)', 'mark_jobs_published(uuid[])',
    'list_unfinished_jobs(timestamptz, uuid, integer)', 'list_job_schedules(uuid, integer)',
    'fail_interrupted_executions(timestamptz)', 'purge_expired_records(timestamptz, integer)'
  ] LOOP
    EXECUTE format('REVOKE ALL ON FUNCTION %s FROM PUBLIC', signature);
    EXECUTE format('GRANT EXECUTE ON FUNCTION %s TO relayops_app', signature);
  END LOOP;
END $$;
