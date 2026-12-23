"use client";

import { useEffect, useRef, useState } from "react";

/**
 * Shows the first two lines of a long text with a "See more" button, which appears
 * only when something is actually hidden. Once open, a click outside the enclosing
 * `data-expandable-card` element (or outside this text, if there is none) closes it.
 */
export default function ExpandableText({ text, className = "" }: { text: string; className?: string }) {
    const [expanded, setExpanded] = useState(false);
    const [overflows, setOverflows] = useState(false);
    const rootRef = useRef<HTMLDivElement>(null);
    const textRef = useRef<HTMLParagraphElement>(null);

    useEffect(() => {
        const el = textRef.current;
        if (!el || expanded) return;
        const check = () => setOverflows(el.scrollHeight > el.clientHeight + 1);
        check();
        const ro = new ResizeObserver(check);
        ro.observe(el);
        return () => ro.disconnect();
    }, [text, expanded]);

    useEffect(() => {
        if (!expanded) return;
        // "click", not "pointerdown": collapsing before the click lands would shift the
        // page and make the user miss the button they were pressing.
        const onClick = (e: MouseEvent) => {
            const root = rootRef.current;
            const card = root?.closest("[data-expandable-card]") ?? root;
            if (card && !card.contains(e.target as Node)) setExpanded(false);
        };
        document.addEventListener("click", onClick);
        return () => document.removeEventListener("click", onClick);
    }, [expanded]);

    // Blank lines would waste one of the two preview lines.
    const preview = (text || "").trim().replace(/\n\s*\n/g, "\n");

    return (
        <div ref={rootRef}>
            <p ref={textRef} className={`break-words whitespace-pre-line ${expanded ? "" : "line-clamp-2"} ${className}`}>
                {expanded ? text : preview}
            </p>
            {(overflows || expanded) && (
                <button
                    type="button"
                    aria-expanded={expanded}
                    onClick={() => setExpanded((v) => !v)}
                    className="mt-1 text-sm font-semibold text-[#059669] hover:underline"
                >
                    {expanded ? "See less" : "See more"}
                </button>
            )}
        </div>
    );
}
