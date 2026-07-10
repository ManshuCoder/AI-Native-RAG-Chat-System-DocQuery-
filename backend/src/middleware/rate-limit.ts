import { Request, Response, NextFunction } from "express";

type RateLimitRecord = {
  attempts: number;
  lastAttempt: number;
};

// In-memory cache for limiting attempts
const cache = new Map<string, RateLimitRecord>();

// Cleanup stale cache rows periodically (every 15 mins)
setInterval(() => {
  const now = Date.now();
  for (const [key, record] of cache.entries()) {
    if (now - record.lastAttempt > 15 * 60 * 1000) {
      cache.delete(key);
    }
  }
}, 15 * 60 * 1000);

export function authRateLimiter(req: Request, res: Response, next: NextFunction) {
  const ip = req.ip || req.headers["x-forwarded-for"] || "127.0.0.1";
  const email = (req.body?.email || "").toLowerCase().trim();

  // If no email, limit by IP only
  const key = email ? `${ip}:${email}` : String(ip);
  const now = Date.now();
  const windowMs = 15 * 60 * 1000; // 15 mins
  const limit = 5;

  const record = cache.get(key);

  if (!record) {
    cache.set(key, { attempts: 1, lastAttempt: now });
    return next();
  }

  const elapsed = now - record.lastAttempt;

  if (elapsed > windowMs) {
    // Reset window
    cache.set(key, { attempts: 1, lastAttempt: now });
    return next();
  }

  record.attempts += 1;
  record.lastAttempt = now;

  if (record.attempts > limit) {
    const excessAttempts = record.attempts - limit;
    // Exponential backoff starts at 10s and doubles for each subsequent attempt
    const backoffDelay = Math.min(windowMs, Math.pow(2, excessAttempts) * 10 * 1000);
    const timeSinceLast = now - record.lastAttempt;

    if (timeSinceLast < backoffDelay) {
      const retryAfterSeconds = Math.ceil((backoffDelay - timeSinceLast) / 1000);
      res.setHeader("Retry-After", String(retryAfterSeconds));
      return res.status(429).json({
        message: `Too many attempts. Please try again after ${retryAfterSeconds} seconds.`,
      });
    }
  }

  next();
}

export function resetAuthRateLimit(ip: string, email: string) {
  const key = `${ip}:${email}`;
  cache.delete(key);
}
