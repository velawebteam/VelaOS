import React, { useMemo, useState } from 'react';
import {
  Search,
  Plus,
  QrCode,
  Edit3,
  ShieldAlert,
  RotateCcw,
  Ban,
  Award,
  Eye,
  X,
} from 'lucide-react';
import { GlassCard, Badge, Button, Modal, Input, Select } from '../UI';
import {
  Partner,
  PartnerCommission,
  PartnerConfig,
  PartnerDeal,
  PartnerMeeting,
  PartnerMissionProgress,
  PartnerStatus,
  PartnerTier,
  PARTNER_TIERS,
  PARTNER_ACQUISITION_SOURCES,
} from '../../types/partners';
import {
  BOOST_STATUS_META,
  COMMISSION_SOURCE_LABELS,
  COMMISSION_STATUS_META,
  DEAL_STATUS_META,
  formatDatePT,
  formatEUR,
  formatAcquisitionSource,
  normalizeAcquisitionSource,
  MEETING_STATUS_META,
  STATUS_META,
  TIER_COLORS,
} from '../../lib/partnersFormat';
import {
  changePartnerStatus,
  createPartner,
  extractFriendlyError,
  toggleFoundingStatus,
  updatePartnerDetails,
} from '../../lib/partnersService';
import { PartnerQrModal } from './PartnerQrModal';

interface PartnersDirectoryTabProps {
  partners: Partner[];
  meetings: PartnerMeeting[];
  deals: PartnerDeal[];
  commissions: PartnerCommission[];
  missionProgress: PartnerMissionProgress[];
  config: PartnerConfig;
  loading: boolean;
  onNotify: (msg: string, type?: 'success' | 'error') => void;
  onEnsureMissionsLoaded: () => void;
}

