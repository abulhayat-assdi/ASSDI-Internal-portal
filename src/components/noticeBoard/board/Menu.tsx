"use client";

import { MoreHorizontal } from "lucide-react";
import { useEffect, useRef, useState, type ReactNode } from "react";
import { cn } from "@/lib/utils";

/** Close a popover on outside click or Escape. */
export function useDismiss(open: boolean, close: () => void) {
    const ref = useRef<HTMLDivElement>(null);
    useEffect(() => {
        if (!open) return;
        const onDown = (ev: MouseEvent) => {
            if (ref.current && !ref.current.contains(ev.target as Node)) close();
        };
        const onKey = (ev: KeyboardEvent) => {
            if (ev.key === "Escape") {
                ev.stopPropagation();
                close();
            }
        };
        document.addEventListener("mousedown", onDown);
        document.addEventListener("keydown", onKey, true);
        return () => {
            document.removeEventListener("mousedown", onDown);
            document.removeEventListener("keydown", onKey, true);
        };
    }, [open, close]);
    return ref;
}

export type MenuEntry =
    | { label: string; icon?: ReactNode; onSelect(): void; danger?: boolean; href?: undefined }
    | { label: string; icon?: ReactNode; href: string; download?: boolean; external?: boolean; onSelect?: undefined; danger?: undefined }
    | "divider"
    | null
    | false;

const ITEM_CLS = "flex w-full items-center gap-2.5 px-3 py-2 text-left text-sm transition-colors hover:bg-slate-50 focus:bg-slate-50 focus:outline-none";

/** A "⋯" button with a dropdown list of actions. */
export function ActionMenu({
    items,
    label = "More actions",
    align = "right",
    triggerClassName,
    width = "w-52",
}: {
    items: MenuEntry[];
    label?: string;
    align?: "left" | "right";
    triggerClassName?: string;
    width?: string;
}) {
    const [open, setOpen] = useState(false);
    const ref = useDismiss(open, () => setOpen(false));

    // Drop leading/trailing/double dividers left by conditional items.
    const clean: Exclude<MenuEntry, null | false>[] = [];
    for (const it of items) {
        if (!it) continue;
        if (it === "divider" && (clean.length === 0 || clean[clean.length - 1] === "divider")) continue;
        clean.push(it);
    }
    while (clean[clean.length - 1] === "divider") clean.pop();
    if (!clean.length) return null;

    return (
        <div ref={ref} className="relative shrink-0" onClick={(ev) => ev.stopPropagation()} onKeyDown={(ev) => ev.stopPropagation()}>
            <button
                type="button"
                aria-label={label}
                title={label}
                aria-haspopup="menu"
                aria-expanded={open}
                onClick={() => setOpen((o) => !o)}
                className={cn(
                    "inline-flex items-center justify-center rounded-lg text-slate-500 transition-colors hover:bg-slate-100 hover:text-slate-800",
                    triggerClassName ?? "h-8 w-8",
                    open && "bg-slate-100 text-slate-800",
                )}
            >
                <MoreHorizontal className="h-[18px] w-[18px]" />
            </button>
            {open && (
                <div
                    role="menu"
                    className={cn(
                        "absolute z-40 mt-1 overflow-hidden rounded-xl border border-slate-200 bg-white py-1 shadow-lg shadow-slate-900/5",
                        align === "right" ? "right-0" : "left-0",
                        width,
                    )}
                >
                    {clean.map((it, i) =>
                        it === "divider" ? (
                            <div key={`d${i}`} className="my-1 border-t border-slate-100" />
                        ) : it.href !== undefined ? (
                            <a
                                key={it.label}
                                role="menuitem"
                                href={it.href}
                                download={it.download || undefined}
                                target={it.external ? "_blank" : undefined}
                                rel={it.external ? "noopener noreferrer" : undefined}
                                onClick={() => setOpen(false)}
                                className={cn(ITEM_CLS, "text-slate-700")}
                            >
                                <span className="text-slate-400">{it.icon}</span>
                                {it.label}
                            </a>
                        ) : (
                            <button
                                key={it.label}
                                type="button"
                                role="menuitem"
                                onClick={() => {
                                    setOpen(false);
                                    it.onSelect();
                                }}
                                className={cn(ITEM_CLS, it.danger ? "text-red-600 hover:bg-red-50" : "text-slate-700")}
                            >
                                <span className={it.danger ? "text-red-500" : "text-slate-400"}>{it.icon}</span>
                                {it.label}
                            </button>
                        ),
                    )}
                </div>
            )}
        </div>
    );
}
