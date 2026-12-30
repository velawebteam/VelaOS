import React, { useMemo, useState } from 'react';
import { Save, Edit3, AlertTriangle } from 'lucide-react';
import { GlassCard, Badge, Button, Modal, Input, Select } from '../UI';
import {
  Partner,
  PartnerConfig,
  PartnerTier,
  PartnerTierHistory,
  PARTNER_TIERS,
  TierRule,
} from '../../types/partners';
import {
  formatDatePT,
  formatEUR,
  monthsSince,
  TIER_CHANGE_LABELS,
  TIER_COLORS,
} from '../../lib/partnersFormat';
import {
  changePartnerTierManual,
  extractFriendlyError,
  savePartnerConfig,
} from '../../lib/partnersService';

interface PartnersTiersTabProps {
  partners: Partner[];
  tierHistory: PartnerTierHistory[];
  config: PartnerConfig;
  onConfigUpdated: (cfg: PartnerConfig) => void;
  onNotify: (msg: string, type?: 'success' | 'error') => void;
}

export const PartnersTiersTab: React.FC<PartnersTiersTabProps> = ({
  partners,
  tierHistory,
  config,
  onConfigUpdated,
  onNotify,
}) => {
  const [draftTiers, setDraftTiers] = useState<TierRule[]>(config.tiers);
  const [savingRules, setSavingRules] = useState(false);

  React.useEffect(() => {
    setDraftTiers(config.tiers);
  }, [config.updatedAt]);

  const [manualModalPartner, setManualModalPartner] = useState<Partner | null>(null);
  const [manualTier, setManualTier] = useState<PartnerTier>('Standard');
  const [manualReason, setManualReason] = useState('');
  const [manualRecovery, setManualRecovery] = useState(false);
  const [manualRecoveryTarget, setManualRecoveryTarget] = useState('1000');
  const [manualRecoveryDays, setManualRecoveryDays] = useState('60');
  const [savingManual, setSavingManual] = useState(false);

  const updateRule = (idx: number, patch: Partial<TierRule>) => {
    setDraftTiers((prev) => prev.map((t, i) => (i === idx ? { ...t, ...patch } : t)));
  };

  const handleSaveRules = async () => {
    setSavingRules(true);
    try {
      const updated = await savePartnerConfig(
        { ...config, tiers: draftTiers },
        'Atualização das regras de níveis, limites e recuperação'
      );
      onConfigUpdated(updated);
      onNotify('Regras de níveis guardadas com sucesso.');
    } catch (err) {
      onNotify(extractFriendlyError(err), 'error');
    } finally {
      setSavingRules(false);
    }
  };

  const handleConfirmManual = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!manualModalPartner) return;
    setSavingManual(true);
    try {
      await changePartnerTierManual(
        manualModalPartner,
        manualTier,
        manualReason.trim() || 'Ajuste manual de nível',
        {
          enabled: manualRecovery,
          targetVolume: Number(manualRecoveryTarget) || 0,
          windowDays: Number(manualRecoveryDays) || 60,
        }
      );
      setManualModalPartner(null);
      onNotify(`Nível de ${manualModalPartner.name} atualizado para ${manualTier}.`);
    } catch (err) {
      onNotify(extractFriendlyError(err), 'error');
    } finally {
      setSavingManual(false);
    }
  };

  const inactivityAlerts = useMemo(() => {
    return partners
      .map((p) => {
        const rule = config.tiers.find((t) => t.tier === p.tier);
        const months = monthsSince(p.lastDealClosedAt || p.createdAt) ?? 0;
        const threshold = p.tier === 'Standard' ? 0 : (rule?.inactivityMonths || 12);
        const atRisk = p.tier !== 'Standard' && threshold > 0 && months >= Math.floor(threshold * 0.75);
        const overdue = p.tier !== 'Standard' && threshold > 0 && months >= threshold;
        return { partner: p, months, threshold, atRisk, overdue };
      })
      .filter((x) => x.partner.inRecovery || x.atRisk);
  }, [partners, config.tiers]);

  return (
    <div className="space-y-6">
      {/* Rules Editor */}
      <GlassCard className="p-5 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h3 className="text-sm font-display font-semibold uppercase tracking-wide text-white">
              Configuração de Níveis (Standard → Elite)
            </h3>
            <p className="text-[11px] text-zinc-400 mt-0.5">
              O valor acumulado para recuperação de nível pode ser atingido através de vários negócios e nunca contribui simultaneamente para progressão ao nível seguinte.
            </p>
          </div>
          <Button onClick={handleSaveRules} disabled={savingRules}>
            <Save size={14} />
            {savingRules ? 'A guardar...' : 'Guardar regras'}
          </Button>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse min-w-[780px]">
            <thead>
              <tr className="border-b border-white/[0.07] text-[10px] font-black uppercase tracking-wider text-zinc-500">
                <th className="py-2.5 pr-3">Nível</th>
                <th className="py-2.5 px-2">Comissão (%)</th>
                <th className="py-2.5 px-2">Limite / negócio (€)</th>
                <th className="py-2.5 px-2">Progressão mín. (€)</th>
                <th className="py-2.5 px-2">Inatividade (meses)</th>
                <th className="py-2.5 px-2">Meta recuperação (€)</th>
                <th className="py-2.5 pl-2">Janela recup. (dias)</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-white/[0.05] text-xs">
              {draftTiers.map((t, idx) => (
                <tr key={t.tier}>
                  <td className={`py-2.5 pr-3 font-bold ${TIER_COLORS[t.tier]}`}>{t.tier}</td>
                  <td className="py-2.5 px-2">
                    <input
                      type="number"
                      step="0.5"
                      min="0"
                      max="100"
                      value={t.commissionPercent}
                      onChange={(e) => updateRule(idx, { commissionPercent: Number(e.target.value) })}
                      className="w-20 bg-white/[0.04] border border-white/10 rounded-lg px-2.5 py-1.5 font-mono tabular-nums text-white"
                    />
                  </td>
                  <td className="py-2.5 px-2">
                    <input
                      type="number"
                      min="0"
                      value={t.commissionCapPerDeal}
                      onChange={(e) => updateRule(idx, { commissionCapPerDeal: Number(e.target.value) })}
                      className="w-24 bg-white/[0.04] border border-white/10 rounded-lg px-2.5 py-1.5 font-mono tabular-nums text-white"
                    />
                  </td>
                  <td className="py-2.5 px-2">
                    <input
                      type="number"
                      min="0"
                      value={t.minProgressionVolume}
                      onChange={(e) => updateRule(idx, { minProgressionVolume: Number(e.target.value) })}
                      className="w-24 bg-white/[0.04] border border-white/10 rounded-lg px-2.5 py-1.5 font-mono tabular-nums text-white"
                    />
                  </td>
                  <td className="py-2.5 px-2">
                    {t.tier === 'Standard' ? (
                      <span
                        className="inline-block px-2 py-1 rounded-lg bg-white/[0.03] border border-white/[0.06] text-[10px] font-semibold text-zinc-500 whitespace-nowrap"
                        title="Não é possível descer abaixo do nível Standard"
                      >
                        N/A (nível base)
                      </span>
                    ) : (
                      <input
                        type="number"
                        min="1"
                        max="120"
                        value={t.inactivityMonths}
                        onChange={(e) => updateRule(idx, { inactivityMonths: Math.max(1, Number(e.target.value) || 1) })}
                        className="w-20 bg-white/[0.04] border border-white/10 rounded-lg px-2.5 py-1.5 font-mono tabular-nums text-white"
                      />
                    )}
                  </td>
                  <td className="py-2.5 px-2">
                    <input
                      type="number"
                      min="0"
                      value={t.recoveryTargetVolume}
                      onChange={(e) => updateRule(idx, { recoveryTargetVolume: Number(e.target.value) })}
                      className="w-24 bg-white/[0.04] border border-white/10 rounded-lg px-2.5 py-1.5 font-mono tabular-nums text-white"
                    />
                  </td>
                  <td className="py-2.5 pl-2">
                    <input
                      type="number"
                      min="0"
                      value={t.recoveryWindowDays}
                      onChange={(e) => updateRule(idx, { recoveryWindowDays: Number(e.target.value) })}
                      className="w-20 bg-white/[0.04] border border-white/10 rounded-lg px-2.5 py-1.5 font-mono tabular-nums text-white"
                    />
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <p className="text-[11px] text-zinc-500">
          Limite / negócio = 0 significa sem teto máximo de comissão por negócio. A inatividade é medida em meses e não se aplica ao nível Standard (nível base).
        </p>
      </GlassCard>

      {/* Inactivity & Recovery alerts */}
      {inactivityAlerts.length > 0 && (
        <GlassCard className="p-5 space-y-3 border-amber-500/20">
          <div className="flex items-center gap-2 text-amber-400">
            <AlertTriangle size={15} />
            <h3 className="text-xs font-bold uppercase tracking-wider">
              Alertas de Inatividade e Recuperação ({inactivityAlerts.length})
            </h3>
          </div>
          <div className="space-y-2 text-xs">
            {inactivityAlerts.map(({ partner, months, threshold, overdue }) => (
              <div key={partner.id} className="flex flex-wrap items-center justify-between gap-3 py-2 border-b border-white/[0.05] last:border-0">
                <div>
                  <span className="font-semibold text-white">{partner.name}</span>{' '}
                  <span className="text-zinc-500">
                    · Nível {partner.tier} · {months} {months === 1 ? 'mês' : 'meses'} sem negócio fechado
                    {threshold > 0 ? ` (limite ${threshold} meses)` : ''}
                  </span>
                </div>
                <div className="flex items-center gap-2">
                  {partner.inRecovery ? (
                    <Badge variant="warning">
                      Recup. {formatEUR(partner.recoveryAccumulatedVolume)} / {formatEUR(partner.recoveryTargetVolume)}
                    </Badge>
                  ) : (
                    <Badge variant={overdue ? 'red' : 'warning'}>
                      {overdue ? 'Elegível descida' : 'Risco inatividade'}
                    </Badge>
                  )}
                </div>
              </div>
            ))}
          </div>
        </GlassCard>
      )}

      {/* Individual Partner Progress */}
      <GlassCard className="p-0 overflow-hidden">
        <div className="px-5 py-4 border-b border-white/[0.07]">
          <h3 className="text-sm font-display font-semibold uppercase tracking-wide text-white">
            Progresso Individual & Recuperação
          </h3>
        </div>
        {partners.length === 0 ? (
          <div className="p-10 text-center text-xs text-zinc-500">Sem parceiros registados.</div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse min-w-[760px]">
              <thead>
                <tr className="border-b border-white/[0.07] text-[10px] font-black uppercase tracking-wider text-zinc-500">
                  <th className="py-3 px-4">Parceiro</th>
                  <th className="py-3 px-3">Nível atual</th>
                  <th className="py-3 px-3">Progressão próximo nível</th>
                  <th className="py-3 px-3">Recuperação</th>
                  <th className="py-3 px-4 text-right">Ação</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-white/[0.05] text-xs">
                {partners.map((p) => {
                  const idx = PARTNER_TIERS.indexOf(p.tier);
                  const nextTierRule =
                    idx < PARTNER_TIERS.length - 1
                      ? config.tiers.find((t) => t.tier === PARTNER_TIERS[idx + 1])
                      : null;
                  const progPct = nextTierRule && nextTierRule.minProgressionVolume > 0
                    ? Math.min(100, ((p.progressionVolume || 0) / nextTierRule.minProgressionVolume) * 100)
                    : 100;
                  return (
                    <tr key={p.id} className="hover:bg-white/[0.03]">
                      <td className="py-3 px-4 font-semibold text-white">{p.name}</td>
                      <td className={`py-3 px-3 font-bold ${TIER_COLORS[p.tier]}`}>{p.tier}</td>
                      <td className="py-3 px-3">
                        {nextTierRule ? (
                          <div className="space-y-1 max-w-[200px]">
                            <div className="flex justify-between text-[11px] font-mono tabular-nums text-zinc-400">
                              <span>{formatEUR(p.progressionVolume)}</span>
                              <span>{formatEUR(nextTierRule.minProgressionVolume)} ({nextTierRule.tier})</span>
                            </div>
                            <div className="h-1.5 rounded-full bg-white/[0.06] overflow-hidden">
                              <div className="h-full bg-vela-red rounded-full" style={{ width: `${progPct}%` }} />
                            </div>
                          </div>
                        ) : (
                          <span className="text-[11px] text-emerald-400">Patamar máximo</span>
                        )}
                      </td>
                      <td className="py-3 px-3">
                        {p.inRecovery ? (
                          <span className="text-amber-400 font-mono tabular-nums text-[11px]">
                            {formatEUR(p.recoveryAccumulatedVolume)} / {formatEUR(p.recoveryTargetVolume)}
                          </span>
                        ) : (
                          <span className="text-zinc-500">—</span>
                        )}
                      </td>
                      <td className="py-3 px-4 text-right">
                        <Button
                          variant="secondary"
                          className="px-2.5 py-1 text-[10px]"
                          onClick={() => {
                            const rule = config.tiers.find((t) => t.tier === p.tier);
                            setManualModalPartner(p);
                            setManualTier(p.tier);
                            setManualReason('');
                            setManualRecovery(p.inRecovery);
                            setManualRecoveryTarget(String(p.recoveryTargetVolume || rule?.recoveryTargetVolume || 1000));
                            setManualRecoveryDays(String(rule?.recoveryWindowDays || 60));
                          }}
                        >
                          <Edit3 size={12} />
                          Alterar nível
                        </Button>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </GlassCard>

      {/* Tier History */}
      <GlassCard className="p-0 overflow-hidden">
        <div className="px-5 py-4 border-b border-white/[0.07]">
          <h3 className="text-sm font-display font-semibold uppercase tracking-wide text-white">
            Histórico de Alterações de Nível
          </h3>
        </div>
        {tierHistory.length === 0 ? (
          <div className="p-8 text-center text-xs text-zinc-500">Sem alterações registadas ainda.</div>
        ) : (
          <div className="divide-y divide-white/[0.05] text-xs">
            {tierHistory.slice(0, 30).map((h) => (
              <div key={h.id} className="px-5 py-3 flex flex-wrap items-center justify-between gap-2">
                <div>
                  <span className="font-semibold text-white">{h.partnerName || h.partnerId}</span>{' '}
                  <span className="text-zinc-400">
                    · {h.previousTier} → <strong className="text-white">{h.newTier}</strong> · {TIER_CHANGE_LABELS[h.changeType]}
                  </span>
                  <p className="text-[11px] text-zinc-500">{h.reason}</p>
                </div>
                <div className="text-right text-[11px] text-zinc-500 font-mono tabular-nums">
                  <p>{formatDatePT(h.createdAt)}</p>
                  <p className="font-sans">{h.actorEmail}</p>
                </div>
              </div>
            ))}
          </div>
        )}
      </GlassCard>

      {/* Manual Tier Change Modal */}
      <Modal
        isOpen={Boolean(manualModalPartner)}
        onClose={() => setManualModalPartner(null)}
        title="Alterar Nível Manualmente"
        subtitle={manualModalPartner?.name}
        size="sm"
      >
        <form onSubmit={handleConfirmManual} className="space-y-4">
          <Select label="Novo nível" value={manualTier} onChange={(e) => setManualTier(e.target.value as PartnerTier)}>
            {PARTNER_TIERS.map((t) => (
              <option key={t} value={t}>{t}</option>
            ))}
          </Select>

          <label className="flex items-center gap-2.5 text-xs text-zinc-300 cursor-pointer">
            <input
              type="checkbox"
              checked={manualRecovery}
              onChange={(e) => setManualRecovery(e.target.checked)}
              className="accent-[#FF221C]"
            />
            Ativar modo de recuperação (volume não conta para o nível seguinte)
          </label>

          {manualRecovery && (
            <div className="grid grid-cols-2 gap-3">
              <Input
                label="Meta recuperação (€)"
                type="number"
                min="0"
                value={manualRecoveryTarget}
                onChange={(e) => setManualRecoveryTarget(e.target.value)}
              />
              <Input
                label="Janela (dias)"
                type="number"
                min="1"
                value={manualRecoveryDays}
                onChange={(e) => setManualRecoveryDays(e.target.value)}
              />
            </div>
          )}

          <Input
            label="Motivo (registado no histórico e auditoria)"
            required
            value={manualReason}
            onChange={(e) => setManualReason(e.target.value)}
            placeholder="Ex: Descida por inatividade / ajuste excecional"
          />

          <div className="flex justify-end gap-2">
            <Button type="button" variant="secondary" onClick={() => setManualModalPartner(null)}>Cancelar</Button>
            <Button type="submit" disabled={savingManual}>{savingManual ? 'A guardar...' : 'Confirmar'}</Button>
          </div>
        </form>
      </Modal>
    </div>
  );
};
