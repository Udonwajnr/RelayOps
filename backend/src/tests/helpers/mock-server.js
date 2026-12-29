import { once } from 'node:events';
import http from 'node:http';
import { createHttpClient } from '../../outbound/http-client.js';

/** The production policy, except that this machine's 127.0.0.1 may be called over http. */
export const localPolicy = {
  allowHttp: true,
  isAllowedAddress: (address) => address === '127.0.0.1',
};
export const createLocalHttpClient = (options) => createHttpClient({ ...localPolicy, ...options });

/** Starts a local HTTP server that records requests. `handler` can be replaced per test. */
export async function startMockServer() {
  const mock = { requests: [], handler: undefined };
  const server = http.createServer(async (req, res) => {
    const chunks = [];
    for await (const chunk of req) chunks.push(chunk);
    const { method, url, headers } = req;
    const request = { method, url, headers, body: Buffer.concat(chunks).toString() };
    mock.requests.push(request);
    mock.handler(request, res);
  });
  mock.reset = () => {
    mock.requests.length = 0;
    mock.handler = (_, res) => mock.json(res, 200, { ok: true });
  };
  mock.json = (res, status, body, headers = {}) => {
    res.writeHead(status, { 'content-type': 'application/json', ...headers });
    res.end(JSON.stringify(body));
  };
  mock.close = () => {
    server.closeAllConnections();
    return new Promise((resolve) => server.close(resolve));
  };
  mock.reset();
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  mock.port = server.address().port;
  mock.url = `http://127.0.0.1:${mock.port}`;
  return mock;
}
