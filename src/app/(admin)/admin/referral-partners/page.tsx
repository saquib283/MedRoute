'use client';

/**
 * Afzal Healthcare — Admin B2B Referral Partners Console
 * Manage facilitator agencies, referring physicians, embassies, and corporate insurers,
 * including commission percentages, active toggles, and 1-click /inquiry?ref=CODE attribution links.
 */

import React, { useCallback, useEffect, useId, useMemo, useState } from 'react';
import Link from 'next/link';
import { useTranslations } from 'next-intl';
import { Card } from '@/components/ui/Card';
import { Button } from '@/components/ui/Button';
import { Badge } from '@/components/ui/Badge';
import { Input } from '@/components/ui/Input';
import { Modal } from '@/components/ui/Modal';
import { ConfirmDialog, type ConfirmDialogDetail } from '@/components/ui/ConfirmDialog';
import { Select } from '@/components/ui/Select';
import { Table, TableHeader, TableBody, TableRow, TableHead, TableCell } from '@/components/ui/Table';
import { toast } from '@/components/ui/Toast';
import { translateApiError } from '@/lib/i18n/format';
import {
  REFERRAL_PARTNER_TYPES,
  type ReferralPartnerTypeValue,
} from '@/lib/validation/leads-crm-schemas';
import {
  Building2,
  Check,
  Copy,
  Globe,
  Handshake,
  Mail,
  Pencil,
  Phone,
  Plus,
  RefreshCw,
  Search,
  ToggleLeft,
  ToggleRight,
} from 'lucide-react';

interface ReferralPartnerRecord {
  id: string;
  name: string;
  code: string;
  partnerType: ReferralPartnerTypeValue | string;
  country: string;
  contactName: string | null;
  contactEmail: string | null;
  contactPhone: string | null;
  commissionPercent: number | string;
  isActive: boolean;
  notes: string | null;
  createdAt: string;
  _count?: {
    leads: number;
    cases: number;
  };
}

interface PartnerFormState {
  name: string;
  code: string;
  partnerType: string;
  country: string;
  contactName: string;
  contactEmail: string;
  contactPhone: string;
  commissionPercent: string;
  isActive: boolean;
  notes: string;
}

