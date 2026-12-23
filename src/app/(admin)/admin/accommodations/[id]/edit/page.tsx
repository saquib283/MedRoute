import { PartnerHotelForm } from '@/components/accommodations/PartnerHotelForm';

export default async function AdminEditPartnerHotelPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const { id } = await params;
  return <PartnerHotelForm mode="edit" hotelId={id} />;
}

