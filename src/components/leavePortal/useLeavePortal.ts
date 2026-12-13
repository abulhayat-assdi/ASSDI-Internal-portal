"use client";

import { useEffect, useState } from "react";

export interface LeavePortalStatus {
    active: boolean;
    role: "student" | "teacher" | "incharge" | null;
    portalUrl: string;
    portalOrigin: string;
}

/** null while loading; `active: false` on any failure (the old leave UI is then shown). */
export function useLeavePortal(): LeavePortalStatus | null {
    const [status, setStatus] = useState<LeavePortalStatus | null>(null);
    useEffect(() => {
        let alive = true;
        fetch("/api/leave-portal/me", { cache: "no-store" })
            .then((r) => (r.ok ? r.json() : null))
            .then((d) => alive && setStatus(d && typeof d.active === "boolean" ? d : { active: false, role: null, portalUrl: "", portalOrigin: "" }))
            .catch(() => alive && setStatus({ active: false, role: null, portalUrl: "", portalOrigin: "" }));
        return () => {
            alive = false;
        };
    }, []);
    return status;
}