export default function ReferralPartnersPage() {
  const t = useTranslations('admin.referralPartners');
  const tErrors = useTranslations('errors');

  const getPartnerTypeLabel = (pt: string) =>
    t.has(`partnerTypes.${pt}`) ? t(`partnerTypes.${pt}`) : pt;

  const notesInputId = useId();
const PARTNER_TYPE_BADGE: Record<string, 'primary' | 'info' | 'warning' | 'default'> = {
  FACILITATOR_AGENCY: 'primary',
  REFERRING_PHYSICIAN: 'info',
  EMBASSY_MINISTRY: 'warning',
  CORPORATE_INSURER: 'default',
};

const EMPTY_FORM: PartnerFormState = {
  name: '',
  code: '',
  partnerType: 'FACILITATOR_AGENCY',
  country: '',
  contactName: '',
  contactEmail: '',
  contactPhone: '',
  commissionPercent: '10',
  isActive: true,
  notes: '',
};

  const [partners, setPartners] = useState<ReferralPartnerRecord[]>([]);
  const [loading, setLoading] = useState(true);
  const [search, setSearch] = useState('');
  const [typeFilter, setTypeFilter] = useState('');
  const [statusFilter, setStatusFilter] = useState<'ALL' | 'ACTIVE' | 'INACTIVE'>('ALL');
  const [copiedCode, setCopiedCode] = useState<string | null>(null);
  const [togglingId, setTogglingId] = useState<string | null>(null);
  const [pendingTogglePartner, setPendingTogglePartner] =
    useState<ReferralPartnerRecord | null>(null);

  // Modal state
  const [modalOpen, setModalOpen] = useState(false);
  const [editingPartner, setEditingPartner] = useState<ReferralPartnerRecord | null>(null);
  const [form, setForm] = useState<PartnerFormState>(EMPTY_FORM);
  const [saving, setSaving] = useState(false);
  const [confirmSavePartnerOpen, setConfirmSavePartnerOpen] = useState(false);

  const loadPartners = useCallback(async (isCancelled?: () => boolean) => {
    setLoading(true);
    try {
      const res = await fetch('/api/v1/referral-partners');
      const json = await res.json();
      if (isCancelled?.()) return;
      if (json.success) {
        setPartners(json.data?.partners ?? []);
      } else {
        toast.error(translateApiError(json.error, tErrors, t('loadFailed')));
      }
    } catch (err) {
      if (isCancelled?.()) return;
      console.error('Failed to fetch referral partners:', err);
      toast.error(t('loadFailed'));
    } finally {
      if (!isCancelled?.()) {
        setLoading(false);
      }
    }
  }, [t, tErrors]);

  useEffect(() => {
    let cancelled = false;
    const timer = setTimeout(() => {
      void loadPartners(() => cancelled);
    }, 0);
    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [loadPartners]);

  const filteredPartners = useMemo(() => {
    const q = search.trim().toLowerCase();
    return partners.filter((partner) => {
      if (typeFilter && partner.partnerType !== typeFilter) return false;
      if (statusFilter === 'ACTIVE' && !partner.isActive) return false;
      if (statusFilter === 'INACTIVE' && partner.isActive) return false;
      if (!q) return true;
      return (
        partner.name.toLowerCase().includes(q) ||
        partner.code.toLowerCase().includes(q) ||
        partner.country.toLowerCase().includes(q) ||
        (partner.contactName ?? '').toLowerCase().includes(q)
      );
    });
  }, [partners, search, typeFilter, statusFilter]);

  const summaryStats = useMemo(() => {
    let activeCount = 0;
    let totalLeads = 0;
    let totalCases = 0;
    for (const p of partners) {
      if (p.isActive) activeCount += 1;
      totalLeads += p._count?.leads ?? 0;
      totalCases += p._count?.cases ?? 0;
    }
    return {
      total: partners.length,
      active: activeCount,
      leads: totalLeads,
      cases: totalCases,
    };
  }, [partners]);

  const openEditModal = (partner: ReferralPartnerRecord) => {
    setEditingPartner(partner);
    setForm({
      name: partner.name,
      code: partner.code,
      partnerType: partner.partnerType,
      country: partner.country,
      contactName: partner.contactName ?? '',
      contactEmail: partner.contactEmail ?? '',
      contactPhone: partner.contactPhone ?? '',
      commissionPercent: String(partner.commissionPercent ?? 10),
      isActive: partner.isActive,
      notes: partner.notes ?? '',
    });
    setModalOpen(true);
  };

  const executeSavePartner = async () => {
    if (!editingPartner) return;
    setSaving(true);
    try {
      const commissionNum = Number(form.commissionPercent);
      const basePayload = {
        name: form.name.trim(),
        code: form.code.trim().toUpperCase(),
        partnerType: form.partnerType,
        country: form.country.trim(),
        contactName: form.contactName.trim() || null,
        contactEmail: form.contactEmail.trim() || null,
        contactPhone: form.contactPhone.trim() || null,
        commissionPercent: Number.isFinite(commissionNum) ? commissionNum : 10,
        isActive: form.isActive,
        notes: form.notes.trim() || null,
      };

      const res = await fetch('/api/v1/referral-partners', {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ id: editingPartner.id, ...basePayload }),
      });
      const json = await res.json();
      if (!res.ok || !json.success) {
        toast.error(translateApiError(json.error, tErrors, t('saveFailed')));
        return;
      }

      toast.success(t('updatedSuccess', { name: basePayload.name }));
      setModalOpen(false);
      await loadPartners();
    } catch (err) {
      console.error('Save partner error:', err);
      toast.error(t('saveFailed'));
    } finally {
      setSaving(false);
      setConfirmSavePartnerOpen(false);
    }
  };

  const handleSave = (e: React.FormEvent) => {
    e.preventDefault();
    if (
      editingPartner &&
      (form.isActive !== editingPartner.isActive ||
        Number(form.commissionPercent) !== Number(editingPartner.commissionPercent))
    ) {
      setConfirmSavePartnerOpen(true);
      return;
    }
    void executeSavePartner();
  };

  const handleToggleActive = async (partner: ReferralPartnerRecord) => {
    setTogglingId(partner.id);
    try {
      const res = await fetch('/api/v1/referral-partners', {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          id: partner.id,
          isActive: !partner.isActive,
        }),
      });
      const json = await res.json();
      if (!res.ok || !json.success) {
        toast.error(translateApiError(json.error, tErrors, t('statusUpdateFailed')));
        return;
      }
      toast.success(
        !partner.isActive
          ? t('activatedToast', { name: partner.name })
          : t('deactivatedToast', { name: partner.name })
      );
      await loadPartners();
    } catch {
      toast.error(t('statusUpdateFailed'));
    } finally {
      setTogglingId(null);
      setPendingTogglePartner(null);
    }
  };

  const handleCopyReferralLink = async (code: string) => {
    const baseUrl = (
      process.env.NEXT_PUBLIC_MARKETING_SITE_URL ||
      (typeof window !== 'undefined' ? window.location.origin : '')
    ).replace(/\/$/, '');
    const referralUrl = `${baseUrl}/inquiry?ref=${encodeURIComponent(code)}`;
    try {
      await navigator.clipboard.writeText(referralUrl);
      setCopiedCode(code);
      toast.success(t('copiedToast', { code }));
      setTimeout(() => {
        setCopiedCode((prev) => (prev === code ? null : prev));
      }, 2000);
    } catch {
      toast.error(t('copyFailed'));
    }
  };

  return (
    <div className="space-y-6 animate-fade-in">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 pb-5 border-b border-surface-200">
        <div>
          <h1 className="text-2xl sm:text-[28px] font-bold tracking-[-0.02em] leading-[1.2] text-surface-900">
            {t('title')}
          </h1>
          <p className="text-xs sm:text-sm text-surface-600 mt-1">
            {t('subtitle')}
          </p>
        </div>
        <div className="flex items-center gap-2">
          <Button variant="secondary" size="sm" onClick={() => void loadPartners()} className="min-h-11">
            <RefreshCw className="w-4 h-4" aria-hidden="true" />
            {t('refreshBtn')}
          </Button>
          <Link
            href="/admin/referral-partners/create"
            className="bg-primary-600 hover:bg-primary-700 text-white min-h-[44px] px-4 py-2 rounded-md text-sm font-medium border border-primary-700/20 shadow-2xs transition-colors inline-flex items-center justify-center gap-2"
          >
            <Plus className="w-4 h-4" aria-hidden="true" />
            {t('newPartnerBtn')}
          </Link>
        </div>
      </div>

      {/* KPI Cards */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
        <Card padding="md">
          <p className="text-xs font-semibold uppercase tracking-[0.05em] text-surface-500">{t('kpiTotal')}</p>
          <p className="text-2xl sm:text-3xl font-bold tracking-[-0.025em] tabular-nums text-surface-900 mt-1">
            {summaryStats.total}
          </p>
        </Card>
        <Card padding="md">
          <p className="text-xs font-semibold uppercase tracking-[0.05em] text-surface-500">{t('kpiActive')}</p>
          <p className="text-2xl sm:text-3xl font-bold tracking-[-0.025em] tabular-nums text-primary-700 mt-1">
            {summaryStats.active}
          </p>
        </Card>
        <Card padding="md">
          <p className="text-xs font-semibold uppercase tracking-[0.05em] text-surface-500">{t('kpiLeads')}</p>
          <p className="text-2xl sm:text-3xl font-bold tracking-[-0.025em] tabular-nums text-surface-900 mt-1">
            {summaryStats.leads}
          </p>
        </Card>
        <Card padding="md">
          <p className="text-xs font-semibold uppercase tracking-[0.05em] text-surface-500">{t('kpiCases')}</p>
          <p className="text-2xl sm:text-3xl font-bold tracking-[-0.025em] tabular-nums text-success-700 mt-1">
            {summaryStats.cases}
          </p>
        </Card>
      </div>

      {/* Filter Toolbar */}
      <Card padding="sm" className="flex flex-col md:flex-row items-stretch md:items-center gap-3">
        <div className="relative flex-1">
          <Search
            className="w-4 h-4 text-surface-500 absolute start-3 top-1/2 -translate-y-1/2 pointer-events-none"
            aria-hidden="true"
          />
          <input
            type="text"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder={t('searchPlaceholder')}
            aria-label={t('searchAria')}
            className="w-full min-h-11 ps-9 pe-3 py-2 bg-white border border-surface-400 rounded-md text-sm text-surface-900 placeholder:text-surface-500 focus:outline-none focus:border-primary-600"
          />
        </div>

        <Select
          value={typeFilter}
          onChange={setTypeFilter}
          options={[
            { value: '', label: t('allTypes') },
            ...REFERRAL_PARTNER_TYPES.map((ptype) => ({
              value: ptype,
              label: getPartnerTypeLabel(ptype),
            })),
          ]}
          className="w-full md:w-56"
        />

        <div className="inline-flex rounded-md border border-surface-200 bg-surface-100 p-1 shrink-0">
          {(['ALL', 'ACTIVE', 'INACTIVE'] as const).map((tab) => {
            const active = statusFilter === tab;
            return (
              <button
                key={tab}
                type="button"
                onClick={() => setStatusFilter(tab)}
                className={`min-h-11 px-3 rounded-md text-xs font-medium transition-colors ${
                  active
                    ? 'bg-white text-surface-900 border border-surface-200 shadow-2xs'
                    : 'text-surface-600 hover:text-surface-900 border border-transparent'
                }`}
              >
                {tab === 'ALL' ? t('tabAll') : tab === 'ACTIVE' ? t('tabActive') : t('tabInactive')}
              </button>
            );
          })}
        </div>
      </Card>

      {/* Partners Table */}
      <Card padding="none" className="overflow-hidden">
        {loading ? (
          <div className="flex items-center justify-center py-16">
            <div className="w-7 h-7 border-2 border-primary-600 border-t-transparent rounded-full animate-spin" />
          </div>
        ) : (
          <Table>
            <TableHeader>
              <TableRow hover={false}>
                <TableHead className="px-5">{t('thPartnerContact')}</TableHead>
                <TableHead className="px-5">{t('thAttributionLink')}</TableHead>
                <TableHead align="end" className="px-5">{t('thCommission')}</TableHead>
                <TableHead className="px-5">{t('thStatus')}</TableHead>
                <TableHead align="end" className="px-5">{t('thActions')}</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {filteredPartners.length === 0 ? (
                <TableRow hover={false}>
                  <TableCell colSpan={5} align="center" className="px-5 py-12 text-surface-500">
                    {partners.length === 0 ? t('emptyNone') : t('emptyFiltered')}
                  </TableCell>
                </TableRow>
              ) : (
                filteredPartners.map((partner) => {
                  const leadsCount = partner._count?.leads ?? 0;
                  const casesCount = partner._count?.cases ?? 0;
                  const comm = Number(partner.commissionPercent ?? 0);
                  const isCopied = copiedCode === partner.code;

                  return (
                    <TableRow key={partner.id}>
                      <TableCell dataLabel={t('thPartnerContact')} className="px-5 py-3.5 align-top">
                        <div className="space-y-1 min-w-0">
                          <div className="font-medium text-surface-900">{partner.name}</div>
                          <div className="flex flex-wrap items-center gap-2 mt-1">
                            <Badge variant={PARTNER_TYPE_BADGE[partner.partnerType] || 'default'} size="sm">
                              {getPartnerTypeLabel(partner.partnerType)}
                            </Badge>
                            <span className="inline-flex items-center gap-1 text-xs text-surface-600">
                              <Globe className="w-3 h-3 text-surface-400" aria-hidden="true" />
                              <span>{partner.country}</span>
                            </span>
                          </div>
                          {(partner.contactName || partner.contactEmail || partner.contactPhone) && (
                            <div className="flex flex-wrap items-center gap-x-3 gap-y-0.5 mt-1 text-xs text-surface-500">
                              {partner.contactName && <span>{partner.contactName}</span>}
                              {partner.contactEmail && (
                                <span className="inline-flex items-center gap-1">
                                  <Mail className="w-3 h-3" aria-hidden="true" />
                                  {partner.contactEmail}
                                </span>
                              )}
                              {partner.contactPhone && (
                                <span className="inline-flex items-center gap-1 tabular-nums">
                                  <Phone className="w-3 h-3" aria-hidden="true" />
                                  {partner.contactPhone}
                                </span>
                              )}
                            </div>
                          )}
                        </div>
                      </TableCell>

                      <TableCell dataLabel={t('thAttributionLink')} className="px-5 py-3.5 align-top">
                        <div className="flex flex-col items-start gap-1.5">
                          <span className="px-2 py-0.5 rounded-md bg-surface-100 border border-surface-200 font-mono text-xs font-medium text-surface-800">
                            {partner.code}
                          </span>
                          <button
                            type="button"
                            onClick={() => void handleCopyReferralLink(partner.code)}
                            className="inline-flex items-center gap-1.5 px-2.5 min-h-11 rounded-md border border-surface-300 bg-white hover:bg-surface-50 text-xs font-medium text-surface-700 transition-colors"
                            title={t('copyTooltip', { code: partner.code })}
                          >
                            {isCopied ? (
                              <>
                                <Check className="w-3.5 h-3.5 text-success-600" aria-hidden="true" />
                                <span className="text-success-700">{t('copiedLink')}</span>
                              </>
                            ) : (
                              <>
                                <Copy className="w-3.5 h-3.5 text-surface-500" aria-hidden="true" />
                                <span>/inquiry?ref={partner.code}</span>
                              </>
                            )}
                          </button>
                        </div>
                      </TableCell>

                      <TableCell dataLabel={t('thCommission')} align="end" numeric className="px-5 py-3.5 align-top">
                        <div className="space-y-0.5 min-w-0">
                          <span className="text-sm font-semibold text-surface-900 block">
                            {comm.toFixed(1)}%
                          </span>
                          <span className="text-xs text-surface-500 block mt-0.5">
                            {leadsCount} {t('leadsWord')} · {casesCount}{' '}
                            {casesCount === 1 ? t('caseSingular') : t('casePlural')}
                          </span>
                        </div>
                      </TableCell>

                      <TableCell dataLabel={t('thStatus')} className="px-5 py-3.5 align-top">
                        <Badge variant={partner.isActive ? 'success' : 'default'} dot>
                          {partner.isActive ? t('statusActive') : t('statusInactive')}
                        </Badge>
                      </TableCell>

                      <TableCell dataLabel={t('thActions')} align="end" className="px-5 py-3.5 align-top">
                        <div className="inline-flex items-center justify-end gap-1.5">
                          <Button
                            variant="secondary"
                            size="sm"
                            onClick={() => setPendingTogglePartner(partner)}
                            isLoading={togglingId === partner.id}
                            aria-label={
                              partner.isActive
                                ? t('deactivateAria', { name: partner.name })
                                : t('activateAria', { name: partner.name })
                            }
                          >
                            {partner.isActive ? (
                              <>
                                <ToggleRight className="w-4 h-4 text-success-600" aria-hidden="true" />
                                {t('disableBtn')}
                              </>
                            ) : (
                              <>
                                <ToggleLeft className="w-4 h-4 text-surface-500" aria-hidden="true" />
                                {t('enableBtn')}
                              </>
                            )}
                          </Button>

                          <Button
                            variant="ghost"
                            size="sm"
                            onClick={() => openEditModal(partner)}
                            aria-label={t('editAria', { name: partner.name })}
                          >
                            <Pencil className="w-4 h-4" aria-hidden="true" />
                            {t('editBtn')}
                          </Button>
                        </div>
                      </TableCell>
                    </TableRow>
                  );
                })
              )}
            </TableBody>
          </Table>
        )}
      </Card>

      {/* Edit Referral Partner Modal */}
      <Modal
        open={modalOpen}
        onClose={() => {
          setConfirmSavePartnerOpen(false);
          setModalOpen(false);
        }}
        preventClose={saving || confirmSavePartnerOpen}
        title={t('editModalTitle')}
        subtitle={t('modalSubtitle')}
        icon={<Handshake className="w-4 h-4" />}
        maxWidthClass="max-w-xl"
      >
        <form onSubmit={handleSave} className="space-y-4">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <Input
              label={t('labelOrgName')}
              required
              value={form.name}
              onChange={(e) => setForm({ ...form, name: e.target.value })}
              placeholder={t('placeholderOrgName')}
              icon={<Building2 className="w-4 h-4" />}
            />

            <Input
              label={t('labelCode')}
              required
              minLength={3}
              maxLength={40}
              value={form.code}
              onChange={(e) =>
                setForm({
                  ...form,
                  code: e.target.value.toUpperCase().replace(/[^A-Z0-9_-]/g, ''),
                })
              }
              placeholder={t('placeholderCode')}
              helperText={t('codeHelper')}
            />
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
            <Select
              label={t('labelType')}
              required
              value={form.partnerType}
              onChange={(val) => setForm({ ...form, partnerType: val })}
              options={REFERRAL_PARTNER_TYPES.map((ptype) => ({
                value: ptype,
                label: getPartnerTypeLabel(ptype),
              }))}
              className="sm:col-span-1"
            />

            <Input
              label={t('labelCountry')}
              required
              value={form.country}
              onChange={(e) => setForm({ ...form, country: e.target.value })}
              placeholder={t('placeholderCountry')}
            />

            <Input
              label={t('labelCommissionPct')}
              type="number"
              min={0}
              max={50}
              step="0.5"
              required
              value={form.commissionPercent}
              onChange={(e) => setForm({ ...form, commissionPercent: e.target.value })}
              className="tabular-nums"
            />
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
            <Input
              label={t('labelContactName')}
              value={form.contactName}
              onChange={(e) => setForm({ ...form, contactName: e.target.value })}
              placeholder={t('placeholderContactName')}
            />
            <Input
              label={t('labelContactEmail')}
              type="email"
              value={form.contactEmail}
              onChange={(e) => setForm({ ...form, contactEmail: e.target.value })}
              placeholder={t('placeholderContactEmail')}
            />
            <Input
              label={t('labelContactPhone')}
              value={form.contactPhone}
              onChange={(e) => setForm({ ...form, contactPhone: e.target.value })}
              placeholder={t('placeholderContactPhone')}
            />
          </div>

          <div className="space-y-1.5">
            <label htmlFor={notesInputId} className="block text-xs font-semibold text-surface-600">
              {t('labelNotes')}
            </label>
            <textarea
              id={notesInputId}
              rows={3}
              value={form.notes}
              onChange={(e) => setForm({ ...form, notes: e.target.value })}
              placeholder={t('placeholderNotes')}
              className="w-full px-3 py-2 text-sm bg-white border border-surface-400 rounded-md text-surface-900 placeholder:text-surface-500 focus:outline-none focus:border-primary-600"
            />
          </div>

          <label className="flex items-center gap-2.5 min-h-11 px-3 rounded-md border border-surface-200 bg-surface-50 cursor-pointer">
            <input
              type="checkbox"
              checked={form.isActive}
              onChange={(e) => setForm({ ...form, isActive: e.target.checked })}
              className="w-4 h-4 accent-primary-600 rounded"
            />
            <span className="text-xs font-medium text-surface-800">
              {t('activeCheckbox')}
            </span>
          </label>

          <div className="flex items-center justify-end gap-3 pt-2 border-t border-surface-200">
            <Button type="button" variant="secondary" className="min-h-11" onClick={() => setModalOpen(false)}>
              {t('cancelBtn')}
            </Button>
            <Button type="submit" className="min-h-11" isLoading={saving}>
              {t('saveChangesBtn')}
            </Button>
          </div>
        </form>
      </Modal>

      <ConfirmDialog
        open={Boolean(pendingTogglePartner)}
        title={
          pendingTogglePartner?.isActive
            ? t('confirmDisableTitle')
            : t('confirmEnableTitle')
        }
        message={
          pendingTogglePartner?.isActive
            ? t('confirmDisableMsg')
            : t('confirmEnableMsg')
        }
        details={
          pendingTogglePartner
            ? ([
                { label: t('detailPartnerName'), value: pendingTogglePartner.name },
                {
                  label: t('detailOrgCode'),
                  value: `${getPartnerTypeLabel(pendingTogglePartner.partnerType)} · ${pendingTogglePartner.code}`,
                },
                {
                  label: t('detailAction'),
                  value: pendingTogglePartner.isActive
                    ? t('actionDisableVal')
                    : t('actionEnableVal'),
                },
              ] satisfies ConfirmDialogDetail[])
            : undefined
        }
        confirmLabel={
          pendingTogglePartner?.isActive ? t('confirmDisableBtn') : t('confirmEnableBtn')
        }
        variant={pendingTogglePartner?.isActive ? 'danger' : 'primary'}
        loading={
          Boolean(pendingTogglePartner) && togglingId === pendingTogglePartner?.id
        }
        onConfirm={() => {
          if (!pendingTogglePartner) return;
          void handleToggleActive(pendingTogglePartner);
        }}
        onCancel={() => setPendingTogglePartner(null)}
      />

      <ConfirmDialog
        open={confirmSavePartnerOpen && Boolean(editingPartner)}
        title={
          editingPartner && !form.isActive && editingPartner.isActive
            ? t('confirmDisableTitle')
            : t('editModalTitle')
        }
        message={
          editingPartner && !form.isActive && editingPartner.isActive
            ? t('confirmDisableMsg')
            : t('modalSubtitle')
        }
        details={
          editingPartner
            ? ([
                { label: t('detailPartnerName'), value: form.name.trim() },
                {
                  label: t('labelCommissionPct'),
                  value:
                    Number(form.commissionPercent) !== Number(editingPartner.commissionPercent)
                      ? `${Number(editingPartner.commissionPercent).toFixed(1)}% → ${Number(form.commissionPercent).toFixed(1)}%`
                      : `${Number(form.commissionPercent).toFixed(1)}%`,
                },
                {
                  label: t('thStatus'),
                  value: form.isActive ? t('statusActive') : t('statusInactive'),
                },
              ] satisfies ConfirmDialogDetail[])
            : undefined
        }
        confirmLabel={t('saveChangesBtn')}
        variant={
          editingPartner && !form.isActive && editingPartner.isActive
            ? 'danger'
            : 'warning'
        }
        loading={saving}
        onConfirm={() => void executeSavePartner()}
        onCancel={() => setConfirmSavePartnerOpen(false)}
      />
    </div>
  );
}
