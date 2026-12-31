import React, { useMemo, useState } from 'react';
import {
  Plus,
  Search,
  Calendar,
  Briefcase,
  ArrowRightLeft,
  CheckCircle2,
} from 'lucide-react';
import { GlassCard, Badge, Button, Modal, Input, Select } from '../UI';
import {
  DealStatus,
  MeetingStatus,
  Partner,
  PartnerConfig,
  PartnerDeal,
  PartnerMeeting,
  PARTNER_CHANNELS,
  PARTNER_SERVICES,
} from '../../types/partners';
import {
  DEAL_STATUS_META,
  formatDatePT,
  formatDateTimePT,
  formatEUR,
  MEETING_STATUS_META,
  slugifyDedupKey,
} from '../../lib/partnersFormat';
import {
  createOrClosePartnerDeal,
  createPartnerMeeting,
  extractFriendlyError,
  reassignDealPartner,
  summarizeEmailFeedback,
  updatePartnerMeeting,
} from '../../lib/partnersService';

interface PartnersDealsTabProps {
  partners: Partner[];
  meetings: PartnerMeeting[];
  deals: PartnerDeal[];
  config: PartnerConfig;
  loading: boolean;
  onNotify: (msg: string, type?: 'success' | 'error') => void;
}

export const PartnersDealsTab: React.FC<PartnersDealsTabProps> = ({
  partners,
  meetings,
  deals,
  config,
  loading,
  onNotify,
}) => {
  const [view, setView] = useState<'deals' | 'meetings'>('deals');
  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState<string>('all');

  const [showMeetingModal, setShowMeetingModal] = useState(false);
  const [showDealModal, setShowDealModal] = useState(false);
  const [reassignDeal, setReassignDeal] = useState<PartnerDeal | null>(null);
  const [reassignPartnerId, setReassignPartnerId] = useState('');
  const [reassignReason, setReassignReason] = useState('');
  const [saving, setSaving] = useState(false);

  // Meeting form
  const [mPartnerId, setMPartnerId] = useState('');
  const [mClient, setMClient] = useState('');
  const [mContact, setMContact] = useState('');
  const [mService, setMService] = useState(PARTNER_SERVICES[0]);
  const [mArea, setMArea] = useState('');
  const [mChannel, setMChannel] = useState(PARTNER_CHANNELS[0]);
  const [mDate, setMDate] = useState(() => new Date().toISOString().slice(0, 16));
  const [mNotes, setMNotes] = useState('');

  // Deal form
  const [dExistingId, setDExistingId] = useState<string | undefined>(undefined);
  const [dDedupKey, setDDedupKey] = useState('');
  const [dPartnerId, setDPartnerId] = useState('');
  const [dMeetingId, setDMeetingId] = useState('');
  const [dClient, setDClient] = useState('');
  const [dService, setDService] = useState(PARTNER_SERVICES[0]);
  const [dArea, setDArea] = useState('');
  const [dChannel, setDChannel] = useState(PARTNER_CHANNELS[0]);
  const [dValue, setDValue] = useState('');
  const [dStatus, setDStatus] = useState<DealStatus>('won');
  const [dNotes, setDNotes] = useState('');

  const filteredDeals = useMemo(() => {
    const q = search.trim().toLowerCase();
    return deals.filter((d) => {
      if (statusFilter !== 'all' && d.status !== statusFilter) return false;
      if (!q) return true;
      return (
        d.clientName.toLowerCase().includes(q) ||
        (d.partnerName || '').toLowerCase().includes(q) ||
        d.service.toLowerCase().includes(q) ||
        d.dedupKey.toLowerCase().includes(q)
      );
    });
  }, [deals, search, statusFilter]);

  const filteredMeetings = useMemo(() => {
    const q = search.trim().toLowerCase();
    return meetings.filter((m) => {
      if (statusFilter !== 'all' && m.status !== statusFilter) return false;
      if (!q) return true;
      return (
        m.clientName.toLowerCase().includes(q) ||
        (m.partnerName || '').toLowerCase().includes(q) ||
        (m.service || '').toLowerCase().includes(q)
      );
    });
  }, [meetings, search, statusFilter]);

  const openNewMeeting = () => {
    setMPartnerId(partners[0]?.id || '');
    setMClient('');
    setMContact('');
    setMService(PARTNER_SERVICES[0]);
    setMArea('');
    setMChannel(PARTNER_CHANNELS[0]);
    setMDate(new Date().toISOString().slice(0, 16));
    setMNotes('');
    setShowMeetingModal(true);
  };

  const openNewDeal = (prefillMeeting?: PartnerMeeting, existingDeal?: PartnerDeal) => {
    if (existingDeal) {
      setDExistingId(existingDeal.id);
      setDDedupKey(existingDeal.dedupKey);
      setDPartnerId(existingDeal.partnerId);
      setDMeetingId(existingDeal.meetingId || '');
      setDClient(existingDeal.clientName);
      setDService(existingDeal.service);
      setDArea(existingDeal.area || '');
      setDChannel(existingDeal.channel || PARTNER_CHANNELS[0]);
      setDValue(String(existingDeal.value));
      setDStatus(existingDeal.status);
      setDNotes(existingDeal.notes || '');
    } else if (prefillMeeting) {
      setDExistingId(undefined);
      setDDedupKey(slugifyDedupKey(`${prefillMeeting.clientName}-${prefillMeeting.service || 'servico'}`));
      setDPartnerId(prefillMeeting.partnerId);
      setDMeetingId(prefillMeeting.id);
      setDClient(prefillMeeting.clientName);
      setDService(prefillMeeting.service || PARTNER_SERVICES[0]);
      setDArea(prefillMeeting.area || '');
      setDChannel(prefillMeeting.channel || PARTNER_CHANNELS[0]);
      setDValue('');
      setDStatus('won');
      setDNotes(prefillMeeting.notes || '');
    } else {
      setDExistingId(undefined);
      setDDedupKey('');
      setDPartnerId(partners[0]?.id || '');
      setDMeetingId('');
      setDClient('');
      setDService(PARTNER_SERVICES[0]);
      setDArea('');
      setDChannel(PARTNER_CHANNELS[0]);
      setDValue('');
      setDStatus('won');
      setDNotes('');
    }
    setShowDealModal(true);
  };

  const handleSaveMeeting = async (e: React.FormEvent) => {
    e.preventDefault();
    const partner = partners.find((p) => p.id === mPartnerId);
    if (!partner || !mClient.trim()) {
      onNotify('Selecione o parceiro e indique o cliente.', 'error');
      return;
    }
    setSaving(true);
    try {
      const res = await createPartnerMeeting(
        {
          partnerId: partner.id,
          partnerName: partner.name,
          clientName: mClient.trim(),
          clientContact: mContact.trim(),
          service: mService,
          area: mArea.trim(),
          channel: mChannel,
          scheduledAt: new Date(mDate).toISOString(),
          notes: mNotes.trim(),
        },
        partner
      );
      setShowMeetingModal(false);
      onNotify(
        res.missionReward > 0
          ? `Reunião registada! Missão concluída: +${formatEUR(res.missionReward)} atribuído.`
          : 'Reunião marcada e associada ao parceiro.'
      );
    } catch (err) {
      onNotify(extractFriendlyError(err), 'error');
    } finally {
      setSaving(false);
    }
  };

  const handleSaveDeal = async (e: React.FormEvent) => {
    e.preventDefault();
    const numVal = Number(dValue);
    if (!dPartnerId || !dClient.trim() || !Number.isFinite(numVal) || numVal < 0) {
      onNotify('Preencha parceiro, cliente e valor válido.', 'error');
      return;
    }
    setSaving(true);
    try {
      const result = await createOrClosePartnerDeal(
        {
          existingDealId: dExistingId,
          dedupKey: dDedupKey.trim() || `${dClient}-${dService}-${numVal}`,
          partnerId: dPartnerId,
          meetingId: dMeetingId || undefined,
          clientName: dClient.trim(),
          service: dService,
          area: dArea.trim(),
          channel: dChannel,
          value: numVal,
          status: dStatus,
          notes: dNotes.trim(),
        },
        config
      );
      setShowDealModal(false);
      if (dStatus === 'won') {
        const parts = [`Comissão: ${formatEUR(result.baseCommission)}`];
        if (result.boostCommission > 0) parts.push(`Boost: ${formatEUR(result.boostCommission)}`);
        if (result.referralCommission > 0) parts.push(`Convite: ${formatEUR(result.referralCommission)}`);
        if (result.missionReward > 0) parts.push(`Missões: ${formatEUR(result.missionReward)}`);
        if (result.appliedToRecovery) parts.push('Valor aplicado exclusivamente à recuperação de nível');
        if (result.upgradedToTier) parts.push(`Subida automática para ${result.upgradedToTier}`);
        const mailNote = summarizeEmailFeedback(result.emailStatus);
        if (mailNote) parts.push(mailNote);
        onNotify(`Negócio fechado e processado! ${parts.join(' · ')}`);
      } else {
        onNotify('Negócio guardado com sucesso.');
      }
    } catch (err) {
      onNotify(extractFriendlyError(err), 'error');
    } finally {
      setSaving(false);
    }
  };

  const handleMeetingStatus = async (m: PartnerMeeting, next: MeetingStatus) => {
    try {
      const emailStatus = await updatePartnerMeeting(m, { status: next });
      const mailNote = summarizeEmailFeedback(emailStatus);
      onNotify(
        `Reunião atualizada para ${MEETING_STATUS_META[next].label}.${mailNote ? ` ${mailNote}` : ''}`
      );
    } catch (err) {
      onNotify(extractFriendlyError(err), 'error');
    }
  };

  const handleConfirmReassign = async () => {
    if (!reassignDeal || !reassignPartnerId) return;
    const target = partners.find((p) => p.id === reassignPartnerId);
    if (!target) return;
    setSaving(true);
    try {
      await reassignDealPartner(
        reassignDeal,
        target,
        reassignReason.trim() || 'Correção manual de atribuição de negócio'
      );
      onNotify(`Negócio reassociado para ${target.name}.`);
      setReassignDeal(null);
      setReassignReason('');
    } catch (err) {
      onNotify(extractFriendlyError(err), 'error');
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="space-y-5">
      {/* Header Controls */}
      <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-2.5">
          <div className="inline-flex p-1 rounded-xl bg-white/[0.03] border border-white/[0.07]">
            <button
              type="button"
              onClick={() => {
                setView('deals');
                setStatusFilter('all');
              }}
              className={`px-3.5 py-1.5 rounded-lg text-xs font-bold inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 transition-colors ${
                view === 'deals' ? 'bg-vela-red text-white' : 'text-zinc-400 hover:text-white'
              }`}
            >
              <Briefcase size={13} />
              Negócios ({deals.length})
            </button>
            <button
              type="button"
              onClick={() => {
                setView('meetings');
                setStatusFilter('all');
              }}
              className={`px-3.5 py-1.5 rounded-lg text-xs font-bold inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 transition-colors ${
                view === 'meetings' ? 'bg-vela-red text-white' : 'text-zinc-400 hover:text-white'
              }`}
            >
              <Calendar size={13} />
              Reuniões ({meetings.length})
            </button>
          </div>

          <Input
            placeholder="Pesquisar cliente, parceiro ou serviço..."
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            icon={<Search size={14} />}
            containerClassName="w-64"
          />

          <Select
            value={statusFilter}
            onChange={(e) => setStatusFilter(e.target.value)}
            containerClassName="w-40"
          >
            <option value="all">Todos estados</option>
            {view === 'deals' ? (
              <>
                <option value="open">Em aberto</option>
                <option value="won">Fechado</option>
                <option value="lost">Perdido</option>
                <option value="cancelled">Cancelado</option>
              </>
            ) : (
              <>
                <option value="scheduled">Agendada</option>
                <option value="completed">Realizada</option>
                <option value="no_show">Não compareceu</option>
                <option value="cancelled">Cancelada</option>
              </>
            )}
          </Select>
        </div>

        <div className="flex items-center gap-2 shrink-0">
          <Button variant="secondary" onClick={openNewMeeting} disabled={partners.length === 0}>
            <Calendar size={14} />
            Marcar Reunião
          </Button>
          <Button onClick={() => openNewDeal()} disabled={partners.length === 0}>
            <Plus size={14} />
            Registar Negócio
          </Button>
        </div>
      </div>

      {/* Table */}
      <GlassCard className="p-0 overflow-hidden">
        {loading ? (
          <div className="p-6 space-y-3">
            {Array.from({ length: 4 }).map((_, i) => (
              <div key={i} className="h-11 rounded-lg bg-white/[0.03] animate-pulse" />
            ))}
          </div>
        ) : view === 'deals' ? (
          filteredDeals.length === 0 ? (
            <div className="p-12 text-center space-y-3">
              <p className="text-sm font-semibold text-white">Sem negócios registados</p>
              <p className="text-xs text-zinc-500">
                Cada negócio possui chave única contra duplicação e desencadeia automaticamente comissões, boost, convite, nível e missões.
              </p>
              {partners.length > 0 && (
                <Button onClick={() => openNewDeal()}>
                  <Plus size={14} />
                  Registar primeiro negócio
                </Button>
              )}
            </div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse min-w-[820px]">
                <thead>
                  <tr className="border-b border-white/[0.07] text-[10px] font-black uppercase tracking-wider text-zinc-500">
                    <th className="py-3 px-4">Cliente & Chave única</th>
                    <th className="py-3 px-3">Parceiro</th>
                    <th className="py-3 px-3">Serviço</th>
                    <th className="py-3 px-3 text-right">Valor</th>
                    <th className="py-3 px-3">Estado</th>
                    <th className="py-3 px-3">Data</th>
                    <th className="py-3 px-4 text-right">Ações</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-white/[0.05] text-xs">
                  {filteredDeals.map((d) => (
                    <tr key={d.id} className="hover:bg-white/[0.03] transition-colors">
                      <td className="py-3 px-4">
                        <p className="font-semibold text-white">{d.clientName}</p>
                        <p className="text-[11px] text-zinc-500 font-mono">
                          {d.dedupKey}
                          {d.appliedToRecovery ? ' · recuperação' : ''}
                        </p>
                      </td>
                      <td className="py-3 px-3 text-zinc-200">{d.partnerName || d.partnerId}</td>
                      <td className="py-3 px-3 text-zinc-400">{d.service}</td>
                      <td className="py-3 px-3 text-right font-mono tabular-nums font-semibold text-white">
                        {formatEUR(d.value)}
                      </td>
                      <td className="py-3 px-3">
                        <Badge variant={DEAL_STATUS_META[d.status].variant}>
                          {DEAL_STATUS_META[d.status].label}
                        </Badge>
                      </td>
                      <td className="py-3 px-3 text-zinc-400 tabular-nums font-mono text-[11px]">
                        {formatDatePT(d.closedAt || d.createdAt)}
                      </td>
                      <td className="py-3 px-4 text-right">
                        <div className="inline-flex items-center gap-1.5">
                          {!d.processedFinancially && (
                            <Button
                              variant="success"
                              className="px-2.5 py-1 text-[10px]"
                              onClick={() => openNewDeal(undefined, d)}
                            >
                              <CheckCircle2 size={12} />
                              Fechar
                            </Button>
                          )}
                          <button
                            type="button"
                            onClick={() => {
                              setReassignDeal(d);
                              setReassignPartnerId(d.partnerId);
                              setReassignReason('');
                            }}
                            className="p-1.5 rounded-lg text-zinc-400 hover:text-white hover:bg-white/[0.08]"
                            title="Reassociar parceiro"
                          >
                            <ArrowRightLeft size={13} />
                          </button>
                        </div>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )
        ) : filteredMeetings.length === 0 ? (
          <div className="p-12 text-center space-y-3">
            <p className="text-sm font-semibold text-white">Sem reuniões registadas</p>
            <p className="text-xs text-zinc-500">
              Registe reuniões agendadas através dos parceiros. Cliques em links nunca são contabilizados como reuniões.
            </p>
            {partners.length > 0 && (
              <Button variant="secondary" onClick={openNewMeeting}>
                <Calendar size={14} />
                Marcar primeira reunião
              </Button>
            )}
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse min-w-[820px]">
              <thead>
                <tr className="border-b border-white/[0.07] text-[10px] font-black uppercase tracking-wider text-zinc-500">
                  <th className="py-3 px-4">Cliente</th>
                  <th className="py-3 px-3">Parceiro</th>
                  <th className="py-3 px-3">Serviço · Canal</th>
                  <th className="py-3 px-3">Data / Hora</th>
                  <th className="py-3 px-3">Estado</th>
                  <th className="py-3 px-4 text-right">Ações</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-white/[0.05] text-xs">
                {filteredMeetings.map((m) => (
                  <tr key={m.id} className="hover:bg-white/[0.03] transition-colors">
                    <td className="py-3 px-4">
                      <p className="font-semibold text-white">{m.clientName}</p>
                      <p className="text-[11px] text-zinc-500">{m.clientContact || '—'}</p>
                    </td>
                    <td className="py-3 px-3 text-zinc-200">{m.partnerName || m.partnerId}</td>
                    <td className="py-3 px-3 text-zinc-400">
                      {m.service || '—'} · {m.channel || '—'}
                    </td>
                    <td className="py-3 px-3 text-zinc-300 font-mono tabular-nums text-[11px]">
                      {formatDateTimePT(m.scheduledAt)}
                    </td>
                    <td className="py-3 px-3">
                      <Select
                        value={m.status}
                        onChange={(e) => handleMeetingStatus(m, e.target.value as MeetingStatus)}
                        className="py-1.5 text-xs"
                        containerClassName="w-36"
                      >
                        <option value="scheduled">Agendada</option>
                        <option value="completed">Realizada</option>
                        <option value="no_show">Não compareceu</option>
                        <option value="cancelled">Cancelada</option>
                      </Select>
                    </td>
                    <td className="py-3 px-4 text-right">
                      {!m.linkedDealId ? (
                        <Button
                          variant="secondary"
                          className="px-2.5 py-1 text-[10px]"
                          onClick={() => openNewDeal(m)}
                        >
                          Converter em negócio
                        </Button>
                      ) : (
                        <span className="text-[11px] text-emerald-400">Negócio associado</span>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </GlassCard>

      {/* Meeting Modal */}
      <Modal
        isOpen={showMeetingModal}
        onClose={() => setShowMeetingModal(false)}
        title="Marcar Reunião via Parceiro"
        subtitle="Desencadeia automaticamente verificação de missões de agendamento"
        size="md"
      >
        <form onSubmit={handleSaveMeeting} className="space-y-4">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <Select label="Parceiro responsável" required value={mPartnerId} onChange={(e) => setMPartnerId(e.target.value)}>
              {partners.map((p) => (
                <option key={p.id} value={p.id}>{p.name} ({p.tier})</option>
              ))}
            </Select>
            <Input label="Cliente / Lead" required value={mClient} onChange={(e) => setMClient(e.target.value)} />
            <Input label="Contacto" value={mContact} onChange={(e) => setMContact(e.target.value)} placeholder="Email ou telefone" />
            <Input label="Data e hora" type="datetime-local" required value={mDate} onChange={(e) => setMDate(e.target.value)} />
            <Select label="Serviço" value={mService} onChange={(e) => setMService(e.target.value)}>
              {PARTNER_SERVICES.map((s) => (
                <option key={s} value={s}>{s}</option>
              ))}
            </Select>
            <Select label="Canal" value={mChannel} onChange={(e) => setMChannel(e.target.value)}>
              {PARTNER_CHANNELS.map((c) => (
                <option key={c} value={c}>{c}</option>
              ))}
            </Select>
            <Input label="Área / Região" value={mArea} onChange={(e) => setMArea(e.target.value)} containerClassName="sm:col-span-2" />
          </div>
          <div className="space-y-1.5">
            <label className="text-[10px] font-black text-zinc-400 uppercase tracking-widest block">Notas</label>
            <textarea
              value={mNotes}
              onChange={(e) => setMNotes(e.target.value)}
              rows={2}
              className="w-full bg-white/[0.03] border border-white/10 rounded-xl px-4 py-2 text-sm text-white focus:outline-none focus:border-vela-red/45"
            />
          </div>
          <div className="flex justify-end gap-2 pt-2">
            <Button type="button" variant="secondary" onClick={() => setShowMeetingModal(false)}>Cancelar</Button>
            <Button type="submit" disabled={saving}>{saving ? 'A guardar...' : 'Guardar reunião'}</Button>
          </div>
        </form>
      </Modal>

      {/* Deal Modal */}
      <Modal
        isOpen={showDealModal}
        onClose={() => setShowDealModal(false)}
        title={dExistingId ? 'Fechar / Atualizar Negócio' : 'Registar Negócio'}
        subtitle="Negócios fechados disparam comissões, boost (sem acumulação), convites (10%/12m/100€), recuperação ou nível e missões"
        size="lg"
      >
        <form onSubmit={handleSaveDeal} className="space-y-4">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <Select label="Parceiro responsável" required value={dPartnerId} onChange={(e) => setDPartnerId(e.target.value)}>
              {partners.map((p) => (
                <option key={p.id} value={p.id}>{p.name} ({p.tier}{p.isFounding ? ' · Founding' : ''})</option>
              ))}
            </Select>
            <Input label="Cliente" required value={dClient} onChange={(e) => setDClient(e.target.value)} />
            <Select label="Serviço contratado" required value={dService} onChange={(e) => setDService(e.target.value)}>
              {PARTNER_SERVICES.map((s) => (
                <option key={s} value={s}>{s}</option>
              ))}
            </Select>
            <Input
              label="Valor do negócio (€)"
              type="number"
              step="0.01"
              min="0"
              required
              value={dValue}
              onChange={(e) => setDValue(e.target.value)}
            />
            <Input
              label="Chave única (deduplicação)"
              value={dDedupKey}
              onChange={(e) => setDDedupKey(e.target.value)}
              placeholder="Ex: faturacao-2026-0042 (auto se vazio)"
              disabled={Boolean(dExistingId)}
            />
            <Select label="Estado" value={dStatus} onChange={(e) => setDStatus(e.target.value as DealStatus)}>
              <option value="won">Fechado (processar comissões)</option>
              <option value="open">Em aberto</option>
              <option value="lost">Perdido</option>
              <option value="cancelled">Cancelado</option>
            </Select>
            <Select label="Canal" value={dChannel} onChange={(e) => setDChannel(e.target.value)}>
              {PARTNER_CHANNELS.map((c) => (
                <option key={c} value={c}>{c}</option>
              ))}
            </Select>
            <Input label="Área / Região" value={dArea} onChange={(e) => setDArea(e.target.value)} />
          </div>

          <div className="space-y-1.5">
            <label className="text-[10px] font-black text-zinc-400 uppercase tracking-widest block">Notas</label>
            <textarea
              value={dNotes}
              onChange={(e) => setDNotes(e.target.value)}
              rows={2}
              className="w-full bg-white/[0.03] border border-white/10 rounded-xl px-4 py-2 text-sm text-white focus:outline-none focus:border-vela-red/45"
            />
          </div>

          <div className="flex justify-end gap-2 pt-2">
            <Button type="button" variant="secondary" onClick={() => setShowDealModal(false)}>Cancelar</Button>
            <Button type="submit" disabled={saving}>
              {saving ? 'A processar...' : dStatus === 'won' ? 'Fechar & calcular comissões' : 'Guardar negócio'}
            </Button>
          </div>
        </form>
      </Modal>

      {/* Reassign Partner Modal */}
      <Modal
        isOpen={Boolean(reassignDeal)}
        onClose={() => setReassignDeal(null)}
        title="Corrigir Associação de Negócio"
        subtitle={reassignDeal ? `${reassignDeal.clientName} · ${formatEUR(reassignDeal.value)}` : undefined}
        size="sm"
      >
        {reassignDeal && (
          <div className="space-y-4">
            <Select label="Novo parceiro responsável" value={reassignPartnerId} onChange={(e) => setReassignPartnerId(e.target.value)}>
              {partners.map((p) => (
                <option key={p.id} value={p.id}>{p.name} ({p.tier})</option>
              ))}
            </Select>
            <Input
              label="Motivo (registado na auditoria)"
              value={reassignReason}
              onChange={(e) => setReassignReason(e.target.value)}
              placeholder="Ex: Correção de atribuição comercial"
            />
            <div className="flex justify-end gap-2">
              <Button variant="secondary" onClick={() => setReassignDeal(null)}>Cancelar</Button>
              <Button onClick={handleConfirmReassign} disabled={saving}>
                {saving ? 'A guardar...' : 'Confirmar associação'}
              </Button>
            </div>
          </div>
        )}
      </Modal>
    </div>
  );
};
