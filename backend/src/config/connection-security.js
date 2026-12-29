/**
 * Hosts whose traffic stays on this machine or in a private container network.
 * A name without a dot cannot be a public address, and .internal is reserved for
 * private networks.
 */
export function isPrivateHost(url) {
  const host = new URL(url).hostname.replace(/^\[|\]$/g, '');
  return host === '::1' || /^127\.\d+\.\d+\.\d+$/.test(host) || !/[.:]/.test(host)
    || host.endsWith('.internal');
}

function withParameters(url, parameters) {
  const result = new URL(url);
  for (const [name, value] of Object.entries(parameters)) result.searchParams.set(name, value);
  return result.href;
}

/**
 * The two PostgreSQL clients we use read `sslmode` differently. The Prisma CLI
 * does not know `verify-full`: it then accepts any certificate, and even an
 * unencrypted connection. The driver will soon stop checking certificates for
 * `require`. So the owner URL is translated for each of them.
 */
export function ownerConnectionUrls(url) {
  if (isPrivateHost(url)) return { cli: url, driver: url };
  return {
    cli: withParameters(url, { sslmode: 'require', sslaccept: 'strict' }),
    driver: withParameters(url, { sslmode: 'verify-full' }),
  };
}
