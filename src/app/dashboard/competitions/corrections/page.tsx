import Link from "next/link";
import CorrectionReview from "@/components/competitions/CorrectionReview";

export default function CompetitionCorrectionsPage() {
  return (
    <div className="p-6 max-w-6xl mx-auto space-y-6">
      <div className="bg-white p-6 rounded-xl shadow-sm border border-slate-200">
        <div className="flex items-center gap-2 text-sm text-slate-500 mb-1">
          <Link href="/dashboard/competitions" className="hover:text-emerald-600 font-medium">Competitions</Link>
          <span>/</span>
          <span className="text-slate-700 font-medium">Correction Requests</span>
        </div>
        <h1 className="text-2xl font-bold text-slate-800">Correction Requests</h1>
        <p className="text-sm text-slate-500 mt-1">
          Requests from every form competition. Approving replaces the old answers with the requested ones.
        </p>
      </div>
      <CorrectionReview />
    </div>
  );
}
