import React, { useState, useEffect } from 'react';
import { Building2, CheckCircle2, AlertCircle, ArrowRight } from 'lucide-react';
import { CcIndustryPack, CcOrganisation } from '../../types/customerCare';
import {
  createP2Organisation,
  fetchIndustryPacks,
  updateP2OrganisationOnboarding,
} from '../../lib/customerCareApi';

interface P2OrgOnboardingViewProps {
  existingOrg?: CcOrganisation | null;
  /** Legacy tenant id; the new cc_organisations row is created with this id so existing P2 data lines up. */
  desiredOrgId?: string;
  onCompleted: (org: CcOrganisation) => void;
}

export const P2OrgOnboardingView: React.FC<P2OrgOnboardingViewProps> = ({
  existingOrg,
  desiredOrgId,
  onCompleted,
}) => {
  const [companyName, setCompanyName] = useState(existingOrg?.company_name || '');
  const [industry, setIndustry] = useState(existingOrg?.industry || '');
  const [industryPackId, setIndustryPackId] = useState(existingOrg?.industry_pack_id || '');
  const [packs, setPacks] = useState<CcIndustryPack[]>([]);
  const [contactName, setContactName] = useState(existingOrg?.contact_name || '');
  const [contactPhone, setContactPhone] = useState(existingOrg?.contact_phone || '');
  const [address, setAddress] = useState(existingOrg?.address || '');
  const [website, setWebsite] = useState(existingOrg?.website || '');
  const [timezone, setTimezone] = useState(existingOrg?.timezone || 'UTC');
  const [currency, setCurrency] = useState(existingOrg?.currency || 'USD');
  const [supportEmail, setSupportEmail] = useState(existingOrg?.support_email || '');
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    fetchIndustryPacks(existingOrg?.id || desiredOrgId || '')
      .then((data) => {
        if (!cancelled) setPacks(data || []);
      })
      .catch(() => {
        // ignore pack load errors during onboarding
      });
    return () => {
      cancelled = true;
    };
  }, [existingOrg?.id, desiredOrgId]);

  const handleSave = async (complete: boolean) => {
    setError(null);
    if (!companyName.trim()) {
      setError('Company name is required.');
      return;
    }
    setSaving(true);
    try {
      const payload = {
        id: existingOrg ? undefined : desiredOrgId || undefined,
        company_name: companyName,
        industry,
        industryPackId: industryPackId || null,
        contact_name: contactName,
        contact_phone: contactPhone,
        address,
        website,
        timezone,
        currency,
        support_email: supportEmail,
        onboarding_step: complete ? 2 : 1,
        onboarding_completed: complete,
        owner_name: contactName || 'Organization Owner',
        owner_email: supportEmail || 'owner@company.com',
      };
      const org = existingOrg
        ? await updateP2OrganisationOnboarding(existingOrg.id, payload)
        : await createP2Organisation(payload);
      onCompleted(org);
    } catch (err: any) {
      setError(err?.message || 'Failed to save organization.');
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="max-w-3xl mx-auto liquid-glass-card rounded-2xl p-6 md:p-8 border border-white/15 space-y-6">
      <div className="flex items-center gap-3">
        <div className="p-3 rounded-xl bg-cyan-500/20 border border-cyan-500/30 text-cyan-300">
          <Building2 className="w-6 h-6" />
        </div>
        <div>
          <h1 className="text-xl font-bold text-white">
            Set Up Your Customer Care Organization
          </h1>
          <p className="text-sm text-slate-400">
            Independent P2 workspace setup. You will be assigned as Organization Owner.
          </p>
        </div>
      </div>

      {error && (
        <div className="p-3 rounded-xl bg-rose-500/15 border border-rose-500/30 text-rose-200 text-sm flex items-center gap-2">
          <AlertCircle className="w-4 h-4 text-rose-400 shrink-0" />
          <span>{error}</span>
        </div>
      )}

      <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
        <div>
          <label className="block text-xs font-medium text-slate-300 mb-1.5">
            Company Name *
          </label>
          <input
            type="text"
            value={companyName}
            onChange={(e) => setCompanyName(e.target.value)}
            placeholder="e.g. Acme Support Inc."
            className="w-full px-3 py-2 rounded-xl bg-slate-900/80 border border-white/15 text-white text-sm"
          />
        </div>
        <div>
          <label className="block text-xs font-medium text-slate-300 mb-1.5">Industry</label>
          <input
            type="text"
            value={industry}
            onChange={(e) => setIndustry(e.target.value)}
            placeholder="e.g. SaaS, Manufacturing"
            className="w-full px-3 py-2 rounded-xl bg-slate-900/80 border border-white/15 text-white text-sm"
          />
        </div>
        <div>
          <label className="block text-xs font-medium text-slate-300 mb-1.5">
            Industry Intelligence Pack
          </label>
          <select
            value={industryPackId}
            onChange={(e) => setIndustryPackId(e.target.value)}
            className="w-full px-3 py-2 rounded-xl bg-slate-900/80 border border-white/15 text-white text-sm"
          >
            <option value="">None</option>
            {packs.map((pack) => (
              <option key={pack.id} value={pack.id}>
                {pack.name}
              </option>
            ))}
          </select>
          <p className="mt-1.5 text-[11px] text-slate-400">
            Maintained by ScalePods. Used only when your Knowledge Base has no answer. Answers from it are always reviewed by your team before being sent.
          </p>
        </div>
        <div>
          <label className="block text-xs font-medium text-slate-300 mb-1.5">
            Primary Contact Name
          </label>
          <input
            type="text"
            value={contactName}
            onChange={(e) => setContactName(e.target.value)}
            className="w-full px-3 py-2 rounded-xl bg-slate-900/80 border border-white/15 text-white text-sm"
          />
        </div>
        <div>
          <label className="block text-xs font-medium text-slate-300 mb-1.5">
            Contact Phone
          </label>
          <input
            type="text"
            value={contactPhone}
            onChange={(e) => setContactPhone(e.target.value)}
            className="w-full px-3 py-2 rounded-xl bg-slate-900/80 border border-white/15 text-white text-sm"
          />
        </div>
        <div>
          <label className="block text-xs font-medium text-slate-300 mb-1.5">
            Support Email
          </label>
          <input
            type="email"
            value={supportEmail}
            onChange={(e) => setSupportEmail(e.target.value)}
            placeholder="support@company.com"
            className="w-full px-3 py-2 rounded-xl bg-slate-900/80 border border-white/15 text-white text-sm"
          />
        </div>
        <div>
          <label className="block text-xs font-medium text-slate-300 mb-1.5">Website</label>
          <input
            type="text"
            value={website}
            onChange={(e) => setWebsite(e.target.value)}
            placeholder="https://..."
            className="w-full px-3 py-2 rounded-xl bg-slate-900/80 border border-white/15 text-white text-sm"
          />
        </div>
        <div>
          <label className="block text-xs font-medium text-slate-300 mb-1.5">Timezone</label>
          <select
            value={timezone}
            onChange={(e) => setTimezone(e.target.value)}
            className="w-full px-3 py-2 rounded-xl bg-slate-900/80 border border-white/15 text-white text-sm"
          >
            <option value="UTC">UTC</option>
            <option value="Asia/Kolkata">Asia/Kolkata (IST)</option>
            <option value="America/New_York">America/New_York (EST)</option>
            <option value="Europe/London">Europe/London (GMT)</option>
          </select>
        </div>
        <div>
          <label className="block text-xs font-medium text-slate-300 mb-1.5">Currency</label>
          <select
            value={currency}
            onChange={(e) => setCurrency(e.target.value)}
            className="w-full px-3 py-2 rounded-xl bg-slate-900/80 border border-white/15 text-white text-sm"
          >
            <option value="USD">USD</option>
            <option value="INR">INR</option>
            <option value="EUR">EUR</option>
            <option value="GBP">GBP</option>
          </select>
        </div>
      </div>

      <div>
        <label className="block text-xs font-medium text-slate-300 mb-1.5">Address</label>
        <textarea
          value={address}
          onChange={(e) => setAddress(e.target.value)}
          rows={2}
          className="w-full px-3 py-2 rounded-xl bg-slate-900/80 border border-white/15 text-white text-sm"
        />
      </div>

      <div className="flex flex-wrap items-center justify-end gap-3 pt-2">
        <button
          type="button"
          disabled={saving}
          onClick={() => handleSave(false)}
          className="px-4 py-2 rounded-xl bg-white/10 hover:bg-white/15 text-slate-200 text-sm font-medium"
        >
          Save Progress
        </button>
        <button
          type="button"
          disabled={saving}
          onClick={() => handleSave(true)}
          className="px-5 py-2 rounded-xl bg-gradient-to-r from-cyan-500 to-blue-600 text-white text-sm font-semibold flex items-center gap-2"
        >
          <CheckCircle2 className="w-4 h-4" />
          {saving ? 'Saving...' : 'Complete Setup'}
          <ArrowRight className="w-4 h-4" />
        </button>
      </div>
    </div>
  );
};
