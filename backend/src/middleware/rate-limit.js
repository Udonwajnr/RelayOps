import { MemoryStore, rateLimit } from 'express-rate-limit';
import { AppError } from '../utils/app-error.js';

const FALLBACK_WARNING_INTERVAL_MS = 60_000;

// Increment and expiry are one script, so a crash cannot leave a counter that
// never expires and blocks a client for good.
const INCREMENT_SCRIPT = `
local hits = redis.call('INCR', KEYS[1])
local ttl = redis.call('PTTL', KEYS[1])
if ttl < 0 then
  redis.call('PEXPIRE', KEYS[1], ARGV[1])
  ttl = tonumber(ARGV[1])
end
return { hits, ttl }`;

/** Counts in Redis, shared by all instances. During an outage it counts locally. */
class RedisStore {
  constructor({ redis, prefix, logger }) {
    this.redis = redis;
    this.prefix = prefix;
    this.logger = logger;
    this.fallback = new MemoryStore();
    this.lastWarning = 0;
  }

  init(options) {
    this.windowMs = options.windowMs;
    this.fallback.init(options);
  }

  async increment(key) {
    try {
      const [totalHits, ttl] = await this.redis.eval(
        INCREMENT_SCRIPT,
        1,
        this.prefix + key,
        this.windowMs,
      );
      return { totalHits, resetTime: new Date(Date.now() + ttl) };
    } catch (err) {
      this.warn(err);
      return this.fallback.increment(key);
    }
  }

  async decrement(key) {
    await this.redis.decr(this.prefix + key).catch((err) => this.warn(err));
  }

  async resetKey(key) {
    await this.redis.del(this.prefix + key).catch((err) => this.warn(err));
  }

  warn(err) {
    if (Date.now() - this.lastWarning < FALLBACK_WARNING_INTERVAL_MS) return;
    this.lastWarning = Date.now();
    this.logger.warn({ err }, 'Redis unavailable: rate limits are per process until it recovers');
  }
}

/**
 * Returns a function that creates limiters. Without Redis, limits are held in
 * this process: they reset on restart and are not shared between instances.
 */
export function createRateLimiterFactory({ redis, logger, env }) {
  return function rateLimiter({ name, windowMs, max, key, onlyFailures = false }) {
    return rateLimit({
      windowMs,
      limit: max,
      // Names the policy in the RateLimit headers when several apply.
      identifier: name,
      standardHeaders: 'draft-8',
      legacyHeaders: false,
      skipSuccessfulRequests: onlyFailures,
      // An outage or a malformed request is not a wrong password.
      requestWasSuccessful: (req, res) => res.statusCode !== 401,
      ...(key && { keyGenerator: key }),
      ...(redis && {
        store: new RedisStore({ redis, logger, prefix: `relayops:${env}:rl:${name}:` }),
      }),
      handler: (req, res, next) => {
        next(new AppError(429, 'RATE_LIMITED', 'Too many requests, please try again later'));
      },
    });
  };
}
