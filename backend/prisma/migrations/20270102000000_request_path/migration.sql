-- Every request needs the caller's membership. As a function this is one round
-- trip instead of a transaction with four. It returns nothing that the API
-- could not read already by declaring the same user, and only one membership.
CREATE FUNCTION find_membership(p_user_id uuid, p_organization_id uuid)
  RETURNS TABLE (id uuid, role text)
  LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, pg_temp
  AS $$ SELECT m.id, m.role::text FROM public.organization_members m
        WHERE m.user_id = p_user_id AND m.organization_id = p_organization_id $$;
REVOKE ALL ON FUNCTION find_membership(uuid, uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION find_membership(uuid, uuid) TO relayops_app;

-- Filtering a long history by a rare value read the organization's whole
-- history. See "Database" in docs/LOAD_TEST_RESULTS.md for the query plans.
CREATE INDEX "integration_executions_organization_id_status_id_idx"
  ON "integration_executions" ("organization_id", "status", "id");
CREATE INDEX "workflow_executions_organization_id_workflow_id_status_id_idx"
  ON "workflow_executions" ("organization_id", "workflow_id", "status", "id");

-- Serves the queue filter, and with the included columns also the counts per
-- queue. Prisma cannot express included columns, so it is maintained by hand.
CREATE INDEX "background_jobs_queue" ON "background_jobs" ("organization_id", "queue", "id")
  INCLUDE ("status", "scheduled_for");
