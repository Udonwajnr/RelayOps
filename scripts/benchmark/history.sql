-- Finished history for every benchmark organization: 5,000 of each kind, and
-- 200,000 for the first one. Spread over 30 days.
BEGIN;
CREATE FUNCTION pg_temp.uuid7(at timestamptz) RETURNS uuid LANGUAGE sql VOLATILE AS $$
  SELECT (lpad(to_hex((extract(epoch FROM at) * 1000)::bigint), 12, '0') || '7' ||
    substr(r, 1, 3) || '8' || substr(r, 4, 15))::uuid
  FROM (SELECT md5(random()::text || clock_timestamp()::text) AS r) AS x $$;

CREATE TEMP TABLE org AS
SELECT o.id, row_number() OVER (ORDER BY o.id) AS n,
  (SELECT id FROM integrations WHERE organization_id = o.id LIMIT 1) AS integration_id,
  (SELECT id FROM webhook_endpoints WHERE organization_id = o.id LIMIT 1) AS endpoint_id,
  (SELECT array_agg(id) FROM workflow_versions WHERE organization_id = o.id) AS versions
FROM organizations o;

CREATE TEMP TABLE slot AS
SELECT org.*, s AS i, now() - interval '1 hour' - random() * interval '29 days' AS at
FROM org, LATERAL generate_series(1, CASE WHEN n = 1 THEN 200000 ELSE 5000 END) AS s;

INSERT INTO integration_executions (id, organization_id, integration_id, trigger, status, method, url,
  http_status, attempts, duration_ms, request_meta, request_fingerprint, started_at, finished_at)
SELECT pg_temp.uuid7(at), id, integration_id, 'JOB',
  (CASE WHEN i % 20 = 0 THEN 'FAILED' ELSE 'SUCCEEDED' END)::"ExecutionStatus",
  'GET', 'https://api.benchmark.test/items', CASE WHEN i % 20 = 0 THEN 500 ELSE 200 END, 1,
  (random() * 300)::int, '{"headerNames":[],"queryNames":[],"bodyBytes":0}', md5(i::text), at, at + interval '1 second'
FROM slot;

INSERT INTO background_jobs (id, organization_id, queue, type, status, integration_id, attempts,
  max_attempts, scheduled_for, published_at, started_at, finished_at, created_at, updated_at)
SELECT pg_temp.uuid7(at), id,
  CASE WHEN i % 3 = 0 THEN 'workflow-executions' ELSE 'integration-executions' END,
  CASE WHEN i % 3 = 0 THEN 'workflow.run' ELSE 'integration.execute' END,
  (CASE WHEN i % 50 = 0 THEN 'FAILED' ELSE 'COMPLETED' END)::"JobStatus",
  integration_id, 1, 5, at, at, at, at + interval '1 second', at, at
FROM slot;

INSERT INTO workflow_executions (id, organization_id, workflow_id, version_id, trigger, status,
  deadline_at, started_at, finished_at, created_at)
SELECT pg_temp.uuid7(s.at), s.id, v.workflow_id, v.id, 'MANUAL',
  (CASE WHEN i % 25 = 0 THEN 'FAILED' ELSE 'SUCCEEDED' END)::"WorkflowExecutionStatus",
  s.at + interval '1 hour', s.at, s.at + interval '2 seconds', s.at
FROM slot s JOIN workflow_versions v ON v.id = s.versions[1 + s.i % cardinality(s.versions)];

COMMIT;
VACUUM ANALYZE;
CREATE EXTENSION IF NOT EXISTS pg_stat_statements;
