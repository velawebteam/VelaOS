import React, { useMemo, useState } from 'react';
import { Plus, CreditCard, Search, CheckCircle2, Ban } from 'lucide-react';
import { GlassCard, Badge, Button, Modal, Input, Select } from '../UI';
import {
  CommissionSource,
  CommissionStatus,
  Partner,
  PartnerCommission,
  PartnerPayout,
} from '../../types/partners';
import {
  COMMISSION_SOURCE_LABELS,
  COMMISSION_STATUS_META,
  formatDatePT,
  formatEUR,
} from '../../lib/partnersFormat';
import {
  createManualCommissionAdjustment,
  extractFriendlyError,
  recordPartnerPayout,
  summarizeEmailFeedback,
  updateCommissionStatus,
} from '../../lib/partnersService';

interface PartnersCommissionsTabProps {
  partners: Partner[];
  commissions: PartnerCommission[];
  payouts: PartnerPayout[];
  loading: boolean;
  onNotify: (msg: string, type?: 'success' | 'error') => void;
}

export const PartnersCommissionsTab: React.FC<PartnersCommissionsTabProps> = ({
  partners,
  commissions,
  payouts,
  loading,
  onNotify,
}) => {
  const [view, setView] = useState<'ledger' | 'payouts'>('ledger');
  const [search, setSearch] = useState('');
  const [sourceFilter, setSourceFilter] = useState<'all' | CommissionSource>('all');
  const [statusFilter, setStatusFilter] = useState<'all' | CommissionStatus>('all');

  const [showAdjustModal, setShowAdjustModal] = useState(false);
  const [adjPartnerId, setAdjPartnerId] = useState('');
  const [adjAmount, setAdjAmount] = useState('');
  const [adjDesc, setAdjDesc] = useState('');
  const [adjReason, setAdjReason] = useState('');

  const [showPayoutModal, setShowPayoutModal] = useState(false);
  const [payPartnerId, setPayPartnerId] = useState('');
  const [payMethod, setPayMethod] = useState('Transferência bancária');
  const [payRef, setPayRef] = useState('');
  const [payNotes, setPayNotes] = useState('');

  const [saving, setSaving] = useState(false);

  const totals = useMemo(() => {
    const valid = commissions.filter((c) => c.status !== 'voided');
    return {
      generated: valid.reduce((s, c) => s + (c.amount || 0), 0),
      pending: valid
        .filter((c) => c.status === 'pending' || c.status === 'approved')
        .reduce((s, c) => s + (c.amount || 0), 0),
      paid: valid
        .filter((c) => c.status === 'paid')
        .reduce((s, c) => s + (c.amount || 0), 0),
    };
  }, [commissions]);

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return commissions.filter((c) => {
      if (sourceFilter !== 'all' && c.source !== sourceFilter) return false;
      if (statusFilter !== 'all' && c.status !== statusFilter) return false;
      if (!q) return true;
      return (
        (c.partnerName || '').toLowerCase().includes(q) ||
        (c.description || '').toLowerCase().includes(q) ||
        (c.dealId || '').toLowerCase().includes(q)
      );
    });
  }, [commissions, search, sourceFilter, statusFilter]);

  const payableCommsForPartner = useMemo(() => {
    if (!payPartnerId) return [];
    return commissions.filter(
      (c) => c.partnerId === payPartnerId && (c.status === 'pending' || c.status === 'approved')
    );
  }, [commissions, payPartnerId]);

  const payableTotal = useMemo(
    () => payableCommsForPartner.reduce((s, c) => s + (c.amount || 0), 0),
    [payableCommsForPartner]
  );

  const handleStatusChange = async (c: PartnerCommission, next: CommissionStatus) => {
    try {
      await updateCommissionStatus(c, next, `Atualizado manualmente para ${next}`);
      onNotify(`Comissão atualizada para ${COMMISSION_STATUS_META[next].label}.`);
    } catch (err) {
      onNotify(extractFriendlyError(err), 'error');
    }
  };

  const handleSaveAdjustment = async (e: React.FormEvent) => {
    e.preventDefault();
    const partner = partners.find((p) => p.id === adjPartnerId);
    const val = Number(adjAmount);
    if (!partner || !Number.isFinite(val) || val === 0 || !adjReason.trim()) {
      onNotify('Indique parceiro, valor diferente de zero e motivo da correção.', 'error');
      return;
    }
    setSaving(true);
    try {
      const emailStatus = await createManualCommissionAdjustment(
        partner,
        val,
        adjDesc.trim() || 'Ajuste manual de saldo',
        adjReason.trim()
      );
      setShowAdjustModal(false);
      const mailNote = summarizeEmailFeedback(emailStatus);
      onNotify(`Ajuste manual registado e auditado.${mailNote ? ` ${mailNote}` : ''}`);
    } catch (err) {
      onNotify(extractFriendlyError(err), 'error');
    } finally {
      setSaving(false);
    }
  };

  const handleSavePayout = async (e: React.FormEvent) => {
    e.preventDefault();
    const partner = partners.find((p) => p.id === payPartnerId);
    if (!partner || payableCommsForPartner.length === 0 || payableTotal <= 0) {
      onNotify('Selecione um parceiro com comissões pendentes ou aprovadas.', 'error');
      return;
    }
    setSaving(true);
    try {
      await recordPartnerPayout(
        partner,
        payableCommsForPartner.map((c) => c.id),
        payableTotal,
        payMethod,
        payRef.trim(),
        payNotes.trim()
      );
      setShowPayoutModal(false);
      onNotify(`Pagamento de ${formatEUR(payableTotal)} registado para ${partner.name}.`);
    } catch (err) {
      onNotify(extractFriendlyError(err), 'error');
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="space-y-5">
      {/* KPI strip */}
      <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
        <GlassCard className="p-5">
          <p className="text-[11px] font-bold uppercase tracking-wider text-zinc-400">Total gerado</p>
          <p className="text-2xl font-mono font-bold text-white tabular-nums mt-1">{formatEUR(totals.generated)}</p>
        </GlassCard>
        <GlassCard className="p-5">
          <p className="text-[11px] font-bold uppercase tracking-wider text-zinc-400">Pendente / Aprovado</p>
          <p className="text-2xl font-mono font-bold text-amber-400 tabular-nums mt-1">{formatEUR(totals.pending)}</p>
        </GlassCard>
        <GlassCard className="p-5">
          <p className="text-[11px] font-bold uppercase tracking-wider text-zinc-400">Total pago</p>
          <p className="text-2xl font-mono font-bold text-emerald-400 tabular-nums mt-1">{formatEUR(totals.paid)}</p>
        </GlassCard>
      </div>

      {/* Toolbar */}
      <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-2.5">
          <div className="inline-flex p-1 rounded-xl bg-white/[0.03] border border-white/[0.07]">
            <button
              type="button"
              onClick={() => setView('ledger')}
              className={`px-3.5 py-1.5 rounded-lg text-xs font-bold whitespace-nowrap shrink-0 transition-colors ${
                view === 'ledger' ? 'bg-vela-red text-white' : 'text-zinc-400 hover:text-white'
              }`}
            >
              Comissões ({commissions.length})
            </button>
            <button
              type="button"
              onClick={() => setView('payouts')}
              className={`px-3.5 py-1.5 rounded-lg text-xs font-bold whitespace-nowrap shrink-0 transition-colors ${
                view === 'payouts' ? 'bg-vela-red text-white' : 'text-zinc-400 hover:text-white'
              }`}
            >
              Pagamentos ({payouts.length})
            </button>
          </div>

          {view === 'ledger' && (
            <>
              <Input
                placeholder="Pesquisar parceiro ou descrição..."
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                icon={<Search size={14} />}
                containerClassName="w-60"
              />
              <Select
                value={sourceFilter}
                onChange={(e) => setSourceFilter(e.target.value as 'all' | CommissionSource)}
                containerClassName="w-48"
              >
                <option value="all">Todas as origens</option>
                {(Object.keys(COMMISSION_SOURCE_LABELS) as CommissionSource[]).map((src) => (
                  <option key={src} value={src}>{COMMISSION_SOURCE_LABELS[src]}</option>
                ))}
              </Select>
              <Select
                value={statusFilter}
                onChange={(e) => setStatusFilter(e.target.value as 'all' | CommissionStatus)}
                containerClassName="w-36"
              >
                <option value="all">Todos estados</option>
                <option value="pending">Pendente</option>
                <option value="approved">Aprovada</option>
                <option value="paid">Paga</option>
                <option value="voided">Anulada</option>
              </Select>
            </>
          )}
        </div>

        <div className="flex items-center gap-2 shrink-0">
          <Button
            variant="secondary"
            onClick={() => {
              setAdjPartnerId(partners[0]?.id || '');
              setAdjAmount('');
              setAdjDesc('');
              setAdjReason('');
              setShowAdjustModal(true);
            }}
            disabled={partners.length === 0}
          >
            <Plus size={14} />
            Ajuste manual
          </Button>
          <Button
            onClick={() => {
              const firstPayable = partners.find((p) =>
                commissions.some(
                  (c) => c.partnerId === p.id && (c.status === 'pending' || c.status === 'approved')
                )
              );
              setPayPartnerId(firstPayable?.id || partners[0]?.id || '');
              setPayMethod('Transferência bancária');
              setPayRef('');
              setPayNotes('');
              setShowPayoutModal(true);
            }}
            disabled={partners.length === 0}
          >
            <CreditCard size={14} />
            Registar pagamento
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
        ) : view === 'ledger' ? (
          filtered.length === 0 ? (
            <div className="p-12 text-center text-xs text-zinc-500">
              Sem comissões correspondentes aos filtros atuais.
            </div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse min-w-[820px]">
                <thead>
                  <tr className="border-b border-white/[0.07] text-[10px] font-black uppercase tracking-wider text-zinc-500">
                    <th className="py-3 px-4">Parceiro</th>
                    <th className="py-3 px-3">Origem</th>
                    <th className="py-3 px-3 text-right">Taxa</th>
                    <th className="py-3 px-3 text-right">Valor</th>
                    <th className="py-3 px-3">Estado</th>
                    <th className="py-3 px-3">Data</th>
                    <th className="py-3 px-4 text-right">Ações</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-white/[0.05] text-xs">
                  {filtered.map((c) => (
                    <tr key={c.id} className="hover:bg-white/[0.03] transition-colors">
                      <td className="py-3 px-4">
                        <p className="font-semibold text-white">{c.partnerName || c.partnerId}</p>
                        <p className="text-[11px] text-zinc-500 truncate max-w-xs">{c.description || '—'}</p>
                      </td>
                      <td className="py-3 px-3 text-zinc-300">
                        {COMMISSION_SOURCE_LABELS[c.source]}
                        {c.isManualCorrection && <span className="text-amber-400"> · manual</span>}
                      </td>
                      <td className="py-3 px-3 text-right font-mono tabular-nums text-zinc-400">
                        {c.ratePercent ? `${c.ratePercent}%` : '—'}
                      </td>
                      <td className="py-3 px-3 text-right font-mono tabular-nums font-semibold text-white">
                        {formatEUR(c.amount)}
                      </td>
                      <td className="py-3 px-3">
                        <Badge variant={COMMISSION_STATUS_META[c.status].variant}>
                          {COMMISSION_STATUS_META[c.status].label}
                        </Badge>
                      </td>
                      <td className="py-3 px-3 text-zinc-400 font-mono tabular-nums text-[11px]">
                        {formatDatePT(c.createdAt)}
                      </td>
                      <td className="py-3 px-4 text-right">
                        <div className="inline-flex items-center gap-1">
                          {c.status === 'pending' && (
                            <button
                              type="button"
                              onClick={() => handleStatusChange(c, 'approved')}
                              className="p-1.5 rounded-lg text-sky-400 hover:bg-sky-500/15"
                              title="Aprovar comissão"
                            >
                              <CheckCircle2 size={14} />
                            </button>
                          )}
                          {(c.status === 'pending' || c.status === 'approved') && (
                            <>
                              <button
                                type="button"
                                onClick={() => handleStatusChange(c, 'paid')}
                                className="p-1.5 rounded-lg text-emerald-400 hover:bg-emerald-500/15"
                                title="Marcar como paga"
                              >
                                <CreditCard size={14} />
                              </button>
                              <button
                                type="button"
                                onClick={() => handleStatusChange(c, 'voided')}
                                className="p-1.5 rounded-lg text-red-400 hover:bg-red-500/15"
                                title="Anular comissão"
                              >
                                <Ban size={14} />
                              </button>
                            </>
                          )}
                        </div>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )
        ) : payouts.length === 0 ? (
          <div className="p-12 text-center text-xs text-zinc-500">
            Ainda não foram registados pagamentos aos parceiros.
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse min-w-[700px]">
              <thead>
                <tr className="border-b border-white/[0.07] text-[10px] font-black uppercase tracking-wider text-zinc-500">
                  <th className="py-3 px-4">Parceiro</th>
                  <th className="py-3 px-3">Método · Referência</th>
                  <th className="py-3 px-3 text-right">Comissões</th>
                  <th className="py-3 px-3 text-right">Valor pago</th>
                  <th className="py-3 px-3">Processado por</th>
                  <th className="py-3 px-4">Data</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-white/[0.05] text-xs">
                {payouts.map((p) => (
                  <tr key={p.id} className="hover:bg-white/[0.03] transition-colors">
                    <td className="py-3 px-4 font-semibold text-white">{p.partnerName || p.partnerId}</td>
                    <td className="py-3 px-3 text-zinc-300">
                      {p.method} · <span className="font-mono text-zinc-500">{p.reference || '—'}</span>
                    </td>
                    <td className="py-3 px-3 text-right font-mono tabular-nums text-zinc-400">
                      {p.commissionIds?.length || 0}
                    </td>
                    <td className="py-3 px-3 text-right font-mono tabular-nums font-semibold text-emerald-400">
                      {formatEUR(p.amount)}
                    </td>
                    <td className="py-3 px-3 text-zinc-400">{p.processedBy}</td>
                    <td className="py-3 px-4 text-zinc-400 font-mono tabular-nums text-[11px]">
                      {formatDatePT(p.paidAt)}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </GlassCard>

      {/* Manual Adjustment Modal */}
      <Modal
        isOpen={showAdjustModal}
        onClose={() => setShowAdjustModal(false)}
        title="Correção Manual de Comissão / Saldo"
        subtitle="Todas as correções ficam registadas no histórico administrativo"
        size="sm"
      >
        <form onSubmit={handleSaveAdjustment} className="space-y-4">
          <Select label="Parceiro" required value={adjPartnerId} onChange={(e) => setAdjPartnerId(e.target.value)}>
            {partners.map((p) => (
              <option key={p.id} value={p.id}>{p.name} (Saldo: {formatEUR(p.availableBalance)})</option>
            ))}
          </Select>
          <Input
            label="Valor (€ — use negativo para débito)"
            type="number"
            step="0.01"
            required
            value={adjAmount}
            onChange={(e) => setAdjAmount(e.target.value)}
            placeholder="Ex: 50 ou -25"
          />
          <Input
            label="Descrição"
            required
            value={adjDesc}
            onChange={(e) => setAdjDesc(e.target.value)}
            placeholder="Ex: Bónus comercial aprovado"
          />
          <Input
            label="Motivo para auditoria"
            required
            value={adjReason}
            onChange={(e) => setAdjReason(e.target.value)}
            placeholder="Justificação interna obrigatória"
          />
          <div className="flex justify-end gap-2">
            <Button type="button" variant="secondary" onClick={() => setShowAdjustModal(false)}>Cancelar</Button>
            <Button type="submit" disabled={saving}>{saving ? 'A guardar...' : 'Aplicar ajuste'}</Button>
          </div>
        </form>
      </Modal>

      {/* Payout Modal */}
      <Modal
        isOpen={showPayoutModal}
        onClose={() => setShowPayoutModal(false)}
        title="Registar Pagamento a Parceiro"
        subtitle="Liquida todas as comissões pendentes e aprovadas do parceiro selecionado"
        size="sm"
      >
        <form onSubmit={handleSavePayout} className="space-y-4">
          <Select label="Parceiro" required value={payPartnerId} onChange={(e) => setPayPartnerId(e.target.value)}>
            {partners.map((p) => (
              <option key={p.id} value={p.id}>{p.name} (Saldo: {formatEUR(p.availableBalance)})</option>
            ))}
          </Select>

          <div className="p-3.5 rounded-xl bg-white/[0.03] border border-white/[0.07] text-xs flex items-center justify-between">
            <span className="text-zinc-400">{payableCommsForPartner.length} comissões por liquidar</span>
            <span className="font-mono font-bold text-emerald-400 tabular-nums text-sm">
              {formatEUR(payableTotal)}
            </span>
          </div>

          <Select label="Método de pagamento" value={payMethod} onChange={(e) => setPayMethod(e.target.value)}>
            <option value="Transferência bancária">Transferência bancária</option>
            <option value="MB WAY">MB WAY</option>
            <option value="PayPal">PayPal</option>
            <option value="Outro">Outro</option>
          </Select>
          <Input label="Referência / Comprovativo" value={payRef} onChange={(e) => setPayRef(e.target.value)} />
          <Input label="Notas" value={payNotes} onChange={(e) => setPayNotes(e.target.value)} />

          <div className="flex justify-end gap-2">
            <Button type="button" variant="secondary" onClick={() => setShowPayoutModal(false)}>Cancelar</Button>
            <Button type="submit" disabled={saving || payableTotal <= 0}>
              {saving ? 'A registar...' : `Confirmar ${formatEUR(payableTotal)}`}
            </Button>
          </div>
        </form>
      </Modal>
    </div>
  );
};
