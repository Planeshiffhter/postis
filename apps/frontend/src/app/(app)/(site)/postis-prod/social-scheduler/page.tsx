import { notFound } from 'next/navigation';
import { ScheduleWorkspace } from '@gitroom/frontend/components/postis-prod/ScheduleWorkspace';
export const dynamic = 'force-dynamic';
export default function Page() {
  if (
    !process.env.POSTIS_ENABLED_FEATURES?.split(',').some(
      (id) => id.trim() === 'R12-F01'
    )
  )
    notFound();
  return <ScheduleWorkspace />;
}
