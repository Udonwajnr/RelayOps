import { PrismaPg } from '@prisma/adapter-pg';
import { PrismaClient } from '@prisma/client';

// A free connection or a new one should take milliseconds. Waiting longer only
// piles up requests that nobody waits for any more.
const CONNECTION_TIMEOUT_MS = 5000;

/** `onPool` receives the connection pool once Prisma has created it. */
export function createPrismaClient(connectionString, { onPool, poolMax = 10 } = {}) {
  const adapter = new PrismaPg({
    connectionString,
    max: poolMax,
    connectionTimeoutMillis: CONNECTION_TIMEOUT_MS,
  });
  if (onPool) {
    const connect = adapter.connect.bind(adapter);
    adapter.connect = async () => {
      const connected = await connect();
      onPool(connected.underlyingDriver());
      return connected;
    };
  }
  return new PrismaClient({
    adapter,
    // The default format includes query arguments, which must not reach the logs.
    errorFormat: 'minimal',
  });
}

/**
 * Superusers, BYPASSRLS roles and table owners silently skip row-level security,
 * so refuse to run as one instead of losing that protection unnoticed.
 */
export async function assertRestrictedDatabaseUser(prisma) {
  const [role] = await prisma.$queryRaw`
    SELECT r.rolsuper OR r.rolbypassrls OR EXISTS (
      SELECT 1 FROM pg_class c WHERE c.relname = 'organizations' AND c.relowner = r.oid
    ) AS "bypassesRls"
    FROM pg_roles r WHERE r.rolname = current_user`;
  if (role.bypassesRls) {
    throw new Error('DATABASE_URL must use a restricted user that row-level security applies to');
  }
}

const UNAVAILABLE_CODES = new Set([
  // Prisma
  'P1001', // cannot be reached
  'P1002', // no answer in time
  'P1008', // operation timed out
  'P1017', // closed the connection
  'P2024', // no free connection in time
  'P2028', // a transaction could not start, or took too long
  // Sockets
  'ECONNREFUSED',
  'ECONNRESET',
  'ETIMEDOUT',
  'EPIPE',
  'ENOTFOUND',
  // PostgreSQL
  '53300', // too many connections
  '57014', // statement timeout
  '57P01', // shutting down
  '57P03', // starting up
]);
const UNAVAILABLE_KINDS = new Set([
  'ConnectionClosed',
  'DatabaseNotReachable',
  'SocketTimeout',
  'TooManyConnections',
]);
// The pg pool throws these as plain errors without a code.
const UNAVAILABLE_MESSAGES = new Set([
  'Connection terminated unexpectedly',
  'Connection terminated due to connection timeout',
  'timeout exceeded when trying to connect',
]);

/** Whether the database, and not the request, is the problem. */
export function isDatabaseUnavailable(err) {
  // The driver's own error is more precise than the one Prisma wraps around it.
  const driver = err?.meta?.driverAdapterError?.cause;
  return (
    UNAVAILABLE_CODES.has(err?.code) ||
    UNAVAILABLE_CODES.has(driver?.originalCode) ||
    UNAVAILABLE_KINDS.has(driver?.kind) ||
    UNAVAILABLE_MESSAGES.has(err?.message)
  );
}

export function isUniqueViolation(err) {
  return err?.code === 'P2002';
}
