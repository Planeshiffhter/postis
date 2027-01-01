import { notFound } from 'next/navigation';
import { PostisActivity } from '@gitroom/frontend/components/postis-prod/PostisActivity';
export const dynamic = 'force-dynamic';
export const metadata = { title: 'Postis activity' };
export default function Activity() {
  if (process.env.NEXT_PUBLIC_POSTIS_ACTIVITY !== 'true') notFound();
  return (
    <>
      {process.env.POSTIS_ENABLED_FEATURES?.split(',').some(
        (id) => id.trim() === 'R12-F01'
      ) && (
        <a className="mx-6 underline" href="/postis-prod/social-scheduler">
          Social scheduler
        </a>
      )}
      <PostisActivity />
    </>
  );
}
