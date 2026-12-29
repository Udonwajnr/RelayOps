-- CreateEnum
CREATE TYPE "IntegrationAuthType" AS ENUM ('NONE', 'API_KEY', 'BEARER', 'BASIC', 'OAUTH2');

-- CreateEnum
CREATE TYPE "IntegrationStatus" AS ENUM ('ACTIVE', 'DISABLED');

-- CreateEnum
CREATE TYPE "ConnectionStatus" AS ENUM ('UNTESTED', 'HEALTHY', 'FAILING');

-- CreateEnum
CREATE TYPE "ExecutionTrigger" AS ENUM ('MANUAL', 'TEST');

-- CreateEnum
CREATE TYPE "ExecutionStatus" AS ENUM ('RUNNING', 'SUCCEEDED', 'FAILED');

-- CreateEnum
CREATE TYPE "WebhookEventStatus" AS ENUM ('RECEIVED', 'PROCESSED', 'FAILED');

-- CreateEnum
CREATE TYPE "WebhookDeliveryOutcome" AS ENUM ('ACCEPTED', 'DUPLICATE', 'REJECTED');

-- CreateTable
CREATE TABLE "connectors" (
    "key" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "description" TEXT NOT NULL,
    "enabled" BOOLEAN NOT NULL DEFAULT true,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "connectors_pkey" PRIMARY KEY ("key")
);

