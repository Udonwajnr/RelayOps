import { jest } from '@jest/globals';
import { isPublicAddress } from '../outbound/address-policy.js';
import { createHttpClient } from '../outbound/http-client.js';
import { createLocalHttpClient, localPolicy, startMockServer } from './helpers/mock-server.js';

let server;
let other;
beforeAll(async () => {
  [server, other] = await Promise.all([startMockServer(), startMockServer()]);
});
beforeEach(() => {
  server.reset();
  other.reset();
});
afterAll(() => Promise.all([server.close(), other.close()]));

const get = (client, url, options) =>
  client.send({ url: new URL(url), method: 'GET', timeoutMs: 2000, ...options });

describe('address policy', () => {
  test.each([
    '0.0.0.0', '10.0.0.1', '100.64.0.1', '127.0.0.1', '127.255.255.254', '169.254.169.254',
    '172.16.0.1', '172.31.255.255', '192.0.0.1', '192.168.1.1', '198.18.0.1', '224.0.0.1',
    '255.255.255.255', '::', '::1', 'fe80::1', 'fc00::1', 'fd00:ec2::254', 'ff02::1',
    '::ffff:127.0.0.1', '::ffff:10.0.0.1', '64:ff9b::7f00:1', '2001::1', '2001:db8::1',
    '2002:7f00:1::', 'not-an-address', '',
  ])('blocks %s', (address) => {
    expect(isPublicAddress(address)).toBe(false);
  });

  test.each(['8.8.8.8', '172.15.0.1', '172.32.0.1', '100.128.0.1', '2606:4700::1111'])(
    'allows %s',
    (address) => {
      expect(isPublicAddress(address)).toBe(true);
    },
  );
});

describe('production policy', () => {
  const resolve = jest.fn();
  const client = createHttpClient({ resolve });
  beforeEach(() => resolve.mockReset());

  test.each([
    'https://127.0.0.1/', 'https://127.1/', 'https://2130706433/', 'https://0x7f.0.0.1/',
    'https://0177.0.0.1/', 'https://[::1]/', 'https://[::ffff:127.0.0.1]/',
    'https://169.254.169.254/latest/meta-data/', 'https://10.0.0.5:5432/',
    'http://example.com/', 'file:///etc/passwd', 'ftp://example.com/', 'gopher://example.com/',
    'https://user:pass@example.com/',
  ])('refuses %s without a DNS lookup', async (url) => {
    await expect(get(client, url)).rejects.toMatchObject({ code: 'DESTINATION_BLOCKED' });
    expect(resolve).not.toHaveBeenCalled();
  });

  test.each([
    ['a private address', [{ address: '10.0.0.5', family: 4 }]],
    ['loopback', [{ address: '127.0.0.1', family: 4 }]],
    ['an IPv6 loopback', [{ address: '::1', family: 6 }]],
    ['public and private addresses', [{ address: '8.8.8.8', family: 4 }, { address: '10.0.0.5', family: 4 }]],
  ])('refuses a host name that resolves to %s', async (_, addresses) => {
    resolve.mockResolvedValue(addresses);
    await expect(get(client, 'https://innocent.example/')).rejects.toMatchObject({
      code: 'DESTINATION_BLOCKED',
    });
  });
});

describe('DNS rebinding', () => {
  test('the connection uses the address that was checked, from one lookup', async () => {
    const resolve = jest.fn().mockResolvedValue([{ address: '127.0.0.1', family: 4 }]);
    const client = createLocalHttpClient({ resolve });
    // This name does not exist, so success proves the checked address was used.
    const url = `http://rebind.invalid:${server.port}/`;
    await expect(get(client, url)).resolves.toMatchObject({ status: 200 });
    expect(resolve).toHaveBeenCalledTimes(1);
    expect(server.requests[0].headers.host).toBe(`rebind.invalid:${server.port}`);
  });

  test('an address that changes between redirects is checked again', async () => {
    const resolve = jest
      .fn()
      .mockResolvedValueOnce([{ address: '127.0.0.1', family: 4 }])
      .mockResolvedValue([{ address: '10.0.0.5', family: 4 }]);
    server.handler = (_, res) => res.writeHead(302, { location: '/next' }).end();
    const client = createLocalHttpClient({ resolve });
    await expect(get(client, `http://rebind.invalid:${server.port}/`)).rejects.toMatchObject({
      code: 'DESTINATION_BLOCKED',
    });
    expect(server.requests).toHaveLength(1);
  });
});

