-- Lists filtered by status. Under row-level security PostgreSQL uses a condition
-- for an index scan only if its operator is leakproof, and equality of enums is
-- not. So an index on a status never helped the API, and a rare status meant
-- reading an organization's whole history.
--
-- These functions run without row-level security and therefore check the
-- declared organization themselves. They return IDs only. The API loads the rows
-- in a second query, to which row-level security applies as usual.
CREATE FUNCTION integration_execution_ids(
    p_organization_id uuid, p_status "ExecutionStatus", p_integration_id uuid, p_before uuid, p_limit integer)
  RETURNS SETOF uuid
  LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, pg_temp
  AS $$ SELECT e.id FROM public.integration_executions e
        WHERE e.organization_id = p_organization_id
          AND p_organization_id = public.app_organization_id()
          AND e.status = p_status
          AND (p_integration_id IS NULL OR e.integration_id = p_integration_id)
          AND e.id < coalesce(p_before, 'ffffffff-ffff-ffff-ffff-ffffffffffff')
        ORDER BY e.id DESC LIMIT p_limit $$;

CREATE FUNCTION workflow_execution_ids(
    p_organization_id uuid, p_workflow_id uuid, p_status "WorkflowExecutionStatus", p_before uuid, p_limit integer)
  RETURNS SETOF uuid
  LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, pg_temp
  AS $$ SELECT e.id FROM public.workflow_executions e
        WHERE e.organization_id = p_organization_id
          AND p_organization_id = public.app_organization_id()
          AND e.workflow_id = p_workflow_id AND e.status = p_status
          AND e.id < coalesce(p_before, 'ffffffff-ffff-ffff-ffff-ffffffffffff')
        ORDER BY e.id DESC LIMIT p_limit $$;

CREATE FUNCTION background_job_ids(
    p_organization_id uuid, p_status "JobStatus", p_queue text, p_type text, p_integration_id uuid,
    p_before uuid, p_limit integer)
  RETURNS SETOF uuid
  LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, pg_temp
  AS $$ SELECT j.id FROM public.background_jobs j
        WHERE j.organization_id = p_organization_id
          AND p_organization_id = public.app_organization_id()
          AND j.status = p_status
          AND (p_queue IS NULL OR j.queue = p_queue)
          AND (p_type IS NULL OR j.type = p_type)
          AND (p_integration_id IS NULL OR j.integration_id = p_integration_id)
          AND j.id < coalesce(p_before, 'ffffffff-ffff-ffff-ffff-ffffffffffff')
        ORDER BY j.id DESC LIMIT p_limit $$;

REVOKE ALL ON FUNCTION integration_execution_ids(uuid, "ExecutionStatus", uuid, uuid, integer) FROM PUBLIC;
REVOKE ALL ON FUNCTION workflow_execution_ids(uuid, uuid, "WorkflowExecutionStatus", uuid, integer) FROM PUBLIC;
REVOKE ALL ON FUNCTION background_job_ids(uuid, "JobStatus", text, text, uuid, uuid, integer) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION integration_execution_ids(uuid, "ExecutionStatus", uuid, uuid, integer) TO relayops_app;
GRANT EXECUTE ON FUNCTION workflow_execution_ids(uuid, uuid, "WorkflowExecutionStatus", uuid, integer) TO relayops_app;
GRANT EXECUTE ON FUNCTION background_job_ids(uuid, "JobStatus", text, text, uuid, uuid, integer) TO relayops_app;
