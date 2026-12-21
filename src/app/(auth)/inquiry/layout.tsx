import type { Metadata } from 'next';

export const metadata: Metadata = {
  title: 'Free Medical Opinion & Estimate — Afzal Healthcare',
  description:
    'Request a specialist review and itemized treatment cost estimate across JCI/NABH accredited hospitals in India.',
};

export default function InquiryLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  return children;
}
