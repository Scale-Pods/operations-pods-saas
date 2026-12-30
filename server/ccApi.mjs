import { createClient } from '@supabase/supabase-js';
import { supabaseConfig } from './supabaseServer.mjs';

let serverClient = null;
const SERVER_FETCH_TIMEOUT_MS = 10000;

function getServerSupabase() {
  if (!serverClient) {
    const { url, key } = supabaseConfig();
    serverClient = createClient(url, key, {
      auth: { persistSession: false },
      global: {
        fetch: async (input, init = {}) => {
          const controller = new AbortController();
          const timeoutId = setTimeout(() => controller.abort(), SERVER_FETCH_TIMEOUT_MS);
          try {
            return await fetch(input, { ...init, signal: controller.signal });
          } catch (err) {
            if (err?.name === 'AbortError') {
              throw new Error(`Supabase request timed out after ${SERVER_FETCH_TIMEOUT_MS / 1000}s.`);
            }
            throw err;
          } finally {
            clearTimeout(timeoutId);
          }
        },
      },
    });
  }
  return serverClient;
}

const TICKET_WITH_RELATIONS = `
  *,
  customer:cc_customers(id, customer_name, email, phone, company_name, do_not_contact, whatsapp_opt_in, whatsapp_opt_in_at, custom_fields),
  service_type:cc_service_types(id, service_name)
`;

const CHANNEL_SAFE_COLUMNS =
  'id, organisation_id, channel, account_name, email_address, provider, provider_account_id, is_active, last_synced_at, created_at, updated_at';

const VALID_URGENCIES = new Set(['low', 'medium', 'high', 'urgent']);

// AI model used for ticket analysis. Override with the ANTHROPIC_MODEL env var.
const AI_MODEL = process.env.ANTHROPIC_MODEL || 'claude-haiku-5-5';
// Ticket sources staff / workflows may use (cc_tickets_source_channel_check must allow these).
const VALID_SOURCE_CHANNELS = new Set(['email', 'whatsapp', 'messenger']);
const MANAGER_ROLES = ['owner', 'admin', 'manager'];

const VALID_CAMPAIGN_TYPES = new Set(['seasonal', 'dormant_reengagement', 'other']);
const VALID_CAMPAIGN_WRITE_STATUSES = new Set(['draft', 'scheduled']);

function sanitizeSegmentCriteria(rawCriteria) {
  const src = rawCriteria && typeof rawCriteria === 'object' ? rawCriteria : {};
  const out = {};
  for (const key of ['status', 'customer_type', 'preferred_channel']) {
    const val = src[key];
    if (typeof val === 'string') {
      const trimmed = val.trim();
      if (trimmed && trimmed !== 'all') {
        out[key] = trimmed;
      }
    }
  }
  if (src.inactive_days !== undefined && src.inactive_days !== null && src.inactive_days !== '') {
    const days = Number(src.inactive_days);
    if (!Number.isInteger(days) || days < 1) {
      throw new Error('inactive_days must be a positive whole number.');
    }
    out.inactive_days = days;
  }
  return out;
}

function validateCampaignInput(input) {
  const campaignName = String(input.campaign_name || '').trim();
  if (!campaignName) throw new Error('Campaign name is required.');

  const campaignType = String(input.campaign_type || '').trim();
  if (!VALID_CAMPAIGN_TYPES.has(campaignType)) {
    throw new Error('campaign_type must be seasonal, dormant_reengagement, or other.');
  }

  const subject = String(input.subject || '').trim();
  if (!subject) throw new Error('Subject is required.');

  const messageTemplate = String(input.message_template || '').trim();
  if (!messageTemplate) throw new Error('Message is required.');

  const status = String(input.status || 'draft').trim();
  if (!VALID_CAMPAIGN_WRITE_STATUSES.has(status)) {
    throw new Error('Campaign status must be draft or scheduled.');
  }

  let repeatEveryDays = null;
  if (input.repeat_every_days !== undefined && input.repeat_every_days !== null && input.repeat_every_days !== '') {
    const parsed = Number(input.repeat_every_days);
    if (!Number.isInteger(parsed) || parsed < 7) {
      throw new Error('repeat_every_days must be null or a whole number of 7 or more.');
    }
    repeatEveryDays = parsed;
  }

  return {
    campaign_name: campaignName,
    campaign_type: campaignType,
    description: input.description?.trim() || null,
    segment_name: input.segment_name?.trim() || null,
    segment_criteria: sanitizeSegmentCriteria(input.segment_criteria),
    channel: 'email',
    subject,
    message_template: messageTemplate,
    status,
    scheduled_at: input.scheduled_at || null,
    repeat_every_days: repeatEveryDays,
  };
}

function requireOrgId(payload) {
  const orgId = payload?.organisationId;
  if (!orgId || typeof orgId !== 'string') {
    throw new Error('organisationId is required.');
  }
  return orgId;
}

// ---- P2 organisation / team helpers (match live Supabase columns) ----
const SPECIALIST_ROLES = [
  'frontend_developer',
  'backend_developer',
  'payment_developer',
  'mobile_developer',
  'database_developer',
  'devops_engineer',
  'security_engineer',
  'qa_engineer',
  'tech_lead',
];
const TEAM_ROLES = new Set([
  'owner', 'admin', 'manager', 'developer', 'support_agent', 'viewer', ...SPECIALIST_ROLES,
]);
// Who is told when a ticket is escalated (managers + tech leads).
const ESCALATION_ROLES = [...MANAGER_ROLES, 'tech_lead'];
// Keyword routing used when the AI gives no suggested_role.
const ROLE_KEYWORDS = [
  ['payment_developer', /payment|refund|invoice|billing|charge|checkout|razorpay|stripe|upi|transaction/i],
  ['security_engineer', /security|breach|hack|vulnerab|phishing|unauthori[sz]ed/i],
  ['database_developer', /database|\bdb\b|sql|query|migration|data loss|duplicate record/i],
  ['mobile_developer', /android|ios|mobile app|iphone|play store|app store/i],
  ['devops_engineer', /deploy|server down|downtime|outage|ssl|domain|hosting|latency|timeout/i],
  ['frontend_developer', /ui\b|ux\b|button|page|css|layout|display|screen|frontend|browser|form not|login page/i],
  ['backend_developer', /api|webhook|backend|500|integration|n8n|workflow|email not|whatsapp not|sync/i],
];
function inferRoleFromText(ticket) {
  const text = `${ticket.subject || ''} ${ticket.description || ''}`;
  for (const [role, re] of ROLE_KEYWORDS) if (re.test(text)) return role;
  return null;
}
const TEAM_AVAILABILITY = new Set(['available', 'busy', 'offline', 'on_leave']);
const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

const MEMBER_ROLE_LABELS = {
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

function formatServerMemberLabel(member) {
  if (!member) return 'Unassigned';
  const name = String(member.full_name || '').trim() || 'Team Member';
  const roleKey = String(member.role || '').trim().toLowerCase();
  const roleLabel =
    MEMBER_ROLE_LABELS[roleKey] ||
    (roleKey
      ? roleKey
          .split('_')
          .filter(Boolean)
          .map((p) => p.charAt(0).toUpperCase() + p.slice(1))
          .join(' ')
      : 'Member');
  return `${name} (${roleLabel})`;
}

async function resolveOrgAssignee(client, organisationId, rawAssignee) {
  if (rawAssignee === null || rawAssignee === undefined) return null;
  const trimmed = typeof rawAssignee === 'string' ? rawAssignee.trim() : '';
  if (!trimmed) return null;
  if (!UUID_RE.test(trimmed)) {
    throw new Error('Invalid assigned agent ID.');
  }

  const { data: member, error } = await client
    .from('cc_organisation_members')
    .select('id, user_id, organisation_id, full_name, role, is_active')
    .eq('organisation_id', organisationId)
    .or(`user_id.eq.${trimmed},id.eq.${trimmed}`)
    .eq('is_active', true)
    .neq('role', 'viewer')
    .maybeSingle();

  if (error) throw new Error(error.message);
  if (!member) {
    throw new Error('Selected agent does not belong to this organization or is inactive.');
  }
  return member;
}

// DB column is organisation_name; the UI/API shape keeps using company_name.
function toApiOrg(row) {
  if (!row) return row;
  return {
    ...row,
    company_name: row.organisation_name ?? row.company_name ?? '',
    onboarding_step: row.onboarding_completed ? 2 : 1,
    created_by: row.created_by ?? null,
  };
}

function cleanText(v) {
  const t = typeof v === 'string' ? v.trim() : '';
  return t || null;
}

function friendlyDbError(error, fallback) {
  if (!error) return fallback;
  if (error.code === '23505') return 'A member with this email already exists in this organization.';
  if (error.code === '23514') return `Invalid value rejected by the database: ${error.details || error.message}`;
  if (error.code === '23502') return `A required field is missing: ${error.message}`;
  if (error.code === '23503') return `Related record not found: ${error.details || error.message}`;
  return error.message || fallback;
}

async function validateMemberInput(client, organisationId, input, { requireEmail }) {
  const fullName = String(input.full_name || '').trim();
  if (!fullName) throw new Error('Full name is required.');
  const out = { full_name: fullName };
  if (requireEmail) {
    const email = String(input.email || '').trim().toLowerCase();
    if (!email) throw new Error('Email is required.');
    if (!EMAIL_RE.test(email)) throw new Error('Enter a valid email address.');
    out.email = email;
  }
  const role = input.role || 'support_agent';
  if (!TEAM_ROLES.has(role)) {
    const { data: customRole, error: roleErr } = await client
      .from('cc_custom_roles')
      .select('id')
      .eq('organisation_id', organisationId)
      .eq('role_key', role)
      .maybeSingle();
    if (roleErr) throw new Error(roleErr.message);
    if (!customRole) throw new Error(`Invalid role "${role}".`);
  }
  const availability = input.availability || 'available';
  if (!TEAM_AVAILABILITY.has(availability)) throw new Error(`Invalid availability "${availability}".`);
  out.role = role;
  out.availability = availability;
  return out;
}

function generateCollisionSafeTicketNumber() {
  const now = new Date();
  const yy = String(now.getFullYear()).slice(-2);
  const mm = String(now.getMonth() + 1).padStart(2, '0');
  const dd = String(now.getDate()).padStart(2, '0');
  const rand = Math.random().toString(36).substring(2, 6).toUpperCase();
  return `TKT-${yy}${mm}${dd}-${rand}`;
}

async function recordTicketEvent(client, params) {
  const { error } = await client.from('cc_ticket_events').insert({
    organisation_id: params.organisationId,
    ticket_id: params.ticketId,
    event_type: params.eventType,
    old_value: params.oldValue ?? null,
    new_value: params.newValue ?? null,
    description: params.description ?? null,
    performed_by_type: params.performedByType ?? 'agent',
  });
  if (error) {
    console.warn('Failed to record cc_ticket_events:', error.message);
  }
}

// ---------------------------------------------------------------------------
// Ticket pipeline helpers (AI analysis -> auto-assign -> auto-escalate)
// ---------------------------------------------------------------------------

// SLA due dates from the organisation's policy for a priority (wall-clock minutes).
// async function computeSlaDates(client, organisationId, priority, fromDate = new Date()) {
//   let policy = null;
//   try {
//     const { data } = await client
//       .from('cc_sla_policies')
//       .select('first_response_minutes, resolution_minutes')
//       .eq('organisation_id', organisationId)
//       .eq('priority', priority || 'medium')
//       .eq('is_active', true)
//       .maybeSingle();
//     policy = data;
//   } catch {
//     policy = null;
//   }
//   const firstMinutes = Number(policy?.first_response_minutes) || 240;
//   const resolutionMinutes = Number(policy?.resolution_minutes) || 1440;
//   const base = new Date(fromDate).getTime();
//   return {
//     sla_response_due_at: new Date(base + firstMinutes * 60000).toISOString(),
//     sla_resolution_due_at: new Date(base + resolutionMinutes * 60000).toISOString(),
//   };
// }

// Notify every active owner / admin / manager of the organisation.
async function notifyManagers(client, organisationId, ticket, type, title, message, roles = MANAGER_ROLES) {
  const { data: managers } = await client
    .from('cc_organisation_members')
    .select('id')
    .eq('organisation_id', organisationId)
    .eq('is_active', true)
    .in('role', roles);
  const rows = (managers || []).map((m) => ({
    organisation_id: organisationId,
    recipient_member_id: m.id,
    ticket_id: ticket.id,
    notification_type: type,
    title,
    message,
  }));
  if (rows.length > 0) {
    const { error } = await client.from('cc_notifications').insert(rows);
    if (error) console.warn('Failed to insert manager notifications:', error.message);
  }
  return rows.length;
}

// AI analysis: stores the proposal on the ticket. Never changes priority or status.
async function runAiAnalysis(client, organisationId, ticketId, { timeoutMs = 25000 } = {}) {
  const apiKey = (process.env.ANTHROPIC_API_KEY || '').trim();
  if (!apiKey) {
    throw new Error('ANTHROPIC_API_KEY is not configured on the server.');
  }

  const { data: ticket, error: tErr } = await client
    .from('cc_tickets')
    .select(TICKET_WITH_RELATIONS)
    .eq('organisation_id', organisationId)
    .eq('id', ticketId)
    .single();
  if (tErr || !ticket) throw new Error('Ticket not found.');

  const { data: kbArticles } = await client
    .from('cc_knowledge_base_articles')
    .select('id, title, category')
    .eq('organisation_id', organisationId)
    .eq('status', 'published')
    .limit(15);

  const { data: activeMembers } = await client
    .from('cc_organisation_members')
    .select('role')
    .eq('organisation_id', organisationId)
    .eq('is_active', true);
  const roleOptions = Array.from(
    new Set((activeMembers || []).map((m) => m.role).filter(Boolean))
  );
  if (roleOptions.length === 0) roleOptions.push('support_agent');

  const prompt = `Analyze this support ticket and return ONLY valid JSON with keys: category, recommended_priority (low|medium|high|urgent), required_skills (string[]), escalation_required (boolean), confidence (0..1), summary (string), suggested_next_steps (string[]), matched_kb_article_ids (string[]), suggested_role (one of: ${roleOptions.join('|')}).
Set escalation_required to true ONLY for complaints, disputes, legal threats, or high-value jobs that need a human manager. Otherwise false.
Ticket Subject: ${ticket.subject}
Description: ${ticket.description || ''}
Urgency: ${ticket.urgency || 'medium'}
Published KB Articles: ${JSON.stringify(kbArticles || [])}`;

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  let aiJson;
  try {
    const aiRes = await fetch('https://api.anthropic.com/v1/messages', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'x-api-key': apiKey,
        'anthropic-version': '2023-06-01',
      },
      body: JSON.stringify({
        model: AI_MODEL,
        max_tokens: 600,
        messages: [{ role: 'user', content: prompt }],
      }),
      signal: controller.signal,
    });
    if (!aiRes.ok) {
      const errText = await aiRes.text();
      throw new Error(`AI provider error (${aiRes.status}): ${errText.slice(0, 120)}`);
    }
    aiJson = await aiRes.json();
  } catch (err) {
    if (err?.name === 'AbortError') {
      throw new Error(`AI analysis timed out after ${Math.round(timeoutMs / 1000)}s.`);
    }
    throw err;
  } finally {
    clearTimeout(timer);
  }

  const rawText = aiJson?.content?.[0]?.text || '{}';
  let parsed;
  try {
    const match = rawText.match(/\{[\s\S]*\}/);
    parsed = JSON.parse(match ? match[0] : rawText);
  } catch {
    throw new Error('AI returned an invalid JSON response.');
  }

  const confidence = Number(parsed.confidence) || 0.5;
  await client
    .from('cc_tickets')
    .update({
      ai_category_suggestion: parsed.category || null,
      ai_summary: parsed.summary || null,
      ai_confidence: confidence,
      ai_analysis: parsed,
      updated_at: new Date().toISOString(),
    })
    .eq('organisation_id', organisationId)
    .eq('id', ticket.id);

  await recordTicketEvent(client, {
    organisationId,
    ticketId: ticket.id,
    eventType: 'ai_analyzed',
    newValue: `${parsed.category || 'General'} (${Math.round(confidence * 100)}%)`,
    description: 'AI proposed classification & next steps (requires human review)',
    performedByType: 'system',
  });

  return { parsed, ticket };
}