-- CreateTable
CREATE TABLE "integrations" (
    "id" UUID NOT NULL,
    "organization_id" UUID NOT NULL,
    "connector_key" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "config" JSONB NOT NULL,
    "auth_type" "IntegrationAuthType" NOT NULL DEFAULT 'NONE',
    "status" "IntegrationStatus" NOT NULL DEFAULT 'ACTIVE',
    "connection_status" "ConnectionStatus" NOT NULL DEFAULT 'UNTESTED',
    "last_tested_at" TIMESTAMPTZ(3),
    "created_by_id" UUID,
    "deleted_at" TIMESTAMPTZ(3),
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "integrations_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "integration_credentials" (
    "id" UUID NOT NULL,
    "organization_id" UUID NOT NULL,
    "integration_id" UUID NOT NULL,
    "ciphertext" TEXT NOT NULL,
    "key_version" INTEGER NOT NULL,
    "expires_at" TIMESTAMPTZ(3),
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "integration_credentials_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "integration_executions" (
    "id" UUID NOT NULL,
    "organization_id" UUID NOT NULL,
    "integration_id" UUID NOT NULL,
    "trigger" "ExecutionTrigger" NOT NULL,
    "status" "ExecutionStatus" NOT NULL DEFAULT 'RUNNING',
    "method" TEXT NOT NULL,
    "url" TEXT NOT NULL,
    "http_status" INTEGER,
    "attempts" INTEGER NOT NULL DEFAULT 0,
    "duration_ms" INTEGER,
    "error_code" TEXT,
    "error_message" TEXT,
    "request_meta" JSONB NOT NULL,
    "response_meta" JSONB,
    "idempotency_key" TEXT,
    "request_fingerprint" TEXT NOT NULL,
    "requested_by_id" UUID,
    "request_id" TEXT,
    "started_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "finished_at" TIMESTAMPTZ(3),

    CONSTRAINT "integration_executions_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "webhook_endpoints" (
    "id" UUID NOT NULL,
    "organization_id" UUID NOT NULL,
    "integration_id" UUID NOT NULL,
    "name" TEXT NOT NULL,
    "token_hash" TEXT NOT NULL,
    "verification" JSONB NOT NULL,
    "secret_ciphertext" TEXT NOT NULL,
    "key_version" INTEGER NOT NULL,
    "enabled" BOOLEAN NOT NULL DEFAULT true,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "webhook_endpoints_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "webhook_events" (
    "id" UUID NOT NULL,
    "organization_id" UUID NOT NULL,
    "endpoint_id" UUID NOT NULL,
    "dedupe_key" TEXT NOT NULL,
    "status" "WebhookEventStatus" NOT NULL DEFAULT 'RECEIVED',
    "failure_reason" TEXT,
    "headers" JSONB NOT NULL,
    "body" TEXT NOT NULL,
    "received_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "processed_at" TIMESTAMPTZ(3),

    CONSTRAINT "webhook_events_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "webhook_deliveries" (
    "id" UUID NOT NULL,
    "organization_id" UUID NOT NULL,
    "endpoint_id" UUID NOT NULL,
    "event_id" UUID,
    "outcome" "WebhookDeliveryOutcome" NOT NULL,
    "failure_reason" TEXT,
    "body_bytes" INTEGER NOT NULL,
    "request_id" TEXT,
    "received_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "webhook_deliveries_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "integrations_connector_key_idx" ON "integrations"("connector_key");

-- CreateIndex
CREATE UNIQUE INDEX "integrations_organization_id_id_key" ON "integrations"("organization_id", "id");

-- CreateIndex
CREATE INDEX "integration_credentials_key_version_idx" ON "integration_credentials"("key_version");

-- CreateIndex
CREATE UNIQUE INDEX "integration_credentials_organization_id_integration_id_key" ON "integration_credentials"("organization_id", "integration_id");

-- CreateIndex
CREATE INDEX "integration_executions_organization_id_id_idx" ON "integration_executions"("organization_id", "id");

-- CreateIndex
CREATE INDEX "integration_executions_organization_id_integration_id_id_idx" ON "integration_executions"("organization_id", "integration_id", "id");

-- CreateIndex
CREATE UNIQUE INDEX "integration_executions_organization_id_idempotency_key_key" ON "integration_executions"("organization_id", "idempotency_key");

-- CreateIndex
CREATE UNIQUE INDEX "webhook_endpoints_token_hash_key" ON "webhook_endpoints"("token_hash");

-- CreateIndex
CREATE INDEX "webhook_endpoints_organization_id_integration_id_idx" ON "webhook_endpoints"("organization_id", "integration_id");

-- CreateIndex
CREATE INDEX "webhook_endpoints_key_version_idx" ON "webhook_endpoints"("key_version");

-- CreateIndex
CREATE UNIQUE INDEX "webhook_endpoints_organization_id_id_key" ON "webhook_endpoints"("organization_id", "id");

-- CreateIndex
CREATE INDEX "webhook_events_organization_id_endpoint_id_id_idx" ON "webhook_events"("organization_id", "endpoint_id", "id");

-- CreateIndex
CREATE UNIQUE INDEX "webhook_events_endpoint_id_dedupe_key_key" ON "webhook_events"("endpoint_id", "dedupe_key");

-- CreateIndex
CREATE UNIQUE INDEX "webhook_events_organization_id_id_key" ON "webhook_events"("organization_id", "id");

-- CreateIndex
CREATE INDEX "webhook_deliveries_organization_id_endpoint_id_id_idx" ON "webhook_deliveries"("organization_id", "endpoint_id", "id");

-- CreateIndex
CREATE INDEX "webhook_deliveries_organization_id_event_id_idx" ON "webhook_deliveries"("organization_id", "event_id");

-- AddForeignKey
ALTER TABLE "integrations" ADD CONSTRAINT "integrations_organization_id_fkey" FOREIGN KEY ("organization_id") REFERENCES "organizations"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "integrations" ADD CONSTRAINT "integrations_connector_key_fkey" FOREIGN KEY ("connector_key") REFERENCES "connectors"("key") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "integration_credentials" ADD CONSTRAINT "integration_credentials_organization_id_integration_id_fkey" FOREIGN KEY ("organization_id", "integration_id") REFERENCES "integrations"("organization_id", "id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "integration_executions" ADD CONSTRAINT "integration_executions_organization_id_integration_id_fkey" FOREIGN KEY ("organization_id", "integration_id") REFERENCES "integrations"("organization_id", "id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "webhook_endpoints" ADD CONSTRAINT "webhook_endpoints_organization_id_fkey" FOREIGN KEY ("organization_id") REFERENCES "organizations"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "webhook_endpoints" ADD CONSTRAINT "webhook_endpoints_organization_id_integration_id_fkey" FOREIGN KEY ("organization_id", "integration_id") REFERENCES "integrations"("organization_id", "id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "webhook_events" ADD CONSTRAINT "webhook_events_organization_id_endpoint_id_fkey" FOREIGN KEY ("organization_id", "endpoint_id") REFERENCES "webhook_endpoints"("organization_id", "id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "webhook_deliveries" ADD CONSTRAINT "webhook_deliveries_organization_id_endpoint_id_fkey" FOREIGN KEY ("organization_id", "endpoint_id") REFERENCES "webhook_endpoints"("organization_id", "id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "webhook_deliveries" ADD CONSTRAINT "webhook_deliveries_organization_id_event_id_fkey" FOREIGN KEY ("organization_id", "event_id") REFERENCES "webhook_events"("organization_id", "id") ON DELETE CASCADE ON UPDATE CASCADE;


-- Everything below is maintained by hand: Prisma cannot express it.

-- Names are reusable once an integration is deleted.
CREATE UNIQUE INDEX "integrations_name_per_organization"
  ON "integrations" ("organization_id", "name") WHERE "deleted_at" IS NULL;

GRANT SELECT ON "connectors" TO relayops_app;
GRANT SELECT, INSERT, UPDATE ON "integrations", "integration_executions" TO relayops_app;
GRANT SELECT, INSERT, UPDATE, DELETE ON "integration_credentials", "webhook_endpoints" TO relayops_app;
GRANT SELECT, INSERT, UPDATE ON "webhook_events" TO relayops_app;
GRANT SELECT, INSERT ON "webhook_deliveries" TO relayops_app;

DO $$
DECLARE table_name text;
BEGIN
  FOREACH table_name IN ARRAY ARRAY[
    'integrations', 'integration_credentials', 'integration_executions',
    'webhook_endpoints', 'webhook_events', 'webhook_deliveries'
  ] LOOP
    EXECUTE format('ALTER TABLE %I ENABLE ROW LEVEL SECURITY', table_name);
    EXECUTE format(
      'CREATE POLICY organization_scope ON %I
         USING (organization_id = app_organization_id())
         WITH CHECK (organization_id = app_organization_id())', table_name);
  END LOOP;
END $$;

-- An incoming webhook carries only its URL token. This reveals which
-- organization it belongs to, and nothing else.
CREATE FUNCTION find_webhook_organization(p_token_hash text) RETURNS uuid
  LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, pg_temp
  AS $$ SELECT organization_id FROM public.webhook_endpoints WHERE token_hash = p_token_hash $$;
REVOKE ALL ON FUNCTION find_webhook_organization(text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION find_webhook_organization(text) TO relayops_app;
