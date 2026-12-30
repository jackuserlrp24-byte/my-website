import { notFound, redirect } from 'next/navigation';
import { canReviewRoleRequests, getPortalUser, supabaseAdmin } from '@/lib/portal';
import { LAS_ROLES } from '@/lib/las-training';
import { lasRoleNames } from '@/lib/las-role-names';
import type { Division, RoleRequest, Training, TrainingBar } from '@/lib/portal-types';
import { REQUESTABLE_ROLES } from '@/lib/training-config';
import { TRAINING_DEPARTMENTS, asDepartment } from '@/lib/training-departments';
import TrainerClient, { type ManageTraining } from '../TrainerClient';

export const dynamic = 'force-dynamic';

export default async function TrainerDepartmentPage({ params }: { params: Promise<{ dept: string }> }) {
  const { dept: slug } = await params;
  const department = TRAINING_DEPARTMENTS.find((d) => d.toLowerCase() === slug.toLowerCase());
  if (!department) notFound();

  const user = await getPortalUser();
  if (!user) redirect('/');
  if (!user.isTrainer || !user.trainerDepartments.includes(department)) redirect('/trainer');

  // LAS rank holders without a wider command role only see, and pick from, LAS roles.
  const lasKeys = LAS_ROLES.map((r) => r.key);
  const allRequests = () => {
    const q = supabaseAdmin.from('role_requests').select('*').order('created_at', { ascending: false }).limit(30);
    return canReviewRoleRequests(user.roles) ? q : q.in('role_key', lasKeys);
  };
  const requestsQuery = user.canReviewRoleRequests
    ? allRequests()
    : user.canRequestRoles
    ? supabaseAdmin
        .from('role_requests')
        .select('*')
        .eq('requested_by_id', user.id)
        .order('created_at', { ascending: false })
        .limit(30)
    : null;

  const [divisionsRes, requestsRes, barsRes, trainingsRes] = await Promise.all([
    supabaseAdmin.from('divisions').select('*').order('department').order('sort_order'),
    requestsQuery ?? Promise.resolve({ data: [] }),
    supabaseAdmin.from('training_bars').select('*').is('lifted_at', null).order('created_at', { ascending: false }),
    supabaseAdmin
      .from('trainings')
      .select('*')
      .gte('ends_at', new Date().toISOString())
      .is('cancelled_at', null)
      .is('completed_at', null)
      .order('starts_at', { ascending: true }),
  ]);

  // Only trainings from sections this person can see, with the required role IDs turned into keys the browser can use.
  const keyById = new Map(REQUESTABLE_ROLES.filter((r) => r.roleId).map((r) => [r.roleId, r.key]));
  const manage: ManageTraining[] = ((trainingsRes.error ? [] : trainingsRes.data ?? []) as Training[])
    .filter((t) => asDepartment(t.department) === department)
    .map((t) => ({
      id: t.id,
      title: t.title,
      department: asDepartment(t.department),
      starts_at: t.starts_at,
      vc_label: t.vc_label ?? null,
      requiredKeys: (t.required_role_ids?.length ? t.required_role_ids.map((id) => keyById.get(id)) : t.requires_ipp ? ['ipp', 'advanced'] : []).filter((k): k is string => !!k),
    }));

  return (
    <TrainerClient
      divisions={(divisionsRes.data ?? []) as Division[]}
      requests={(requestsRes.data ?? []) as RoleRequest[]}
      bars={(barsRes.error ? [] : barsRes.data ?? []) as TrainingBar[]}
      canRequestRoles={user.canRequestRoles}
      canReview={user.canReviewRoleRequests}
      department={department}
      roleNames={await lasRoleNames()}
      manage={manage}
    />
  );
}