// Auto-assign: skips members at max workload and anyone in excludeMemberIds,
// prefers members whose skills overlap the AI's required_skills, then fewest open tickets.
async function runAutoAssign(client, organisationId, ticketId, { excludeMemberIds = [] } = {}) {
  const [{ data: ticket, error: tErr }, { data: members, error: mErr }, { data: openTickets }] =
    await Promise.all([
      client
        .from('cc_tickets')
        .select('*')
        .eq('organisation_id', organisationId)
        .eq('id', ticketId)
        .single(),
      client
        .from('cc_organisation_members')
        .select('*')
        .eq('organisation_id', organisationId)
        .eq('is_active', true)
        .in('availability', ['available', 'busy']),
      client
        .from('cc_tickets')
        .select('assigned_to')
        .eq('organisation_id', organisationId)
        .not('status', 'in', '("resolved","closed","cancelled")'),
    ]);

  if (tErr || !ticket) throw new Error('Ticket not found.');
  if (mErr) throw new Error(mErr.message);

  const workload = {};
  for (const t of openTickets || []) {
    if (t.assigned_to) workload[t.assigned_to] = (workload[t.assigned_to] || 0) + 1;
  }

  const excluded = new Set((excludeMemberIds || []).filter(Boolean));
  const neededSkills = Array.isArray(ticket.ai_analysis?.required_skills)
    ? ticket.ai_analysis.required_skills.map((s) => String(s).toLowerCase().trim()).filter(Boolean)
    : [];
  const neededRole = SPECIALIST_ROLES.includes(ticket.ai_analysis?.suggested_role)
    ? ticket.ai_analysis.suggested_role
    : ticket.ai_analysis?.suggested_role === 'support_agent'
    ? 'support_agent'
    : inferRoleFromText(ticket);
  const hasSkillMatch = (m) =>
    neededSkills.length > 0 &&
    Array.isArray(m.skills) &&
    m.skills.some((s) => neededSkills.includes(String(s).toLowerCase().trim()));

  const eligible = (members || [])
    .filter((m) => m.role !== 'viewer')
    .filter((m) => !excluded.has(m.id) && !(m.user_id && excluded.has(m.user_id)))
    .map((m) => {
      const cap = Number(m.max_workload) > 0 ? Number(m.max_workload) : 10;
      return {
        ...m,
        cap,
        skillMatch: hasSkillMatch(m),
        roleMatch: !!neededRole && m.role === neededRole,
        activeCount:
          (workload[m.id] || 0) +
          (m.user_id && m.user_id !== m.id ? workload[m.user_id] || 0 : 0),
      };
    })
    .filter((m) => m.activeCount < m.cap)
    .sort(
      (a, b) =>
        (b.roleMatch ? 1 : 0) - (a.roleMatch ? 1 : 0) ||
        (b.skillMatch ? 1 : 0) - (a.skillMatch ? 1 : 0) ||
        a.activeCount - b.activeCount
    );

  if (eligible.length === 0) {
    await notifyManagers(
      client,
      organisationId,
      ticket,
      'no_eligible_assignee',
      'Unassigned Ticket Alert',
      `No eligible team member available for ticket ${ticket.ticket_number}.`
    );
    throw new Error('No eligible team member available; ticket remains unassigned and manager notified.');
  }

  const chosen = eligible[0];
  const { data: updated, error: uErr } = await client
    .from('cc_tickets')
    .update({
      assigned_to: chosen.id,
      status: 'assigned',
      assignment_status: 'pending_acceptance',
      updated_at: new Date().toISOString(),
    })
    .eq('organisation_id', organisationId)
    .eq('id', ticket.id)
    .select(TICKET_WITH_RELATIONS)
    .single();
  if (uErr) throw new Error(uErr.message);

  await client.from('cc_notifications').insert({
    organisation_id: organisationId,
    recipient_member_id: chosen.id,
    ticket_id: ticket.id,
    notification_type: 'ticket_assigned',
    title: 'New Ticket Assigned',
    message: `Ticket ${ticket.ticket_number}: ${ticket.subject}`,
  });

  await recordTicketEvent(client, {
    organisationId,
    ticketId: ticket.id,
    eventType: 'auto_assigned',
    oldValue: ticket.assigned_to ? 'Previously Assigned' : 'Unassigned',
    newValue: formatServerMemberLabel(chosen),
    description: `Auto-assigned to ${formatServerMemberLabel(chosen)} (${chosen.activeCount} active tickets${
      chosen.skillMatch ? ', skills matched' : ''
    })`,
    performedByType: 'system',
  });

  return updated;
}

// One pipeline for every new ticket: AI analysis -> auto-assign -> auto-escalate.
// Never throws. Problems are recorded as ticket events. AI only proposes:
// it never changes priority or status.
async function processNewTicketFlow(client, organisationId, ticketId) {
  const result = { analysed: false, assigned: false, escalated: false, ticket: null };
  let analysis = null;

  // a) AI analysis (6s budget so the whole pipeline stays inside serverless limits)
  try {
    const r = await runAiAnalysis(client, organisationId, ticketId, { timeoutMs: 6000 });
    analysis = r.parsed;
    result.analysed = true;

    // If urgency was not given, take the AI's suggestion (urgency is informational).
    const { data: cur } = await client
      .from('cc_tickets')
      .select('urgency, custom_fields')
      .eq('organisation_id', organisationId)
      .eq('id', ticketId)
      .maybeSingle();
    if (cur && !cur.urgency && VALID_URGENCIES.has(analysis?.recommended_priority)) {
      await client
        .from('cc_tickets')
        .update({
          urgency: analysis.recommended_priority,
          custom_fields: { ...(cur.custom_fields || {}), ai_classified_urgency: true },
        })
        .eq('organisation_id', organisationId)
        .eq('id', ticketId);
    }
  } catch (err) {
    await recordTicketEvent(client, {
      organisationId,
      ticketId,
      eventType: 'ai_failed',
      description: `AI analysis failed: ${String(err?.message || err).slice(0, 200)}`,
      performedByType: 'system',
    });
  }

  // b) Auto-assign (skipped when a person already chose an assignee)
  try {
    const { data: cur } = await client
      .from('cc_tickets')
      .select('assigned_to')
      .eq('organisation_id', organisationId)
      .eq('id', ticketId)
      .maybeSingle();
    if (cur && !cur.assigned_to) {
      await runAutoAssign(client, organisationId, ticketId);
      result.assigned = true;
    }
  } catch (err) {
    await recordTicketEvent(client, {
      organisationId,
      ticketId,
      eventType: 'auto_assign_failed',
      description: String(err?.message || err).slice(0, 200),
      performedByType: 'system',
    });
  }

  // c) Auto-escalate when the AI flags it. Flag + notify only; status and priority are untouched.
  if (analysis?.escalation_required === true) {
    try {
      const { data: cur } = await client
        .from('cc_tickets')
        .select('id, ticket_number, is_escalated')
        .eq('organisation_id', organisationId)
        .eq('id', ticketId)
        .maybeSingle();
      if (cur && !cur.is_escalated) {
        const reason = String(analysis.summary || 'AI flagged this ticket for escalation.').slice(0, 500);
        await client
          .from('cc_tickets')
          .update({ is_escalated: true, escalation_reason: reason, updated_at: new Date().toISOString() })
          .eq('organisation_id', organisationId)
          .eq('id', ticketId);
        await recordTicketEvent(client, {
          organisationId,
          ticketId,
          eventType: 'escalated',
          newValue: 'Escalated',
          description: `AI flagged for escalation: ${reason}`,
          performedByType: 'ai',
        });
        await notifyManagers(
          client,
          organisationId,
          cur,
          'ticket_escalated',
          'Ticket Escalated',
          `Ticket ${cur.ticket_number} was flagged for escalation by AI. Please review.`,
          ESCALATION_ROLES
        );
        result.escalated = true;
      }
    } catch (err) {
      console.warn('Auto-escalation failed:', err?.message || err);
    }
  }

  try {
    const { data: fresh } = await client
      .from('cc_tickets')
      .select(TICKET_WITH_RELATIONS)
      .eq('organisation_id', organisationId)
      .eq('id', ticketId)
      .maybeSingle();
    result.ticket = fresh || null;
  } catch {
    result.ticket = null;
  }
  return result;
}

const AI_DEFAULT_THRESHOLDS = { minConfidence: 0.8, minSimilarity: 0.4 };
const KB_COVERAGE_THRESHOLD = 0.4;

function parseDays(raw) {
  const n = Math.floor(Number(raw));
  return n === 7 || n === 30 || n === 90 ? n : 30;
}

function sinceIsoFor(days) {
  return new Date(Date.now() - days * 86400000).toISOString();
}

function tally(values) {
  const out = {};
  for (const v of values) {
    const k = String(v ?? 'unknown');
    out[k] = (out[k] || 0) + 1;
  }
  return out;
}

