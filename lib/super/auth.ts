import type { SupabaseClient } from '@supabase/supabase-js'
import { createAdminClient } from '@/lib/supabase/admin'
import { isSecondaryBranch, secondaryBranches } from '@/lib/supabase/project'
import { createClient } from '@/lib/supabase/server'

export type ProjectKind = 'primary' | 'secondary'

export interface SuperProject {
  kind: ProjectKind
  admin: SupabaseClient
}

export async function authorizeSuperAdmin() {
  const auth = await createClient()
  const { data, error } = await auth.auth.getUser()
  if (error || !data.user) return null

  const primary = createAdminClient()
  const { data: platformAdmin, error: platformError } = await primary
    .from('platform_admins')
    .select('user_id, name')
    .eq('user_id', data.user.id)
    .eq('is_active', true)
    .maybeSingle()

  if (platformError || !platformAdmin) return null
  return { user: data.user, name: platformAdmin.name, primary }
}

export function getSuperProjects(): SuperProject[] {
  const list: SuperProject[] = [{ kind: 'primary', admin: createAdminClient() }]
  if (
    secondaryBranches.length > 0 &&
    process.env.NEXT_PUBLIC_SUPABASE_SECONDARY_URL &&
    process.env.SUPABASE_SECONDARY_SERVICE_ROLE_KEY
  ) {
    list.push({ kind: 'secondary', admin: createAdminClient(secondaryBranches[0]) })
  }
  return list
}

export function belongsToProject(branchSlug: string, kind: ProjectKind): boolean {
  return kind === 'secondary' ? isSecondaryBranch(branchSlug) : !isSecondaryBranch(branchSlug)
}

export function adminForBranchSlug(branchSlug: string): SupabaseClient {
  return createAdminClient(isSecondaryBranch(branchSlug) ? branchSlug : null)
}
