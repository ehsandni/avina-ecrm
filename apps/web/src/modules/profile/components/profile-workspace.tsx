import { redirect } from 'next/navigation';
export function ProfileWorkspace() {
  return redirect('/workbench?tab=account');
}
