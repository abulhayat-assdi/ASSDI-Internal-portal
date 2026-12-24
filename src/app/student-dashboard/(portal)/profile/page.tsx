"use client";

import { useState, useEffect, useCallback } from "react";
import Image from "next/image";
import { useAuth } from "@/contexts/AuthContext";
import { StudentBatchInfo } from "@/services/batchInfoService";
import {
    submitUpdateRequest,
    getMyUpdateRequests,
    confirmMyName,
    StudentUpdateRequest,
} from "@/services/studentUpdateService";
import { currentlyDoingLabel, CURRENTLY_DOING_OPTIONS } from "@/lib/currentlyDoing";
import {
    STUDENT_EDITABLE_FIELDS,
    StudentEditableField,
    FIELD_LABELS,
    BLOOD_GROUPS,
    TSHIRT_SIZES,
    currentFieldValue,
    isEnglishName,
    tidyName,
} from "@/lib/studentProfileFields";

function toDriveImg(url: string): string {
    if (url && url.includes("drive.google.com") && url.includes("/d/")) {
        const id = url.split("/d/")[1].split("/")[0];
        return `https://drive.google.com/thumbnail?id=${id}&sz=w400`;
    }
    return url;
}

type FormState = Record<StudentEditableField, string>;

type FieldDef = {
    key: StudentEditableField;
    type?: "text" | "tel" | "email" | "date" | "number" | "textarea";
    options?: { value: string; label: string }[];
    placeholder?: string;
    wide?: boolean;
};

const SECTIONS: { title: string; fields: FieldDef[] }[] = [
    {
        title: "Basic Information",
        fields: [
            { key: "name", placeholder: "e.g. Md. Abdullah Al Mamun", wide: true },
            { key: "phone", type: "tel", placeholder: "01XXXXXXXXX" },
            { key: "dob", type: "date" },
            { key: "bloodGroup", options: BLOOD_GROUPS.map((g) => ({ value: g, label: g })) },
            { key: "category", options: [{ value: "Alim", label: "Alim" }, { value: "General", label: "General" }] },
            { key: "educationalDegree", placeholder: "e.g. HSC, BBA, BSc" },
            { key: "address", placeholder: "Current address" },
        ],
    },
    {
        title: "Personal & Family",
        fields: [
            { key: "email", type: "email", placeholder: "your@email.com" },
            { key: "nidBirthNo", placeholder: "NID or Birth Cert number" },
            { key: "fatherName", placeholder: "Father's full name" },
            { key: "motherName", placeholder: "Mother's full name" },
            { key: "permanentAddress", placeholder: "Village / Thana / District", wide: true },
            { key: "guardianName", placeholder: "Emergency contact name" },
            { key: "guardianPhone", type: "tel", placeholder: "01XXXXXXXXX" },
            { key: "guardianEmail", type: "email", placeholder: "guardian@example.com (optional)" },
        ],
    },
    {
        title: "Education",
        fields: [
            { key: "lastInstitute", placeholder: "School / College / University name" },
            { key: "latestDegree", placeholder: "e.g. Dakhil, HSC, B.Sc" },
            { key: "gpaResult", placeholder: "e.g. 5.00, A+" },
        ],
    },
    {
        title: "Location",
        fields: [
            { key: "currentDistrict", placeholder: "District you currently live in" },
            { key: "homeDistrict", placeholder: "Your home district" },
        ],
    },
    {
        title: "Course & Work",
        fields: [
            {
                key: "courseStatus",
                options: [
                    { value: "Running", label: "Running" },
                    { value: "Completed", label: "Completed" },
                    { value: "Incomplete", label: "Incomplete" },
                ],
            },
            { key: "tShirtSize", options: TSHIRT_SIZES.map((s) => ({ value: s, label: s })) },
            {
                key: "currentlyDoing",
                options: CURRENTLY_DOING_OPTIONS,
            },
            { key: "companyName", placeholder: "Where you work" },
            { key: "designation", placeholder: "Your position, e.g. Sales Officer" },
            { key: "businessName", placeholder: "Your business name (if any)" },
            { key: "businessType", placeholder: "e.g. Clothing, Food" },
            { key: "salary", type: "number", placeholder: "e.g. 25000" },
            { key: "courseGoal", type: "textarea", placeholder: "What do you want to achieve from this course?", wide: true },
        ],
    },
];

