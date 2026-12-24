"use client";

import type {
    ActionItemDTO, ApplyTemplateInput, CategoryInput, CompleteMeetingInput, ConflictCheckInput, ConflictDTO,
    MinutesInput, NoticeCategoryDTO, NoticeEventDTO, NoticeEventDetailDTO, NoticeEventInput, NoticeScope,
    StaffDTO, TemplateInput, TimelineTemplateDTO, UploadedFileDTO,
} from "@/lib/noticeBoard/types";

import { uploadForm } from "@/lib/uploads/client";

const BASE = "/api/dashboard/notice-board";

export class NoticeBoardError extends Error {
    constructor(message: string, public status: number) {
        super(message);
    }
}

async function call<T>(path: string, init?: RequestInit): Promise<T> {
    const res = init?.body instanceof FormData
        ? await uploadForm(`${BASE}${path}`, init.body)
        : await fetch(`${BASE}${path}`, {
              credentials: "include",
              ...init,
              headers: { "Content-Type": "application/json", ...(init?.headers ?? {}) },
          });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) throw new NoticeBoardError(data?.error || "Something went wrong. Please try again.", res.status);
    return data as T;
}

const json = (body: unknown) => JSON.stringify(body);

export interface EventFilters {
    from?: string;
    to?: string;
    categoryId?: string;
    batchId?: string;
    q?: string;
    scope?: NoticeScope;
    mine?: boolean;
}

export interface NoticeBoardMeta {
    canManage: boolean;
    categories: NoticeCategoryDTO[];
    batches: { id: string; name: string; status: string }[];
    me: { id: string };
}

export const noticeBoardApi = {
    meta: () => call<NoticeBoardMeta>("/meta"),
    staff: () => call<{ staff: StaffDTO[] }>("/staff"),

    listEvents: (f: EventFilters = {}) => {
        const p = new URLSearchParams();
        for (const [k, v] of Object.entries(f)) if (v !== undefined && v !== "" && v !== false) p.set(k, v === true ? "1" : String(v));
        const qs = p.toString();
        return call<{ events: NoticeEventDTO[] }>(`/events${qs ? `?${qs}` : ""}`);
    },
    getEvent: (id: string) => call<{ event: NoticeEventDetailDTO }>(`/events/${id}`),
    createEvent: (input: NoticeEventInput) => call<{ event: NoticeEventDTO; created?: number }>("/events", { method: "POST", body: json(input) }),
    updateEvent: (id: string, input: Partial<NoticeEventInput> & { applyToSeries?: "this" | "following" }) =>
        call<{ event: NoticeEventDTO }>(`/events/${id}`, { method: "PATCH", body: json(input) }),
    deleteEvent: (id: string, series: "this" | "following" = "this") => call<{ ok: true }>(`/events/${id}?series=${series}`, { method: "DELETE" }),
    pin: (id: string, pinned: boolean) => call<{ event: NoticeEventDTO }>(`/events/${id}/pin`, { method: "POST", body: json({ pinned }) }),
    duplicate: (id: string) => call<{ event: NoticeEventDTO }>(`/events/${id}/duplicate`, { method: "POST" }),
    complete: (id: string, input: CompleteMeetingInput) => call<{ event: NoticeEventDTO }>(`/events/${id}/complete`, { method: "POST", body: json(input) }),
    cancel: (id: string, reason: string) => call<{ event: NoticeEventDTO }>(`/events/${id}/cancel`, { method: "POST", body: json({ reason }) }),
    reopen: (id: string) => call<{ event: NoticeEventDTO }>(`/events/${id}/reopen`, { method: "POST" }),
    saveMinutes: (id: string, input: MinutesInput) => call<{ event: NoticeEventDTO }>(`/events/${id}/minutes`, { method: "PUT", body: json(input) }),
    icsUrl: (id: string) => `${BASE}/events/${id}/ics`,

    setActionItemDone: (id: string, done: boolean) => call<{ item: ActionItemDTO }>(`/action-items/${id}`, { method: "PATCH", body: json({ done }) }),
    myTasks: () => call<{ items: ActionItemDTO[] }>("/my-tasks"),

    conflicts: (input: ConflictCheckInput) => call<{ conflicts: ConflictDTO[] }>("/conflicts", { method: "POST", body: json(input) }),

    upload: (file: File) => {
        const fd = new FormData();
        fd.append("file", file);
        return call<{ attachment: UploadedFileDTO }>("/attachments", { method: "POST", body: fd });
    },

    categories: (all = false) => call<{ categories: NoticeCategoryDTO[] }>(`/categories${all ? "?all=1" : ""}`),
    createCategory: (input: CategoryInput) => call<{ category: NoticeCategoryDTO }>("/categories", { method: "POST", body: json(input) }),
    updateCategory: (id: string, input: Partial<CategoryInput> & { archived?: boolean }) =>
        call<{ category: NoticeCategoryDTO }>(`/categories/${id}`, { method: "PATCH", body: json(input) }),
    reorderCategories: (ids: string[]) => call<{ ok: true }>("/categories/reorder", { method: "POST", body: json({ ids }) }),

    templates: () => call<{ templates: TimelineTemplateDTO[] }>("/templates"),
    createTemplate: (input: TemplateInput) => call<{ template: TimelineTemplateDTO }>("/templates", { method: "POST", body: json(input) }),
    updateTemplate: (id: string, input: Partial<TemplateInput>) => call<{ template: TimelineTemplateDTO }>(`/templates/${id}`, { method: "PATCH", body: json(input) }),
    deleteTemplate: (id: string) => call<{ ok: true }>(`/templates/${id}`, { method: "DELETE" }),
    applyTemplate: (id: string, input: ApplyTemplateInput) => call<{ events: NoticeEventDTO[] }>(`/templates/${id}/apply`, { method: "POST", body: json(input) }),
};
