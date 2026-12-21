import { notFound } from 'next/navigation';
import { PostisActivity } from '@gitroom/frontend/components/postis-prod/PostisActivity';
export const dynamic = 'force-dynamic';
export const metadata = { title: 'Postis activity' };
export default function Activity() {
  if (process.env.NEXT_PUBLIC_POSTIS_ACTIVITY !== 'true') notFound();
  return <PostisActivity />;
}
