import PublicCompetitionReport from "@/components/competitions/PublicCompetitionReport";

export const metadata = {
  title: "Competition Results",
  robots: { index: false, follow: false },
  referrer: "no-referrer" as const,
};

export default async function Page({ params }: { params: Promise<{ token: string }> }) {
  const { token } = await params;
  return <PublicCompetitionReport token={token} />;
}
