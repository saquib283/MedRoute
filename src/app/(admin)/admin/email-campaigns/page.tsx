'use client';

/**
 * Afzal Healthcare — Admin Email Campaigns
 * Create & send campaigns using templates, target specific audiences,
 * view campaign history with status tracking.
 */

import { useState, useEffect, useCallback, useId } from 'react';
import Link from 'next/link';
import { Card } from '@/components/ui/Card';
import { Button } from '@/components/ui/Button';
import { Badge } from '@/components/ui/Badge';
import { DatePicker } from '@/components/ui/DatePicker';
import { Select } from '@/components/ui/Select';
import { Modal } from '@/components/ui/Modal';
import { ConfirmDialog, type ConfirmDialogDetail } from '@/components/ui/ConfirmDialog';
import { toast } from '@/components/ui/Toast';
import { humanizeStatus } from '@/lib/labels';
import { sanitizeEmailHtml } from '@/lib/validation/email-sanitizer';
import { AlertTriangle } from 'lucide-react';

interface EmailTemplate {
  id: string;
  name: string;
  subject: string;
  body: string;
  category: string;
}

interface Campaign {
  id: string;
  name: string;
  templateId: string;
  targetRole: string;
  status: string;
  sentCount: number;
  failedCount: number;
  sentAt: string | null;
  scheduledAt: string | null;
  createdAt: string;
  template: { name: string; subject: string; category: string };
}

const STATUS_VARIANTS: Record<string, 'primary' | 'success' | 'warning' | 'danger' | 'default'> = {
  DRAFT: 'default',
  QUEUED: 'warning',
  SENT: 'success',
  FAILED: 'danger',
};

const AUDIENCE_OPTIONS = [
  { value: 'ALL', label: 'All Users' },
  { value: 'PATIENT', label: 'All Patients' },
  { value: 'MANAGER', label: 'All Coordinators' },
  { value: 'DOCTOR', label: 'All Doctors' },
  { value: 'ADMIN', label: 'All Admins' },
  { value: 'LEADS_ACTIVE', label: 'Active Pre-Conversion Leads' },
];

const AUDIENCE_LABELS: Record<string, string> = {
  ALL: 'All Users',
  PATIENT: 'All Patients',
  MANAGER: 'All Coordinators',
  DOCTOR: 'All Doctors',
  ADMIN: 'All Admins',
  LEADS_ACTIVE: 'Active Leads',
};

