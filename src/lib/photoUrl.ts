import { getImageUrl } from "./getImageUrl";

/** The Drive file id in a share link (`/d/<id>/…` or `?id=<id>`), or null. */
function driveFileId(url: string): string | null {
    if (!url.includes("drive.google.com")) return null;
    return url.match(/\/d\/([\w-]+)/)?.[1] ?? url.match(/[?&]id=([\w-]+)/)?.[1] ?? null;
}

/**
 * Something an <img> can show for a stored profile photo: an uploaded file, a
 * Google Drive share link (staff paste those) or a local instructor picture.
 * `width` only matters for Drive, which makes the thumbnail itself.
 */
export function photoSrc(photo: string | null | undefined, width = 200): string | null {
    const value = photo?.trim();
    if (!value) return null;
    const id = driveFileId(value);
    return id ? `https://drive.google.com/thumbnail?id=${id}&sz=w${width}` : getImageUrl(value);
}
