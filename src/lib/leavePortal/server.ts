// Placeholder implementations — replaced by the leave-portal integration work.
// Keep the exported names and signatures; see ./feed.ts for the contract.
import type { FieldTrip, LeavePortalPresence } from './feed';

export async function isLeavePortalActiveImpl(_courseId: string): Promise<boolean> {
    return false;
}
export async function presenceAtImpl(_courseId: string, _batchId: string, _at: Date): Promise<Map<string, LeavePortalPresence>> {
    return new Map();
}
export async function leaveDaysImpl(_courseId: string, _ids: string[], _from: string, _to: string): Promise<Map<string, Set<string>>> {
    return new Map();
}
export async function fieldTripsImpl(_courseId: string, _ids: string[], _from: string, _to: string): Promise<FieldTrip[]> {
    return [];
}