export default function EmailCampaignsPage() {
  const [campaigns, setCampaigns] = useState<Campaign[]>([]);
  const [templates, setTemplates] = useState<EmailTemplate[]>([]);
  const [loading, setLoading] = useState(true);
  const [statusFilter, setStatusFilter] = useState('');
  const [pagination, setPagination] = useState({ page: 1, total: 0, totalPages: 1 });

  // New Campaign modal
  const [showModal, setShowModal] = useState(false);
  const [form, setForm] = useState({ name: '', templateId: '', targetRole: 'ALL', scheduledAt: '' });
  const [sending, setSending] = useState(false);
  const [processingQueued, setProcessingQueued] = useState(false);
  const [selectedTemplate, setSelectedTemplate] = useState<EmailTemplate | null>(null);

  // Detail view
  const [viewingCampaign, setViewingCampaign] = useState<Campaign | null>(null);
  const [cancelConfirm, setCancelConfirm] = useState<{ open: boolean; id: string; name: string }>({
    open: false,
    id: '',
    name: '',
  });
  const [cancelling, setCancelling] = useState(false);
  const [confirmSendOpen, setConfirmSendOpen] = useState(false);
  const [confirmProcessQueuedOpen, setConfirmProcessQueuedOpen] = useState(false);
  const campaignNameId = useId();

  const fetchCampaigns = useCallback(async (page = 1) => {
    setLoading(true);
    try {
      const params = new URLSearchParams({ page: String(page), limit: '15' });
      if (statusFilter) params.set('status', statusFilter);
      const res = await fetch(`/api/v1/admin/email-campaigns?${params}`);
      const data = await res.json();
      if (data.success) {
        setCampaigns(data.data.campaigns);
        setPagination(data.data.pagination);
      }
    } catch (err) {
      console.error(err);
      toast.error('Failed to load campaigns');
    } finally {
      setLoading(false);
    }
  }, [statusFilter]);

  useEffect(() => {
    queueMicrotask(() => {
      void fetchCampaigns();
    });
  }, [fetchCampaigns]);

  const fetchTemplates = async () => {
    try {
      const res = await fetch('/api/v1/admin/email-templates?limit=100');
      const data = await res.json();
      if (data.success) setTemplates(data.data.templates);
    } catch {
      toast.error('Failed to load templates');
    }
  };

  const openNewCampaign = () => {
    setForm({ name: '', templateId: '', targetRole: 'ALL', scheduledAt: '' });
    setSelectedTemplate(null);
    fetchTemplates();
    setShowModal(true);
  };

  const handleTemplateSelect = (templateId: string) => {
    setForm({ ...form, templateId });
    const tpl = templates.find((t) => t.id === templateId) || null;
    setSelectedTemplate(tpl);
  };

  const executeSend = async () => {
    setSending(true);
    try {
      const payload = {
        ...form,
        scheduledAt: form.scheduledAt || null,
      };
      const res = await fetch('/api/v1/admin/email-campaigns', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      });
      const data = await res.json();
      if (!data.success) {
        toast.error(data.error?.message || 'Campaign failed');
        return;
      }

      if (data.data.campaign.scheduledAt) {
        toast.success('Campaign scheduled successfully!');
      } else {
        toast.success(`Campaign sent immediately to ${data.data.campaign.sentCount} recipients!`);
      }

      setConfirmSendOpen(false);
      setShowModal(false);
      fetchCampaigns(pagination.page);
    } catch {
      toast.error('An error occurred while sending.');
    } finally {
      setSending(false);
    }
  };

  const handleSend = (e: React.FormEvent) => {
    e.preventDefault();
    if (!form.templateId) {
      toast.error('Please select a template');
      return;
    }
    if (!form.name.trim()) {
      toast.error('Please enter a campaign name');
      return;
    }
    if (!form.scheduledAt) {
      setConfirmSendOpen(true);
      return;
    }
    void executeSend();
  };

  const handleCancel = (id: string, name: string) => {
    setCancelConfirm({ open: true, id, name });
  };

  const executeCancel = async () => {
    if (!cancelConfirm.id) return;
    setCancelling(true);
    try {
      const res = await fetch(`/api/v1/admin/email-campaigns?id=${cancelConfirm.id}`, { method: 'DELETE' });
      const data = await res.json();
      if (data.success) {
        toast.success('Campaign cancelled successfully');
        setCancelConfirm({ open: false, id: '', name: '' });
        fetchCampaigns(pagination.page);
      } else {
        toast.error(data.error?.message || 'Cancellation failed');
      }
    } catch {
      toast.error('Failed to cancel campaign');
    } finally {
      setCancelling(false);
    }
  };

  const handleProcessQueued = async () => {
    setProcessingQueued(true);
    try {
      const res = await fetch('/api/v1/admin/email-campaigns', {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action: 'PROCESS_QUEUED' }),
      });
      const data = await res.json();
      if (!data.success) {
        toast.error(data.error?.message || 'Failed to process queued campaigns');
        return;
      }
      const { processedCampaigns, notificationsCreated } = data.data;
      if (processedCampaigns > 0) {
        toast.success(
          `Processed ${processedCampaigns} due campaign(s) (${notificationsCreated} notifications sent)`
        );
      } else {
        toast.info('No due queued campaigns to process');
      }
      fetchCampaigns(pagination.page);
    } catch {
      toast.error('Failed to process queued campaigns');
    } finally {
      setProcessingQueued(false);
      setConfirmProcessQueuedOpen(false);
    }
  };

  const queuedCampaigns = campaigns.filter((c) => c.status === 'QUEUED');
  const hasQueuedCampaigns = queuedCampaigns.length > 0;

  return (
    <div className="space-y-6 animate-fade-in">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 pb-5 border-b border-surface-200">
        <div>
          <h1 className="text-2xl font-bold tracking-tight text-surface-900">Email Campaigns</h1>
          <p className="text-xs sm:text-sm text-surface-500 mt-1">Send targeted email campaigns to platform users using reusable templates.</p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <Link
            href="/admin/email-templates"
            className="inline-flex items-center min-h-11 px-3.5 rounded-md border border-surface-300 bg-white hover:bg-surface-50 text-xs font-medium text-surface-700 transition-colors"
          >
            Email Templates
          </Link>
          <Link
            href="/admin/notifications"
            className="inline-flex items-center min-h-11 px-3.5 rounded-md border border-surface-300 bg-white hover:bg-surface-50 text-xs font-medium text-surface-700 transition-colors"
          >
            Notifications
          </Link>
          <Button onClick={openNewCampaign}>+ New Campaign</Button>
        </div>
      </div>

      <Card padding="sm" className="flex flex-col sm:flex-row sm:items-center gap-3">
        <Select
          value={statusFilter}
          onChange={setStatusFilter}
          options={[
            { value: '', label: 'All Statuses' },
            { value: 'DRAFT', label: 'Draft' },
            { value: 'QUEUED', label: 'Queued' },
            { value: 'SENT', label: 'Sent' },
            { value: 'FAILED', label: 'Failed' }
          ]}
          placeholder="All Statuses"
          className="w-full sm:w-48"
        />
        <Button variant="secondary" size="sm" onClick={() => fetchCampaigns()}>Refresh</Button>
        {hasQueuedCampaigns && (
          <Button
            variant="secondary"
            size="sm"
            isLoading={processingQueued}
            onClick={() => setConfirmProcessQueuedOpen(true)}
          >
            Process Due Queued
          </Button>
        )}
      </Card>

      {/* Table */}
      <Card padding="none" className="overflow-hidden">
        {loading ? (
          <div className="flex items-center justify-center py-16">
            <div className="w-7 h-7 border-2 border-primary-600 border-t-transparent rounded-full animate-spin" />
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead>
                <tr className="border-b border-surface-200 bg-surface-100">
                  <th className="px-5 py-3 text-left text-xs font-semibold uppercase tracking-wide text-surface-600">Campaign</th>
                  <th className="px-5 py-3 text-left text-xs font-semibold uppercase tracking-wide text-surface-600">Template</th>
                  <th className="px-5 py-3 text-left text-xs font-semibold uppercase tracking-wide text-surface-600">Audience</th>
                  <th className="px-5 py-3 text-left text-xs font-semibold uppercase tracking-wide text-surface-600">Status</th>
                  <th className="px-5 py-3 text-left text-xs font-semibold uppercase tracking-wide text-surface-600">Sent</th>
                  <th className="px-5 py-3 text-left text-xs font-semibold uppercase tracking-wide text-surface-600">Date</th>
                  <th className="px-5 py-3 text-right text-xs font-semibold uppercase tracking-wide text-surface-600">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-surface-200">
                {campaigns.length === 0 ? (
                  <tr><td colSpan={7} className="px-5 py-12 text-center text-surface-500">No campaigns yet. Create your first campaign to get started.</td></tr>
                ) : (
                  campaigns.map((c) => (
                    <tr key={c.id} className="hover:bg-surface-100/60 transition-colors">
                      <td className="px-5 py-3.5 font-medium text-surface-900">{c.name}</td>
                      <td className="px-5 py-3.5 text-surface-600">{c.template.name}</td>
                      <td className="px-5 py-3.5"><Badge variant={c.targetRole === 'LEADS_ACTIVE' ? 'primary' : 'default'}>{AUDIENCE_LABELS[c.targetRole] || c.targetRole}</Badge></td>
                      <td className="px-5 py-3.5"><Badge variant={STATUS_VARIANTS[c.status] || 'default'} dot>{humanizeStatus(c.status)}</Badge></td>
                      <td className="px-5 py-3.5 text-surface-600 font-medium tabular-nums">{c.sentCount}</td>
                      <td className="px-5 py-3.5 text-surface-500 text-xs tabular-nums">
                        {c.sentAt ? new Date(c.sentAt).toLocaleString() : c.scheduledAt ? `Scheduled: ${new Date(c.scheduledAt).toLocaleString()}` : new Date(c.createdAt).toLocaleDateString()}
                      </td>
                      <td className="px-5 py-3.5 text-right">
                        <div className="flex items-center justify-end gap-1">
                          <Button variant="ghost" size="sm" onClick={() => setViewingCampaign(c)}>View</Button>
                          {c.status === 'QUEUED' && (
                            <Button
                              variant="ghost"
                              size="sm"
                              className="text-danger-600 hover:text-danger-700"
                              onClick={() => handleCancel(c.id, c.name)}
                            >
                              Cancel
                            </Button>
                          )}
                        </div>
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        )}
        {pagination.totalPages > 1 && (
          <div className="px-5 py-3 border-t border-surface-200 flex items-center justify-between text-sm">
            <span className="text-surface-500 tabular-nums">Page {pagination.page} of {pagination.totalPages} ({pagination.total} total)</span>
            <div className="flex gap-2">
              <Button variant="secondary" size="sm" disabled={pagination.page <= 1} onClick={() => fetchCampaigns(pagination.page - 1)}>Previous</Button>
              <Button variant="secondary" size="sm" disabled={pagination.page >= pagination.totalPages} onClick={() => fetchCampaigns(pagination.page + 1)}>Next</Button>
            </div>
          </div>
        )}
      </Card>

      {/* New Campaign Modal */}
      <Modal
        open={showModal}
        onClose={() => setShowModal(false)}
        preventClose={sending || confirmSendOpen}
        title="New Email Campaign"
        subtitle="Preview template content and confirm target audience before sending or scheduling."
        maxWidthClass="max-w-2xl"
      >
        <form onSubmit={handleSend} className="space-y-5">
          <div className="space-y-1.5">
            <label htmlFor={campaignNameId} className="block text-xs font-medium text-surface-700">
              Campaign Name *
            </label>
            <input
              id={campaignNameId}
              type="text"
              required
              value={form.name}
              onChange={(e) => setForm({ ...form, name: e.target.value })}
              className="w-full min-h-11 px-3 py-2 border border-surface-400 rounded-md text-sm text-surface-900 placeholder:text-surface-500 focus:outline-none focus:ring-2 focus:ring-primary-500/20 focus:border-primary-600"
              placeholder="e.g., July Welcome Campaign"
            />
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 items-start">
            <Select
              label="Template *"
              value={form.templateId}
              onChange={handleTemplateSelect}
              options={[
                { value: '', label: 'Select a template...' },
                ...templates.map((t) => ({ value: t.id, label: `${t.name} (${t.category})` }))
              ]}
              required
              helperText={templates.length === 0 ? "No templates available. Create one first." : undefined}
            />

            <Select
              label="Target Audience *"
              value={form.targetRole}
              onChange={(val) => setForm({ ...form, targetRole: val })}
              options={AUDIENCE_OPTIONS}
              required
            />
          </div>

          <DatePicker
            label="Scheduled Send Time (Optional)"
            value={form.scheduledAt}
            onChange={(scheduledAt) => setForm({ ...form, scheduledAt })}
            showTimePicker={true}
            placeholder="Leave blank to send immediately"
            helperText="Leave blank to send this campaign immediately."
          />

          {/* Template Preview */}
          {selectedTemplate && (
            <div className="border border-surface-200 rounded-md overflow-hidden">
              <div className="px-4 py-2.5 bg-surface-100 border-b border-surface-200 flex items-center justify-between">
                <span className="text-xs font-medium text-surface-700">Template preview</span>
                <Badge variant="primary" size="sm">{selectedTemplate.category}</Badge>
              </div>
              <div className="px-4 py-2 border-b border-surface-200 bg-white">
                <p className="text-xs text-surface-500">Subject: <span className="font-medium text-surface-800">{selectedTemplate.subject}</span></p>
              </div>
              <div className="p-4 bg-white max-h-[200px] overflow-y-auto text-sm">
                <div dangerouslySetInnerHTML={{ __html: sanitizeEmailHtml(selectedTemplate.body) }} />
              </div>
            </div>
          )}

          <div className="bg-warning-50 border border-warning-200 rounded-md px-4 py-3 flex items-start gap-2.5">
            <AlertTriangle className="w-4 h-4 text-warning-600 shrink-0 mt-0.5" aria-hidden="true" />
            <div>
              <p className="text-xs font-semibold text-warning-800">
                {form.scheduledAt ? 'Campaign will be scheduled' : 'Confirmation required before dispatch'}
              </p>
              <p className="text-xs text-warning-700 mt-0.5">
                {form.scheduledAt
                  ? `This will queue the campaign to process automatically at ${new Date(form.scheduledAt).toLocaleString()}.`
                  : form.targetRole === 'LEADS_ACTIVE'
                    ? 'Sending immediately dispatches emails to all active pre-conversion leads with a valid email address. You will be asked to confirm in the next step.'
                    : 'Sending immediately dispatches email notifications to all active users matching the target audience. You will be asked to confirm in the next step.'}
              </p>
            </div>
          </div>

          <div className="pt-4 border-t border-surface-200 flex items-center gap-3">
            <Button type="button" variant="secondary" className="flex-1" onClick={() => setShowModal(false)}>Cancel</Button>
            <Button type="submit" className="flex-1" isLoading={sending}>
              {form.scheduledAt ? 'Schedule Campaign' : 'Review & Send Campaign'}
            </Button>
          </div>
        </form>
      </Modal>

      {/* Campaign Detail View */}
      <Modal
        open={Boolean(viewingCampaign)}
        onClose={() => setViewingCampaign(null)}
        title="Campaign Details"
        maxWidthClass="max-w-md"
      >
        {viewingCampaign && (
          <div className="space-y-4">
            <div className="space-y-3">
              <div>
                <p className="text-xs font-medium text-surface-500">Campaign name</p>
                <p className="text-sm font-medium text-surface-900 mt-0.5">{viewingCampaign.name}</p>
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <p className="text-xs font-medium text-surface-500">Template</p>
                  <p className="text-sm text-surface-700 mt-0.5">{viewingCampaign.template.name}</p>
                </div>
                <div>
                  <p className="text-xs font-medium text-surface-500">Audience</p>
                  <p className="text-sm text-surface-700 mt-0.5">{AUDIENCE_LABELS[viewingCampaign.targetRole] || viewingCampaign.targetRole}</p>
                </div>
              </div>
              <div className="grid grid-cols-3 gap-3">
                <div className="p-3 bg-surface-100 border border-surface-200 rounded-md text-center">
                  <p className="text-lg font-semibold tabular-nums text-surface-900">{viewingCampaign.sentCount}</p>
                  <p className="text-xs text-surface-500 font-medium">Sent</p>
                </div>
                <div className="p-3 bg-surface-100 border border-surface-200 rounded-md text-center">
                  <p className="text-lg font-semibold tabular-nums text-surface-900">{viewingCampaign.failedCount}</p>
                  <p className="text-xs text-surface-500 font-medium">Failed</p>
                </div>
                <div className="p-3 bg-surface-100 border border-surface-200 rounded-md flex items-center justify-center">
                  <Badge variant={STATUS_VARIANTS[viewingCampaign.status] || 'default'} dot>
                    {humanizeStatus(viewingCampaign.status)}
                  </Badge>
                </div>
              </div>
              <div>
                <p className="text-xs font-medium text-surface-500">Sent at</p>
                <p className="text-sm text-surface-700 tabular-nums mt-0.5">
                  {viewingCampaign.sentAt ? new Date(viewingCampaign.sentAt).toLocaleString() : 'Not yet sent'}
                </p>
              </div>
            </div>
            <Button variant="secondary" fullWidth onClick={() => setViewingCampaign(null)}>Close</Button>
          </div>
        )}
      </Modal>

      <ConfirmDialog
        open={confirmSendOpen}
        title="Confirm Immediate Email Broadcast"
        message={`Send "${form.name.trim()}" using template "${selectedTemplate?.name || 'selected template'}" (${selectedTemplate?.subject || ''}) to ${AUDIENCE_LABELS[form.targetRole] || form.targetRole}? Once sent, emails cannot be recalled.`}
        confirmLabel="Confirm & Send Now"
        variant="primary"
        loading={sending}
        onConfirm={() => void executeSend()}
        onCancel={() => setConfirmSendOpen(false)}
      />

      <ConfirmDialog
        open={cancelConfirm.open}
        title="Cancel Scheduled Campaign"
        message={`Are you sure you want to cancel and delete the scheduled campaign "${cancelConfirm.name}"?`}
        confirmLabel="Cancel Campaign"
        variant="danger"
        loading={cancelling}
        onConfirm={executeCancel}
        onCancel={() => setCancelConfirm({ open: false, id: '', name: '' })}
      />

      <ConfirmDialog
        open={confirmProcessQueuedOpen}
        title="Process Due Queued Campaigns?"
        message="Processing due campaigns immediately dispatches all scheduled email broadcasts whose send window has arrived. Sent emails cannot be recalled."
        details={[
          {
            label: 'Queued Campaigns',
            value: `${queuedCampaigns.length} queued on current view (${queuedCampaigns
              .slice(0, 2)
              .map((c) => c.name)
              .join(', ')}${queuedCampaigns.length > 2 ? ', …' : ''})`,
          },
          {
            label: 'Processing Scope',
            value: statusFilter
              ? `All due scheduled campaigns (view filtered: ${humanizeStatus(statusFilter)})`
              : 'All due scheduled campaigns platform-wide',
          },
        ] satisfies ConfirmDialogDetail[]}
        confirmLabel="Process Due Queued"
        variant="warning"
        loading={processingQueued}
        onConfirm={() => void handleProcessQueued()}
        onCancel={() => setConfirmProcessQueuedOpen(false)}
      />
    </div>
  );
}
