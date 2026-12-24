const KEY = "asm-reloaded-for-new-version";

/**
 * After a new version is deployed, a tab opened earlier asks for script files
 * that no longer exist and lands on an error page. Loading the page again is
 * the whole cure, so do it for the user — at most once a minute, in case
 * something else is wrong. Returns true when a reload has been started.
 */
export function reloadIfStaleVersion(error: Error): boolean {
    const stale =
        error.name === "ChunkLoadError" ||
        /Loading (CSS )?chunk .+ failed|Failed to fetch dynamically imported module|Failed to find Server Action/i.test(error.message);
    if (!stale) return false;
    try {
        if (Date.now() - Number(sessionStorage.getItem(KEY) ?? 0) < 60_000) return false;
        sessionStorage.setItem(KEY, String(Date.now()));
    } catch {
        return false; // Without the guard a reload could loop.
    }
    window.location.reload();
    return true;
}