export async function runCcAction(payload = {}) {
  try {
    const { action } = payload;
    if (!action) {
      return { success: false, error: 'Missing action.' };
    }

    const client = getServerSupabase();

    if (action === 'getMyP2Organisations') {
      const { data, error } = await client
        .from('cc_organisations')
        .select('*')
        .order('created_at', { ascending: false });
      if (error) throw new Error(error.message);
      return { success: true, data: (data || []).map(toApiOrg) };
    }

    if (action === 'createP2Organisation') {
      const input = payload.input || {};
      const orgName = String(input.company_name || input.organisation_name || '').trim();
      if (!orgName) {
        throw new Error('Company name is required.');
      }
      const ownerEmail = (cleanText(input.owner_email) || cleanText(input.support_email) || '').toLowerCase();
      if (!ownerEmail || !EMAIL_RE.test(ownerEmail)) {
        throw new Error('A valid owner / support email is required to create the organization owner.');
      }
      const ownerName = cleanText(input.owner_name) || cleanText(input.contact_name) || 'Organization Owner';

      const wantedId = typeof input.id === 'string' && UUID_RE.test(input.id) ? input.id : null;
      if (wantedId) {
        const { data: existing } = await client
          .from('cc_organisations')
          .select('*')
          .eq('id', wantedId)
          .maybeSingle();
        if (existing) return { success: true, data: toApiOrg(existing) };
      }

      const { data: org, error: orgErr } = await client
        .from('cc_organisations')
        .insert({
          ...(wantedId ? { id: wantedId } : {}),
          organisation_name: orgName,
          industry: cleanText(input.industry),
          contact_name: cleanText(input.contact_name),
          contact_email: ownerEmail,
          contact_phone: cleanText(input.contact_phone),
          address: cleanText(input.address),
          website: cleanText(input.website),
          timezone: input.timezone || 'UTC',
          currency: input.currency || 'USD',
          support_email: cleanText(input.support_email),
          plan_tier: 'free',
          onboarding_completed: Boolean(input.onboarding_completed),
        })
        .select('*')
        .single();
      if (orgErr) throw new Error(friendlyDbError(orgErr, 'Failed to create organization.'));

      // Creator becomes the Organization Owner. If this fails, roll the org back
      // so we never leave an organisation without an owner.
      const nowIso = new Date().toISOString();
      const { error: memErr } = await client.from('cc_organisation_members').insert({
        organisation_id: org.id,
        email: ownerEmail,
        full_name: ownerName,
        role: 'owner',
        availability: 'available',
        is_active: true,
        invitation_status: 'accepted',
        invited_at: nowIso,
        accepted_at: nowIso,
      });
      if (memErr) {
        await client.from('cc_organisations').delete().eq('id', org.id);
        throw new Error(friendlyDbError(memErr, 'Failed to create organization owner.'));
      }
      return { success: true, data: toApiOrg(org) };
    }

    const organisationId = requireOrgId(payload);

    switch (action) {
      case 'dashboardStats': {
        const { data: rows, error } = await client.from('cc_tickets')
          .select('status, priority').eq('organisation_id', organisationId).limit(20000);
        if (error) throw new Error(error.message);

        const list = rows || [];
        const st = tally(list.map((r) => r.status));
        const pr = tally(list.map((r) => r.priority));
        const sum = (keys) => keys.reduce((a, k) => a + (st[k] || 0), 0);

        const open = sum(['submitted', 'ai_analysis', 'unassigned', 'assigned', 'open', 'reopened']);
        const inProgress = sum(['acknowledged', 'in_progress', 'escalated']);
        const pending = sum(['pending', 'waiting_for_customer']);

        return { success: true, data: {
          total: list.length, open, inProgress, pending,
          resolved: (st.resolved || 0) + (st.closed || 0),
          urgentOrHigh: (pr.urgent || 0) + (pr.high || 0),
          statusDistribution: st,
          priorityDistribution: {
            low: pr.low || 0,
            medium: pr.medium || 0,
            high: pr.high || 0,
            urgent: pr.urgent || 0
          },
        } };
      }

      case 'recentTickets': {
        const limit = Number(payload.limit) || 5;
        const { data, error } = await client
          .from('cc_tickets')
          .select(TICKET_WITH_RELATIONS)
          .eq('organisation_id', organisationId)
          .order('created_at', { ascending: false })
          .limit(limit);
        if (error) throw new Error(error.message);
        return { success: true, data: data || [] };
      }

      case 'recentTicketEvents': {
        const limit = Number(payload.limit) || 8;
        const { data, error } = await client
          .from('cc_ticket_events')
          .select('*')
          .eq('organisation_id', organisationId)
          .order('created_at', { ascending: false })
          .limit(limit);
        if (error) throw new Error(error.message);
        return { success: true, data: data || [] };
      }

      case 'listTickets': {
        const filters = payload.filters || {};
        let query = client
          .from('cc_tickets')
          .select(TICKET_WITH_RELATIONS, { count: 'exact' })
          .eq('organisation_id', organisationId);

        if (filters.status && filters.status !== 'all') query = query.eq('status', filters.status);
        if (filters.priority && filters.priority !== 'all') query = query.eq('priority', filters.priority);
        if (filters.serviceTypeId && filters.serviceTypeId !== 'all') {
          query = query.eq('service_type_id', filters.serviceTypeId);
        }
        if (filters.assignedTo && filters.assignedTo !== 'all') {
          if (filters.assignedTo === 'unassigned') query = query.is('assigned_to', null);
          else query = query.eq('assigned_to', filters.assignedTo);
        }
        if (filters.assignmentBucket === 'new_assignments') {
          query = query
            .in('status', ['open', 'submitted', 'ai_analysis', 'unassigned', 'assigned', 'reopened', 'pending'])
            .or('assignment_status.is.null,assignment_status.eq.pending_acceptance,assignment_status.eq.rejected');
        } else if (filters.assignmentBucket === 'in_progress') {
          query = query.eq('status', 'in_progress');
        } else if (filters.assignmentBucket === 'waiting') {
          query = query.eq('status', 'waiting_for_customer');
        } else if (filters.assignmentBucket === 'resolved') {
          query = query.eq('status', 'resolved');
        } else if (filters.assignmentBucket === 'closed') {
          query = query.eq('status', 'closed');
        } else if (filters.assignmentBucket === 'escalated') {
          query = query.eq('status', 'escalated');
        }
        if (filters.search && filters.search.trim()) {
          const term = filters.search.trim();
          const { data: matchingCustomers } = await client
            .from('cc_customers')
            .select('id')
            .eq('organisation_id', organisationId)
            .ilike('customer_name', `%${term}%`)
            .limit(50);
          const customerIds = (matchingCustomers || []).map((c) => c.id);
          if (customerIds.length > 0) {
            query = query.or(
              `ticket_number.ilike.%${term}%,subject.ilike.%${term}%,customer_id.in.(${customerIds.join(',')})`
            );
          } else {
            query = query.or(`ticket_number.ilike.%${term}%,subject.ilike.%${term}%`);
          }
        }

        const page = Number(filters.page) || 1;
        const pageSize = Number(filters.pageSize) || 15;
        const from = (page - 1) * pageSize;
        const to = from + pageSize - 1;

        query = query
          .order(filters.sortBy || 'created_at', { ascending: filters.sortDir === 'asc' })
          .range(from, to);

        let { data, error, count } = await query;
        if (error) throw new Error(error.message);

        // Tickets inserted straight into the database (n8n / backend) skip the creation
        // pipeline. Run it once for up to 3 such tickets so they get analysed and routed.
        const stale = (data || [])
          .filter(
            (t) =>
              !t.assigned_to &&
              !t.ai_analysis &&
              !t.custom_fields?.flow_processed &&
              ['open', 'submitted', 'ai_analysis', 'unassigned'].includes(t.status)
          )
          .slice(0, 3);
        if (stale.length > 0) {
          await Promise.allSettled(
            stale.map(async (t) => {
              await client
                .from('cc_tickets')
                .update({ custom_fields: { ...(t.custom_fields || {}), flow_processed: true } })
                .eq('id', t.id);
              await processNewTicketFlow(client, organisationId, t.id);
            })
          );
          const refreshed = await query;
          if (!refreshed.error) ({ data, count } = refreshed);
        }
        return { success: true, data: { tickets: data || [], totalCount: count || 0 } };
      }

      case 'listCustomers': {
        const { data, error } = await client
          .from('cc_customers')
          .select(
            'id, organisation_id, customer_reference, customer_name, company_name, customer_type, email, phone, preferred_channel, contacts, properties, status, notes, custom_fields, created_at, updated_at'
          )
          .eq('organisation_id', organisationId)
          .order('customer_name', { ascending: true })
          .limit(200);
        if (error) throw new Error(error.message);
        return { success: true, data: data || [] };
      }

      case 'listServiceTypes': {
        const { data, error } = await client
          .from('cc_service_types')
          .select('id, organisation_id, service_name, description, is_active, created_at, updated_at')
          .eq('organisation_id', organisationId)
          .order('service_name', { ascending: true });
        if (error) throw new Error(error.message);
        return { success: true, data: data || [] };
      }

      case 'listOrgMembers': {
        const { data, error } = await client
          .from('crr_organization_members')
          .select('organisation_id, user_id, role, created_at')
          .eq('organisation_id', organisationId);
        if (error) throw new Error(error.message);
        const mapped = (data || []).map((m) => ({
          id: m.user_id || '',
          organization_id: m.organisation_id,
          user_id: m.user_id,
          email: null,
          full_name: null,
          role: m.role,
        }));
        return { success: true, data: mapped };
      }

      case 'ticketAttachments': {
        const { data, error } = await client
          .from('cc_ticket_attachments')
          .select('*')
          .eq('organisation_id', organisationId)
          .eq('ticket_id', payload.ticketId)
          .order('created_at', { ascending: true });
        if (error) throw new Error(error.message);
        return { success: true, data: data || [] };
      }

      case 'addTicketReply': {
        const validChannel =
          payload.channel === 'whatsapp'
            ? 'whatsapp'
            : payload.channel === 'messenger'
            ? 'messenger'
            : 'email';
        // Saved as 'queued' so the outbound-send workflow can pick it up.
        const { data, error } = await client
          .from('cc_ticket_messages')
          .insert({
            organisation_id: organisationId,
            ticket_id: payload.ticketId,
            channel: validChannel,
            direction: 'outbound',
            sender_type: 'agent',
            message_body: payload.messageBody,
            message_type: 'reply',
            delivery_status: 'queued',
            attachments: [],
            metadata: {},
          })
          .select('*')
          .single();
        if (error) throw new Error(error.message);

        await recordTicketEvent(client, {
          organisationId,
          ticketId: payload.ticketId,
          eventType: 'agent_reply_added',
          newValue: String(payload.messageBody || '').slice(0, 120),
          description: 'Customer-visible reply added by agent',
        });
        return { success: true, data };
      }

      case 'ticketMessages': {
        const { data, error } = await client
          .from('cc_ticket_messages')
          .select('*')
          .eq('organisation_id', organisationId)
          .eq('ticket_id', payload.ticketId)
          .order('created_at', { ascending: true });
        if (error) throw new Error(error.message);
        return { success: true, data: data || [] };
      }

      case 'ticketEvents': {
        const { data, error } = await client
          .from('cc_ticket_events')
          .select('*')
          .eq('organisation_id', organisationId)
          .eq('ticket_id', payload.ticketId)
          .order('created_at', { ascending: false });
        if (error) throw new Error(error.message);
        return { success: true, data: data || [] };
      }

      case 'updateTicketStatus': {
        const updates = { status: payload.newStatus, updated_at: new Date().toISOString() };
        if (payload.newStatus === 'resolved') updates.resolved_at = new Date().toISOString();
        else if (payload.newStatus === 'closed') updates.closed_at = new Date().toISOString();

        const { data, error } = await client
          .from('cc_tickets')
          .update(updates)
          .eq('organisation_id', organisationId)
          .eq('id', payload.ticketId)
          .select(TICKET_WITH_RELATIONS)
          .single();
        if (error) throw new Error(error.message);

        await recordTicketEvent(client, {
          organisationId,
          ticketId: payload.ticketId,
          eventType: 'status_changed',
          oldValue: payload.oldStatus,
          newValue: payload.newStatus,
        });
        return { success: true, data };
      }

      case 'updateTicketPriority': {
        // Priority drives the SLA clock: recompute due dates from the ticket's creation time.
        // const { data: existing, error: exErr } = await client
        //   .from('cc_tickets')
        //   .select('created_at')
        //   .eq('organisation_id', organisationId)
        //   .eq('id', payload.ticketId)
        //   .single();
        // if (exErr || !existing) throw new Error('Ticket not found.');
        // const sla = await computeSlaDates(client, organisationId, payload.newPriority, existing.created_at);

        const { data, error } = await client
          .from('cc_tickets')
          .update({ priority: payload.newPriority, updated_at: new Date().toISOString() })
          .eq('organisation_id', organisationId)
          .eq('id', payload.ticketId)
          .select(TICKET_WITH_RELATIONS)
          .single();
        if (error) throw new Error(error.message);

        await recordTicketEvent(client, {
          organisationId,
          ticketId: payload.ticketId,
          eventType: 'priority_changed',
          oldValue: payload.oldPriority,
          newValue: payload.newPriority,
        });
        return { success: true, data };
      }

      case 'assignTicket': {
        const resolvedMember = await resolveOrgAssignee(client, organisationId, payload.newAssignee);
        const resolvedAssigneeId = resolvedMember ? (resolvedMember.user_id || resolvedMember.id) : null;

        let previousLabel = 'Unassigned';
        if (payload.oldAssignee && UUID_RE.test(String(payload.oldAssignee).trim())) {
          const { data: prevMem } = await client
            .from('cc_organisation_members')
            .select('full_name, role')
            .eq('organisation_id', organisationId)
            .or(`user_id.eq.${String(payload.oldAssignee).trim()},id.eq.${String(payload.oldAssignee).trim()}`)
            .maybeSingle();
          if (prevMem) previousLabel = formatServerMemberLabel(prevMem);
        }

        // A new assignee must accept: status 'assigned' + assignment_status 'pending_acceptance'.
        const assignUpdate = resolvedAssigneeId
          ? {
              assigned_to: resolvedAssigneeId,
              status: 'assigned',
              assignment_status: 'pending_acceptance',
              updated_at: new Date().toISOString(),
            }
          : { assigned_to: null, assignment_status: null, updated_at: new Date().toISOString() };

        const { data, error } = await client
          .from('cc_tickets')
          .update(assignUpdate)
          .eq('organisation_id', organisationId)
          .eq('id', payload.ticketId)
          .select(TICKET_WITH_RELATIONS)
          .single();
        if (error) throw new Error(friendlyDbError(error, 'Failed to assign ticket.'));

        await recordTicketEvent(client, {
          organisationId,
          ticketId: payload.ticketId,
          eventType: 'assigned',
          oldValue: previousLabel,
          newValue: resolvedMember ? formatServerMemberLabel(resolvedMember) : 'Unassigned',
        });

        if (resolvedMember) {
          const { error: notifErr } = await client.from('cc_notifications').insert({
            organisation_id: organisationId,
            recipient_member_id: resolvedMember.id,
            ticket_id: payload.ticketId,
            notification_type: 'ticket_assigned',
            title: 'New Ticket Assigned',
            message: `Ticket ${data.ticket_number}: ${data.subject}`,
          });
          if (notifErr) console.warn('[ccApi:assignTicket] notification failed:', notifErr.message);
        }
        return { success: true, data };
      }

      case 'addInternalNote': {
        const validChannel =
          payload.channel === 'whatsapp'
            ? 'whatsapp'
            : payload.channel === 'messenger'
            ? 'messenger'
            : 'email';
        // direction 'internal' guarantees the send workflow never delivers a private note.
        const { data, error } = await client
          .from('cc_ticket_messages')
          .insert({
            organisation_id: organisationId,
            ticket_id: payload.ticketId,
            channel: validChannel,
            direction: 'internal',
            sender_type: 'agent',
            message_body: payload.messageBody,
            message_type: 'internal_note',
            attachments: [],
            metadata: {},
          })
          .select('*')
          .single();
        if (error) throw new Error(error.message);

        await recordTicketEvent(client, {
          organisationId,
          ticketId: payload.ticketId,
          eventType: 'internal_note_added',
          newValue: String(payload.messageBody || '').slice(0, 120),
          description: 'Internal note added by agent',
        });
        return { success: true, data };
      }

      case 'createTicket': {
        const input = payload.input || {};
        if (input.urgency !== null && input.urgency !== undefined && !VALID_URGENCIES.has(input.urgency)) {
          throw new Error('Invalid urgency value. Allowed values: low, medium, high, urgent.');
        }

        // A manually chosen assignee may be sent as a member id or an auth user id.
        const assignedMember = await resolveOrgAssignee(client, organisationId, input.assignedTo);
        const resolvedAssignedTo = assignedMember ? assignedMember.user_id || assignedMember.id : null;

        const sourceRaw = String(input.sourceChannel || '').trim().toLowerCase();
        const normalizedSourceChannel = VALID_SOURCE_CHANNELS.has(sourceRaw) ? sourceRaw : 'email';
        const sourceChannelLabel =
          { email: 'Email', whatsapp: 'WhatsApp', messenger: 'Facebook Messenger' }[normalizedSourceChannel];

        const ticketPriority = input.priority || 'medium';
        // const sla = await computeSlaDates(client, organisationId, ticketPriority);

        const n8nWebhookUrl = process.env.N8N_APP_TICKET_WEBHOOK_URL;
        let useN8n = false;
        let customerHasEmail = false;
        if (normalizedSourceChannel === 'email' && assignedMember === null && n8nWebhookUrl && input.customerId) {
          const { data: customerRow } = await client
            .from('cc_customers')
            .select('email')
            .eq('id', input.customerId)
            .eq('organisation_id', organisationId)
            .maybeSingle();
          customerHasEmail = Boolean(customerRow?.email && String(customerRow.email).trim());
          useN8n = customerHasEmail;
        }
        console.log('[ccApi:createTicket:debug]', {
          useN8n,
          normalizedSourceChannel,
          assignedMemberSet: Boolean(assignedMember),
          hasN8nUrl: Boolean(n8nWebhookUrl),
          hasN8nSecret: Boolean(process.env.N8N_APP_TICKET_SECRET),
          customerHasEmail,
        });

        let lastError = null;
        for (let attempt = 0; attempt < 3; attempt++) {
          const ticketNumber = generateCollisionSafeTicketNumber();
          const { data, error } = await client
            .from('cc_tickets')
            .insert({
              organisation_id: organisationId,
              ticket_number: ticketNumber,
              customer_id: input.customerId,
              service_type_id: input.serviceTypeId || null,
              subject: String(input.subject || '').trim(),
              description: input.description ? String(input.description).trim() : null,
              status: assignedMember ? 'assigned' : 'open',
              priority: ticketPriority,
              urgency: input.urgency ?? null,
              assigned_to: resolvedAssignedTo,
              assignment_status: assignedMember ? 'pending_acceptance' : null,
              source_channel: normalizedSourceChannel,
              created_by_type: 'agent',
              // ...sla,
              custom_fields: useN8n
                ? { ...(input.custom_fields || {}), flow_processed: true }
                : (input.custom_fields || {}),
            })
            .select(TICKET_WITH_RELATIONS)
            .single();

          if (!error && data) {
            if (Array.isArray(input.attachments) && input.attachments.length > 0) {
              await client.from('cc_ticket_attachments').insert(
                input.attachments.map((att) => ({
                  organisation_id: organisationId,
                  ticket_id: data.id,
                  file_name: att.file_name,
                  file_size: att.file_size || null,
                  mime_type: att.mime_type || null,
                  storage_path: att.storage_path,
                  uploaded_by_type: 'agent',
                }))
              );
            }
            await recordTicketEvent(client, {
              organisationId,
              ticketId: data.id,
              eventType: 'ticket_created',
              newValue: ticketNumber,
              description: `Created via ${sourceChannelLabel} (${ticketPriority} priority)`,
            });
            if (assignedMember) {
              try {
                const { error: notifErr } = await client.from('cc_notifications').insert({
                  organisation_id: organisationId,
                  recipient_member_id: assignedMember.id,
                  ticket_id: data.id,
                  notification_type: 'ticket_assigned',
                  title: 'New Ticket Assigned',
                  message: `Ticket ${ticketNumber}: ${String(input.subject || '').trim()}`,
                });
                if (notifErr) {
                  console.error('[ccApi:createTicket] Failed to send assignment notification:', notifErr.message);
                }
              } catch (notifCatchErr) {
                console.error('[ccApi:createTicket] Notification delivery error:', notifCatchErr?.message || notifCatchErr);
              }
            }

            // Automatic pipeline: AI analysis -> auto-assign (if unassigned) -> auto-escalate if flagged.
            let finalTicket = data;
            let n8nHandled = false;
            if (useN8n) {
              try {
                const resp = await fetch(n8nWebhookUrl, {
                  method: 'POST',
                  headers: {
                    'Content-Type': 'application/json',
                    'x-app-secret': process.env.N8N_APP_TICKET_SECRET || '',
                  },
                  body: JSON.stringify({ ticket_id: data.id, organisation_id: organisationId }),
                  signal: AbortSignal.timeout(5000),
                });
                console.log('[ccApi:createTicket:debug] n8n fetch status:', resp.status);
                if (resp.ok) {
                  n8nHandled = true;
                } else {
                  console.warn(`[ccApi:createTicket] n8n webhook returned ${resp.status}`);
                }
              } catch (n8nErr) {
                console.warn('[ccApi:createTicket] n8n webhook failed:', n8nErr?.message || n8nErr);
              }
            }
            if (!n8nHandled) {
              try {
                const flow = await processNewTicketFlow(client, organisationId, data.id);
                if (flow.ticket) finalTicket = flow.ticket;
              } catch (flowErr) {
                console.warn('[ccApi:createTicket] processNewTicket failed:', flowErr?.message || flowErr);
              }
            }
            return { success: true, data: finalTicket };
          }
          lastError = new Error(error?.message || 'Failed to create ticket.');
          if (error && !error.message.toLowerCase().includes('duplicate') && error.code !== '23505') {
            throw lastError;
          }
        }
        throw lastError || new Error('Failed to create ticket after retries.');
      }

      case 'listCustomersPaginated': {
        const filters = payload.filters || {};
        let query = client
          .from('cc_customers')
          .select(
            'id, organisation_id, customer_reference, customer_name, company_name, customer_type, email, phone, preferred_channel, contacts, properties, status, notes, custom_fields, created_at, updated_at',
            { count: 'exact' }
          )
          .eq('organisation_id', organisationId);

        if (filters.customerType && filters.customerType !== 'all') {
          query = query.eq('customer_type', filters.customerType);
        }
        if (filters.status && filters.status !== 'all') query = query.eq('status', filters.status);
        if (filters.search && filters.search.trim()) {
          const term = filters.search.trim();
          query = query.or(
            `customer_name.ilike.%${term}%,company_name.ilike.%${term}%,email.ilike.%${term}%,phone.ilike.%${term}%`
          );
        }

        const page = Number(filters.page) || 1;
        const pageSize = Number(filters.pageSize) || 15;
        const from = (page - 1) * pageSize;
        const to = from + pageSize - 1;

        query = query
          .order(filters.sortBy || 'created_at', { ascending: filters.sortDir === 'asc' })
          .range(from, to);

        const { data, error, count } = await query;
        if (error) throw new Error(error.message);
        return { success: true, data: { customers: data || [], totalCount: count || 0 } };
      }

      case 'createCustomer': {
        const input = payload.input || {};
        const normEmail = input.email?.trim().toLowerCase() || null;
        const normPhone = input.phone?.trim() || null;

        if (normEmail) {
          const { data: dupEmail } = await client
            .from('cc_customers')
            .select('id')
            .eq('organisation_id', organisationId)
            .ilike('email', normEmail)
            .limit(1)
            .maybeSingle();
          if (dupEmail) throw new Error('A customer with this email already exists in your organization.');
        }
        if (normPhone) {
          const { data: dupPhone } = await client
            .from('cc_customers')
            .select('id')
            .eq('organisation_id', organisationId)
            .eq('phone', normPhone)
            .limit(1)
            .maybeSingle();
          if (dupPhone) throw new Error('A customer with this phone number already exists in your organization.');
        }

        const { data, error } = await client
          .from('cc_customers')
          .insert({
            organisation_id: organisationId,
            customer_reference: input.customer_reference?.trim() || null,
            customer_name: String(input.customer_name || '').trim(),
            company_name: input.company_name?.trim() || null,
            customer_type: input.customer_type || 'business',
            email: input.email?.trim() || null,
            phone: input.phone?.trim() || null,
            preferred_channel: input.preferred_channel || 'email',
            contacts: Array.isArray(input.contacts) ? input.contacts : [],
            properties: Array.isArray(input.properties) ? input.properties : [],
            notes: input.notes?.trim() || null,
            status: input.status || 'active',
            custom_fields: input.custom_fields || {},
          })
          .select('*')
          .single();
        if (error) {
          if (error.code === '23505' || error.message.toLowerCase().includes('duplicate')) {
            throw new Error('A customer with this reference or identifier already exists.');
          }
          throw new Error(error.message);
        }
        return { success: true, data };
      }

      case 'updateCustomer': {
        const input = payload.input || {};
        const updatePayload = {
          customer_reference: input.customer_reference?.trim() || null,
          customer_name: String(input.customer_name || '').trim(),
          company_name: input.company_name?.trim() || null,
          customer_type: input.customer_type || 'business',
          email: input.email?.trim() || null,
          phone: input.phone?.trim() || null,
          preferred_channel: input.preferred_channel || 'email',
          contacts: Array.isArray(input.contacts) ? input.contacts : [],
          properties: Array.isArray(input.properties) ? input.properties : [],
          notes: input.notes?.trim() || null,
          status: input.status || 'active',
          updated_at: new Date().toISOString(),
        };
        if (input.custom_fields !== undefined) updatePayload.custom_fields = input.custom_fields;

        const { data, error } = await client
          .from('cc_customers')
          .update(updatePayload)
          .eq('organisation_id', organisationId)
          .eq('id', payload.customerId)
          .select('*')
          .single();
        if (error) {
          if (error.code === '23505' || error.message.toLowerCase().includes('duplicate')) {
            throw new Error('A customer with this reference or identifier already exists.');
          }
          throw new Error(error.message);
        }
        return { success: true, data };
      }

      case 'customerTickets': {
        const { data, error } = await client
          .from('cc_tickets')
          .select(TICKET_WITH_RELATIONS)
          .eq('organisation_id', organisationId)
          .eq('customer_id', payload.customerId)
          .order('created_at', { ascending: false })
          .limit(50);
        if (error) throw new Error(error.message);
        return { success: true, data: data || [] };
      }

      case 'customerContracts': {
        const { data, error } = await client
          .from('cc_service_contracts')
          .select('*')
          .eq('organisation_id', organisationId)
          .eq('customer_id', payload.customerId)
          .order('created_at', { ascending: false });
        if (error) throw new Error(error.message);
        return { success: true, data: data || [] };
      }

      case 'createServiceType': {
        const input = payload.input || {};
        const { data, error } = await client
          .from('cc_service_types')
          .insert({
            organisation_id: organisationId,
            service_name: String(input.service_name || '').trim(),
            description: input.description?.trim() || null,
            is_active: input.is_active,
          })
          .select('*')
          .single();
        if (error) throw new Error(error.message);
        return { success: true, data };
      }

      case 'updateServiceType': {
        const input = payload.input || {};
        const { data, error } = await client
          .from('cc_service_types')
          .update({
            service_name: String(input.service_name || '').trim(),
            description: input.description?.trim() || null,
            is_active: input.is_active,
            updated_at: new Date().toISOString(),
          })
          .eq('organisation_id', organisationId)
          .eq('id', payload.serviceTypeId)
          .select('*')
          .single();
        if (error) throw new Error(error.message);
        return { success: true, data };
      }

      case 'toggleServiceTypeActive': {
        const { data, error } = await client
          .from('cc_service_types')
          .update({ is_active: Boolean(payload.isActive), updated_at: new Date().toISOString() })
          .eq('organisation_id', organisationId)
          .eq('id', payload.serviceTypeId)
          .select('*')
          .single();
        if (error) throw new Error(error.message);
        return { success: true, data };
      }

      case 'listKbArticles': {
        const filters = payload.filters || {};
        let query = client
          .from('cc_knowledge_base_articles')
          .select('*', { count: 'exact' })
          .eq('organisation_id', organisationId);
        if (filters.status && filters.status !== 'all') query = query.eq('status', filters.status);
        if (filters.category && filters.category !== 'all') query = query.eq('category', filters.category);
        if (filters.articleType && filters.articleType !== 'all') query = query.eq('article_type', filters.articleType);
        if (filters.search && filters.search.trim()) {
          const term = filters.search.trim();
          query = query.or(`title.ilike.%${term}%,content.ilike.%${term}%`);
        }
        const page = Number(filters.page) || 1;
        const pageSize = Number(filters.pageSize) || 12;
        const from = (page - 1) * pageSize;
        const to = from + pageSize - 1;
        query = query
          .order(filters.sortBy || 'updated_at', { ascending: filters.sortDir === 'asc' })
          .range(from, to);
        const { data, error, count } = await query;
        if (error) throw new Error(error.message);
        return { success: true, data: { articles: data || [], totalCount: count || 0 } };
      }

      case 'listPublishedKbArticles': {
        const { data, error } = await client
          .from('cc_knowledge_base_articles')
          .select('id, organisation_id, title, content, category, tags, status, version, published_at, created_at, updated_at')
          .eq('organisation_id', organisationId)
          .eq('status', 'published')
          .order('updated_at', { ascending: false });
        if (error) throw new Error(error.message);
        return { success: true, data: data || [] };
      }

      case 'createKbArticle': {
        const input = payload.input || {};
        const now = new Date().toISOString();
        const { data, error } = await client
          .from('cc_knowledge_base_articles')
          .insert({
            organisation_id: organisationId,
            title: String(input.title || '').trim(),
            content: String(input.content || '').trim(),
            category: input.category?.trim() || null,
            tags: Array.isArray(input.tags) ? input.tags : [],
            status: input.status,
            article_type: input.article_type || 'article',
            question: input.question?.trim() || null,
            short_answer: input.short_answer?.trim() || null,
            keywords: Array.isArray(input.keywords) ? input.keywords : [],
            last_reviewed_at: input.last_reviewed_at || null,
            version: 1,
            published_at: input.status === 'published' ? now : null,
          })
          .select('*')
          .single();
        if (error) throw new Error(error.message);
        return { success: true, data };
      }

      case 'updateKbArticle': {
        const input = payload.input || {};
        const now = new Date().toISOString();
        const updatePayload = {
          title: String(input.title || '').trim(),
          content: String(input.content || '').trim(),
          category: input.category?.trim() || null,
          tags: Array.isArray(input.tags) ? input.tags : [],
          status: input.status,
          article_type: input.article_type || 'article',
          question: input.question?.trim() || null,
          short_answer: input.short_answer?.trim() || null,
          keywords: Array.isArray(input.keywords) ? input.keywords : [],
          last_reviewed_at: input.last_reviewed_at !== undefined ? input.last_reviewed_at : undefined,
          version: (Number(payload.currentVersion) || 1) + 1,
          updated_at: now,
        };
        if (updatePayload.last_reviewed_at === undefined) delete updatePayload.last_reviewed_at;
        if (input.status === 'published') updatePayload.published_at = now;
        const { data, error } = await client
          .from('cc_knowledge_base_articles')
          .update(updatePayload)
          .eq('organisation_id', organisationId)
          .eq('id', payload.articleId)
          .select('*')
          .single();
        if (error) throw new Error(error.message);
        return { success: true, data };
      }

      case 'updateKbArticleStatus': {
        const now = new Date().toISOString();
        const updatePayload = { status: payload.status, updated_at: now };
        if (payload.status === 'published') updatePayload.published_at = now;
        const { data, error } = await client
          .from('cc_knowledge_base_articles')
          .update(updatePayload)
          .eq('organisation_id', organisationId)
          .eq('id', payload.articleId)
          .select('*')
          .single();
        if (error) throw new Error(error.message);
        return { success: true, data };
      }

      case 'uploadKbDocument': {
        const fileName = String(payload.fileName || '').trim();
        const mimeType = String(payload.mimeType || 'application/octet-stream').trim();
        const fileBase64 = String(payload.fileBase64 || '');
        if (!fileName || !fileBase64) throw new Error('File name and content are required.');

        const ext = fileName.split('.').pop()?.toLowerCase() || '';
        if (!['pdf', 'docx', 'txt'].includes(ext)) {
          throw new Error('Only PDF, DOCX, and TXT files are supported.');
        }

        const buffer = Buffer.from(fileBase64, 'base64');
        if (buffer.length > 10 * 1024 * 1024) {
          throw new Error('File size exceeds the 10 MB maximum.');
        }

        const safeName = fileName.replace(/[^a-zA-Z0-9._-]+/g, '_');
        const storagePath = `${organisationId}/${Date.now()}_${safeName}`;
        const { error: uploadErr } = await client.storage
          .from('cc-kb-documents')
          .upload(storagePath, buffer, { contentType: mimeType, upsert: false });
        if (uploadErr) throw new Error(uploadErr.message);

        const defaultTitle = fileName.replace(/\.[^/.]+$/, '') || fileName;
        const { data, error } = await client
          .from('cc_knowledge_base_articles')
          .insert({
            organisation_id: organisationId,
            title: defaultTitle,
            content: '',
            tags: [],
            keywords: [],
            status: 'draft',
            article_type: 'article',
            source_type: 'document',
            source_file_name: fileName,
            source_file_path: storagePath,
            extraction_status: 'pending',
            version: 1,
          })
          .select('*')
          .single();
        if (error) throw new Error(error.message);
        return { success: true, data };
      }

      case 'getKbDocumentSignedUrl': {
        const { data: article, error: artErr } = await client
          .from('cc_knowledge_base_articles')
          .select('id, source_file_path, source_file_name')
          .eq('organisation_id', organisationId)
          .eq('id', payload.articleId)
          .single();
        if (artErr || !article) throw new Error('Article not found.');
        if (!article.source_file_path) throw new Error('No document attached to this article.');

        const { data: signedData, error: signErr } = await client.storage
          .from('cc-kb-documents')
          .createSignedUrl(article.source_file_path, 300);
        if (signErr || !signedData?.signedUrl) {
          throw new Error(signErr?.message || 'Failed to generate download link.');
        }
        return {
          success: true,
          data: { signedUrl: signedData.signedUrl, fileName: article.source_file_name || null },
        };
      }

      case 'listKbCategories': {
        const { data, error } = await client
          .from('cc_kb_categories')
          .select('*')
          .eq('organisation_id', organisationId)
          .order('sort_order', { ascending: true })
          .order('name', { ascending: true });
        if (error) throw new Error(error.message);
        return { success: true, data: data || [] };
      }

      case 'saveKbCategory': {
        const input = payload.input || {};
        const row = {
          organisation_id: organisationId,
          name: String(input.name || '').trim(),
          description: input.description?.trim() || null,
          sort_order: Number.isFinite(Number(input.sort_order)) ? Number(input.sort_order) : 0,
        };
        if (input.id) {
          const { data, error } = await client
            .from('cc_kb_categories')
            .update(row)
            .eq('organisation_id', organisationId)
            .eq('id', input.id)
            .select('*')
            .single();
          if (error) throw new Error(error.message);
          return { success: true, data };
        }
        const { data, error } = await client
          .from('cc_kb_categories')
          .insert(row)
          .select('*')
          .single();
        if (error) throw new Error(error.message);
        return { success: true, data };
      }

      case 'deleteKbCategory': {
        const { error } = await client
          .from('cc_kb_categories')
          .delete()
          .eq('organisation_id', organisationId)
          .eq('id', payload.categoryId);
        if (error) throw new Error(error.message);
        return { success: true, data: { id: payload.categoryId } };
      }

      case 'listKbDraftReplies': {
        let query = client
          .from('cc_kb_draft_replies')
          .select('*')
          .eq('organisation_id', organisationId)
          .order('created_at', { ascending: false });
        if (payload.status && payload.status !== 'all') {
          query = query.eq('status', payload.status);
        }
        const { data, error } = await query;
        if (error) throw new Error(error.message);
        return { success: true, data: data || [] };
      }

      case 'updateKbDraftReplyStatus': {
        const now = new Date().toISOString();
        const nextStatus = payload.status;

        // Fetch existing draft and verify organisation ownership
        const { data: existingDraft, error: draftErr } = await client
          .from('cc_kb_draft_replies')
          .select('*')
          .eq('organisation_id', organisationId)
          .eq('id', payload.draftId)
          .maybeSingle();
        if (draftErr) throw new Error(draftErr.message);
        if (!existingDraft) {
          throw new Error('Draft reply not found for this organisation.');
        }

        if (nextStatus === 'approved' || nextStatus === 'sent') {
          if (existingDraft.status === 'sent') {
            throw new Error('This draft reply has already been sent.');
          }

          const approvedReply = (
            typeof payload.draftAnswer === 'string'
              ? payload.draftAnswer
              : existingDraft.draft_answer || ''
          ).trim();
          if (!approvedReply) {
            throw new Error('Approved reply content cannot be empty.');
          }

          const baseWebhookUrl = process.env.N8N_KB_DRAFT_WEBHOOK_URL;
          console.log('[updateKbDraftReplyStatus] N8N_KB_DRAFT_WEBHOOK_URL loaded:', Boolean(baseWebhookUrl));
          if (!baseWebhookUrl) {
            throw new Error('N8N_KB_DRAFT_WEBHOOK_URL is not configured in environment.');
          }
          const webhookUrl = `${baseWebhookUrl}?action=${encodeURIComponent('approve')}&draftId=${encodeURIComponent(existingDraft.id)}`;

          if (
            typeof payload.draftAnswer === 'string' &&
            approvedReply !== (existingDraft.draft_answer || '').trim()
          ) {
            const { error: saveDraftErr } = await client
              .from('cc_kb_draft_replies')
              .update({ draft_answer: approvedReply })
              .eq('organisation_id', organisationId)
              .eq('id', payload.draftId);
            if (saveDraftErr) throw new Error(saveDraftErr.message);
          }

          let webhookOk = false;
          let webhookErrorMsg = 'Failed to send reply via n8n webhook.';
          try {
            const res = await fetch(webhookUrl, {
              method: 'GET',
              signal: AbortSignal.timeout(15000),
            });
            const bodyText = await res.text().catch(() => '');
            const hasResponseRecorded = bodyText.includes('Response Recorded');
            const hasLinkExpired = bodyText.includes('Link Expired');
            console.log('[updateKbDraftReplyStatus] webhook status:', res.status, {
              responseRecorded: hasResponseRecorded,
              linkExpired: hasLinkExpired,
            });
            if (!res.ok) {
              webhookErrorMsg = `Webhook returned HTTP ${res.status}${bodyText ? `: ${bodyText.slice(0, 200)}` : ''}`;
            } else if (hasLinkExpired) {
              webhookErrorMsg = 'This draft was already actioned or is no longer pending';
            } else if (hasResponseRecorded) {
              webhookOk = true;
            } else {
              webhookErrorMsg = `Unexpected response from n8n webhook${bodyText ? `: ${bodyText.slice(0, 200)}` : '.'}`;
            }
          } catch (err) {
            webhookErrorMsg =
              err?.name === 'TimeoutError'
                ? 'n8n webhook request timed out.'
                : err?.message || 'n8n webhook request failed.';
          }

          if (!webhookOk) {
            throw new Error(webhookErrorMsg);
          }

          const { data: latestDraft } = await client
            .from('cc_kb_draft_replies')
            .select('*')
            .eq('organisation_id', organisationId)
            .eq('id', payload.draftId)
            .maybeSingle();
          return { success: true, data: latestDraft || existingDraft };
        }

        const updatePayload = {
          status: nextStatus,
          review_note: payload.reviewNote ?? null,
          reviewed_at: now,
        };
        if (typeof payload.draftAnswer === 'string') {
          updatePayload.draft_answer = payload.draftAnswer;
        }
        const { data, error } = await client
          .from('cc_kb_draft_replies')
          .update(updatePayload)
          .eq('organisation_id', organisationId)
          .eq('id', payload.draftId)
          .select('*')
          .single();
        if (error) throw new Error(error.message);
        return { success: true, data };
      }

      case 'listKbGaps': {
        let query = client
          .from('cc_kb_gaps')
          .select('*')
          .eq('organisation_id', organisationId)
          .order('created_at', { ascending: false });
        if (payload.status && payload.status !== 'all') {
          query = query.eq('status', payload.status);
        }
        const { data, error } = await query;
        if (error) throw new Error(error.message);
        return { success: true, data: data || [] };
      }

      case 'updateKbGapStatus': {
        const { data, error } = await client
          .from('cc_kb_gaps')
          .update({ status: payload.status })
          .eq('organisation_id', organisationId)
          .eq('id', payload.gapId)
          .select('*')
          .single();
        if (error) throw new Error(error.message);
        return { success: true, data };
      }

      case 'listExpiringContracts': {
        const today = new Date();
        const todayStr = today.toISOString().split('T')[0];
        const futureStr = new Date(today.getTime() + 30 * 86400000).toISOString().split('T')[0];
        const { data, error } = await client
          .from('cc_service_contracts')
          .select(`*, customer:cc_customers(id, customer_name, email, phone)`)
          .eq('organisation_id', organisationId)
          .eq('status', 'active')
          .gte('expiry_date', todayStr)
          .lte('expiry_date', futureStr)
          .order('expiry_date', { ascending: true });
        if (error) throw new Error(error.message);
        return { success: true, data: data || [] };
      }

      case 'listContractsPaginated': {
        const filters = payload.filters || {};
        let query = client
          .from('cc_service_contracts')
          .select(`*, customer:cc_customers(id, customer_name, email, phone)`, { count: 'exact' })
          .eq('organisation_id', organisationId);
        if (filters.status && filters.status !== 'all') query = query.eq('status', filters.status);
        if (filters.expiryBefore) query = query.lte('expiry_date', filters.expiryBefore);
        if (filters.search && filters.search.trim()) {
          const term = filters.search.trim();
          const { data: matchingCustomers } = await client
            .from('cc_customers')
            .select('id')
            .eq('organisation_id', organisationId)
            .ilike('customer_name', `%${term}%`)
            .limit(50);
          const customerIds = (matchingCustomers || []).map((c) => c.id);
          if (customerIds.length > 0) {
            query = query.or(`contract_reference.ilike.%${term}%,customer_id.in.(${customerIds.join(',')})`);
          } else {
            query = query.ilike('contract_reference', `%${term}%`);
          }
        }
        const page = Number(filters.page) || 1;
        const pageSize = Number(filters.pageSize) || 12;
        const from = (page - 1) * pageSize;
        const to = from + pageSize - 1;
        query = query
          .order(filters.sortBy || 'expiry_date', { ascending: filters.sortDir === 'asc' })
          .range(from, to);
        const { data, error, count } = await query;
        if (error) throw new Error(error.message);
        return { success: true, data: { contracts: data || [], totalCount: count || 0 } };
      }

      case 'createContract': {
        const input = payload.input || {};
        const { data, error } = await client
          .from('cc_service_contracts')
          .insert({
            organisation_id: organisationId,
            customer_id: input.customer_id,
            contract_reference: input.contract_reference?.trim() || null,
            contract_type: input.contract_type?.trim() || null,
            service_description: input.service_description?.trim() || null,
            start_date: input.start_date || null,
            expiry_date: input.expiry_date || null,
            status: input.status || 'active',
            notes: input.notes?.trim() || null,
          })
          .select(`*, customer:cc_customers(id, customer_name, email, phone)`)
          .single();
        if (error) throw new Error(error.message);
        return { success: true, data };
      }

      case 'updateContract': {
        const input = payload.input || {};
        const { data, error } = await client
          .from('cc_service_contracts')
          .update({
            customer_id: input.customer_id,
            contract_reference: input.contract_reference?.trim() || null,
            contract_type: input.contract_type?.trim() || null,
            service_description: input.service_description?.trim() || null,
            start_date: input.start_date || null,
            expiry_date: input.expiry_date || null,
            status: input.status || 'active',
            notes: input.notes?.trim() || null,
            updated_at: new Date().toISOString(),
          })
          .eq('organisation_id', organisationId)
          .eq('id', payload.contractId)
          .select(`*, customer:cc_customers(id, customer_name, email, phone)`)
          .single();
        if (error) throw new Error(error.message);
        return { success: true, data };
      }

      case 'listRemindersPaginated': {
        const filters = payload.filters || {};
        let query = client
          .from('cc_renewal_reminders')
          .select(
            `*, customer:cc_customers(id, customer_name, email, phone), contract:cc_service_contracts(id, contract_reference, expiry_date, status)`,
            { count: 'exact' }
          )
          .eq('organisation_id', organisationId);
        if (filters.status && filters.status !== 'all') query = query.eq('status', filters.status);
        if (filters.search && filters.search.trim()) {
          const term = filters.search.trim();
          const { data: matchingCustomers } = await client
            .from('cc_customers')
            .select('id')
            .eq('organisation_id', organisationId)
            .ilike('customer_name', `%${term}%`)
            .limit(50);
          const customerIds = (matchingCustomers || []).map((c) => c.id);
          if (customerIds.length > 0) query = query.in('customer_id', customerIds);
          else return { success: true, data: { reminders: [], totalCount: 0 } };
        }
        const page = Number(filters.page) || 1;
        const pageSize = Number(filters.pageSize) || 12;
        const from = (page - 1) * pageSize;
        const to = from + pageSize - 1;
        query = query.order('scheduled_at', { ascending: false }).range(from, to);
        const { data, error, count } = await query;
        if (error) throw new Error(error.message);
        return { success: true, data: { reminders: data || [], totalCount: count || 0 } };
      }

      case 'scheduleReminder': {
        const input = payload.input || {};
        const { data: contractRow, error: contractErr } = await client
          .from('cc_service_contracts')
          .select('id, customer_id, expiry_date')
          .eq('organisation_id', organisationId)
          .eq('id', input.contract_id)
          .single();
        if (contractErr || !contractRow) throw new Error('Selected service contract was not found.');
        if (contractRow.customer_id !== input.customer_id) {
          throw new Error('Selected contract does not belong to the selected customer.');
        }

        const { data, error } = await client
          .from('cc_renewal_reminders')
          .insert({
            organisation_id: organisationId,
            contract_id: input.contract_id,
            customer_id: input.customer_id,
            reminder_type: 'manual',
            for_expiry_date: contractRow.expiry_date || null,
            scheduled_at: input.scheduled_at,
            channel: 'email',
            message_content: input.message_content?.trim() || null,
            status: 'scheduled',
            sent_at: null,
          })
          .select(
            `*, customer:cc_customers(id, customer_name, email, phone), contract:cc_service_contracts(id, contract_reference, expiry_date, status)`
          )
          .single();
        if (error) throw new Error(error.message);
        return { success: true, data };
      }

      case 'cancelReminder': {
        const { data, error } = await client
          .from('cc_renewal_reminders')
          .update({ status: 'cancelled', updated_at: new Date().toISOString() })
          .eq('organisation_id', organisationId)
          .eq('id', payload.reminderId)
          .eq('status', 'scheduled')
          .select(
            `*, customer:cc_customers(id, customer_name, email, phone), contract:cc_service_contracts(id, contract_reference, expiry_date, status)`
          )
          .maybeSingle();
        if (error) throw new Error(error.message);
        if (!data) throw new Error('Only scheduled reminders can be cancelled.');
        return { success: true, data };
      }

      case 'listRenewalDue': {
        const filters = payload.filters || {};
        let query = client
          .from('cc_v_renewal_due')
          .select('*')
          .eq('organisation_id', organisationId);
        if (filters.followup_status && filters.followup_status !== 'all') {
          query = query.eq('followup_status', filters.followup_status);
        }
        if (filters.bucket === 'overdue') {
          query = query.lt('days_left', 0);
        } else if (filters.bucket === '0_7') {
          query = query.gte('days_left', 0).lte('days_left', 7);
        } else if (filters.bucket === '8_30') {
          query = query.gte('days_left', 8).lte('days_left', 30);
        } else if (filters.bucket === '31_90') {
          query = query.gte('days_left', 31).lte('days_left', 90);
        }
        const { data, error } = await query.order('days_left', { ascending: true });
        if (error) throw new Error(error.message);
        return { success: true, data: data || [] };
      }

      case 'updateContractFollowup': {
        const input = payload.input || {};
        const { data, error } = await client
          .from('cc_service_contracts')
          .update({
            followup_status: input.followup_status,
            followup_note: input.followup_note?.trim() || null,
            followed_up_at: input.followed_up_at || new Date().toISOString(),
            updated_at: new Date().toISOString(),
          })
          .eq('organisation_id', organisationId)
          .eq('id', payload.contractId)
          .select('*')
          .single();
        if (error) throw new Error(error.message);
        return { success: true, data };
      }

      case 'getReminderSettings': {
        const { data, error } = await client
          .from('cc_reminder_settings')
          .select('*')
          .eq('organisation_id', organisationId)
          .maybeSingle();
        if (error) throw new Error(error.message);
        return { success: true, data: data || null };
      }

      case 'upsertReminderSettings': {
        const input = payload.input || {};
        const { data, error } = await client
          .from('cc_reminder_settings')
          .upsert(
            {
              organisation_id: organisationId,
              enabled: Boolean(input.enabled),
              days_before: Array.isArray(input.days_before) ? input.days_before : [30, 14, 7],
              updated_at: new Date().toISOString(),
            },
            { onConflict: 'organisation_id' }
          )
          .select('*')
          .single();
        if (error) throw new Error(error.message);
        return { success: true, data };
      }

      case 'listChannelAccounts': {
        const { data, error } = await client
          .from('cc_channel_accounts')
          .select(CHANNEL_SAFE_COLUMNS)
          .eq('organisation_id', organisationId)
          .order('created_at', { ascending: false });
        if (error) throw new Error(error.message);
        return { success: true, data: data || [] };
      }

      case 'createChannelAccount': {
        const input = payload.input || {};
        const { data, error } = await client
          .from('cc_channel_accounts')
          .insert({
            organisation_id: organisationId,
            channel: input.channel,
            account_name: String(input.account_name || '').trim(),
            email_address: input.email_address?.trim() || null,
            provider: input.provider?.trim() || null,
            provider_account_id: input.provider_account_id?.trim() || null,
            is_active: Boolean(input.is_active),
          })
          .select(CHANNEL_SAFE_COLUMNS)
          .single();
        if (error) {
          if (error.code === '23505' || error.message.toLowerCase().includes('duplicate')) {
            throw new Error('A channel account with this configuration already exists.');
          }
          throw new Error(error.message);
        }
        return { success: true, data };
      }

      case 'updateChannelAccount': {
        const input = payload.input || {};
        const { data, error } = await client
          .from('cc_channel_accounts')
          .update({
            channel: input.channel,
            account_name: String(input.account_name || '').trim(),
            email_address: input.email_address?.trim() || null,
            provider: input.provider?.trim() || null,
            provider_account_id: input.provider_account_id?.trim() || null,
            is_active: Boolean(input.is_active),
            updated_at: new Date().toISOString(),
          })
          .eq('organisation_id', organisationId)
          .eq('id', payload.accountId)
          .select(CHANNEL_SAFE_COLUMNS)
          .single();
        if (error) throw new Error(error.message);
        return { success: true, data };
      }

      case 'toggleChannelAccountActive': {
        const { data, error } = await client
          .from('cc_channel_accounts')
          .update({ is_active: Boolean(payload.isActive), updated_at: new Date().toISOString() })
          .eq('organisation_id', organisationId)
          .eq('id', payload.accountId)
          .select(CHANNEL_SAFE_COLUMNS)
          .single();
        if (error) throw new Error(error.message);
        return { success: true, data };
      }

      case 'countSegmentCustomers': {
        const criteria = payload.criteria || {};
        let query = client
          .from('cc_customer_last_service')
          .select('id', { count: 'exact', head: true })
          .eq('organisation_id', organisationId)
          .or('do_not_contact.is.null,do_not_contact.eq.false')
          .not('email', 'is', null)
          .neq('email', '');
        if (criteria.status && criteria.status !== 'all') query = query.eq('status', criteria.status);
        if (criteria.customer_type && criteria.customer_type !== 'all') {
          query = query.eq('customer_type', criteria.customer_type);
        }
        if (criteria.preferred_channel && criteria.preferred_channel !== 'all') {
          query = query.eq('preferred_channel', criteria.preferred_channel);
        }
        if (criteria.inactive_days !== undefined && criteria.inactive_days !== null && criteria.inactive_days !== '') {
          const days = Number(criteria.inactive_days);
          if (Number.isInteger(days) && days > 0) {
            const cutoff = new Date(Date.now() - days * 86400000).toISOString();
            query = query.lt('last_service_at', cutoff);
          }
        }
        const { count, error } = await query;
        if (error) throw new Error(error.message);
        return { success: true, data: count || 0 };
      }

      case 'listCustomerSegments': {
        const { data, error } = await client
          .from('cc_customer_segments')
          .select('*')
          .eq('organisation_id', organisationId)
          .order('created_at', { ascending: false });
        if (error) throw new Error(error.message);
        return { success: true, data: data || [] };
      }

      case 'createCustomerSegment': {
        const input = payload.input || {};
        const name = String(input.name || '').trim();
        if (!name) throw new Error('Segment name is required.');
        const { count, error: countErr } = await client
          .from('cc_customer_segments')
          .select('id', { count: 'exact', head: true })
          .eq('organisation_id', organisationId);
        if (countErr) throw new Error(countErr.message);
        if ((count || 0) >= 25) {
          throw new Error('Maximum of 25 customer segments reached for this organisation.');
        }
        const { data, error } = await client
          .from('cc_customer_segments')
          .insert({
            organisation_id: organisationId,
            name,
            criteria: sanitizeSegmentCriteria(input.criteria),
          })
          .select('*')
          .single();
        if (error) {
          if (error.code === '23505') {
            throw new Error(`A segment named "${name}" already exists.`);
          }
          throw new Error(error.message);
        }
        return { success: true, data };
      }

      case 'updateCustomerSegment': {
        const input = payload.input || {};
        const name = String(input.name || '').trim();
        if (!name) throw new Error('Segment name is required.');
        const { data, error } = await client
          .from('cc_customer_segments')
          .update({
            name,
            criteria: sanitizeSegmentCriteria(input.criteria),
            updated_at: new Date().toISOString(),
          })
          .eq('organisation_id', organisationId)
          .eq('id', payload.segmentId)
          .select('*')
          .single();
        if (error) {
          if (error.code === '23505') {
            throw new Error(`A segment named "${name}" already exists.`);
          }
          throw new Error(error.message);
        }
        return { success: true, data };
      }

      case 'deleteCustomerSegment': {
        const { error } = await client
          .from('cc_customer_segments')
          .delete()
          .eq('organisation_id', organisationId)
          .eq('id', payload.segmentId);
        if (error) throw new Error(error.message);
        return { success: true, data: true };
      }

      case 'listCampaignsPaginated': {
        const filters = payload.filters || {};
        let query = client
          .from('cc_campaigns')
          .select('*', { count: 'exact' })
          .eq('organisation_id', organisationId);
        if (filters.campaignType && filters.campaignType !== 'all') {
          query = query.eq('campaign_type', filters.campaignType);
        }
        if (filters.channel && filters.channel !== 'all') query = query.eq('channel', filters.channel);
        if (filters.status && filters.status !== 'all') query = query.eq('status', filters.status);
        if (filters.search && filters.search.trim()) {
          query = query.ilike('campaign_name', `%${filters.search.trim()}%`);
        }
        const page = Number(filters.page) || 1;
        const pageSize = Number(filters.pageSize) || 12;
        const from = (page - 1) * pageSize;
        const to = from + pageSize - 1;
        query = query
          .order(filters.sortBy || 'created_at', { ascending: filters.sortDir === 'asc' })
          .range(from, to);
        const { data, error, count } = await query;
        if (error) throw new Error(error.message);
        return { success: true, data: { campaigns: data || [], totalCount: count || 0 } };
      }

      case 'createCampaign': {
        const normalized = validateCampaignInput(payload.input || {});
        const { data, error } = await client
          .from('cc_campaigns')
          .insert({
            organisation_id: organisationId,
            ...normalized,
            recipient_results: [],
          })
          .select('*')
          .single();
        if (error) throw new Error(error.message);
        return { success: true, data };
      }

      case 'updateCampaign': {
        const { data: existing, error: fetchErr } = await client
          .from('cc_campaigns')
          .select('id, status')
          .eq('organisation_id', organisationId)
          .eq('id', payload.campaignId)
          .maybeSingle();
        if (fetchErr) throw new Error(fetchErr.message);
        if (!existing) throw new Error('Campaign not found.');
        if (existing.status !== 'draft' && existing.status !== 'scheduled') {
          throw new Error(`Campaigns with status "${existing.status}" cannot be edited.`);
        }

        const normalized = validateCampaignInput(payload.input || {});
        const { data, error } = await client
          .from('cc_campaigns')
          .update({
            ...normalized,
            updated_at: new Date().toISOString(),
          })
          .eq('organisation_id', organisationId)
          .eq('id', payload.campaignId)
          .in('status', ['draft', 'scheduled'])
          .select('*')
          .single();
        if (error) throw new Error(error.message);
        return { success: true, data };
      }

      case 'cancelCampaign': {
        const { data: existing, error: fetchErr } = await client
          .from('cc_campaigns')
          .select('id, status')
          .eq('organisation_id', organisationId)
          .eq('id', payload.campaignId)
          .maybeSingle();
        if (fetchErr) throw new Error(fetchErr.message);
        if (!existing) throw new Error('Campaign not found.');
        if (!['draft', 'scheduled', 'running'].includes(existing.status)) {
          throw new Error(`Campaigns with status "${existing.status}" cannot be cancelled.`);
        }

        const { data, error } = await client
          .from('cc_campaigns')
          .update({
            status: 'cancelled',
            updated_at: new Date().toISOString(),
          })
          .eq('organisation_id', organisationId)
          .eq('id', payload.campaignId)
          .in('status', ['draft', 'scheduled', 'running'])
          .select('*')
          .single();
        if (error) throw new Error(error.message);
        return { success: true, data };
      }

      case 'getCampaignStats': {
        const { data: camp, error: campErr } = await client
          .from('cc_campaigns')
          .select('id')
          .eq('organisation_id', organisationId)
          .eq('id', payload.campaignId)
          .maybeSingle();
        if (campErr) throw new Error(campErr.message);
        if (!camp) throw new Error('Campaign not found.');

        const { data, error } = await client
          .from('cc_campaign_stats')
          .select('*')
          .eq('campaign_id', payload.campaignId)
          .maybeSingle();
        if (error) throw new Error(error.message);
        return {
          success: true,
          data: {
            sent: Number(data?.sent ?? data?.sent_count ?? data?.total_sent ?? 0),
            failed: Number(data?.failed ?? data?.failed_count ?? data?.total_failed ?? 0),
            replies: Number(
              data?.replies ?? data?.reply_count ?? data?.replied_count ?? data?.replies_count ?? 0
            ),
            renewals: Number(
              data?.renewals ?? data?.renewal_count ?? data?.renewed_count ?? data?.renewals_count ?? 0
            ),
          },
        };
      }

      case 'listCampaignRecipients': {
        const { data: camp, error: campErr } = await client
          .from('cc_campaigns')
          .select('id')
          .eq('organisation_id', organisationId)
          .eq('id', payload.campaignId)
          .maybeSingle();
        if (campErr) throw new Error(campErr.message);
        if (!camp) throw new Error('Campaign not found.');

        const { data, error } = await client
          .from('cc_campaign_recipients')
          .select('*, customer:cc_customers(id, customer_name)')
          .eq('campaign_id', payload.campaignId)
          .order('sent_at', { ascending: false, nullsFirst: false })
          .limit(100);
        if (error) throw new Error(error.message);
        return { success: true, data: data || [] };
      }

      case 'updateP2OrganisationOnboarding': {
        const input = payload.input || {};
        const update = {
          industry: cleanText(input.industry),
          contact_name: cleanText(input.contact_name),
          contact_phone: cleanText(input.contact_phone),
          address: cleanText(input.address),
          website: cleanText(input.website),
          timezone: input.timezone || 'UTC',
          currency: input.currency || 'USD',
          support_email: cleanText(input.support_email),
          onboarding_completed: Boolean(input.onboarding_completed),
          updated_at: new Date().toISOString(),
        };
        const name = cleanText(input.company_name || input.organisation_name);
        if (name) update.organisation_name = name;
        if (input.industryPackId !== undefined) {
          const packId = cleanText(input.industryPackId);
          if (packId) {
            const { data: pack, error: packErr } = await client
              .from('cc_industry_packs')
              .select('id')
              .eq('id', packId)
              .eq('status', 'published')
              .maybeSingle();
            if (packErr) throw new Error(packErr.message);
            if (!pack) throw new Error('Selected industry pack not found or not published.');
            update.industry_pack_id = pack.id;
          } else {
            update.industry_pack_id = null;
          }
        }
        const { data, error } = await client
          .from('cc_organisations')
          .update(update)
          .eq('id', organisationId)
          .select('*')
          .single();
        if (error) throw new Error(friendlyDbError(error, 'Failed to update organization.'));
        return { success: true, data: toApiOrg(data) };
      }

      case 'listTeamMembers': {
        const [{ data: members, error: memErr }, { data: openTickets }] = await Promise.all([
          client
            .from('cc_organisation_members')
            .select('*')
            .eq('organisation_id', organisationId)
            .order('created_at', { ascending: true }),
          client
            .from('cc_tickets')
            .select('assigned_to')
            .eq('organisation_id', organisationId)
            .not('status', 'in', '("resolved","closed","cancelled")'),
        ]);
        if (memErr) throw new Error(memErr.message);

        const counts = {};
        for (const t of openTickets || []) {
          if (t.assigned_to) counts[t.assigned_to] = (counts[t.assigned_to] || 0) + 1;
        }
        const enriched = (members || []).map((m) => ({
          ...m,
          open_ticket_count:
            (counts[m.id] || 0) + (m.user_id && m.user_id !== m.id ? counts[m.user_id] || 0 : 0),
        }));
        return { success: true, data: enriched };
      }

      case 'listCustomRoles': {
        const { data, error } = await client
          .from('cc_custom_roles')
          .select('*')
          .eq('organisation_id', organisationId)
          .order('role_label', { ascending: true });
        if (error) throw new Error(error.message);
        return { success: true, data: data || [] };
      }

      case 'createCustomRole': {
        const roleLabel = String(payload.roleLabel || payload.role_label || '').trim();
        if (!roleLabel) throw new Error('Role name is required.');
        const roleKey = roleLabel
          .toLowerCase()
          .replace(/[^a-z0-9]+/g, '_')
          .replace(/^_+|_+$/g, '');
        if (!roleKey) throw new Error('Role name must contain letters or numbers.');
        // if (TEAM_ROLES.has(roleKey)) {
        //   throw new Error(`Role "${roleLabel}" conflicts with a built-in role.`);
        // }
        const { data: existing, error: exErr } = await client
          .from('cc_custom_roles')
          .select('id')
          .eq('organisation_id', organisationId)
          .eq('role_key', roleKey)
          .maybeSingle();
        if (exErr) throw new Error(exErr.message);
        if (existing) {
          throw new Error(`Role "${roleLabel}" already exists.`);
        }
        const { data, error } = await client
          .from('cc_custom_roles')
          .insert({
            organisation_id: organisationId,
            role_key: roleKey,
            role_label: roleLabel,
          })
          .select('*')
          .single();
        if (error) throw new Error(friendlyDbError(error, 'Failed to create custom role.'));
        return { success: true, data };
      }

      case 'inviteTeamMember': {
        const input = payload.input || {};
        const v = await validateMemberInput(client, organisationId, input, { requireEmail: true });
        const nowIso = new Date().toISOString();
        const { data, error } = await client
          .from('cc_organisation_members')
          .insert({
            organisation_id: organisationId,
            email: v.email,
            full_name: v.full_name,
            role: v.role,
            availability: v.availability,
            is_active: true,
            invitation_status: 'pending',
            invited_at: nowIso,
          })
          .select('*')
          .single();
        if (error) throw new Error(friendlyDbError(error, 'Failed to invite team member.'));

        console.log('[invite] webhook url:', process.env.N8N_INVITE_WEBHOOK_URL);
        if (process.env.N8N_INVITE_WEBHOOK_URL) {
          try {
            const res = await fetch(process.env.N8N_INVITE_WEBHOOK_URL, {
              method: 'POST',
              headers: { 'Content-Type': 'application/json' },
              body: JSON.stringify({
                memberId: data.id,
                email: data.email,
                full_name: data.full_name,
                role: data.role,
                organisationName: 'Your Org',
              }),
            });
            console.log('[invite] webhook status:', res.status);
          } catch (e) {
            console.warn('[ccApi:inviteTeamMember] n8n webhook failed:', e?.message || e);
          }
        }

        return { success: true, data };
      }

      case 'acceptTeamInvitation': {
        const { data, error } = await client
          .from('cc_organisation_members')
          .update({
            invitation_status: 'accepted',
            is_active: true,
            accepted_at: new Date().toISOString(),
            updated_at: new Date().toISOString(),
          })
          .eq('organisation_id', organisationId)
          .eq('id', payload.memberId)
          .select('*')
          .single();
        if (error) throw new Error(error.message);
        return { success: true, data };
      }

      case 'updateTeamMember': {
        const input = payload.input || {};
        const v = await validateMemberInput(client, organisationId, input, { requireEmail: false });
        const { data: existing } = await client
          .from('cc_organisation_members')
          .select('role, full_name')
          .eq('organisation_id', organisationId)
          .eq('id', payload.memberId)
          .maybeSingle();
        const { data, error } = await client
          .from('cc_organisation_members')
          .update({
            full_name: v.full_name,
            availability: v.availability,
            role: v.role,
            updated_at: new Date().toISOString(),
          })
          .eq('organisation_id', organisationId)
          .eq('id', payload.memberId)
          .select('*')
          .single();
        if (error) throw new Error(friendlyDbError(error, 'Failed to update team member.'));

        let resultData = data;
        if (existing && (existing.role !== data.role || existing.full_name !== data.full_name)) {
          const { data: reinvited, error: reinviteError } = await client
            .from('cc_organisation_members')
            .update({
              invitation_status: 'pending',
              invited_at: new Date().toISOString(),
            })
            .eq('organisation_id', organisationId)
            .eq('id', payload.memberId)
            .select('*')
            .single();
          if (reinviteError) throw new Error(friendlyDbError(reinviteError, 'Failed to update team member.'));
          resultData = reinvited;

          if (process.env.N8N_INVITE_WEBHOOK_URL) {
            try {
              await fetch(process.env.N8N_INVITE_WEBHOOK_URL, {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({
                  memberId: resultData.id,
                  email: resultData.email,
                  full_name: resultData.full_name,
                  role: resultData.role,
                  organisationName: 'Your Org',
                }),
              });
            } catch (e) {
              console.warn('[ccApi:updateTeamMember] n8n webhook failed:', e?.message || e);
            }
          }
        }

        return { success: true, data: resultData };
      }

      case 'toggleTeamMemberStatus': {
        const { data, error } = await client
          .from('cc_organisation_members')
          .update({ is_active: Boolean(payload.isActive), updated_at: new Date().toISOString() })
          .eq('organisation_id', organisationId)
          .eq('id', payload.memberId)
          .select('*')
          .single();
        if (error) throw new Error(error.message);
        return { success: true, data };
      }

      case 'removeTeamMember': {
        const { data: member, error: mErr } = await client
          .from('cc_organisation_members')
          .select('id, user_id, role')
          .eq('organisation_id', organisationId)
          .eq('id', payload.memberId)
          .single();
        if (mErr || !member) throw new Error('Team member not found.');
        if (member.role === 'owner') throw new Error('Organization Owner cannot be removed.');

        const assigneeKeys = member.user_id && member.user_id !== member.id
          ? [member.id, member.user_id]
          : [member.id];
        const { count, error: tErr } = await client
          .from('cc_tickets')
          .select('id', { count: 'exact', head: true })
          .eq('organisation_id', organisationId)
          .in('assigned_to', assigneeKeys)
          .not('status', 'in', '("resolved","closed","cancelled")');
        if (tErr) throw new Error(tErr.message);
        if ((count || 0) > 0) {
          throw new Error(`Cannot remove member with ${count} open assigned ticket(s). Reassign open tickets first.`);
        }

        const { error: delErr } = await client
          .from('cc_organisation_members')
          .delete()
          .eq('organisation_id', organisationId)
          .eq('id', payload.memberId);
        if (delErr) throw new Error(delErr.message);
        return { success: true, data: { removed: true } };
      }

      case 'revokeTeamInvitation': {
        const { data, error } = await client
          .from('cc_organisation_members')
          .update({
            invitation_status: 'revoked',
            is_active: false,
            updated_at: new Date().toISOString(),
          })
          .eq('organisation_id', organisationId)
          .eq('id', payload.memberId)
          .select('*')
          .single();
        if (error) throw new Error(error.message);
        return { success: true, data };
      }

      case 'escalateTicket': {
        const on = Boolean(payload.isEscalated);
        const { data, error } = await client
          .from('cc_tickets')
          .update({
            is_escalated: on,
            escalation_reason: on ? payload.reason || null : null,
            status: on ? 'escalated' : 'in_progress',
            updated_at: new Date().toISOString(),
          })
          .eq('organisation_id', organisationId)
          .eq('id', payload.ticketId)
          .select(TICKET_WITH_RELATIONS)
          .single();
        if (error) throw new Error(error.message);
        await recordTicketEvent(client, {
          organisationId,
          ticketId: payload.ticketId,
          eventType: on ? 'escalated' : 'de_escalated',
          newValue: on ? 'Escalated' : 'De-escalated',
          description: payload.reason || null,
        });
        if (on) {
          await notifyManagers(
            client,
            organisationId,
            data,
            'ticket_escalated',
            'Ticket Escalated',
            `Ticket ${data.ticket_number} was escalated${payload.reason ? `: ${payload.reason}` : '.'} Review and reassign or resume.`,
            ESCALATION_ROLES
          );
        }
        return { success: true, data };
      }

      case 'processNewTicket': {
        // Single pipeline step used after any new ticket: AI -> auto-assign -> auto-escalate.
        // Never throws; problems are recorded as ticket events.
        const flow = await processNewTicketFlow(client, organisationId, payload.ticketId);
        return {
          success: true,
          data: {
            analysed: flow.analysed,
            assigned: flow.assigned,
            escalated: flow.escalated,
            ticket: flow.ticket,
          },
        };
      }

      case 'analyzeTicketWithAi': {
        // Fallback / manual re-run. Normal tickets are analysed automatically by processNewTicket.
        const { parsed } = await runAiAnalysis(client, organisationId, payload.ticketId, { timeoutMs: 25000 });
        return { success: true, data: parsed };
      }

      case 'autoAssignTicket': {
        // Kept for internal / fallback use; the UI no longer exposes a separate button.
        const updated = await runAutoAssign(client, organisationId, payload.ticketId);
        return { success: true, data: updated };
      }

      case 'respondToAssignment': {
        const accepted = payload.decision === 'accept';

        if (accepted) {
          const { data: updated, error } = await client
            .from('cc_tickets')
            .update({
              assignment_status: 'accepted',
              status: 'in_progress',
              updated_at: new Date().toISOString(),
            })
            .eq('organisation_id', organisationId)
            .eq('id', payload.ticketId)
            .select(TICKET_WITH_RELATIONS)
            .single();
          if (error) throw new Error(error.message);

          await recordTicketEvent(client, {
            organisationId,
            ticketId: payload.ticketId,
            eventType: 'assignment_accepted',
            newValue: 'Accepted',
            description: payload.reason || 'Developer accepted assignment',
          });
          return { success: true, data: updated };
        }

        // ---- Reject: remember who rejected, then reassign to someone else ----
        const { data: cur, error: curErr } = await client
          .from('cc_tickets')
          .select('assigned_to, custom_fields')
          .eq('organisation_id', organisationId)
          .eq('id', payload.ticketId)
          .single();
        if (curErr || !cur) throw new Error('Ticket not found.');

        const rejectedBy = Array.isArray(cur.custom_fields?.rejected_by)
          ? [...cur.custom_fields.rejected_by]
          : [];
        if (cur.assigned_to && UUID_RE.test(String(cur.assigned_to))) {
          const { data: rejecter } = await client
            .from('cc_organisation_members')
            .select('id')
            .eq('organisation_id', organisationId)
            .or(`user_id.eq.${cur.assigned_to},id.eq.${cur.assigned_to}`)
            .maybeSingle();
          const rejecterId = rejecter?.id || cur.assigned_to;
          if (!rejectedBy.includes(rejecterId)) rejectedBy.push(rejecterId);
        }

        const { error: rejErr } = await client
          .from('cc_tickets')
          .update({
            assignment_status: 'rejected',
            status: 'open',
            assigned_to: null,
            custom_fields: { ...(cur.custom_fields || {}), rejected_by: rejectedBy },
            updated_at: new Date().toISOString(),
          })
          .eq('organisation_id', organisationId)
          .eq('id', payload.ticketId);
        if (rejErr) throw new Error(rejErr.message);

        await recordTicketEvent(client, {
          organisationId,
          ticketId: payload.ticketId,
          eventType: 'assignment_rejected',
          newValue: 'Rejected',
          description: payload.reason || 'Developer rejected assignment',
        });

        try {
          const reassigned = await runAutoAssign(client, organisationId, payload.ticketId, {
            excludeMemberIds: rejectedBy,
          });
          await recordTicketEvent(client, {
            organisationId,
            ticketId: payload.ticketId,
            eventType: 'reassigned',
            description: 'Automatically reassigned after rejection',
            performedByType: 'system',
          });
          return { success: true, data: reassigned };
        } catch (reassignErr) {
          // Nobody else is eligible: stay unassigned (runAutoAssign already notified managers).
          const { data: stillOpen, error: uErr } = await client
            .from('cc_tickets')
            .update({ status: 'unassigned', updated_at: new Date().toISOString() })
            .eq('organisation_id', organisationId)
            .eq('id', payload.ticketId)
            .select(TICKET_WITH_RELATIONS)
            .single();
          if (uErr) throw new Error(uErr.message);
          await recordTicketEvent(client, {
            organisationId,
            ticketId: payload.ticketId,
            eventType: 'unassigned',
            description: String(reassignErr?.message || 'No eligible team member available.').slice(0, 200),
            performedByType: 'system',
          });
          return { success: true, data: stillOpen };
        }
      }

      // case 'listSlaPolicies': {
      //   const { data, error } = await client
      //     .from('cc_sla_policies')
      //     .select('*')
      //     .eq('organisation_id', organisationId)
      //     .order('priority', { ascending: true });
      //   if (error) throw new Error(error.message);
      //   return { success: true, data: data || [] };
      // }

      // case 'saveSlaPolicy': {
      //   const input = payload.input || {};
      //   const { data, error } = await client
      //     .from('cc_sla_policies')
      //     .upsert(
      //       {
      //         organisation_id: organisationId,
      //         priority: input.priority,
      //         first_response_minutes: Number(input.first_response_minutes) || 240,
      //         resolution_minutes: Number(input.resolution_minutes) || 1440,
      //         working_hours_start: input.working_hours_start || '09:00',
      //         working_hours_end: input.working_hours_end || '18:00',
      //         timezone: input.timezone || 'UTC',
      //         is_active: Boolean(input.is_active),
      //         updated_at: new Date().toISOString(),
      //       },
      //       { onConflict: 'organisation_id,priority' }
      //     )
      //     .select('*')
      //     .single();
      //   if (error) throw new Error(error.message);
      //   return { success: true, data };
      // }

      case 'listNotifications': {
        const { data, error } = await client
          .from('cc_notifications')
          .select('*')
          .eq('organisation_id', organisationId)
          .order('created_at', { ascending: false })
          .limit(30);
        if (error) throw new Error(error.message);
        return { success: true, data: data || [] };
      }

      case 'markNotificationRead': {
        const { data, error } = await client
          .from('cc_notifications')
          .update({ is_read: true })
          .eq('organisation_id', organisationId)
          .eq('id', payload.notificationId)
          .select('*')
          .single();
        if (error) throw new Error(error.message);
        return { success: true, data };
      }

      case 'getSubscriptionUsage': {
        const PLAN_LIMITS = {
          free: { ticketsPerMonth: 50, customers: 500, whatsapp: false, aiKb: false, segments: 0 },
          basic: { ticketsPerMonth: 300, customers: 5000, whatsapp: true, aiKb: true, segments: 0 },
          growth: { ticketsPerMonth: 3000, customers: 25000, whatsapp: true, aiKb: true, segments: 5 },
          enterprise: { ticketsPerMonth: 15000, customers: 100000, whatsapp: true, aiKb: true, segments: 25 },
        };

        const monthStart = new Date();
        monthStart.setUTCDate(1);
        monthStart.setUTCHours(0, 0, 0, 0);

        const [{ data: org }, { count: monthlyTickets }, { count: totalCustomers }] = await Promise.all([
          client.from('cc_organisations').select('plan_tier').eq('id', organisationId).maybeSingle(),
          client
            .from('cc_tickets')
            .select('id', { count: 'exact', head: true })
            .eq('organisation_id', organisationId)
            .gte('created_at', monthStart.toISOString()),
          client
            .from('cc_customers')
            .select('id', { count: 'exact', head: true })
            .eq('organisation_id', organisationId),
        ]);

        const plan = org?.plan_tier && PLAN_LIMITS[org.plan_tier] ? org.plan_tier : 'free';
        const limits = PLAN_LIMITS[plan];
        const ticketsUsed = monthlyTickets || 0;
        const customersUsed = totalCustomers || 0;

        return {
          success: true,
          data: {
            plan,
            limits,
            usage: {
              monthlyTickets: ticketsUsed,
              customers: customersUsed,
              ticketUsagePct: Math.round((ticketsUsed / limits.ticketsPerMonth) * 100),
              customerUsagePct: Math.round((customersUsed / limits.customers) * 100),
              alert80Pct:
                ticketsUsed >= limits.ticketsPerMonth * 0.8 ||
                customersUsed >= limits.customers * 0.8,
            },
          },
        };
      }

      case 'proposeKbFromTicket': {
        const { data: ticket, error: tErr } = await client
          .from('cc_tickets')
          .select('id, subject, description, service_type_id')
          .eq('organisation_id', organisationId)
          .eq('id', payload.ticketId)
          .single();
        if (tErr || !ticket) throw new Error('Ticket not found.');

        const { data: article, error: aErr } = await client
          .from('cc_knowledge_base_articles')
          .insert({
            organisation_id: organisationId,
            title: String(payload.title || ticket.subject).trim(),
            content: String(payload.resolutionContent || ticket.description || '').trim(),
            category: payload.category || null,
            tags: ['proposed-from-ticket'],
            status: 'draft',
            version: 1,
          })
          .select('*')
          .single();
        if (aErr) throw new Error(aErr.message);

        await recordTicketEvent(client, {
          organisationId,
          ticketId: ticket.id,
          eventType: 'kb_article_proposed',
          newValue: article.title,
          description: 'Resolution proposed as draft Knowledge Base article for review',
        });

        return { success: true, data: article };
      }

      case 'getAiScorecard': {
        const days = parseDays(payload.days);
        const { data, error } = await client.rpc('cc_ai_scorecard', {
          p_org: organisationId, p_since: sinceIsoFor(days), p_count_repeat_contacts: true,
        });
        if (error) throw new Error(error.message);
        const s = data || {};
        const n = (v) => (v === null || v === undefined ? null : Number(v));
        const total = Number(s.total) || 0;
        const aiResolved = Number(s.ai_resolved) || 0;
        return { success: true, data: {
          periodDays: days,
          total,
          aiResolved,
          aiPending: Number(s.ai_pending) || 0,
          humanResolved: Number(s.human_resolved) || 0,
          escalated: Number(s.escalated) || 0,
          open: Number(s.open) || 0,
          autonomousResolutionRate: total > 0 ? Math.round((aiResolved / total) * 1000) / 10 : null,
          avgFirstResponseMinutes: n(s.avg_first_response_minutes),
          avgResolutionMinutes: n(s.avg_resolution_minutes),
          avgResolutionMinutesAi: n(s.avg_resolution_minutes_ai),
          avgResolutionMinutesHuman: n(s.avg_resolution_minutes_human),
        } };
      }

      case 'getAutonomySummary': {
        const days = parseDays(payload.days);
        const since = sinceIsoFor(days);

        const draftCount = async (decisions, statuses) => {
          let q = client.from('cc_kb_draft_replies').select('id', { count: 'exact', head: true })
            .eq('organisation_id', organisationId).gte('created_at', since);
          if (decisions) q = q.in('rag_meta->>decision', decisions);
          if (statuses) q = q.in('status', statuses);
          const { count, error } = await q;
          if (error) throw new Error(error.message);
          return count || 0;
        };

        const [high, mediumReview, mediumFallback, pendingReview, approved, rejected] = await Promise.all([
          draftCount(['auto_send'], ['sent']),
          draftCount(['review']),
          draftCount(['auto_send'], ['pending_review', 'approved', 'rejected', 'failed']),
          draftCount(['review', 'auto_send'], ['pending_review']),
          draftCount(['review'], ['approved', 'sent']),
          draftCount(['review', 'auto_send'], ['rejected']),
        ]);

        const { data: gaps, error: gErr } = await client.from('cc_kb_gaps').select('reason')
          .eq('organisation_id', organisationId).gte('created_at', since).limit(5000);
        if (gErr) throw new Error(gErr.message);

        const { data: reviews, error: rErr } = await client.from('cc_kb_draft_replies').select('rag_meta, created_at')
          .eq('organisation_id', organisationId).gte('created_at', since)
          .in('rag_meta->>decision', ['review']).order('created_at', { ascending: false }).limit(1000);
        if (rErr) throw new Error(rErr.message);

        const reasonList = [];
        for (const r of reviews || []) {
          const arr = r.rag_meta?.review_reasons;
          if (Array.isArray(arr)) reasonList.push(...arr);
        }

        const topReviewReasons = Object.entries(tally(reasonList)).sort((a, b) => b[1] - a[1]).slice(0, 5)
          .map(([reason, count]) => ({ reason, count }));

        const t = (reviews || []).map((r) => r.rag_meta?.thresholds).find(Boolean) || {};

        return { success: true, data: {
          periodDays: days,
          high: { count: high },
          medium: { count: mediumReview + mediumFallback, pendingReview, approved, rejected },
          low: { count: (gaps || []).length, byReason: tally((gaps || []).map((g) => g.reason)) },
          topReviewReasons,
          thresholds: {
            minConfidence: Number(t.min_confidence) || AI_DEFAULT_THRESHOLDS.minConfidence,
            minSimilarity: Number(t.min_similarity) || AI_DEFAULT_THRESHOLDS.minSimilarity,
          },
        } };
      }

      case 'getKbCoverage': {
        const days = parseDays(payload.days);
        const since = sinceIsoFor(days);

        const { data: org, error: oErr } = await client.from('cc_organisations')
          .select('industry').eq('id', organisationId).maybeSingle();
        if (oErr) throw new Error(oErr.message);

        const orgIndustry = String(org?.industry || '').toLowerCase().trim();

        let keys = [];
        const { data: kRows, error: kErr } = await client.from('cc_industry_questions')
          .select('industry').eq('is_active', true);
        if (kErr && kErr.code !== '42P01') throw new Error(kErr.message);
        if (!kErr) keys = [...new Set((kRows || []).map((r) => r.industry))];

        const matched = orgIndustry ? keys.filter((k) => orgIndustry.includes(k) || k.includes(orgIndustry)) : [];

        if (matched.length) {
          let rows = [];

          for (const key of matched) {
            const { data, error } = await client.rpc('cc_kb_coverage', {
              p_org: organisationId, p_industry: key, p_threshold: KB_COVERAGE_THRESHOLD,
            });
            if (error) throw new Error(error.message);
            rows = rows.concat(data || []);
          }

          const covered = rows.filter((r) => r.covered).length;
          const total = rows.length;

          return { success: true, data: {
            mode: 'industry', industry: matched.join(' + '),
            score: total ? Math.round((covered / total) * 100) : null,
            covered, total,
            missing: rows.filter((r) => !r.covered)
              .sort((a, b) => (b.best_similarity ?? 0) - (a.best_similarity ?? 0))
              .map((r) => ({
                id: r.question_id,
                question: r.question,
                category: r.category,
                bestSimilarity: r.best_similarity === null ? null : Number(r.best_similarity)
              })),
            note: null,
          } };
        }

        // Fallback: real customer questions (answered drafts vs open KB gaps)
        const coveredRes = await client.from('cc_kb_draft_replies').select('id', { count: 'exact', head: true })
          .eq('organisation_id', organisationId).gte('created_at', since);
        if (coveredRes.error) throw new Error(coveredRes.error.message);

        const gapsRes = await client.from('cc_kb_gaps').select('id, question, top_similarity')
          .eq('organisation_id', organisationId).eq('status', 'open').gte('created_at', since)
          .order('created_at', { ascending: false }).limit(50);
        if (gapsRes.error) throw new Error(gapsRes.error.message);

        const covered = coveredRes.count || 0;
        const missing = gapsRes.data || [];
        const total = covered + missing.length;

        return { success: true, data: {
          mode: 'live', industry: orgIndustry || null,
          score: total ? Math.round((covered / total) * 100) : null,
          covered, total,
          missing: missing.map((g) => ({
            id: g.id,
            question: g.question,
            category: null,
            bestSimilarity: g.top_similarity === null ? null : Number(g.top_similarity)
          })),
          note: orgIndustry
            ? `No question pack for "${orgIndustry}" yet.`
            : 'Set an industry on the organisation to enable industry questions.',
        } };
      }

      case 'getIndustryPacks': {
        const { data, error } = await client
          .from('cc_industry_packs')
          .select('id, industry_key, name, description')
          .eq('status', 'published')
          .order('name', { ascending: true });
        if (error) throw new Error(error.message);
        return { success: true, data: data || [] };
      }

      case 'setOrganisationIndustryPack': {
        const packId = cleanText(payload.packId);
        let nextPackId = null;
        if (packId) {
          const { data: pack, error: packErr } = await client
            .from('cc_industry_packs')
            .select('id')
            .eq('id', packId)
            .eq('status', 'published')
            .maybeSingle();
          if (packErr) throw new Error(packErr.message);
          if (!pack) throw new Error('Selected industry pack not found or not published.');
          nextPackId = pack.id;
        }
        const { data, error } = await client
          .from('cc_organisations')
          .update({ industry_pack_id: nextPackId, updated_at: new Date().toISOString() })
          .eq('id', organisationId)
          .select('*')
          .single();
        if (error) throw new Error(friendlyDbError(error, 'Failed to update industry pack.'));
        return { success: true, data: toApiOrg(data) };
      }

      default:
        return { success: false, error: `Unknown P2 action: ${action}` };
    }
  } catch (err) {
    return { success: false, error: err?.message || 'P2 server error.' };
  }
}
