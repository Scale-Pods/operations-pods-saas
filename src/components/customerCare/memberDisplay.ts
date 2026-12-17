import { CcOrgMember, CcTicket } from '../../types/customerCare';

const ROLE_LABELS: Record<string, string> = {
  owner: 'Owner',
  admin: 'Admin',
  manager: 'Manager',
  developer: 'Developer',
  support_agent: 'Support Agent',
  viewer: 'Viewer',
  frontend_developer: 'Frontend Developer',
  backend_developer: 'Backend Developer',
  payment_developer: 'Payment Issue Developer',
  mobile_developer: 'Mobile Developer',
  database_developer: 'Database Developer',
  devops_engineer: 'DevOps Engineer',
  security_engineer: 'Security Engineer',
  qa_engineer: 'QA Engineer',
  tech_lead: 'Tech Lead',
};

export function formatMemberRole(role: string | null | undefined): string {
  const normalized = (role || '').trim().toLowerCase();
  if (!normalized) return 'Member';
  if (ROLE_LABELS[normalized]) return ROLE_LABELS[normalized];
  return normalized
    .split('_')
    .filter(Boolean)
    .map((part) => part.charAt(0).toUpperCase() + part.slice(1))
    .join(' ');
}

export function formatAssignedAgentLabel(
  member: Pick<CcOrgMember, 'full_name' | 'role'>
): string {
  const name = member.full_name?.trim() || 'Team Member';
  return `${name} (${formatMemberRole(member.role)})`;
}

export function findAssignedMember(
  members: CcOrgMember[],
  assignedTo: string | null | undefined
): CcOrgMember | undefined {
  if (!assignedTo) return undefined;
  return members.find(
    (m) => m.id === assignedTo || (Boolean(m.user_id) && m.user_id === assignedTo)
  );
}

export function getAssignedAgentDisplay(
  members: CcOrgMember[],
  assignedTo: string | null | undefined
): string {
  if (!assignedTo) return 'Unassigned';
  const found = findAssignedMember(members, assignedTo);
  return found ? formatAssignedAgentLabel(found) : 'Unassigned';
}

// ---- Ticket lifecycle helpers shared by Tickets, Workspace and Detail views ----
const CLOSED_STATES = ['resolved', 'closed', 'cancelled'];

export type TicketDecision = 'accepted' | 'rejected' | 'pending' | 'unassigned';

/** Accepted / Rejected / Pending / Unassigned, shown in the "Decision" column. */
export function getTicketDecision(t: CcTicket): { key: TicketDecision; label: string; tone: string; note?: string } {
  const rejectedCount = Array.isArray(t.custom_fields?.rejected_by) ? t.custom_fields!.rejected_by.length : 0;
  const note = rejectedCount > 0 ? `rejected by ${rejectedCount}` : undefined;
  if (t.assigned_to && t.assignment_status === 'accepted') {
    return { key: 'accepted', label: 'Accepted', tone: 'bg-emerald-500/20 text-emerald-300 border-emerald-500/30', note };
  }
  if (!t.assigned_to && t.assignment_status === 'rejected') {
    return { key: 'rejected', label: 'Rejected', tone: 'bg-rose-500/20 text-rose-300 border-rose-500/30', note };
  }
  if (t.assigned_to) {
    return { key: 'pending', label: 'Pending', tone: 'bg-amber-500/20 text-amber-300 border-amber-500/30', note };
  }
  return { key: 'unassigned', label: 'Not assigned', tone: 'bg-slate-500/20 text-slate-300 border-slate-500/30', note };
}

/** Which lifecycle actions apply to a ticket right now. */
export function getTicketActions(t: CcTicket) {
  const closed = CLOSED_STATES.includes(t.status);
  const assigned = !!t.assigned_to;
  return {
    canStart: !closed && assigned && ['open', 'assigned', 'reopened', 'submitted', 'unassigned'].includes(t.status),
    canResolve: t.status === 'in_progress',
    canClose: t.status === 'resolved',
  };
}