export const PartnersDirectoryTab: React.FC<PartnersDirectoryTabProps> = ({
  partners,
  meetings,
  deals,
  commissions,
  missionProgress,
  config,
  loading,
  onNotify,
  onEnsureMissionsLoaded,
}) => {
  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState<'all' | PartnerStatus>('all');
  const [tierFilter, setTierFilter] = useState<'all' | PartnerTier>('all');
  const [sourceFilter, setSourceFilter] = useState<string>('all');
  const [foundingOnly, setFoundingOnly] = useState(false);

  const [selectedPartnerId, setSelectedPartnerId] = useState<string | null>(null);
  const [profileSection, setProfileSection] = useState<'resumo' | 'reunioes' | 'negocios' | 'comissoes' | 'convites' | 'missoes'>('resumo');
  const [qrPartner, setQrPartner] = useState<Partner | null>(null);

  const [showFormModal, setShowFormModal] = useState(false);
  const [editingPartner, setEditingPartner] = useState<Partner | null>(null);
  const [saving, setSaving] = useState(false);

  const [statusActionModal, setStatusActionModal] = useState<{
    partner: Partner;
    nextStatus: PartnerStatus;
  } | null>(null);
  const [statusReason, setStatusReason] = useState('');

  // Form fields
  const [formName, setFormName] = useState('');
  const [formEmail, setFormEmail] = useState('');
  const [formPhone, setFormPhone] = useState('');
  const [formCompany, setFormCompany] = useState('');
  const [formArea, setFormArea] = useState('');
  const [formNif, setFormNif] = useState('');
  const [formIban, setFormIban] = useState('');
  const [formTier, setFormTier] = useState<PartnerTier>('Standard');
  const [formFounding, setFormFounding] = useState(false);
  const [formReferredBy, setFormReferredBy] = useState('');
  const [formCode, setFormCode] = useState('');
  const [formSource, setFormSource] = useState('');
  const [formSourceOther, setFormSourceOther] = useState('');
  const [formBalance, setFormBalance] = useState('');
  const [formNotes, setFormNotes] = useState('');
  const [formReason, setFormReason] = useState('');

  const foundingCount = useMemo(() => partners.filter((p) => p.isFounding).length, [partners]);

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return partners.filter((p) => {
      if (statusFilter !== 'all' && p.status !== statusFilter) return false;
      if (tierFilter !== 'all' && p.tier !== tierFilter) return false;
      if (sourceFilter !== 'all') {
        const normalized = normalizeAcquisitionSource(p.acquisitionSource) || '';
        if (sourceFilter === '__none__' ? Boolean(normalized) : normalized !== sourceFilter) {
          return false;
        }
      }
      if (foundingOnly && !p.isFounding) return false;
      if (!q) return true;
      return (
        p.name.toLowerCase().includes(q) ||
        p.email.toLowerCase().includes(q) ||
        (p.company || '').toLowerCase().includes(q) ||
        p.referralCode.toLowerCase().includes(q) ||
        (p.acquisitionSource || '').toLowerCase().includes(q) ||
        (p.acquisitionSourceOther || '').toLowerCase().includes(q)
      );
    });
  }, [partners, search, statusFilter, tierFilter, sourceFilter, foundingOnly]);

  const selectedPartner = useMemo(
    () => partners.find((p) => p.id === selectedPartnerId) || null,
    [partners, selectedPartnerId]
  );

  const openCreateModal = () => {
    setEditingPartner(null);
    setFormName('');
    setFormEmail('');
    setFormPhone('');
    setFormCompany('');
    setFormArea('');
    setFormNif('');
    setFormIban('');
    setFormTier('Standard');
    setFormFounding(false);
    setFormReferredBy('');
    setFormCode('');
    setFormSource('');
    setFormSourceOther('');
    setFormBalance('0');
    setFormNotes('');
    setFormReason('');
    setShowFormModal(true);
  };

  const openEditModal = (p: Partner) => {
    setEditingPartner(p);
    setFormName(p.name);
    setFormEmail(p.email);
    setFormPhone(p.phone || '');
    setFormCompany(p.company || '');
    setFormArea(p.area || '');
    setFormNif(p.nif || '');
    setFormIban(p.iban || '');
    setFormTier(p.tier);
    setFormFounding(p.isFounding);
    setFormReferredBy(p.referredByPartnerId || '');
    setFormCode(p.referralCode);
    setFormSource(normalizeAcquisitionSource(p.acquisitionSource) || '');
    setFormSourceOther(p.acquisitionSourceOther || '');
    setFormBalance(String(p.availableBalance ?? 0));
    setFormNotes(p.notes || '');
    setFormReason('');
    setShowFormModal(true);
  };

  const handleSavePartner = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!formName.trim() || !formEmail.trim()) {
      onNotify('Nome e email são obrigatórios.', 'error');
      return;
    }
    setSaving(true);
    try {
      if (editingPartner) {
        await updatePartnerDetails(
          editingPartner,
          {
            name: formName.trim(),
            email: formEmail.trim().toLowerCase(),
            phone: formPhone.trim(),
            company: formCompany.trim(),
            area: formArea.trim(),
            nif: formNif.trim(),
            iban: formIban.trim(),
            tier: formTier,
            referredByPartnerId: formReferredBy || undefined,
            referralCode: formCode.trim() || editingPartner.referralCode,
            acquisitionSource: formSource || '',
            acquisitionSourceOther: formSource === 'Outro' ? formSourceOther.trim() : '',
            availableBalance: Number.isFinite(Number(formBalance))
              ? Number(formBalance)
              : editingPartner.availableBalance,
            notes: formNotes.trim(),
          },
          formReason.trim() || 'Edição manual de dados no perfil do parceiro'
        );
        onNotify('Dados do parceiro atualizados com sucesso.');
      } else {
        await createPartner(
          {
            name: formName.trim(),
            email: formEmail.trim(),
            phone: formPhone.trim(),
            company: formCompany.trim(),
            area: formArea.trim(),
            nif: formNif.trim(),
            iban: formIban.trim(),
            tier: formTier,
            isFounding: formFounding,
            referredByPartnerId: formReferredBy || undefined,
            referralCode: formCode.trim() || undefined,
            acquisitionSource: formSource || undefined,
            acquisitionSourceOther: formSource === 'Outro' ? formSourceOther.trim() : undefined,
            notes: formNotes.trim(),
          },
          config,
          foundingCount
        );
        onNotify('Parceiro registado com sucesso.');
      }
      setShowFormModal(false);
    } catch (err) {
      onNotify(extractFriendlyError(err), 'error');
    } finally {
      setSaving(false);
    }
  };

  const handleConfirmStatusChange = async () => {
    if (!statusActionModal) return;
    setSaving(true);
    try {
      await changePartnerStatus(
        statusActionModal.partner,
        statusActionModal.nextStatus,
        statusReason.trim() || `Alterado para ${statusActionModal.nextStatus}`
      );
      onNotify(`Estado de ${statusActionModal.partner.name} atualizado.`);
      setStatusActionModal(null);
      setStatusReason('');
    } catch (err) {
      onNotify(extractFriendlyError(err), 'error');
    } finally {
      setSaving(false);
    }
  };

  const handleToggleFounding = async (p: Partner) => {
    try {
      await toggleFoundingStatus(
        p,
        !p.isFounding,
        config,
        partners,
        !p.isFounding ? 'Promovido a Founding Partner pela equipa' : 'Estatuto Founding removido pela equipa'
      );
      onNotify(
        !p.isFounding
          ? `${p.name} agora é Founding Partner.`
          : `Estatuto Founding removido de ${p.name}.`
      );
    } catch (err) {
      onNotify(extractFriendlyError(err), 'error');
    }
  };

  const partnerMeetings = useMemo(
    () => (selectedPartner ? meetings.filter((m) => m.partnerId === selectedPartner.id) : []),
    [meetings, selectedPartner]
  );
  const partnerDeals = useMemo(
    () => (selectedPartner ? deals.filter((d) => d.partnerId === selectedPartner.id) : []),
    [deals, selectedPartner]
  );
  const partnerComms = useMemo(
    () => (selectedPartner ? commissions.filter((c) => c.partnerId === selectedPartner.id) : []),
    [commissions, selectedPartner]
  );
  const invitedPartners = useMemo(
    () => (selectedPartner ? partners.filter((p) => p.referredByPartnerId === selectedPartner.id) : []),
    [partners, selectedPartner]
  );
  const partnerMissions = useMemo(
    () => (selectedPartner ? missionProgress.filter((mp) => mp.partnerId === selectedPartner.id) : []),
    [missionProgress, selectedPartner]
  );

  return (
    <div className="space-y-5">
      {/* Toolbar */}
      <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-2.5 flex-1">
          <Input
            placeholder="Pesquisar por nome, email, empresa ou código..."
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            icon={<Search size={14} />}
            containerClassName="w-full sm:w-72"
          />
          <Select
            value={statusFilter}
            onChange={(e) => setStatusFilter(e.target.value as 'all' | PartnerStatus)}
            containerClassName="w-36"
          >
            <option value="all">Todos estados</option>
            <option value="active">Ativo</option>
            <option value="inactive">Inativo</option>
            <option value="suspended">Suspenso</option>
            <option value="banned">Banido</option>
          </Select>
          <Select
            value={tierFilter}
            onChange={(e) => setTierFilter(e.target.value as 'all' | PartnerTier)}
            containerClassName="w-36"
          >
            <option value="all">Todos níveis</option>
            {PARTNER_TIERS.map((t) => (
              <option key={t} value={t}>{t}</option>
            ))}
          </Select>
          <Select
            value={sourceFilter}
            onChange={(e) => setSourceFilter(e.target.value)}
            containerClassName="w-44"
          >
            <option value="all">Todas origens</option>
            {PARTNER_ACQUISITION_SOURCES.map((src) => (
              <option key={src} value={src}>{src}</option>
            ))}
            <option value="__none__">Sem origem indicada</option>
          </Select>
          <button
            type="button"
            onClick={() => setFoundingOnly((v) => !v)}
            className={`px-3 py-2.5 rounded-xl text-xs font-bold border transition-colors whitespace-nowrap shrink-0 inline-flex items-center gap-1.5 ${
              foundingOnly
                ? 'bg-vela-red/15 border-vela-red/40 text-vela-red'
                : 'bg-white/[0.03] border-white/10 text-zinc-400 hover:text-white'
            }`}
          >
            <Award size={13} />
            Founding ({foundingCount}/{config.founding.maxSlots})
          </button>
        </div>

        <Button onClick={openCreateModal} className="shrink-0">
          <Plus size={14} />
          Novo Parceiro
        </Button>
      </div>

      {/* Table */}
      <GlassCard className="p-0 overflow-hidden">
        {loading ? (
          <div className="p-6 space-y-3">
            {Array.from({ length: 5 }).map((_, i) => (
              <div key={i} className="h-11 rounded-lg bg-white/[0.03] animate-pulse" />
            ))}
          </div>
        ) : filtered.length === 0 ? (
          <div className="p-12 text-center space-y-3">
            <p className="text-sm font-semibold text-white">Nenhum parceiro encontrado</p>
            <p className="text-xs text-zinc-500">
              {partners.length === 0
                ? 'Registe o primeiro parceiro para começar a acompanhar recomendações, níveis e comissões.'
                : 'Ajuste os filtros ou a pesquisa para encontrar parceiros.'}
            </p>
            {partners.length === 0 && (
              <Button onClick={openCreateModal}>
                <Plus size={14} />
                Registar primeiro parceiro
              </Button>
            )}
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse min-w-[820px]">
              <thead>
                <tr className="border-b border-white/[0.07] text-[10px] font-black uppercase tracking-wider text-zinc-500">
                  <th className="py-3 px-4">Parceiro</th>
                  <th className="py-3 px-3">Estado</th>
                  <th className="py-3 px-3">Nível</th>
                  <th className="py-3 px-3">Origem</th>
                  <th className="py-3 px-3 text-right">Negócios</th>
                  <th className="py-3 px-3 text-right">Volume</th>
                  <th className="py-3 px-3 text-right">Saldo disp.</th>
                  <th className="py-3 px-4 text-right">Ações</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-white/[0.05] text-xs">
                {filtered.map((p) => {
                  const st = STATUS_META[p.status] || STATUS_META.active;
                  return (
                    <tr
                      key={p.id}
                      className="hover:bg-white/[0.03] transition-colors cursor-pointer"
                      onClick={() => {
                        setSelectedPartnerId(p.id);
                        setProfileSection('resumo');
                        onEnsureMissionsLoaded();
                      }}
                    >
                      <td className="py-3 px-4">
                        <div className="flex items-center gap-2">
                          <span className="font-semibold text-white">{p.name}</span>
                          {p.isFounding && (
                            <span className="text-[10px] font-bold text-vela-red" title={`Founding Partner #${p.foundingSlot || ''}`}>
                              ★ Founding
                            </span>
                          )}
                        </div>
                        <p className="text-[11px] text-zinc-500">
                          {p.email} · <span className="font-mono">{p.referralCode}</span>
                        </p>
                      </td>
                      <td className="py-3 px-3">
                        <Badge variant={st.variant}>{st.label}</Badge>
                      </td>
                      <td className="py-3 px-3">
                        <span className={`font-semibold ${TIER_COLORS[p.tier]}`}>{p.tier}</span>
                        {p.inRecovery && (
                          <span className="block text-[10px] text-amber-400">Em recuperação</span>
                        )}
                      </td>
                      <td className="py-3 px-3 text-zinc-300 max-w-[170px] truncate" title={formatAcquisitionSource(p.acquisitionSource, p.acquisitionSourceOther)}>
                        {formatAcquisitionSource(p.acquisitionSource, p.acquisitionSourceOther)}
                      </td>
                      <td className="py-3 px-3 text-right font-mono tabular-nums text-zinc-300">
                        {p.totalDealsWon || 0}
                      </td>
                      <td className="py-3 px-3 text-right font-mono tabular-nums text-zinc-200">
                        {formatEUR(p.totalDealsValue || 0)}
                      </td>
                      <td className="py-3 px-3 text-right font-mono tabular-nums text-emerald-400 font-semibold">
                        {formatEUR(p.availableBalance || 0)}
                      </td>
                      <td
                        className="py-3 px-4 text-right"
                        onClick={(e) => e.stopPropagation()}
                      >
                        <div className="inline-flex items-center gap-1">
                          <button
                            type="button"
                            onClick={() => setQrPartner(p)}
                            className="p-1.5 rounded-lg text-zinc-400 hover:text-white hover:bg-white/[0.08]"
                            title="Link e QR Code"
                          >
                            <QrCode size={14} />
                          </button>
                          <button
                            type="button"
                            onClick={() => openEditModal(p)}
                            className="p-1.5 rounded-lg text-zinc-400 hover:text-white hover:bg-white/[0.08]"
                            title="Editar dados"
                          >
                            <Edit3 size={14} />
                          </button>
                          <button
                            type="button"
                            onClick={() => {
                              setSelectedPartnerId(p.id);
                              setProfileSection('resumo');
                              onEnsureMissionsLoaded();
                            }}
                            className="p-1.5 rounded-lg text-zinc-400 hover:text-white hover:bg-white/[0.08]"
                            title="Ver perfil completo"
                          >
                            <Eye size={14} />
                          </button>
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </GlassCard>

      {/* Individual Partner Profile Drawer/Modal */}
      <Modal
        isOpen={Boolean(selectedPartner)}
        onClose={() => setSelectedPartnerId(null)}
        title={selectedPartner ? selectedPartner.name : ''}
        subtitle={
          selectedPartner
            ? `${selectedPartner.email} · Nível ${selectedPartner.tier} · Código ${selectedPartner.referralCode}`
            : undefined
        }
        size="2xl"
      >
        {selectedPartner && (
          <div className="space-y-5">
            {/* Quick header stats & actions */}
            <div className="flex flex-wrap items-center justify-between gap-3 pb-4 border-b border-white/[0.07]">
              <div className="flex flex-wrap items-center gap-2">
                <Badge variant={STATUS_META[selectedPartner.status].variant}>
                  {STATUS_META[selectedPartner.status].label}
                </Badge>
                <Badge variant={BOOST_STATUS_META[selectedPartner.boostStatus].variant}>
                  Boost: {BOOST_STATUS_META[selectedPartner.boostStatus].label}
                </Badge>
                {selectedPartner.isFounding && (
                  <Badge variant="primary">Founding #{selectedPartner.foundingSlot || '—'}</Badge>
                )}
              </div>
              <div className="flex flex-wrap items-center gap-2">
                <Button variant="secondary" onClick={() => setQrPartner(selectedPartner)}>
                  <QrCode size={13} />
                  QR Code
                </Button>
                <Button variant="secondary" onClick={() => openEditModal(selectedPartner)}>
                  <Edit3 size={13} />
                  Editar
                </Button>
                <Button variant="outline" onClick={() => handleToggleFounding(selectedPartner)}>
                  <Award size={13} />
                  {selectedPartner.isFounding ? 'Remover Founding' : 'Tornar Founding'}
                </Button>
              </div>
            </div>

            {/* Profile Sub-tabs */}
            <div className="flex items-center gap-1 overflow-x-auto pb-1">
              {[
                { id: 'resumo', label: 'Resumo' },
                { id: 'reunioes', label: `Reuniões (${partnerMeetings.length})` },
                { id: 'negocios', label: `Negócios (${partnerDeals.length})` },
                { id: 'comissoes', label: `Comissões (${partnerComms.length})` },
                { id: 'convites', label: `Convites (${invitedPartners.length})` },
                { id: 'missoes', label: `Missões (${partnerMissions.length})` },
              ].map((t) => (
                <button
                  key={t.id}
                  type="button"
                  onClick={() => setProfileSection(t.id as typeof profileSection)}
                  className={`px-3 py-1.5 rounded-lg text-[11px] font-bold whitespace-nowrap shrink-0 transition-colors ${
                    profileSection === t.id
                      ? 'bg-white/10 text-white'
                      : 'text-zinc-400 hover:text-white'
                  }`}
                >
                  {t.label}
                </button>
              ))}
            </div>

            {profileSection === 'resumo' && (
              <div className="space-y-4">
                <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 text-xs">
                  <div className="p-3.5 rounded-xl bg-white/[0.03] border border-white/[0.06]">
                    <p className="text-[10px] uppercase text-zinc-500">Saldo disponível</p>
                    <p className="text-lg font-mono font-bold text-emerald-400 tabular-nums mt-1">
                      {formatEUR(selectedPartner.availableBalance)}
                    </p>
                  </div>
                  <div className="p-3.5 rounded-xl bg-white/[0.03] border border-white/[0.06]">
                    <p className="text-[10px] uppercase text-zinc-500">Total comissões</p>
                    <p className="text-lg font-mono font-bold text-white tabular-nums mt-1">
                      {formatEUR(selectedPartner.totalCommissionsGenerated)}
                    </p>
                  </div>
                  <div className="p-3.5 rounded-xl bg-white/[0.03] border border-white/[0.06]">
                    <p className="text-[10px] uppercase text-zinc-500">Total pago</p>
                    <p className="text-lg font-mono font-bold text-zinc-300 tabular-nums mt-1">
                      {formatEUR(selectedPartner.totalCommissionsPaid)}
                    </p>
                  </div>
                  <div className="p-3.5 rounded-xl bg-white/[0.03] border border-white/[0.06]">
                    <p className="text-[10px] uppercase text-zinc-500">Volume gerado</p>
                    <p className="text-lg font-mono font-bold text-white tabular-nums mt-1">
                      {formatEUR(selectedPartner.totalDealsValue)}
                    </p>
                  </div>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs bg-white/[0.02] border border-white/[0.06] rounded-xl p-4">
                  <p><span className="text-zinc-500">Telefone:</span> <span className="text-zinc-200">{selectedPartner.phone || '—'}</span></p>
                  <p><span className="text-zinc-500">Empresa:</span> <span className="text-zinc-200">{selectedPartner.company || '—'}</span></p>
                  <p><span className="text-zinc-500">Área / Região:</span> <span className="text-zinc-200">{selectedPartner.area || '—'}</span></p>
                  <p><span className="text-zinc-500">NIF:</span> <span className="text-zinc-200 font-mono">{selectedPartner.nif || '—'}</span></p>
                  <p><span className="text-zinc-500">IBAN:</span> <span className="text-zinc-200 font-mono">{selectedPartner.iban || '—'}</span></p>
                  <p><span className="text-zinc-500">Último negócio fechado:</span> <span className="text-zinc-200 tabular-nums">{formatDatePT(selectedPartner.lastDealClosedAt)}</span></p>
                  <p><span className="text-zinc-500">Volume de progressão:</span> <span className="text-zinc-200 font-mono tabular-nums">{formatEUR(selectedPartner.progressionVolume)}</span></p>
                  <p><span className="text-zinc-500">Convidado por:</span> <span className="text-zinc-200">{partners.find((x) => x.id === selectedPartner.referredByPartnerId)?.name || '—'}</span></p>
                  <p className="sm:col-span-2">
                    <span className="text-zinc-500">Origem (como conheceu a Vela):</span>{' '}
                    <span className="text-zinc-200">
                      {formatAcquisitionSource(selectedPartner.acquisitionSource, selectedPartner.acquisitionSourceOther)}
                    </span>
                  </p>
                </div>

                {selectedPartner.inRecovery && (
                  <div className="p-3.5 rounded-xl bg-amber-500/10 border border-amber-500/25 text-xs text-amber-300">
                    Em recuperação do nível <strong>{selectedPartner.recoveryPreviousTier || selectedPartner.tier}</strong>:{' '}
                    <span className="font-mono tabular-nums">
                      {formatEUR(selectedPartner.recoveryAccumulatedVolume)} / {formatEUR(selectedPartner.recoveryTargetVolume)}
                    </span>{' '}
                    · sem prazo fixo enquanto não atingir o limite de inatividade do nível. Este valor não soma simultaneamente para o nível seguinte.
                  </div>
                )}

                {selectedPartner.notes && (
                  <p className="text-xs text-zinc-400 whitespace-pre-wrap">{selectedPartner.notes}</p>
                )}

                {/* Moderation actions */}
                <div className="flex flex-wrap items-center gap-2 pt-3 border-t border-white/[0.07]">
                  {selectedPartner.status !== 'active' && (
                    <Button
                      variant="success"
                      onClick={() => {
                        setStatusActionModal({ partner: selectedPartner, nextStatus: 'active' });
                        setStatusReason('');
                      }}
                    >
                      <RotateCcw size={13} />
                      Reativar parceiro
                    </Button>
                  )}
                  {selectedPartner.status !== 'suspended' && selectedPartner.status !== 'banned' && (
                    <Button
                      variant="outline"
                      onClick={() => {
                        setStatusActionModal({ partner: selectedPartner, nextStatus: 'suspended' });
                        setStatusReason('');
                      }}
                    >
                      <ShieldAlert size={13} />
                      Suspender
                    </Button>
                  )}
                  {selectedPartner.status !== 'banned' && (
                    <Button
                      variant="outline"
                      className="text-red-400 border-red-500/30 hover:bg-red-500/10"
                      onClick={() => {
                        setStatusActionModal({ partner: selectedPartner, nextStatus: 'banned' });
                        setStatusReason('');
                      }}
                    >
                      <Ban size={13} />
                      Banir
                    </Button>
                  )}
                </div>
              </div>
            )}

            {profileSection === 'reunioes' && (
              <div className="space-y-2 text-xs">
                {partnerMeetings.length === 0 ? (
                  <p className="text-zinc-500 py-6 text-center">Sem reuniões registadas para este parceiro.</p>
                ) : (
                  partnerMeetings.map((m) => (
                    <div key={m.id} className="flex items-center justify-between gap-3 p-3 rounded-xl bg-white/[0.02] border border-white/[0.06]">
                      <div>
                        <p className="font-semibold text-white">{m.clientName}</p>
                        <p className="text-[11px] text-zinc-500">{m.service || 'Serviço por definir'} · {formatDatePT(m.scheduledAt)}</p>
                      </div>
                      <Badge variant={MEETING_STATUS_META[m.status].variant}>{MEETING_STATUS_META[m.status].label}</Badge>
                    </div>
                  ))
                )}
              </div>
            )}

            {profileSection === 'negocios' && (
              <div className="space-y-2 text-xs">
                {partnerDeals.length === 0 ? (
                  <p className="text-zinc-500 py-6 text-center">Sem negócios associados a este parceiro.</p>
                ) : (
                  partnerDeals.map((d) => (
                    <div key={d.id} className="flex items-center justify-between gap-3 p-3 rounded-xl bg-white/[0.02] border border-white/[0.06]">
                      <div>
                        <p className="font-semibold text-white">{d.clientName}</p>
                        <p className="text-[11px] text-zinc-500">{d.service} · {formatDatePT(d.closedAt || d.createdAt)}</p>
                      </div>
                      <div className="flex items-center gap-3">
                        <span className="font-mono tabular-nums text-white font-semibold">{formatEUR(d.value)}</span>
                        <Badge variant={DEAL_STATUS_META[d.status].variant}>{DEAL_STATUS_META[d.status].label}</Badge>
                      </div>
                    </div>
                  ))
                )}
              </div>
            )}

            {profileSection === 'comissoes' && (
              <div className="space-y-2 text-xs">
                {partnerComms.length === 0 ? (
                  <p className="text-zinc-500 py-6 text-center">Sem comissões geradas.</p>
                ) : (
                  partnerComms.map((c) => (
                    <div key={c.id} className="flex items-center justify-between gap-3 p-3 rounded-xl bg-white/[0.02] border border-white/[0.06]">
                      <div>
                        <p className="font-semibold text-white">{COMMISSION_SOURCE_LABELS[c.source]}</p>
                        <p className="text-[11px] text-zinc-500">{c.description || '—'} · {formatDatePT(c.createdAt)}</p>
                      </div>
                      <div className="flex items-center gap-3">
                        <span className="font-mono tabular-nums text-white font-semibold">{formatEUR(c.amount)}</span>
                        <Badge variant={COMMISSION_STATUS_META[c.status].variant}>{COMMISSION_STATUS_META[c.status].label}</Badge>
                      </div>
                    </div>
                  ))
                )}
              </div>
            )}

            {profileSection === 'convites' && (
              <div className="space-y-2 text-xs">
                {invitedPartners.length === 0 ? (
                  <p className="text-zinc-500 py-6 text-center">Este parceiro ainda não convidou outros parceiros.</p>
                ) : (
                  invitedPartners.map((inv) => {
                    const earned = commissions
                      .filter((c) => c.source === 'referral' && c.sourcePartnerId === inv.id && c.status !== 'voided')
                      .reduce((s, c) => s + c.amount, 0);
                    return (
                      <div key={inv.id} className="flex items-center justify-between gap-3 p-3 rounded-xl bg-white/[0.02] border border-white/[0.06]">
                        <div>
                          <p className="font-semibold text-white">{inv.name}</p>
                          <p className="text-[11px] text-zinc-500">Nível {inv.tier} · Janela até {formatDatePT(inv.referralWindowEndsAt)}</p>
                        </div>
                        <span className="font-mono tabular-nums text-sky-400">
                          {formatEUR(earned)} / {formatEUR(config.referrals.maxRewardPerInvitee)}
                        </span>
                      </div>
                    );
                  })
                )}
              </div>
            )}

            {profileSection === 'missoes' && (
              <div className="space-y-2 text-xs">
                {partnerMissions.length === 0 ? (
                  <p className="text-zinc-500 py-6 text-center">Sem progresso registado em missões.</p>
                ) : (
                  partnerMissions.map((mp) => (
                    <div key={mp.id} className="flex items-center justify-between gap-3 p-3 rounded-xl bg-white/[0.02] border border-white/[0.06]">
                      <div>
                        <p className="font-semibold text-white">{mp.missionTitle || mp.missionId}</p>
                        <p className="text-[11px] text-zinc-500 tabular-nums">
                          Conclusões: {mp.completions} · Progresso atual: {mp.currentCount}
                        </p>
                      </div>
                      <span className="font-mono tabular-nums text-emerald-400 font-semibold">
                        {formatEUR(mp.totalRewarded)}
                      </span>
                    </div>
                  ))
                )}
              </div>
            )}
          </div>
        )}
      </Modal>

      {/* Create / Edit Partner Modal */}
      <Modal
        isOpen={showFormModal}
        onClose={() => setShowFormModal(false)}
        title={editingPartner ? 'Editar Parceiro' : 'Registar Novo Parceiro'}
        subtitle={editingPartner ? `Atualização auditada de ${editingPartner.name}` : 'Cria um perfil em tempo real no Firestore'}
        size="lg"
      >
        <form onSubmit={handleSavePartner} className="space-y-4">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <Input label="Nome completo" required value={formName} onChange={(e) => setFormName(e.target.value)} />
            <Input label="Email" type="email" required value={formEmail} onChange={(e) => setFormEmail(e.target.value)} />
            <Input label="Telefone" value={formPhone} onChange={(e) => setFormPhone(e.target.value)} />
            <Input label="Empresa" value={formCompany} onChange={(e) => setFormCompany(e.target.value)} />
            <Input label="Área / Região" value={formArea} onChange={(e) => setFormArea(e.target.value)} />
            <Input label="Código de recomendação (opcional)" value={formCode} onChange={(e) => setFormCode(e.target.value)} placeholder="Auto-gerado se vazio" />
            <Input label="NIF" value={formNif} onChange={(e) => setFormNif(e.target.value)} />
            <Input label="IBAN" value={formIban} onChange={(e) => setFormIban(e.target.value)} />
            <Select label="Nível" value={formTier} onChange={(e) => setFormTier(e.target.value as PartnerTier)}>
              {PARTNER_TIERS.map((t) => (
                <option key={t} value={t}>{t}</option>
              ))}
            </Select>
            <Select label="Convidado por" value={formReferredBy} onChange={(e) => setFormReferredBy(e.target.value)}>
              <option value="">Sem convite</option>
              {partners
                .filter((p) => p.id !== editingPartner?.id)
                .map((p) => (
                  <option key={p.id} value={p.id}>{p.name} ({p.referralCode})</option>
                ))}
            </Select>
            <Select label="Origem (como conheceu a Vela)" value={formSource} onChange={(e) => setFormSource(e.target.value)}>
              <option value="">Não indicada</option>
              {PARTNER_ACQUISITION_SOURCES.map((src) => (
                <option key={src} value={src}>{src}</option>
              ))}
            </Select>
            {formSource === 'Outro' && (
              <Input
                label="Especifique outra origem"
                value={formSourceOther}
                onChange={(e) => setFormSourceOther(e.target.value)}
                placeholder="Ex: Evento local, podcast, etc."
              />
            )}
          </div>

          {!editingPartner && (
            <label className="flex items-center gap-2.5 text-xs text-zinc-300 cursor-pointer pt-1">
              <input
                type="checkbox"
                checked={formFounding}
                onChange={(e) => setFormFounding(e.target.checked)}
                className="accent-[#FF221C]"
              />
              Atribuir estatuto <strong>Founding Partner</strong> ({foundingCount}/{config.founding.maxSlots} vagas ocupadas)
            </label>
          )}

          {editingPartner && (
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <Input
                label="Saldo disponível (€)"
                type="number"
                step="0.01"
                value={formBalance}
                onChange={(e) => setFormBalance(e.target.value)}
              />
              <Input
                label="Motivo da alteração manual"
                value={formReason}
                onChange={(e) => setFormReason(e.target.value)}
                placeholder="Ex: Correção de IBAN / ajuste aprovado"
              />
            </div>
          )}

          <div className="space-y-1.5">
            <label className="text-[10px] font-black text-zinc-400 uppercase tracking-widest block">Notas internas</label>
            <textarea
              value={formNotes}
              onChange={(e) => setFormNotes(e.target.value)}
              rows={3}
              className="w-full bg-white/[0.03] border border-white/10 rounded-xl px-4 py-2.5 text-sm text-white focus:outline-none focus:border-vela-red/45"
            />
          </div>

          <div className="flex justify-end gap-2 pt-2">
            <Button type="button" variant="secondary" onClick={() => setShowFormModal(false)}>Cancelar</Button>
            <Button type="submit" disabled={saving}>{saving ? 'A guardar...' : editingPartner ? 'Guardar alterações' : 'Registar parceiro'}</Button>
          </div>
        </form>
      </Modal>

      {/* Status Confirmation Modal */}
      <Modal
        isOpen={Boolean(statusActionModal)}
        onClose={() => setStatusActionModal(null)}
        title="Confirmar Alteração de Estado"
        subtitle={
          statusActionModal
            ? `${statusActionModal.partner.name} → ${STATUS_META[statusActionModal.nextStatus].label}`
            : undefined
        }
        size="sm"
      >
        {statusActionModal && (
          <div className="space-y-4">
            <Input
              label="Motivo (registado na auditoria)"
              value={statusReason}
              onChange={(e) => setStatusReason(e.target.value)}
              placeholder="Indique o motivo desta ação"
            />
            <div className="flex justify-end gap-2">
              <Button variant="secondary" onClick={() => setStatusActionModal(null)}>
                <X size={13} />
                Cancelar
              </Button>
              <Button variant="primary" onClick={handleConfirmStatusChange} disabled={saving}>
                {saving ? 'A atualizar...' : 'Confirmar'}
              </Button>
            </div>
          </div>
        )}
      </Modal>

      <PartnerQrModal
        partner={qrPartner}
        baseUrl={config.referralBaseUrl}
        onClose={() => setQrPartner(null)}
      />
    </div>
  );
};
