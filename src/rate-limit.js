import rateLimit from 'express-rate-limit';
import { sql } from './db.js';

// Counters live in Postgres because Vercel runs several instances that share no memory.
class PgStore {
  constructor(prefix) { this.prefix = prefix; }

  init(options) { this.windowMs = options.windowMs; }

  async increment(key) {
    const k = this.prefix + key;
    if (Math.random() < 0.02) await sql`DELETE FROM rate_limits WHERE reset_at < now()`; // occasional cleanup, no cron needed
    const [row] = await sql`
      INSERT INTO rate_limits (key, hits, reset_at) VALUES (${k}, 1, ${new Date(Date.now() + this.windowMs)})
      ON CONFLICT (key) DO UPDATE SET
        hits = CASE WHEN rate_limits.reset_at <= now() THEN 1 ELSE rate_limits.hits + 1 END,
        reset_at = CASE WHEN rate_limits.reset_at <= now() THEN excluded.reset_at ELSE rate_limits.reset_at END
      RETURNING hits, reset_at`;
    return { totalHits: row.hits, resetTime: row.reset_at };
  }

  async decrement(key) {
    await sql`UPDATE rate_limits SET hits = greatest(hits - 1, 0) WHERE key = ${this.prefix + key}`;
  }

  async resetKey(key) {
    await sql`DELETE FROM rate_limits WHERE key = ${this.prefix + key}`;
  }
}

export const limiter = (name, options) => rateLimit({
  standardHeaders: 'draft-7',
  legacyHeaders: false,
  ...options,
  store: new PgStore(name + ':'),
});