function formFrom(student: StudentBatchInfo | null, pending?: StudentUpdateRequest | null): FormState {
    const s = (student ?? {}) as unknown as Record<string, unknown>;
    const out = {} as FormState;
    for (const k of STUDENT_EDITABLE_FIELDS) {
        out[k] = pending?.proposedChanges?.[k] ?? currentFieldValue(s, k);
    }
    return out;
}

function valueLabel(key: string, v: unknown): string {
    if (v == null || v === "") return "—";
    if (key === "currentlyDoing") return currentlyDoingLabel(v) || String(v);
    return String(v);
}

export default function StudentProfilePage() {
    const { userProfile, loading } = useAuth();
    const [studentData, setStudentData] = useState<StudentBatchInfo | null>(null);
    const [requests, setRequests] = useState<StudentUpdateRequest[]>([]);
    const [fetching, setFetching] = useState(true);
    const [isEditing, setIsEditing] = useState(false);
    const [submitting, setSubmitting] = useState(false);
    const [notice, setNotice] = useState("");
    const [error, setError] = useState("");
    const [form, setForm] = useState<FormState>(() => formFrom(null));

    // English-name prompt
    const [namePromptOpen, setNamePromptOpen] = useState(false);
    const [nameInput, setNameInput] = useState("");
    const [nameBusy, setNameBusy] = useState(false);
    const [nameError, setNameError] = useState("");

    const pending = requests.find((r) => r.status === "pending") ?? null;
    const latestReviewed = requests.find((r) => r.status !== "pending") ?? null;
    const nameNeeded = !!studentData && !studentData.nameConfirmedAt && !(pending && "name" in (pending.proposedChanges || {}));

    const load = useCallback(async () => {
        try {
            const [res, mine] = await Promise.all([fetch("/api/student/profile", { cache: "no-store" }), getMyUpdateRequests()]);
            if (res.ok) {
                const match = (await res.json()) as StudentBatchInfo;
                const myPending = mine.find((r) => r.status === "pending") ?? null;
                setStudentData(match);
                setRequests(mine);
                setForm(formFrom(match, myPending));
                return { match, myPending };
            }
        } catch (err) {
            console.error("Failed to fetch profile data:", err);
        } finally {
            setFetching(false);
        }
        return null;
    }, []);

    useEffect(() => {
        if (loading) return;
        load().then((r) => {
            if (!r) return;
            const askName = !r.match.nameConfirmedAt && !(r.myPending && "name" in (r.myPending.proposedChanges || {}));
            if (askName) {
                setNameInput(isEnglishName(r.match.name) ? r.match.name : "");
                setNamePromptOpen(true);
            }
        });
    }, [loading, load]);

    const handleChange = (field: StudentEditableField, value: string) => {
        setForm((prev) => ({ ...prev, [field]: value }));
    };

    const handleSubmitRequest = async (e: React.FormEvent) => {
        e.preventDefault();
        setError("");
        setNotice("");
        if (form.name && !isEnglishName(form.name)) {
            setError("নাম ইংরেজি অক্ষরে লিখুন (যেমন: Md. Abdullah Al Mamun)।");
            return;
        }
        setSubmitting(true);
        try {
            // The server compares with the stored values and keeps only real changes.
            await submitUpdateRequest(form);
            await load();
            setIsEditing(false);
            setNotice("আপডেট রিকোয়েস্ট পাঠানো হয়েছে! Admin approve করলে আপনার তথ্য সব জায়গায় আপডেট হয়ে যাবে।");
        } catch (err) {
            setError(err instanceof Error ? err.message : "Failed to submit. Please try again.");
        } finally {
            setSubmitting(false);
        }
    };

    const nameTrim = tidyName(nameInput);
    const nameIsCurrent = !!studentData && nameTrim === tidyName(studentData.name);

    const handleNameSubmit = async () => {
        setNameError("");
        if (!isEnglishName(nameTrim)) {
            setNameError("নাম ইংরেজি অক্ষরে লিখুন (A-Z), যেমন: Md. Abdullah Al Mamun");
            return;
        }
        setNameBusy(true);
        try {
            if (nameIsCurrent) {
                await confirmMyName();
                setNotice("ধন্যবাদ! আপনার নাম নিশ্চিত করা হয়েছে।");
            } else {
                await submitUpdateRequest({ name: nameTrim });
                setNotice("নাম সংশোধনের রিকোয়েস্ট পাঠানো হয়েছে। Admin approve করলে পুরো পোর্টালে আপনার নাম আপডেট হয়ে যাবে।");
            }
            await load();
            setNamePromptOpen(false);
        } catch (err) {
            setNameError(err instanceof Error ? err.message : "Something went wrong.");
        } finally {
            setNameBusy(false);
        }
    };

    if (loading || fetching) {
        return (
            <div className="flex items-center justify-center p-12">
                <div className="inline-block animate-spin rounded-full h-8 w-8 border-b-2 border-[#059669]" />
            </div>
        );
    }

    const Field = ({ label, value }: { label: string; value?: React.ReactNode }) => (
        <div>
            <p className="text-xs font-bold text-gray-400 uppercase tracking-widest mb-1">{label}</p>
            <p className="text-sm font-semibold text-gray-800 break-words">{value || <span className="text-gray-300 font-normal italic">Not set</span>}</p>
        </div>
    );

    const SectionTitle = ({ title }: { title: string }) => (
        <div className="col-span-full pt-2 pb-1 border-b border-gray-100">
            <p className="text-xs font-bold text-emerald-600 uppercase tracking-widest">{title}</p>
        </div>
    );

    const inputCls = "block w-full py-2.5 px-4 border border-gray-200 rounded-xl bg-gray-50 focus:bg-white focus:border-[#059669] focus:ring-1 focus:ring-[#059669] outline-none text-sm transition-all";
    const labelCls = "block text-sm font-semibold text-gray-700 mb-1.5";

    const renderInput = (f: FieldDef) => {
        const value = form[f.key] ?? "";
        const onChange = (v: string) => handleChange(f.key, v);
        if (f.options) {
            return (
                <select value={value} onChange={(e) => onChange(e.target.value)} className={`${inputCls} ${f.key === "bloodGroup" ? "font-semibold text-red-600" : ""}`}>
                    <option value="">Select option</option>
                    {f.options.map((o) => (
                        <option key={o.value} value={o.value}>{o.label}</option>
                    ))}
                </select>
            );
        }
        if (f.type === "textarea") {
            return <textarea value={value} onChange={(e) => onChange(e.target.value)} className={`${inputCls} resize-none`} rows={3} placeholder={f.placeholder} />;
        }
        return <input type={f.type ?? "text"} value={value} onChange={(e) => onChange(e.target.value)} className={inputCls} placeholder={f.placeholder} />;
    };

    return (
        <div className="space-y-4 sm:space-y-6 animate-in fade-in duration-500 max-w-3xl mx-auto pb-4 sm:pb-12">
            {/* Header */}
            <div className="flex items-center gap-3">
                <div className="w-1 h-10 bg-[#059669] rounded-full" />
                <div>
                    <h1 className="text-2xl sm:text-3xl font-bold text-[#1f2937]">My Profile</h1>
                    <p className="text-[#6b7280] mt-1">View your batch information and submit correction requests.</p>
                </div>
            </div>

            {/* English name reminder (when the prompt was closed) */}
            {nameNeeded && !namePromptOpen && (
                <div className="p-4 sm:p-5 bg-amber-50 border border-amber-200 rounded-2xl flex flex-col sm:flex-row sm:items-center gap-3 justify-between">
                    <div>
                        <h3 className="font-bold text-amber-900">Edit your correct name</h3>
                        <p className="text-amber-800 text-sm mt-0.5">আপনার পুরো নাম ইংরেজিতে সঠিকভাবে লিখুন — সার্টিফিকেট ও সব রেকর্ডে এই নামই ব্যবহার হবে।</p>
                    </div>
                    <button
                        onClick={() => { setNameInput(studentData && isEnglishName(studentData.name) ? studentData.name : ""); setNameError(""); setNamePromptOpen(true); }}
                        className="px-4 py-2.5 bg-amber-600 text-white text-sm font-bold rounded-xl hover:bg-amber-700 shrink-0"
                    >
                        Edit Name
                    </button>
                </div>
            )}

            {/* Profile Card */}
            <div className="bg-white rounded-2xl shadow-sm border border-gray-100 overflow-hidden">
                <div className="bg-gradient-to-r from-[#1e3a5f] to-[#2d5278] p-4 sm:p-6 text-white flex items-center justify-between gap-4">
                    <div className="flex items-center gap-3 sm:gap-5 min-w-0">
                        <div className="w-14 h-14 sm:w-16 sm:h-16 shrink-0 rounded-full bg-white/20 border-2 border-white/40 flex items-center justify-center text-3xl font-black shadow-inner overflow-hidden relative">
                            {userProfile?.profileImageUrl ? (
                                <Image src={toDriveImg(userProfile.profileImageUrl)} alt={userProfile.displayName || ""} fill sizes="64px" className="object-cover" />
                            ) : (
                                (studentData?.name || userProfile?.displayName)?.charAt(0).toUpperCase() || "?"
                            )}
                        </div>
                        <div className="min-w-0">
                            <h2 className="text-xl sm:text-2xl font-bold no-gradient text-white break-words">{studentData?.name || userProfile?.displayName}</h2>
                            <p className="text-blue-200 text-sm mt-0.5 no-gradient break-all">{userProfile?.email}</p>
                            <p className="sm:hidden text-blue-100 text-xs font-semibold mt-1 no-gradient">
                                Batch {userProfile?.studentBatchName} · Roll {userProfile?.studentRoll}
                            </p>
                        </div>
                    </div>
                    <div className="text-right hidden sm:block shrink-0">
                        <p className="text-xs font-semibold text-blue-300 uppercase tracking-widest">Batch</p>
                        <p className="text-xl font-bold text-white mt-0.5">{userProfile?.studentBatchName}</p>
                        <p className="text-blue-200 text-sm">Roll: {userProfile?.studentRoll}</p>
                    </div>
                </div>

                <div className="p-4 sm:p-6 grid grid-cols-2 sm:grid-cols-3 gap-x-4 sm:gap-x-6 gap-y-4 sm:gap-y-5">
                    <SectionTitle title="Basic Information" />
                    <Field label="Name" value={studentData?.name} />
                    <Field label="Phone" value={studentData?.phone} />
                    <Field label="Date of Birth" value={studentData?.dob} />
                    <Field label="Blood Group" value={studentData?.bloodGroup ? <span className="text-red-600 font-bold">{studentData.bloodGroup}</span> : undefined} />
                    <Field label="Category" value={studentData?.category as string} />
                    <Field label="Educational Degree" value={studentData?.educationalDegree} />
                    <Field label="Address" value={studentData?.address} />

                    <SectionTitle title="Personal & Family" />
                    <Field label="Email" value={studentData?.email} />
                    <Field label="NID / Birth Certificate No" value={studentData?.nidBirthNo} />
                    <Field label="Father's Name" value={studentData?.fatherName} />
                    <Field label="Mother's Name" value={studentData?.motherName} />
                    <Field label="Permanent Address" value={studentData?.permanentAddress} />
                    <Field label="Guardian Name" value={studentData?.guardianName} />
                    <Field label="Guardian Phone" value={studentData?.guardianPhone} />
                    <Field label="Guardian Email" value={studentData?.guardianEmail} />

                    <SectionTitle title="Education" />
                    <Field label="Last Institute" value={studentData?.lastInstitute} />
                    <Field label="Latest Degree" value={studentData?.latestDegree} />
                    <Field label="GPA / Result" value={studentData?.gpaResult} />

                    <SectionTitle title="Location" />
                    <Field label="Current District" value={studentData?.currentDistrict} />
                    <Field label="Home District" value={studentData?.homeDistrict} />

                    <SectionTitle title="Course & Work" />
                    <Field label="Course Status" value={studentData?.courseStatus as string} />
                    <Field label="T-Shirt Size" value={studentData?.tShirtSize} />
                    <Field label="Currently Doing" value={currentlyDoingLabel(studentData?.currentlyDoing)} />
                    <Field label="Company Name" value={studentData?.companyName} />
                    <Field label="Designation" value={studentData?.designation} />
                    <Field label="Business Name" value={studentData?.businessName} />
                    <Field label="Business Type" value={studentData?.businessType} />
                    <Field label="Salary / Income" value={studentData?.salary ? `৳ ${Number(studentData.salary).toLocaleString()}` : undefined} />
                    <div className="col-span-full">
                        <Field label="Course Goal" value={studentData?.courseGoal} />
                    </div>
                </div>
            </div>

            {notice && (
                <div className="p-5 bg-emerald-50 border border-emerald-200 rounded-2xl flex items-start gap-4 animate-in fade-in zoom-in duration-300">
                    <div className="w-10 h-10 bg-emerald-100 rounded-full flex items-center justify-center shrink-0">
                        <svg className="w-5 h-5 text-emerald-600" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                            <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M5 13l4 4L19 7" />
                        </svg>
                    </div>
                    <p className="text-emerald-800 text-sm font-semibold pt-2">{notice}</p>
                </div>
            )}

            {/* Pending request */}
            {pending && (
                <div className="bg-white rounded-2xl shadow-sm border border-amber-200 overflow-hidden">
                    <div className="px-4 sm:px-6 py-3 bg-amber-50 border-b border-amber-100">
                        <h3 className="font-bold text-amber-900">Waiting for admin approval</h3>
                        <p className="text-xs text-amber-800 mt-0.5">
                            পাঠানো হয়েছে {new Date(pending.submittedAt).toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric" })} — চাইলে আবার Edit করে আরও পরিবর্তন যোগ করতে পারবেন।
                        </p>
                    </div>
                    <div className="p-4 sm:p-6 space-y-2">
                        {Object.entries(pending.proposedChanges || {}).map(([k, v]) => (
                            <div key={k} className="text-sm flex flex-wrap gap-x-2">
                                <span className="font-semibold text-gray-600 w-40 shrink-0">{FIELD_LABELS[k as StudentEditableField] ?? k}</span>
                                <span className="text-gray-400 line-through">{valueLabel(k, pending.currentData?.[k])}</span>
                                <span className="text-gray-400">→</span>
                                <span className="text-emerald-700 font-semibold break-words">{valueLabel(k, v)}</span>
                            </div>
                        ))}
                    </div>
                </div>
            )}

            {/* Last decision */}
            {!pending && latestReviewed?.status === "rejected" && (
                <div className="p-4 bg-red-50 border border-red-200 rounded-2xl text-sm text-red-800">
                    <span className="font-bold">আপনার শেষ রিকোয়েস্টটি গ্রহণ করা হয়নি।</span>
                    {latestReviewed.adminNote ? <> Admin note: {latestReviewed.adminNote}</> : null}
                </div>
            )}

            {/* Edit request section */}
            <div className="bg-white rounded-2xl shadow-sm border border-gray-100 overflow-hidden">
                <div className="p-4 sm:p-6 border-b border-gray-100 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                    <div>
                        <h3 className="text-lg font-bold text-gray-900">Request Profile Correction</h3>
                        <p className="text-sm text-gray-500 mt-1">
                            রোল নম্বর ছাড়া সব তথ্য যেকোনো সময় সংশোধনের রিকোয়েস্ট পাঠাতে পারবেন। Admin approve করলে সব জায়গায় আপডেট হবে।
                        </p>
                    </div>
                    {!isEditing && (
                        <button
                            onClick={() => { setForm(formFrom(studentData, pending)); setIsEditing(true); setNotice(""); }}
                            className="flex items-center justify-center gap-2 px-4 py-3 sm:py-2.5 bg-[#059669] text-white text-sm font-bold rounded-xl hover:bg-[#047857] transition-colors shadow-sm shrink-0"
                        >
                            <svg className="w-4 h-4" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M11 5H6a2 2 0 00-2 2v11a2 2 0 002 2h11a2 2 0 002-2v-5m-1.414-9.414a2 2 0 112.828 2.828L11.828 15H9v-2.828l8.586-8.586z" />
                            </svg>
                            Edit Information
                        </button>
                    )}
                </div>

                {isEditing && (
                    <form onSubmit={handleSubmitRequest} className="p-4 sm:p-6 space-y-6 sm:space-y-8">
                        {error && (
                            <div className="p-4 bg-red-50 text-red-700 rounded-xl border border-red-100 text-sm font-medium">{error}</div>
                        )}

                        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 sm:gap-5">
                            <div>
                                <label className={labelCls}>Batch</label>
                                <input value={userProfile?.studentBatchName ?? ""} disabled className={`${inputCls} opacity-60 cursor-not-allowed`} />
                            </div>
                            <div>
                                <label className={labelCls}>Roll (পরিবর্তন করা যাবে না)</label>
                                <input value={userProfile?.studentRoll ?? ""} disabled className={`${inputCls} opacity-60 cursor-not-allowed`} />
                            </div>
                        </div>

                        {SECTIONS.map((section) => (
                            <div key={section.title}>
                                <p className="text-xs font-bold text-emerald-600 uppercase tracking-widest mb-4 pb-2 border-b border-gray-100">{section.title}</p>
                                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 sm:gap-5">
                                    {section.fields.map((f) => (
                                        <div key={f.key} className={f.wide ? "sm:col-span-2" : undefined}>
                                            <label className={labelCls}>{FIELD_LABELS[f.key]}</label>
                                            {renderInput(f)}
                                            {f.key === "name" && form.name && !isEnglishName(form.name) && (
                                                <p className="text-xs text-red-600 mt-1">শুধু ইংরেজি অক্ষর (A-Z), স্পেস, ডট ও হাইফেন ব্যবহার করুন।</p>
                                            )}
                                        </div>
                                    ))}
                                </div>
                            </div>
                        ))}

                        <div className="flex flex-col-reverse sm:flex-row sm:items-center gap-3 pt-2">
                            <button
                                type="submit"
                                disabled={submitting}
                                className={`px-6 py-3 text-white font-bold text-sm rounded-xl shadow-sm transition-all ${submitting ? "bg-gray-400 cursor-not-allowed" : "bg-[#059669] hover:bg-[#047857]"}`}
                            >
                                {submitting ? "Submitting..." : "Submit Correction Request"}
                            </button>
                            <button
                                type="button"
                                onClick={() => { setIsEditing(false); setError(""); }}
                                className="px-6 py-3 text-gray-600 bg-gray-100 font-semibold text-sm rounded-xl hover:bg-gray-200 transition-all"
                            >
                                Cancel
                            </button>
                        </div>
                    </form>
                )}
            </div>

            {/* English name prompt */}
            {namePromptOpen && studentData && (
                <div className="fixed inset-0 z-[60] flex items-center justify-center p-4 bg-black/50 backdrop-blur-sm">
                    <div className="bg-white rounded-2xl shadow-2xl w-full max-w-md overflow-hidden animate-in fade-in zoom-in duration-200">
                        <div className="p-5 bg-gradient-to-r from-[#059669] to-[#10b981] text-white">
                            <h2 className="text-lg font-bold no-gradient text-white">Edit your correct name</h2>
                            <p className="text-sm text-emerald-50 mt-1 no-gradient">আপনার পুরো নাম ইংরেজিতে লিখুন। সার্টিফিকেট ও পোর্টালের সব জায়গায় এই নামই দেখাবে।</p>
                        </div>
                        <div className="p-5 space-y-4">
                            <div className="text-xs text-gray-500">
                                বর্তমান নাম: <span className="font-semibold text-gray-800">{studentData.name}</span>
                            </div>
                            <div>
                                <label className={labelCls}>Full name (English)</label>
                                <input
                                    autoFocus
                                    value={nameInput}
                                    onChange={(e) => { setNameInput(e.target.value); setNameError(""); }}
                                    onKeyDown={(e) => { if (e.key === "Enter") handleNameSubmit(); }}
                                    className={inputCls}
                                    placeholder="e.g. Md. Abdullah Al Mamun"
                                />
                                {nameInput && !isEnglishName(nameInput) && (
                                    <p className="text-xs text-red-600 mt-1">শুধু ইংরেজি অক্ষর (A-Z), স্পেস, ডট ও হাইফেন ব্যবহার করুন।</p>
                                )}
                                {nameError && <p className="text-xs text-red-600 mt-1">{nameError}</p>}
                            </div>
                            <p className="text-xs text-gray-500">
                                {nameIsCurrent
                                    ? "এই নামটি সঠিক হলে নিশ্চিত করুন।"
                                    : "নাম পরিবর্তন হলে Admin approve করার পর সব জায়গায় আপডেট হবে।"}
                            </p>
                            <div className="flex flex-col-reverse sm:flex-row gap-2 sm:justify-end">
                                <button onClick={() => setNamePromptOpen(false)} className="px-4 py-2.5 text-sm font-semibold text-gray-600 bg-gray-100 rounded-xl hover:bg-gray-200">
                                    পরে করব
                                </button>
                                <button
                                    onClick={handleNameSubmit}
                                    disabled={nameBusy || !isEnglishName(nameInput)}
                                    className="px-5 py-2.5 text-sm font-bold text-white bg-[#059669] rounded-xl hover:bg-[#047857] disabled:opacity-50"
                                >
                                    {nameBusy ? "Saving..." : nameIsCurrent ? "হ্যাঁ, এটাই সঠিক" : "Submit Name"}
                                </button>
                            </div>
                        </div>
                    </div>
                </div>
            )}
        </div>
    );
}
