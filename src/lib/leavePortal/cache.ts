/**
 * Tiny in-process TTL cache (per container) so repeated reads — roll-call
 * pre-fill, dashboards, reports — don't hammer the leave portal's free
 * Supabase plan. Concurrent callers for the same key share one promise.
 * Failures are not cached.
 */

const DEFAULT_TTL_MS = 45_000;
const MAX_ENTRIES = 500;

const store = new Map<string, { expires: number; value: Promise<unknown> }>();

export async function cached<T>(key: string, load: () => Promise<T>, ttlMs = DEFAULT_TTL_MS): Promise<T> {
    const now = Date.now();
    const hit = store.get(key);
    if (hit && hit.expires > now) return hit.value as Promise<T>;
    if (store.size >= MAX_ENTRIES) {
        for (const [k, v] of store) if (v.expires <= now) store.delete(k);
        if (store.size >= MAX_ENTRIES) store.clear();
    }
    const value = load();
    store.set(key, { expires: now + ttlMs, value });
    value.catch(() => {
        if (store.get(key)?.value === value) store.delete(key);
    });
    return value;
}

/** Drops every entry whose key starts with `prefix` (e.g. after a sync). */
export function invalidate(prefix = ''): void {
    for (const k of store.keys()) if (k.startsWith(prefix)) store.delete(k);
}
