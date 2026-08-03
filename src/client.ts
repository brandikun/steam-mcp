export const TTL = {
  LIBRARY: 300,
  RECENTLY_PLAYED: 120,
  PLAYER: 300,
  APP_DETAILS: 1800,
  REVIEWS: 900,
  TAGS: 3600,
  TAG_MAP: 86400,
  DISCOVER: 900,
  SEARCH: 600,
  WISHLIST: 300,
};

const cache = new Map<string, { value: unknown; expiresAt: number }>();

class RateLimiter {
  private tokens: number;
  private lastRefill: number;

  constructor(private capacity: number, private refillRate: number) {
    this.tokens = capacity;
    this.lastRefill = Date.now();
  }

  async acquire(): Promise<void> {
    const now = Date.now();
    const timePassed = (now - this.lastRefill) / 1000;
    this.tokens = Math.min(this.capacity, this.tokens + timePassed * this.refillRate);
    this.lastRefill = now;

    while (this.tokens < 1) {
      const waitTime = ((1 - this.tokens) / this.refillRate) * 1000;
      await new Promise(resolve => setTimeout(resolve, waitTime));
      
      const currentTime = Date.now();
      const timePassedSince = (currentTime - this.lastRefill) / 1000;
      this.tokens = Math.min(this.capacity, this.tokens + timePassedSince * this.refillRate);
      this.lastRefill = currentTime;
    }

    this.tokens -= 1;
  }
}

const limiters = {
  'api.steampowered.com': new RateLimiter(20, 20),
  'store.steampowered.com': new RateLimiter(10, 8),
};

async function fetchWithRetry(url: string, options: RequestInit): Promise<Response> {
  let attempt = 0;
  let delay = 500;
  const maxAttempts = 3;

  while (attempt < maxAttempts) {
    attempt++;
    const controller = new AbortController();
    const timeoutId = setTimeout(() => controller.abort(), 10000);
    
    try {
      const response = await fetch(url, { ...options, signal: controller.signal });
      clearTimeout(timeoutId);

      if (response.ok) {
        return response;
      }
      if ([429, 500, 502, 503, 504].includes(response.status) && attempt < maxAttempts) {
        await new Promise(resolve => setTimeout(resolve, delay));
        delay *= 2;
        continue;
      }
      throw new Error(`HTTP error! status: ${response.status}`);
    } catch (error) {
      clearTimeout(timeoutId);
      if (attempt >= maxAttempts) {
        throw error;
      }
      await new Promise(resolve => setTimeout(resolve, delay));
      delay *= 2;
    }
  }
  throw new Error('Unreachable');
}

function getCacheKey(url: string, params: Record<string, string | number | boolean | undefined>): string {
  const urlObj = new URL(url);
  const searchParams = new URLSearchParams();
  for (const [k, v] of Object.entries(params)) {
    if (v !== undefined) {
      searchParams.append(k, String(v));
    }
  }
  searchParams.delete('key'); // exclude key from cache
  return `${urlObj.origin}${urlObj.pathname}?${searchParams.toString()}`;
}

export async function fetchJson<T>(url: string, params: Record<string, string | number | boolean | undefined>, ttlSeconds: number): Promise<T> {
  const cacheKey = getCacheKey(url, params);
  const cached = cache.get(cacheKey);
  if (cached && cached.expiresAt > Date.now()) {
    return cached.value as T;
  }

  const urlObj = new URL(url);
  const limiter = limiters[urlObj.hostname as keyof typeof limiters];
  if (limiter) {
    await limiter.acquire();
  }

  const searchParams = new URLSearchParams();
  for (const [k, v] of Object.entries(params)) {
    if (v !== undefined) {
      searchParams.append(k, String(v));
    }
  }

  const finalUrl = `${url}?${searchParams.toString()}`;
  const response = await fetchWithRetry(finalUrl, { method: 'GET' });
  const data = await response.json();

  cache.set(cacheKey, { value: data, expiresAt: Date.now() + ttlSeconds * 1000 });
  return data as T;
}

export async function postJsonEncoded<T>(url: string, queryParams: Record<string, string | number | boolean | undefined>, inputJson: unknown, ttlSeconds: number): Promise<T> {
  const params = { ...queryParams, input_json: JSON.stringify(inputJson) };
  return fetchJson<T>(url, params, ttlSeconds);
}
