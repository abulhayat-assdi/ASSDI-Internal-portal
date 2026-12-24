"use client";

import { useRef, useState } from "react";
import Link from "next/link";
import imageCompression from "browser-image-compression";
import toast from "react-hot-toast";
import { useAuth } from "@/contexts/AuthContext";
import { useConfirm } from "@/contexts/ConfirmContext";
import { PhotoFace, PhotoZoom } from "@/components/ui/ProfilePhoto";
import { errorMessage, uploadForm } from "@/lib/uploads/client";

const PHOTO_URL = "/api/student/photo";

/** Small enough for a weak connection; drawing it again also drops the photo's location data. */
async function shrink(file: File): Promise<File> {
    try {
        const small = await imageCompression(file, {
            maxSizeMB: 0.2,
            maxWidthOrHeight: 900,
            initialQuality: 0.82,
            fileType: "image/jpeg",
            useWebWorker: false,
        });
        return new File([small], "photo.jpg", { type: "image/jpeg" });
    } catch {
        throw new Error("ছবিটি খোলা যাচ্ছে না। অন্য একটি JPG বা PNG ছবি দিন।");
    }
}

/**
 * The signed-in student's own photo. Clicking it shows the photo enlarged,
 * with buttons to upload, change or remove it.
 */
export default function MyPhoto({ className, name }: { className: string; name: string }) {
    const { userProfile, refreshProfile } = useAuth();
    const confirm = useConfirm();
    const input = useRef<HTMLInputElement>(null);
    const [open, setOpen] = useState(false);
    const [busy, setBusy] = useState<string | null>(null);
    const photo = userProfile?.profileImageUrl;

    const run = async (label: string, done: string, send: () => Promise<Response>) => {
        setBusy(label);
        try {
            const res = await send();
            if (!res.ok) throw new Error(await errorMessage(res, "কাজটি করা যায়নি। আবার চেষ্টা করুন।"));
            await refreshProfile();
            toast.success(done);
        } catch (e) {
            toast.error(e instanceof Error ? e.message : "কাজটি করা যায়নি। আবার চেষ্টা করুন।");
        } finally {
            setBusy(null);
        }
    };

    const upload = (file: File) =>
        run("আপলোড হচ্ছে…", "প্রোফাইল ছবি আপডেট হয়েছে।", async () => {
            const form = new FormData();
            form.append("file", await shrink(file));
            return uploadForm(PHOTO_URL, form, { retryFinal: true });
        });

    const remove = async () => {
        const ok = await confirm({
            title: "ছবি মুছবেন?",
            message: "আপনার প্রোফাইল ছবিটি মুছে যাবে।",
            confirmText: "হ্যাঁ, মুছুন",
            variant: "danger",
        });
        if (ok) await run("মোছা হচ্ছে…", "ছবি মুছে ফেলা হয়েছে।", () => fetch(PHOTO_URL, { method: "DELETE" }));
    };

    const button = "min-h-11 rounded-xl px-4 py-2 text-sm font-semibold disabled:opacity-60";
    return (
        <>
            <button
                type="button"
                onClick={() => setOpen(true)}
                aria-label="আমার প্রোফাইল ছবি"
                title="প্রোফাইল ছবি দেখুন বা বদলান"
                className="relative shrink-0 rounded-full transition hover:opacity-90 focus:outline-none focus-visible:ring-2 focus-visible:ring-emerald-500"
            >
                <PhotoFace photo={photo} name={name} className={className} />
                {!photo && (
                    <span className="absolute -bottom-0.5 -right-0.5 flex h-4 w-4 items-center justify-center rounded-full border border-white bg-blue-600 text-xs font-bold leading-none text-white">
                        +
                    </span>
                )}
            </button>
            <input
                ref={input}
                type="file"
                accept="image/jpeg,image/png,image/webp"
                className="hidden"
                onChange={(e) => {
                    const file = e.target.files?.[0];
                    e.target.value = "";
                    if (file) void upload(file);
                }}
            />
            {open && (
                <PhotoZoom
                    photo={photo}
                    name={name}
                    caption={
                        userProfile?.studentBatchName
                            ? `${userProfile.studentBatchName} · রোল ${userProfile.studentRoll ?? ""}`
                            : undefined
                    }
                    onClose={() => setOpen(false)}
                >
                    <button
                        type="button"
                        disabled={!!busy}
                        onClick={() => input.current?.click()}
                        className={`${button} bg-emerald-600 text-white hover:bg-emerald-700`}
                    >
                        {busy ?? (photo ? "ছবি বদলান" : "ছবি আপলোড করুন")}
                    </button>
                    {photo && (
                        <button
                            type="button"
                            disabled={!!busy}
                            onClick={remove}
                            className={`${button} bg-white text-red-600 hover:bg-red-50`}
                        >
                            মুছুন
                        </button>
                    )}
                    <Link
                        href="/student-dashboard/profile"
                        onClick={() => setOpen(false)}
                        className={`${button} flex items-center bg-white text-slate-700 hover:bg-slate-100`}
                    >
                        আমার প্রোফাইল
                    </Link>
                </PhotoZoom>
            )}
        </>
    );
}
