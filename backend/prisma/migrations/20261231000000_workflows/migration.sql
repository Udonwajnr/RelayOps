-- CreateEnum
CREATE TYPE "WorkflowStatus" AS ENUM ('ACTIVE', 'INACTIVE');

-- CreateEnum
CREATE TYPE "WorkflowTrigger" AS ENUM ('MANUAL', 'WEBHOOK', 'SCHEDULE');

-- CreateEnum
CREATE TYPE "WorkflowExecutionStatus" AS ENUM ('QUEUED', 'RUNNING', 'WAITING', 'SUCCEEDED', 'FAILED', 'CANCELLED');

-- CreateEnum
CREATE TYPE "WorkflowStepStatus" AS ENUM ('RUNNING', 'WAITING', 'SUCCEEDED', 'FAILED', 'SKIPPED', 'CANCELLED');

-- AlterEnum
ALTER TYPE "ExecutionTrigger" ADD VALUE 'WORKFLOW';

-- AlterTable
ALTER TABLE "background_jobs" ADD COLUMN     "workflow_execution_id" UUID;

-- CreateTable
CREATE TABLE "workflows" (
    "id" UUID NOT NULL,
    "organization_id" UUID NOT NULL,
    "name" TEXT NOT NULL,
    "description" TEXT,
    "status" "WorkflowStatus" NOT NULL DEFAULT 'INACTIVE',
    "draft_definition" JSONB NOT NULL,
    "revision" INTEGER NOT NULL DEFAULT 1,
    "published_version" INTEGER,
    "published_revision" INTEGER,
    "webhook_endpoint_id" UUID,
    "created_by_id" UUID,
    "deleted_at" TIMESTAMPTZ(3),
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "workflows_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "workflow_versions" (
    "id" UUID NOT NULL,
    "organization_id" UUID NOT NULL,
    "workflow_id" UUID NOT NULL,
    "version" INTEGER NOT NULL,
    "definition" JSONB NOT NULL,
    "published_by_id" UUID,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "workflow_versions_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "workflow_schedules" (
    "id" UUID NOT NULL,
    "organization_id" UUID NOT NULL,
    "workflow_id" UUID NOT NULL,
    "pattern" TEXT NOT NULL,
    "timezone" TEXT NOT NULL,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "workflow_schedules_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "workflow_executions" (
    "id" UUID NOT NULL,
    "organization_id" UUID NOT NULL,
    "workflow_id" UUID NOT NULL,
    "version_id" UUID NOT NULL,
    "trigger" "WorkflowTrigger" NOT NULL,
    "status" "WorkflowExecutionStatus" NOT NULL DEFAULT 'QUEUED',
    "input_ciphertext" TEXT,
    "key_version" INTEGER,
    "error_code" TEXT,
    "error_message" TEXT,
    "failed_step_id" TEXT,
    "idempotency_key" TEXT,
    "request_fingerprint" TEXT,
    "current_job_id" UUID,
    "current_attempt" INTEGER NOT NULL DEFAULT 0,
    "started_by_id" UUID,
    "request_id" TEXT,
    "deadline_at" TIMESTAMPTZ(3) NOT NULL,
    "started_at" TIMESTAMPTZ(3),
    "finished_at" TIMESTAMPTZ(3),
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "workflow_executions_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "workflow_step_executions" (
    "id" UUID NOT NULL,
    "organization_id" UUID NOT NULL,
    "execution_id" UUID NOT NULL,
    "step_id" TEXT NOT NULL,
    "position" INTEGER NOT NULL,
    "type" TEXT NOT NULL,
    "status" "WorkflowStepStatus" NOT NULL,
    "attempts" INTEGER NOT NULL DEFAULT 0,
    "output_ciphertext" TEXT,
    "key_version" INTEGER,
    "error_code" TEXT,
    "error_message" TEXT,
    "integration_execution_id" UUID,
    "resume_at" TIMESTAMPTZ(3),
    "started_at" TIMESTAMPTZ(3),
    "finished_at" TIMESTAMPTZ(3),

    CONSTRAINT "workflow_step_executions_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "workflows_organization_id_webhook_endpoint_id_idx" ON "workflows"("organization_id", "webhook_endpoint_id");

-- CreateIndex
CREATE UNIQUE INDEX "workflows_organization_id_id_key" ON "workflows"("organization_id", "id");

-- CreateIndex
CREATE UNIQUE INDEX "workflow_versions_workflow_id_version_key" ON "workflow_versions"("workflow_id", "version");

-- CreateIndex
CREATE UNIQUE INDEX "workflow_versions_organization_id_id_key" ON "workflow_versions"("organization_id", "id");

-- CreateIndex
CREATE UNIQUE INDEX "workflow_schedules_organization_id_workflow_id_key" ON "workflow_schedules"("organization_id", "workflow_id");

-- CreateIndex
CREATE INDEX "workflow_executions_organization_id_workflow_id_id_idx" ON "workflow_executions"("organization_id", "workflow_id", "id");

-- CreateIndex
CREATE INDEX "workflow_executions_key_version_idx" ON "workflow_executions"("key_version");

-- CreateIndex
CREATE UNIQUE INDEX "workflow_executions_organization_id_idempotency_key_key" ON "workflow_executions"("organization_id", "idempotency_key");

-- CreateIndex
CREATE UNIQUE INDEX "workflow_executions_organization_id_id_key" ON "workflow_executions"("organization_id", "id");

-- CreateIndex
CREATE INDEX "workflow_step_executions_organization_id_execution_id_posit_idx" ON "workflow_step_executions"("organization_id", "execution_id", "position");

-- CreateIndex
CREATE INDEX "workflow_step_executions_key_version_idx" ON "workflow_step_executions"("key_version");

-- CreateIndex
CREATE UNIQUE INDEX "workflow_step_executions_execution_id_step_id_key" ON "workflow_step_executions"("execution_id", "step_id");

-- CreateIndex
CREATE INDEX "background_jobs_organization_id_workflow_execution_id_idx" ON "background_jobs"("organization_id", "workflow_execution_id");

-- AddForeignKey
ALTER TABLE "workflows" ADD CONSTRAINT "workflows_organization_id_fkey" FOREIGN KEY ("organization_id") REFERENCES "organizations"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "workflow_versions" ADD CONSTRAINT "workflow_versions_organization_id_workflow_id_fkey" FOREIGN KEY ("organization_id", "workflow_id") REFERENCES "workflows"("organization_id", "id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "workflow_schedules" ADD CONSTRAINT "workflow_schedules_organization_id_workflow_id_fkey" FOREIGN KEY ("organization_id", "workflow_id") REFERENCES "workflows"("organization_id", "id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "workflow_executions" ADD CONSTRAINT "workflow_executions_organization_id_workflow_id_fkey" FOREIGN KEY ("organization_id", "workflow_id") REFERENCES "workflows"("organization_id", "id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "workflow_executions" ADD CONSTRAINT "workflow_executions_organization_id_version_id_fkey" FOREIGN KEY ("organization_id", "version_id") REFERENCES "workflow_versions"("organization_id", "id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "workflow_step_executions" ADD CONSTRAINT "workflow_step_executions_organization_id_execution_id_fkey" FOREIGN KEY ("organization_id", "execution_id") REFERENCES "workflow_executions"("organization_id", "id") ON DELETE CASCADE ON UPDATE CASCADE;


-- Everything below is maintained by hand: Prisma cannot express it.

CREATE INDEX "workflows_live" ON "workflows" ("organization_id", "id") WHERE "deleted_at" IS NULL;
CREATE INDEX "workflow_executions_with_data" ON "workflow_executions" ("finished_at")
  WHERE "input_ciphertext" IS NOT NULL;

GRANT SELECT, INSERT, UPDATE ON "workflows", "workflow_executions", "workflow_step_executions" TO relayops_app;
-- No UPDATE and no DELETE: this is what makes published versions immutable.
GRANT SELECT, INSERT ON "workflow_versions" TO relayops_app;
GRANT SELECT, INSERT, UPDATE, DELETE ON "workflow_schedules" TO relayops_app;

DO $$
DECLARE table_name text;
BEGIN
  FOREACH table_name IN ARRAY ARRAY[
    'workflows', 'workflow_versions', 'workflow_schedules',
    'workflow_executions', 'workflow_step_executions'
  ] LOOP
    EXECUTE format('ALTER TABLE %I ENABLE ROW LEVEL SECURITY', table_name);
    EXECUTE format(
      'CREATE POLICY organization_scope ON %I
         USING (organization_id = app_organization_id())
         WITH CHECK (organization_id = app_organization_id())', table_name);
  END LOOP;
END $$;

-- For the worker, across organizations. See 20261230000000_background_jobs.
CREATE FUNCTION list_workflow_schedules(p_after uuid, p_limit integer)
  RETURNS TABLE (id uuid, organization_id uuid, workflow_id uuid, pattern text, timezone text)
  LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, pg_temp
  AS $$ SELECT s.id, s.organization_id, s.workflow_id, s.pattern, s.timezone
        FROM public.workflow_schedules s
        WHERE p_after IS NULL OR s.id > p_after ORDER BY s.id LIMIT p_limit $$;

-- Erases customer data from old executions, one batch. The history itself stays.
CREATE FUNCTION erase_workflow_data(p_before timestamptz, p_limit integer) RETURNS integer
  LANGUAGE sql VOLATILE SECURITY DEFINER SET search_path = pg_catalog, pg_temp
  AS $$ WITH erased AS (
          UPDATE public.workflow_executions SET input_ciphertext = NULL, key_version = NULL
          WHERE id IN (
            SELECT e.id FROM public.workflow_executions e
            WHERE e.input_ciphertext IS NOT NULL
              AND e.finished_at < least(p_before, now() - interval '1 day') LIMIT p_limit)
          RETURNING id),
        steps AS (
          UPDATE public.workflow_step_executions s
          SET output_ciphertext = NULL, key_version = NULL
          FROM erased WHERE s.execution_id = erased.id)
        SELECT count(*)::integer FROM erased $$;

REVOKE ALL ON FUNCTION list_workflow_schedules(uuid, integer) FROM PUBLIC;
REVOKE ALL ON FUNCTION erase_workflow_data(timestamptz, integer) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION list_workflow_schedules(uuid, integer) TO relayops_app;
GRANT EXECUTE ON FUNCTION erase_workflow_data(timestamptz, integer) TO relayops_app;