describe('redirects', () => {
  const client = createLocalHttpClient();
  const redirect = (status, location) => (_, res) => res.writeHead(status, { location }).end();

  test('are followed within the same origin', async () => {
    server.handler = ({ url }, res) =>
      url === '/old' ? redirect(302, '/new')(null, res) : server.json(res, 200, {});
    await expect(get(client, `${server.url}/old`)).resolves.toMatchObject({ status: 200 });
    expect(server.requests.map(({ url }) => url)).toEqual(['/old', '/new']);
  });

  test('to another origin are refused, so credentials do not leak', async () => {
    server.handler = redirect(302, `${other.url}/steal`);
    const headers = { authorization: 'Bearer secret' };
    await expect(get(client, server.url, { headers })).rejects.toMatchObject({
      code: 'REDIRECT_BLOCKED',
    });
    expect(other.requests).toHaveLength(0);
  });

  test('are not followed for methods with effects, or in a loop', async () => {
    server.handler = redirect(307, '/again');
    await expect(get(client, server.url, { method: 'POST' })).rejects.toMatchObject({
      code: 'REDIRECT_BLOCKED',
    });
    expect(server.requests).toHaveLength(1);
    await expect(get(client, server.url)).rejects.toMatchObject({ code: 'REDIRECT_BLOCKED' });
    expect(server.requests).toHaveLength(1 + 4);
  });
});

describe('limits and failures', () => {
  test('stops reading a response that is too large', async () => {
    const client = createLocalHttpClient({ maxResponseBytes: 1000 });
    server.handler = (_, res) => res.end('x'.repeat(1000));
    await expect(get(client, server.url)).resolves.toMatchObject({ status: 200 });
    server.handler = (_, res) => res.end('x'.repeat(1001));
    await expect(get(client, server.url)).rejects.toMatchObject({ code: 'RESPONSE_TOO_LARGE' });
  });

  test.each([
    ['never answers', () => {}],
    ['stalls halfway through the body', (_, res) => res.write('partial')],
  ])('times out when the server %s', async (_, handler) => {
    server.handler = handler;
    const request = get(createLocalHttpClient(), server.url, { timeoutMs: 150 });
    await expect(request).rejects.toMatchObject({ code: 'TIMEOUT' });
  });

  test('times out when DNS never answers', async () => {
    const client = createLocalHttpClient({ resolve: () => new Promise(() => {}) });
    const request = get(client, 'http://slow.invalid/', { timeoutMs: 100 });
    await expect(request).rejects.toMatchObject({ code: 'TIMEOUT' });
  });

  test('classifies connection, DNS, TLS and protocol failures', async () => {
    const client = createLocalHttpClient();
    const closed = await startMockServer();
    await closed.close();
    await expect(get(client, closed.url)).rejects.toMatchObject({ code: 'CONNECTION_FAILED' });

    const resolve = () => Promise.reject(Object.assign(new Error(), { code: 'ENOTFOUND' }));
    const noDns = createHttpClient({ ...localPolicy, resolve });
    await expect(get(noDns, 'http://x.invalid')).rejects.toMatchObject({ code: 'DNS_FAILURE' });

    const tlsUrl = server.url.replace('http:', 'https:');
    await expect(get(client, tlsUrl)).rejects.toMatchObject({ code: 'TLS_ERROR' });

    server.handler = (_, res) => res.socket.end('nonsense\r\n\r\n');
    await expect(get(client, server.url)).rejects.toMatchObject({ code: 'INVALID_RESPONSE' });
  });
});
