import { NextRequest } from "next/server";
import { withCourseContext } from "@/lib/db";
import { getSessionUser, isAdmin } from "@/lib/auth";

export const dynamic = "force-dynamic";

/**
 * GET /api/sse/chat/threads
 * SSE stream for all chat threads (admin only).
 * Replaces Firestore subscribeToAllChatThreads in contactService.
 */
export async function GET(request: NextRequest) {
    const user = await getSessionUser(request);
    // Allow both admin and teacher (department messages) — students use single-thread SSE
    const isTeacherOrAdmin = user && (isAdmin(user) || user.role === "teacher");
    if (!user || !isTeacherOrAdmin || !user.courseId) {
        return new Response("Unauthorized", { status: 401 });
    }
    const courseId = user.courseId;

    const encoder = new TextEncoder();

    const stream = new ReadableStream({
        start(controller) {
            let sending = false;
            let lastSent = "";
            const send = async () => {
                // A slow answer must not pile up more queries behind it.
                if (sending || request.signal.aborted) return;
                sending = true;
                try {
                    // Fresh transaction per poll tick — this stream stays open
                    // for a long time, so a single transaction for its whole
                    // lifetime would hold a pooled connection indefinitely.
                    const threads = await withCourseContext({ courseId, isSuperAdmin: false }, async (tx) => {
                        const rows = await tx.chatThread.findMany({
                            where: { courseId },
                            orderBy: { lastMessageTime: "desc" },
                        });
                        // Fetch last sender per thread to support replied filter
                        // (one query for all threads, not one per thread).
                        const last = await tx.$queryRaw<{ thread_id: string; sender: string }[]>`
                            SELECT DISTINCT ON (thread_id) thread_id, sender
                            FROM chat_messages
                            WHERE course_id = ${courseId}
                            ORDER BY thread_id, created_at DESC`;
                        const senderOf = new Map(last.map((m) => [m.thread_id, m.sender]));
                        return rows.map((t) => ({ ...t, _lastSender: senderOf.get(t.id) ?? null }));
                    });

                    const data = JSON.stringify(
                        threads.map((t: any) => ({
                            studentUid: t.studentUid,
                            studentName: t.studentName,
                            studentEmail: t.studentEmail,
                            studentBatchName: t.studentBatchName,
                            studentRoll: t.studentRoll,
                            lastMessageText: t.lastMessageText,
                            lastMessageTime: t.lastMessageTime.toISOString(),
                            unreadCountAdmin: t.unreadCountAdmin,
                            unreadCountStudent: t.unreadCountStudent,
                            lastSender: t._lastSender,
                        }))
                    );

                    // The client keeps what it has, so only changes are sent.
                    if (data === lastSent || request.signal.aborted) return;
                    controller.enqueue(encoder.encode(`event: threads\ndata: ${data}\n\n`));
                    lastSent = data;
                } catch (err) {
                    console.error("[SSE Chat Threads] Error:", err);
                } finally {
                    sending = false;
                }
            };

            send();
            const intervalId = setInterval(send, 5000);

            const pingId = setInterval(() => {
                controller.enqueue(encoder.encode(`: ping\n\n`));
            }, 25000);

            request.signal.addEventListener("abort", () => {
                clearInterval(intervalId);
                clearInterval(pingId);
                controller.close();
            });
        },
    });

    return new Response(stream, {
        headers: {
            "Content-Type": "text/event-stream",
            "Cache-Control": "no-cache, no-transform",
            "Connection": "keep-alive",
            "X-Accel-Buffering": "no",
        },
    });
}
