"use client";

export type PickableCourse = { id: string; name: string; active: boolean; enabled: boolean };

/** Tick which courses' students can see and borrow the book(s). */
export default function CoursePicker({
    courses,
    value,
    onChange,
}: {
    courses: PickableCourse[];
    value: string[];
    onChange: (ids: string[]) => void;
}) {
    // A closed course is listed only while a book is still linked to it.
    const shown = courses.filter((c) => c.active || value.includes(c.id));
    return (
        <fieldset>
            <legend className="text-sm font-medium text-slate-700 mb-1">কোন কোর্সে দেখাবে</legend>
            <div className="flex flex-wrap gap-2">
                {shown.map((c) => {
                    const checked = value.includes(c.id);
                    return (
                        <label
                            key={c.id}
                            className={`flex items-center gap-2 px-3 py-2 rounded-lg border text-sm cursor-pointer ${
                                checked ? "bg-emerald-50 border-emerald-300 text-emerald-900" : "bg-white border-slate-200 text-slate-600"
                            }`}
                        >
                            <input
                                type="checkbox"
                                checked={checked}
                                onChange={() => onChange(checked ? value.filter((id) => id !== c.id) : [...value, c.id])}
                                className="h-4 w-4 accent-emerald-600"
                            />
                            {c.name}
                            {!c.enabled && <span className="text-xs text-amber-700">(লাইব্রেরি বন্ধ)</span>}
                        </label>
                    );
                })}
            </div>
            {value.length === 0 && <p className="text-xs text-amber-700 mt-1">কোনো কোর্স টিক না দিলে কোনো স্টুডেন্ট বইটি দেখবে না।</p>}
        </fieldset>
    );
}
