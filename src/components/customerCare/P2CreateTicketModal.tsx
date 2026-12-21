
import React, { useState } from 'react';
import { X, AlertCircle, Plus, Sparkles } from 'lucide-react';
import {
  CcCustomer,
  CcOrgMember,
  CcServiceType,
  CcTicket,
  TicketPriority,
  TicketSourceChannel,
  TicketUrgency,
} from '../../types/customerCare';
import { createTicket } from '../../lib/customerCareApi';
import { formatAssignedAgentLabel } from './memberDisplay';

export interface CreateTicketDraft {
  customerId: string;
  subject: string;
  description: string;
  serviceTypeId: string;
  priority: TicketPriority;
  urgency: TicketUrgency | '';
  assignedTo: string;
  sourceChannel: TicketSourceChannel;
  affectedModule: string;
  attachments: Array<{
    file_name: string;
    file_size?: number;
    mime_type?: string;
    storage_path: string;
  }>;
}

interface P2CreateTicketModalProps {
  organizationId: string;
  customers: CcCustomer[];
  serviceTypes: CcServiceType[];
  members: CcOrgMember[];
  initialDraft?: CreateTicketDraft | null;
  onClose: () => void;
  onCreated: (ticket: CcTicket) => void;
  onRequestAddCustomer: (draft: CreateTicketDraft) => void;
}

