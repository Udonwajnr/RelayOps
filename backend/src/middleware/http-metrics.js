const METHODS = new Set(['GET', 'HEAD', 'POST', 'PUT', 'PATCH', 'DELETE', 'OPTIONS']);

/**
 * Counts and times requests by route template, such as /api/v1/jobs/:jobId.
 *
 * Express resets `baseUrl` when an error leaves a router, so the template has to
 * be read at the moment a route matches. Mount paths are matched ignoring case,
 * and are lowercased so that callers cannot create new label values. Requests
 * that never reached a route (401, 429, 404) share the value "none".
 */
export function httpMetrics(metrics) {
  return (req, res, next) => {
    const startedAt = performance.now();
    let route = 'none';
    let matched = req.route;
    Object.defineProperty(req, 'route', {
      configurable: true,
      enumerable: true,
      get: () => matched,
      set(value) {
        matched = value;
        if (value) route = `${req.baseUrl.toLowerCase()}${value.path === '/' ? '' : value.path}` || '/';
      },
    });

    // Unlike "finish", "close" also comes when the client gives up.
    res.once('close', () => {
      const method = METHODS.has(req.method) ? req.method : 'OTHER';
      const status = res.writableFinished ? String(res.statusCode) : 'aborted';
      metrics.httpRequests.inc({ method, route, status });
      metrics.httpDuration.observe({ method, route }, (performance.now() - startedAt) / 1000);
      if (res.locals.errorCode) metrics.httpErrors.inc({ code: res.locals.errorCode });
    });
    next();
  };
}
