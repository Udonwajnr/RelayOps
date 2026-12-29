const { createServer } = require('node:https');
const { readFileSync } = require('node:fs');

const json = (res, status, body, headers) => {
  res.writeHead(status, { 'content-type': 'application/json', ...headers });
  res.end(JSON.stringify(body));
};

const routes = {
  // A quick API
  '/items': (res) => setTimeout(() => json(res, 200, { items: [{ id: 1, total: 120 }] }), 20),
  '/error': (res) => json(res, 500, { error: 'failure on purpose' }),
  '/invalid-json': (res) => {
    res.writeHead(200, { 'content-type': 'application/json' });
    res.end('{"items": [');
  },
  '/hang': () => {},
  '/slow': (res) => setTimeout(() => json(res, 200, { ok: true }), 8000),
  '/internal-redirect': (res) => json(res, 302, {}, { location: 'https://169.254.169.254/latest/meta-data/' }),
};

const options = { key: readFileSync('/data/server.key'), cert: readFileSync('/data/ca.crt') };
createServer(options, (req, res) => {
  req.resume();
  const route = routes[new URL(req.url, 'https://x').pathname];
  if (route) route(res);
  else json(res, 404, {});
}).listen(443);
