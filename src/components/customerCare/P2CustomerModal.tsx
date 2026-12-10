import React, { useState } from 'react';
import { X, AlertCircle, Save } from 'lucide-react';
import { CcCustomer } from '../../types/customerCare';
import { createCustomer, updateCustomer } from '../../lib/customerCareApi';

interface P2CustomerModalProps {
  organisationId: string;
  customer?: CcCustomer | null;
  onClose: () => void;
  onSaved: (customer: CcCustomer) => void;
}

export const P2CustomerModal: React.FC<P2CustomerModalProps> = ({
  organisationId,
  customer,
  onClose,
  onSaved,
}) => {
  const isEditing = Boolean(customer);

  const [customerName, setCustomerName] = useState(customer?.customer_name || '');
  const [companyName, setCompanyName] = useState(customer?.company_name || '');
  const [customerType, setCustomerType] = useState(customer?.customer_type || 'business');
  const [email, setEmail] = useState(customer?.email || '');
  const [phone, setPhone] = useState(customer?.phone || '');
  const [preferredChannel, setPreferredChannel] = useState(customer?.preferred_channel || 'email');
  const [status, setStatus] = useState(customer?.status || 'active');
  const [notes, setNotes] = useState(customer?.notes || '');
  const [contactsJson, setContactsJson] = useState(
    JSON.stringify(Array.isArray(customer?.contacts) ? customer?.contacts : [], null, 2)
  );
  const [propertiesJson, setPropertiesJson] = useState(
    JSON.stringify(Array.isArray(customer?.properties) ? customer?.properties : [], null, 2)
  );

  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);

    if (!customerName.trim()) {
      setError('Customer name is required.');
      return;
    }

    let parsedContacts: any[] = [];
    let parsedProperties: any[] = [];

    try {
      const c = JSON.parse(contactsJson || '[]');
      if (!Array.isArray(c)) {
        setError('Contacts must be a valid JSON array (e.g. []).');
        return;
      }
      parsedContacts = c;
    } catch {
      setError('Contacts contains invalid JSON.');
      return;
    }

    try {
      const p = JSON.parse(propertiesJson || '[]');
      if (!Array.isArray(p)) {
        setError('Properties must be a valid JSON array (e.g. []).');
        return;
      }
      parsedProperties = p;
    } catch {
      setError('Properties contains invalid JSON.');
      return;
    }

    setSubmitting(true);
    try {
      const payload = {
        organisationId,
        customer_reference: customer?.customer_reference ?? null,
        customer_name: customerName,
        company_name: companyName,
        customer_type: customerType,
        email,
        phone,
        preferred_channel: preferredChannel,
        contacts: parsedContacts,
        properties: parsedProperties,
        notes,
        status,
        custom_fields: customer?.custom_fields || {},
      };

      const saved = isEditing && customer
        ? await updateCustomer(organisationId, customer.id, payload)
        : await createCustomer(payload);

      onSaved(saved);
      onClose();
    } catch (err: any) {
      setError(err?.message || 'Failed to save customer.');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/70 backdrop-blur-sm">
      <div className="w-full max-w-2xl liquid-glass rounded-2xl border border-white/15 shadow-glass-lg overflow-hidden">
        <div className="px-6 py-4 border-b border-white/10 flex items-center justify-between">
          <h2 className="text-lg font-bold text-white">
            {isEditing ? 'Edit Customer' : 'Add Customer'}
          </h2>
          <button
            onClick={onClose}
            className="p-1.5 rounded-lg text-slate-400 hover:text-white hover:bg-white/10"
            aria-label="Close"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="p-6 space-y-4 max-h-[82vh] overflow-y-auto">
          {error && (
            <div className="p-3 rounded-xl bg-rose-500/15 border border-rose-500/30 text-rose-200 text-sm flex items-center gap-2">
              <AlertCircle className="w-4 h-4 shrink-0 text-rose-400" />
              <span>{error}</span>
            </div>
          )}

          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            <div>
              <label className="block text-xs font-medium text-slate-300 mb-1.5">
                Customer Name *
              </label>
              <input
                type="text"
                value={customerName}
                onChange={(e) => setCustomerName(e.target.value)}
                required
                className="w-full px-3 py-2 rounded-xl bg-slate-900/80 border border-white/15 text-white text-sm focus:outline-none focus:border-cyan-400"
              />
            </div>

            <div>
              <label className="block text-xs font-medium text-slate-300 mb-1.5">
                Company Name
              </label>
              <input
                type="text"
                value={companyName}
                onChange={(e) => setCompanyName(e.target.value)}
                className="w-full px-3 py-2 rounded-xl bg-slate-900/80 border border-white/15 text-white text-sm focus:outline-none focus:border-cyan-400"
              />
            </div>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
            <div>
              <label className="block text-xs font-medium text-slate-300 mb-1.5">
                Customer Type
              </label>
              <select
                value={customerType}
                onChange={(e) => setCustomerType(e.target.value)}
                className="w-full px-3 py-2 rounded-xl bg-slate-900/80 border border-white/15 text-white text-sm"
              >
                <option value="business">Business</option>
                <option value="individual">Individual</option>
                <option value="enterprise">Enterprise</option>
              </select>
            </div>

            <div>
              <label className="block text-xs font-medium text-slate-300 mb-1.5">
                Preferred Channel
              </label>
              <select
                value={preferredChannel}
                onChange={(e) => setPreferredChannel(e.target.value)}
                className="w-full px-3 py-2 rounded-xl bg-slate-900/80 border border-white/15 text-white text-sm"
              >
                <option value="email">Email</option>
                <option value="whatsapp">WhatsApp</option>
              </select>
            </div>

            <div>
              <label className="block text-xs font-medium text-slate-300 mb-1.5">
                Status
              </label>
              <select
                value={status}
                onChange={(e) => setStatus(e.target.value)}
                className="w-full px-3 py-2 rounded-xl bg-slate-900/80 border border-white/15 text-white text-sm"
              >
                <option value="active">Active</option>
                <option value="inactive">Inactive</option>
                <option value="prospect">Prospect</option>
              </select>
            </div>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            <div>
              <label className="block text-xs font-medium text-slate-300 mb-1.5">
                Email
              </label>
              <input
                type="email"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                className="w-full px-3 py-2 rounded-xl bg-slate-900/80 border border-white/15 text-white text-sm focus:outline-none focus:border-cyan-400"
              />
            </div>

            <div>
              <label className="block text-xs font-medium text-slate-300 mb-1.5">
                Phone
              </label>
              <input
                type="text"
                value={phone}
                onChange={(e) => setPhone(e.target.value)}
                className="w-full px-3 py-2 rounded-xl bg-slate-900/80 border border-white/15 text-white text-sm focus:outline-none focus:border-cyan-400"
              />
            </div>
          </div>

          <div>
            <label className="block text-xs font-medium text-slate-300 mb-1.5">
              Notes
            </label>
            <textarea
              value={notes}
              onChange={(e) => setNotes(e.target.value)}
              rows={2}
              className="w-full px-3 py-2 rounded-xl bg-slate-900/80 border border-white/15 text-white text-sm focus:outline-none focus:border-cyan-400"
            />
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            <div>
              <label className="block text-xs font-medium text-slate-300 mb-1.5">
                Contacts (JSON Array)
              </label>
              <textarea
                value={contactsJson}
                onChange={(e) => setContactsJson(e.target.value)}
                rows={4}
                className="w-full px-3 py-2 rounded-xl bg-slate-900/80 border border-white/15 text-cyan-200 font-mono text-xs focus:outline-none focus:border-cyan-400"
              />
            </div>

            <div>
              <label className="block text-xs font-medium text-slate-300 mb-1.5">
                Properties (JSON Array)
              </label>
              <textarea
                value={propertiesJson}
                onChange={(e) => setPropertiesJson(e.target.value)}
                rows={4}
                className="w-full px-3 py-2 rounded-xl bg-slate-900/80 border border-white/15 text-cyan-200 font-mono text-xs focus:outline-none focus:border-cyan-400"
              />
            </div>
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
              <Save className="w-4 h-4" />
              {submitting ? 'Saving...' : isEditing ? 'Save Changes' : 'Create Customer'}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
};
