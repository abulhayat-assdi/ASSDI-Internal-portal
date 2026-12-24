"use client";

import { useEffect, useRef, useState, type ReactNode } from "react";
import { createPortal } from "react-dom";
import { motion } from "framer-motion";
import { photoSrc } from "@/lib/photoUrl";
import { getInitials } from "@/lib/utils";

/**
 * The enlarged photo over a blurred page. A click anywhere outside the photo,
 * the × or Escape closes it. `children` is an optional row of buttons.
 */
export function PhotoZoom({
    photo,
    name,
    caption,
    onClose,
    children,
}: {
    photo: string | null | undefined;
    name: string;
    caption?: ReactNode;
    onClose: () => void;
    children?: ReactNode;
}) {
    const src = photoSrc(photo, 1000);
    const [failed, setFailed] = useState(false);
    useEffect(() => setFailed(false), [src]);

    const close = useRef(onClose);
    close.current = onClose;
    const closeButton = useRef<HTMLButtonElement>(null);
    useEffect(() => {
        const opener = document.activeElement as HTMLElement | null;
        const overflow = document.body.style.overflow;
        document.body.style.overflow = "hidden";
        closeButton.current?.focus({ preventScroll: true });
        const onKey = (e: KeyboardEvent) => e.key === "Escape" && close.current();
        document.addEventListener("keydown", onKey);
        return () => {
            document.body.style.overflow = overflow;
            document.removeEventListener("keydown", onKey);
            opener?.focus?.({ preventScroll: true });
        };
    }, []);

    return createPortal(
        <div
            role="dialog"
            aria-modal="true"
            aria-label={name}
            onClick={(e) => {
                // React bubbles this through the portal; a row behind must not react to it.
                e.stopPropagation();
                onClose();
            }}
            className="fixed inset-0 z-[9990] flex flex-col items-center justify-center gap-4 bg-slate-900/50 p-4 backdrop-blur-md"
        >
            <button
                ref={closeButton}
                type="button"
                onClick={onClose}
                aria-label="বন্ধ করুন"
                className="absolute right-4 top-4 flex h-11 w-11 items-center justify-center rounded-full bg-white/15 text-2xl leading-none text-white hover:bg-white/25"
            >
                ×
            </button>
            <motion.div
                initial={{ opacity: 0, scale: 0.7 }}
                animate={{ opacity: 1, scale: 1 }}
                transition={{ duration: 0.18, ease: "easeOut" }}
                onClick={(e) => e.stopPropagation()}
            >
                {src && !failed ? (
                    // eslint-disable-next-line @next/next/no-img-element
                    <img
                        src={src}
                        alt={name}
                        onError={() => setFailed(true)}
                        className="max-h-[62vh] min-h-40 min-w-40 max-w-[min(88vw,26rem)] rounded-2xl bg-slate-200 object-contain shadow-2xl ring-4 ring-white/80"
                    />
                ) : (
                    <div className="flex h-56 w-56 items-center justify-center rounded-2xl bg-gradient-to-br from-[#059669] to-[#10b981] text-6xl font-bold text-white shadow-2xl ring-4 ring-white/80">
                        {getInitials(name)}
                    </div>
                )}
            </motion.div>
            <div onClick={(e) => e.stopPropagation()} className="max-w-full text-center text-white">
                <p className="break-words text-lg font-semibold">{name}</p>
                {caption && <p className="text-sm text-white/80">{caption}</p>}
            </div>
            {children && (
                <div onClick={(e) => e.stopPropagation()} className="flex flex-wrap justify-center gap-2">
                    {children}
                </div>
            )}
        </div>,
        document.body
    );
}

/** Round (or `className`-shaped) photo; initials when there is none or it can't load. */
export function PhotoFace({
    photo,
    name,
    width = 200,
    className = "",
}: {
    photo: string | null | undefined;
    name: string;
    width?: number;
    className?: string;
}) {
    const src = photoSrc(photo, width);
    const [failedSrc, setFailedSrc] = useState<string | null>(null);
    return (
        <span
            className={`flex shrink-0 items-center justify-center overflow-hidden bg-gradient-to-br from-[#059669] to-[#10b981] font-bold text-white ${className}`}
        >
            {src && failedSrc !== src ? (
                // Plain <img>: the photo needs the viewer's session, which next/image's own fetch does not send.
                // eslint-disable-next-line @next/next/no-img-element
                <img
                    src={src}
                    alt=""
                    loading="lazy"
                    onError={() => setFailedSrc(src)}
                    className="h-full w-full object-cover"
                />
            ) : (
                getInitials(name)
            )}
        </span>
    );
}

/** A person's photo that enlarges when clicked. Without a photo it is just the initials. */
export default function ProfilePhoto({
    photo,
    name,
    caption,
    width,
    className = "h-10 w-10 rounded-full text-sm",
    actions,
}: {
    photo: string | null | undefined;
    name: string;
    caption?: ReactNode;
    width?: number;
    /** Size, shape and text size. */
    className?: string;
    /** Buttons under the enlarged photo; gets a function that closes it. */
    actions?: (close: () => void) => ReactNode;
}) {
    const [open, setOpen] = useState(false);
    const face = <PhotoFace photo={photo} name={name} width={width} className={className} />;
    if (!photo?.trim()) return face;
    return (
        <>
            <button
                type="button"
                onClick={(e) => {
                    e.stopPropagation();
                    setOpen(true);
                }}
                aria-label={`${name} — ছবি বড় করে দেখুন`}
                title="ছবি বড় করে দেখুন"
                className="shrink-0 cursor-zoom-in rounded-full transition hover:opacity-85 focus:outline-none focus-visible:ring-2 focus-visible:ring-emerald-500"
            >
                {face}
            </button>
            {open && (
                <PhotoZoom photo={photo} name={name} caption={caption} onClose={() => setOpen(false)}>
                    {actions?.(() => setOpen(false))}
                </PhotoZoom>
            )}
        </>
    );
}
