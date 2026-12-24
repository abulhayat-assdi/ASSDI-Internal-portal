import { NextRequest } from "next/server";
import { withCourseContext } from "@/lib/db";
import { getSessionUser, isTeacherOrAdmin } from "@/lib/auth";

export const dynamic = "force-dynamic";

/**
 * GET /api/sse/notifications
 * SSE stream — pushes pending feedback count + any other sidebar notifications
 * Replaces Firestore onSnapshot in feedbackService.subscribeToPendingFeedback
 */
export async function GET(request: NextRequest) {
    const user = await getSessionUser(request);
    if (!user || !isTeacherOrAdmin(user) || !user.courseId) {
        return new Response("Unauthorized", { status: 401 });
    }
    const courseId = user.courseId;

    const encoder = new TextEncoder();
    let intervalId: ReturnType<typeof setInterval>;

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
                    const data = await withCourseContext({ courseId, isSuperAdmin: false }, async (tx) => {
                        // Anonymized — no student identity, matching /api/feedback.
                        const pendingFeedback = await tx.feedback.findMany({
                            where: { courseId, isRead: false },
                            orderBy: { createdAt: "desc" },
                            select: {
                                id: true,
                                batchName: true,
                                category: true,
                                message: true,
                                rating: true,
                                isRead: true,
                                createdAt: true,
                            },
                        });

                        const pendingClasses = await tx.class.count({
                            where: { courseId, status: { in: ["PENDING", "REQUEST_TO_COMPLETE"] } },
                        });

                        return JSON.stringify({
                            pendingFeedback,
                            pendingFeedbackCount: pendingFeedback.length,
                            pendingClassesCount: pendingClasses,
                        });
                    });

                    // The client keeps what it has, so only changes are sent.
                    if (data === lastSent || request.signal.aborted) return;
                    controller.enqueue(encoder.encode(`event: feedback\ndata: ${data}\n\n`));
                    lastSent = data;
                } catch (err) {
                    console.error("[SSE Notifications] Error:", err);
                } finally {
                    sending = false;
                }
            };

            // Send immediately
            send();
            // Then every 10 seconds
            intervalId = setInterval(send, 10000);

            // Keep-alive ping every 25 seconds (prevents proxy timeouts)
            const pingId = setInterval(() => {
                controller.enqueue(encoder.encode(`: ping\n\n`));
            }, 25000);

            // Cleanup when client disconnects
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
            "X-Accel-Buffering": "no", // Disable Nginx buffering
        },
    });
}
