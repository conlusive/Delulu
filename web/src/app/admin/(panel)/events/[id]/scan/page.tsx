import { notFound, redirect } from "next/navigation";

/** The door moved out of the management panel; old links keep working. */
export default async function OldScanPage({ params }: PageProps<"/admin/events/[id]/scan">) {
  const { id } = await params;
  if (!/^[1-9]\d{0,9}$/.test(id)) notFound();
  redirect(`/admin/scan/${id}`);
}
