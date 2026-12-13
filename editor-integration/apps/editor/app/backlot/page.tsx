import { redirect } from 'next/navigation'
// Preserve bookmarks without creating or replacing a project.
export default function LegacyLibrary() {
  redirect('/?library=assemblies')
}