export const P2CreateTicketModal: React.FC<P2CreateTicketModalProps> = ({
  organizationId,
  customers,
  serviceTypes,
  members,
  initialDraft,
  onClose,
  onCreated,
  onRequestAddCustomer,
}) => {
  const [customerId, setCustomerId] = useState<string>(
    initialDraft?.customerId ?? (customers[0]?.id || '')
  );
  const [subject, setSubject] = useState<string>(initialDraft?.subject ?? '');
  const [description, setDescription] = useState<string>(
    initialDraft?.description ?? ''
  );
  const [serviceTypeId, setServiceTypeId] = useState<string>(
    initialDraft?.serviceTypeId ?? ''
  );
  const [priority, setPriority] = useState<TicketPriority>(
    initialDraft?.priority ?? 'medium'
  );
  const [urgency, setUrgency] = useState<TicketUrgency | ''>(
    initialDraft?.urgency ?? ''
  );
  const [assignedTo, setAssignedTo] = useState<string>(
    initialDraft?.assignedTo ?? ''
  );
  const [sourceChannel, setSourceChannel] = useState<TicketSourceChannel>(
    initialDraft?.sourceChannel ?? 'email'
  );
  const [affectedModule, setAffectedModule] = useState<string>(
    initialDraft?.affectedModule ?? ''
  );
  const [attachments, setAttachments] = useState<
    Array<{
      file_name: string;
      file_size?: number;
      mime_type?: string;
      storage_path: string;
    }>
  >(initialDraft?.attachments ?? []);

  const [submitting, setSubmitting] = useState<boolean>(false);
  const [error, setError] = useState<string | null>(null);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);

    if (!customerId) {
      setError('Please select a customer.');
      return;
    }

    if (!subject.trim()) {
      setError('Please enter a ticket subject.');
      return;
    }

    setSubmitting(true);

    try {
      const created = await createTicket({
        organisationId: organizationId,
        customerId,
        subject,
        description,
        serviceTypeId: serviceTypeId || null,
        priority,
        urgency: urgency || null,
        assignedTo: assignedTo || null,
        sourceChannel,
        custom_fields: {
          affected_module: affectedModule || null,
        },
        attachments,
      });

      onCreated(created);
      onClose();
    } catch (err: any) {
      setError(err?.message || 'Failed to create ticket.');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/70 backdrop-blur-sm">
      <div className="w-full max-w-xl liquid-glass rounded-2xl border border-white/15 shadow-glass-lg overflow-hidden">

        <div className="px-6 py-4 border-b border-white/10 flex items-center justify-between">
          <h2 className="text-lg font-bold text-white">
            Create Ticket (Staff)
          </h2>

          <button
            onClick={onClose}
            className="p-1.5 rounded-lg text-slate-400 hover:text-white hover:bg-white/10"
            aria-label="Close"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <form
          onSubmit={handleSubmit}
          className="p-6 space-y-4 max-h-[80vh] overflow-y-auto"
        >
          {error && (
            <div className="p-3 rounded-xl bg-rose-500/15 border border-rose-500/30 text-rose-200 text-sm flex items-center gap-2">
              <AlertCircle className="w-4 h-4 shrink-0 text-rose-400" />
              <span>{error}</span>
            </div>
          )}

          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            <div>
              <div className="flex items-center justify-between mb-1.5">
                <label className="block text-xs font-medium text-slate-300">
                  Customer *
                </label>

                <button
                  type="button"
                  onClick={() =>
                    onRequestAddCustomer({
                      customerId,
                      subject,
                      description,
                      serviceTypeId,
                      priority,
                      urgency,
                      assignedTo,
                      sourceChannel,
                      affectedModule,
                      attachments,
                    })
                  }
                  className="text-xs text-cyan-400 hover:text-cyan-300 font-medium"
                >
                  + Add New Customer
                </button>
              </div>

              <select
                value={customerId}
                onChange={(e) => setCustomerId(e.target.value)}
                required
                className="w-full px-3 py-2 rounded-xl bg-slate-900/80 border border-white/15 text-white text-sm focus:outline-none focus:border-cyan-400"
              >
                <option value="">Select customer...</option>

                {customers.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.customer_name} {c.company_name ? `(${c.company_name})` : ''}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label className="block text-xs font-medium text-slate-300 mb-1.5">
                Source *
              </label>

              <select
                value={sourceChannel}
                onChange={(e) =>
                  setSourceChannel(e.target.value as TicketSourceChannel)
                }
                required
                className="w-full px-3 py-2 rounded-xl bg-slate-900/80 border border-white/15 text-white text-sm focus:outline-none focus:border-cyan-400"
              >
                <option value="email">Email</option>
                <option value="whatsapp">WhatsApp</option>
              </select>
            </div>
          </div>

          <div>
            <label className="block text-xs font-medium text-slate-300 mb-1.5">
              Subject *
            </label>

            <input
              type="text"
              value={subject}
              onChange={(e) => setSubject(e.target.value)}
              placeholder="Brief summary of the issue"
              required
              className="w-full px-3 py-2 rounded-xl bg-slate-900/80 border border-white/15 text-white text-sm focus:outline-none focus:border-cyan-400"
            />
          </div>

          <div>
            <label className="block text-xs font-medium text-slate-300 mb-1.5">
              Description
            </label>

            <textarea
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              rows={3}
              placeholder="Detailed description of the customer request..."
              className="w-full px-3 py-2 rounded-xl bg-slate-900/80 border border-white/15 text-white text-sm focus:outline-none focus:border-cyan-400"
            />
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            <div>
              <label className="block text-xs font-medium text-slate-300 mb-1.5">
                Service Type
              </label>

              <select
                value={serviceTypeId}
                onChange={(e) => setServiceTypeId(e.target.value)}
                className="w-full px-3 py-2 rounded-xl bg-slate-900/80 border border-white/15 text-white text-sm focus:outline-none focus:border-cyan-400"
              >
                <option value="">None / General</option>

                {serviceTypes.map((st) => (
                  <option key={st.id} value={st.id}>
                    {st.service_name}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label className="block text-xs font-medium text-slate-300 mb-1.5">
                Assigned Agent
              </label>

              <select
                value={assignedTo}
                onChange={(e) => setAssignedTo(e.target.value)}
                className="w-full px-3 py-2 rounded-xl bg-slate-900/80 border border-white/15 text-white text-sm focus:outline-none focus:border-cyan-400"
              >
                <option value="">Unassigned (auto-assign)</option>

                {members.map((m) => (
                  <option key={m.id} value={m.id}>
                    {formatAssignedAgentLabel(m)}
                  </option>
                ))}
              </select>
            </div>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            <div>
              <label className="block text-xs font-medium text-slate-300 mb-1.5">
                Urgency
              </label>

              <select
                value={urgency}
                onChange={(e) =>
                  setUrgency(e.target.value as TicketUrgency | '')
                }
                className="w-full px-3 py-2 rounded-xl bg-slate-900/80 border border-white/15 text-white text-sm focus:outline-none focus:border-cyan-400"
              >
                <option value="">Not specified</option>
                <option value="low">Low</option>
                <option value="medium">Medium</option>
                <option value="high">High</option>
                <option value="urgent">Urgent</option>
              </select>
            </div>
          </div>

          <div>
            <label className="block text-xs font-medium text-slate-300 mb-1.5">
              Supporting Attachments (Screenshots, PDFs, Docs)
            </label>

            <input
              type="file"
              multiple
              onChange={(e) => {
                const files = Array.from(e.target.files || []).map((f) => ({
                  file_name: f.name,
                  file_size: f.size,
                  mime_type: f.type || undefined,
                  storage_path: `tickets/${Date.now()}_${f.name}`,
                }));

                setAttachments(files);
              }}
              className="text-xs text-slate-300"
            />
          </div>

          <div className="p-3 rounded-xl bg-purple-500/10 border border-purple-500/25 text-xs text-purple-200 flex items-start gap-2">
            <Sparkles className="w-4 h-4 shrink-0 mt-0.5 text-purple-300" />
            <span>
              After you create the ticket, AI analysis and assignment run automatically.
              If the AI flags a complaint or dispute, managers are notified.
            </span>
          </div>

          <div className="pt-2 flex items-center justify-end gap-3">
            <button
              type="button"
              onClick={onClose}
              className="px-4 py-2 rounded-xl bg-white/10 hover:bg-white/15 text-slate-200 text-sm font-medium"
            >
              Cancel
            </button>

            <button
              type="submit"
              disabled={submitting}
              className="px-4 py-2 rounded-xl bg-gradient-to-r from-cyan-500 to-blue-600 hover:from-cyan-400 hover:to-blue-500 disabled:opacity-50 text-white text-sm font-semibold flex items-center gap-2"
            >
              <Plus className="w-4 h-4" />
              {submitting ? 'Creating & analysing...' : 'Create Ticket'}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
};
