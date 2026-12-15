import { redirect } from "next/navigation";

// This address only ever worked for signed-in users. Staff use the dashboard;
// everyone else gets the share link (/competitions/public/[token]).
export default async function Page({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  redirect(`/dashboard/competitions/${id}/report`);
}
