"use client";

import { Suspense } from "react";
import NoticeBoardView from "@/components/noticeBoard/board/NoticeBoardView";
import { TimelineSkeleton } from "@/components/noticeBoard/board/EventTimeline";

/** Staff notice board / program schedule. Viewing is open to all staff; edits need notice_board_manage. */
export default function NoticeBoardPage() {
    return (
        <Suspense fallback={<div className="mx-auto max-w-5xl pt-24"><TimelineSkeleton /></div>}>
            <NoticeBoardView />
        </Suspense>
    );
}
