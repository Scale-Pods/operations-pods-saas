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
  customer:cc_customers(id, customer_name, email, phone, company_name),
  service_type:cc_service_types(id, service_name)
`;

const CHANNEL_SAFE_COLUMNS =
  'id, organisation_id, channel, account_name, email_address, provider, provider_account_id, is_active, last_synced_at, created_at, updated_at';

const VALID_URGENCIES = new Set(['low', 'medium', 'high', 'urgent']);

function requireOrgId(payload) {
  const orgId = payload?.organisationId;
  if (!orgId || typeof orgId !== 'string') {
    throw new Error('organisationId is required.');
  }
  return orgId;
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

export async function runCcAction(payload = {}) {
  try {
    const { action } = payload;
    if (!action) {
      return { success: false, error: 'Missing action.' };
    }

    const client = getServerSupabase();
    const organisationId = requireOrgId(payload);

    switch (action) {
      case 'dashboardStats': {
        const countBy = async (col, val) => {
          let q = client
            .from('cc_tickets')
            .select('id', { count: 'exact', head: true })
            .eq('organisation_id', organisationId);
          if (col && val) q = q.eq(col, val);
          const { count, error } = await q;
          if (error) throw new Error(error.message);
          return count || 0;
        };

        const [
          total,
          open,
          inProgress,
          pending,
          resolvedOnly,
          closedOnly,
          low,
          medium,
          high,
          urgent,
        ] = await Promise.all([
          countBy(),
          countBy('status', 'open'),
          countBy('status', 'in_progress'),
          countBy('status', 'pending'),
          countBy('status', 'resolved'),
          countBy('status', 'closed'),
          countBy('priority', 'low'),
          countBy('priority', 'medium'),
          countBy('priority', 'high'),
          countBy('priority', 'urgent'),
        ]);

        return {
          success: true,
          data: {
            total,
            open,
            inProgress,
            pending,
            resolved: resolvedOnly + closedOnly,
            urgentOrHigh: urgent + high,
            statusDistribution: {
              open,
              in_progress: inProgress,
              pending,
              resolved: resolvedOnly,
              closed: closedOnly,
            },
            priorityDistribution: {
              low,
              medium,
              high,
              urgent,
            },
          },
        };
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

        const { data, error, count } = await query;
        if (error) throw new Error(error.message);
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
          .select('id, organization_id, user_id, email, full_name, role')
          .eq('organization_id', organisationId)
          .order('full_name', { ascending: true });
        if (error) throw new Error(error.message);
        return { success: true, data: data || [] };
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
        const { data, error } = await client
          .from('cc_tickets')
          .update({ assigned_to: payload.newAssignee || null, updated_at: new Date().toISOString() })
          .eq('organisation_id', organisationId)
          .eq('id', payload.ticketId)
          .select(TICKET_WITH_RELATIONS)
          .single();
        if (error) throw new Error(error.message);

        await recordTicketEvent(client, {
          organisationId,
          ticketId: payload.ticketId,
          eventType: 'assigned',
          oldValue: payload.oldAssignee || 'Unassigned',
          newValue: payload.newAssignee || 'Unassigned',
        });
        return { success: true, data };
      }

      case 'addInternalNote': {
        const validChannel = payload.channel === 'whatsapp' ? 'whatsapp' : 'email';
        const { data, error } = await client
          .from('cc_ticket_messages')
          .insert({
            organisation_id: organisationId,
            ticket_id: payload.ticketId,
            channel: validChannel,
            direction: 'outbound',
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
              status: 'open',
              priority: input.priority,
              urgency: input.urgency ?? null,
              assigned_to: input.assignedTo || null,
              source_channel: input.sourceChannel,
              custom_fields: {},
            })
            .select(TICKET_WITH_RELATIONS)
            .single();

          if (!error && data) {
            await recordTicketEvent(client, {
              organisationId,
              ticketId: data.id,
              eventType: 'ticket_created',
              newValue: ticketNumber,
              description: `Created via ${input.sourceChannel} (${input.priority} priority)`,
            });
            return { success: true, data };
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
          version: (Number(payload.currentVersion) || 1) + 1,
          updated_at: now,
        };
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
          .select('id, customer_id')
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
            reminder_type: input.reminder_type,
            scheduled_at: input.scheduled_at,
            channel: input.channel,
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
          .select(
            `*, customer:cc_customers(id, customer_name, email, phone), contract:cc_service_contracts(id, contract_reference, expiry_date, status)`
          )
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
          .from('cc_customers')
          .select('id', { count: 'exact', head: true })
          .eq('organisation_id', organisationId);
        if (criteria.status && criteria.status !== 'all') query = query.eq('status', criteria.status);
        if (criteria.customer_type && criteria.customer_type !== 'all') {
          query = query.eq('customer_type', criteria.customer_type);
        }
        if (criteria.preferred_channel && criteria.preferred_channel !== 'all') {
          query = query.eq('preferred_channel', criteria.preferred_channel);
        }
        const { count, error } = await query;
        if (error) throw new Error(error.message);
        return { success: true, data: count || 0 };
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
        const input = payload.input || {};
        const { data, error } = await client
          .from('cc_campaigns')
          .insert({
            organisation_id: organisationId,
            campaign_name: String(input.campaign_name || '').trim(),
            campaign_type: input.campaign_type?.trim() || null,
            description: input.description?.trim() || null,
            segment_name: input.segment_name?.trim() || null,
            segment_criteria: input.segment_criteria || {},
            recipient_results: [],
            channel: input.channel,
            subject: input.subject?.trim() || null,
            message_template: String(input.message_template || '').trim(),
            status: input.status,
            scheduled_at: input.scheduled_at || null,
          })
          .select('*')
          .single();
        if (error) throw new Error(error.message);
        return { success: true, data };
      }

      case 'updateCampaign': {
        const input = payload.input || {};
        const { data, error } = await client
          .from('cc_campaigns')
          .update({
            campaign_name: String(input.campaign_name || '').trim(),
            campaign_type: input.campaign_type?.trim() || null,
            description: input.description?.trim() || null,
            segment_name: input.segment_name?.trim() || null,
            segment_criteria: input.segment_criteria || {},
            channel: input.channel,
            subject: input.subject?.trim() || null,
            message_template: String(input.message_template || '').trim(),
            status: input.status,
            scheduled_at: input.scheduled_at || null,
            updated_at: new Date().toISOString(),
          })
          .eq('organisation_id', organisationId)
          .eq('id', payload.campaignId)
          .select('*')
          .single();
        if (error) throw new Error(error.message);
        return { success: true, data };
      }

      default:
        return { success: false, error: `Unknown P2 action: ${action}` };
    }
  } catch (err) {
    return { success: false, error: err?.message || 'P2 server error.' };
  }
}
