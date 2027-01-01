import { notFound } from 'next/navigation';
import { SceneWorkspace } from '@gitroom/frontend/components/postis-prod/SceneWorkspace';
export const dynamic = 'force-dynamic';
export default function Page() {
  if (
    !process.env.POSTIS_ENABLED_FEATURES?.split(',').some(
      (id) => id.trim() === 'R12-F03'
    )
  )
    notFound();
  return <SceneWorkspace />;
}
