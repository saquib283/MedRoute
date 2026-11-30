import { redirect } from 'next/navigation';

interface CaseSubRouteRedirectProps {
  params: Promise<{ id: string }>;
}

export default async function BillingRedirectPage({
  params,
}: CaseSubRouteRedirectProps) {
  const { id } = await params;
  redirect(`/manager/cases/${id}?tab=discharge_followup`);
}
