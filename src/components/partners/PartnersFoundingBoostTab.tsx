import React, { useMemo, useState } from 'react';
import { Award, Zap, Save } from 'lucide-react';
import { GlassCard, Badge, Button, Input } from '../UI';
import { Partner, PartnerConfig } from '../../types/partners';
import { BOOST_STATUS_META, formatDatePT, formatEUR } from '../../lib/partnersFormat';
import {
  extractFriendlyError,
  savePartnerConfig,
  toggleFoundingStatus,
} from '../../lib/partnersService';

interface PartnersFoundingBoostTabProps {
  partners: Partner[];
  config: PartnerConfig;
  onConfigUpdated: (cfg: PartnerConfig) => void;
  onNotify: (msg: string, type?: 'success' | 'error') => void;
}

export const PartnersFoundingBoostTab: React.FC<PartnersFoundingBoostTabProps> = ({
  partners,
  config,
  onConfigUpdated,
  onNotify,
}) => {
  const [foundingDraft, setFoundingDraft] = useState(config.founding);
  const [boostDraft, setBoostDraft] = useState(config.firstCommissionBoost);
  const [saving, setSaving] = useState(false);

  React.useEffect(() => {
    setFoundingDraft(config.founding);
    setBoostDraft(config.firstCommissionBoost);
  }, [config.updatedAt]);

  const founders = useMemo(
    () =>
      partners
        .filter((p) => p.isFounding)
        .sort((a, b) => (a.foundingSlot || 999) - (b.foundingSlot || 999)),
    [partners]
  );

  const founderTotals = useMemo(() => {
    return {
      deals: founders.reduce((s, p) => s + (p.totalDealsWon || 0), 0),
      volume: founders.reduce((s, p) => s + (p.totalDealsValue || 0), 0),
      commissions: founders.reduce((s, p) => s + (p.totalCommissionsGenerated || 0), 0),
    };
  }, [founders]);

  const boostBuckets = useMemo(() => {
    return {
      eligible: partners.filter((p) => p.boostStatus === 'eligible' || p.boostStatus === 'founding_override'),
      used: partners.filter((p) => p.boostStatus === 'used'),
      expired: partners.filter((p) => p.boostStatus === 'expired'),
    };
  }, [partners]);

  const handleSave = async () => {
    setSaving(true);
    try {
      const updated = await savePartnerConfig(
        {
          ...config,
          founding: foundingDraft,
          firstCommissionBoost: boostDraft,
        },
        'Atualização de Founding Partners e First Commission Boost'
      );
      onConfigUpdated(updated);
      onNotify('Configurações de Founding Partners e Boost guardadas.');
    } catch (err) {
      onNotify(extractFriendlyError(err), 'error');
    } finally {
      setSaving(false);
    }
  };

  const handleRemoveFounder = async (p: Partner) => {
    try {
      await toggleFoundingStatus(p, false, config, partners, 'Remoção manual de vaga Founding');
      onNotify(`Vaga Founding libertada (${p.name}).`);
    } catch (err) {
      onNotify(extractFriendlyError(err), 'error');
    }
  };

  const slotsPct = Math.min(100, (founders.length / Math.max(1, foundingDraft.maxSlots)) * 100);

  return (
    <div className="space-y-6">
      {/* Configuration Row */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
        <GlassCard className="p-5 space-y-4">
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-2">
              <Award size={16} className="text-vela-red" />
              <h3 className="text-sm font-display font-semibold uppercase tracking-wide text-white">
                Founding Partners ({founders.length}/{foundingDraft.maxSlots} vagas)
              </h3>
            </div>
          </div>

          <div className="space-y-1.5">
            <div className="h-2 rounded-full bg-white/[0.06] overflow-hidden">
              <div className="h-full bg-vela-red rounded-full transition-all duration-300" style={{ width: `${slotsPct}%` }} />
            </div>
            <p className="text-[11px] text-zinc-400 tabular-nums">
              {Math.max(0, foundingDraft.maxSlots - founders.length)} vagas disponíveis · {founderTotals.deals} negócios ·{' '}
              {formatEUR(founderTotals.volume)} volume · {formatEUR(founderTotals.commissions)} em comissões
            </p>
          </div>

          <div className="grid grid-cols-2 gap-3">
            <Input
              label="Limite de vagas"
              type="number"
              min="1"
              max="50"
              value={foundingDraft.maxSlots}
              onChange={(e) => setFoundingDraft({ ...foundingDraft, maxSlots: Math.min(50, Math.max(1, Number(e.target.value))) })}
            />
            <Input
              label="Validade boost (dias)"
              type="number"
              min="1"
              value={foundingDraft.boostValidityDays}
              onChange={(e) => setFoundingDraft({ ...foundingDraft, boostValidityDays: Number(e.target.value) })}
            />
            <Input
              label="Boost exclusivo (% extra)"
              type="number"
              step="0.5"
              min="0"
              value={foundingDraft.boostPercentBonus}
              onChange={(e) => setFoundingDraft({ ...foundingDraft, boostPercentBonus: Number(e.target.value) })}
            />
            <Input
              label="Boost fixo extra (€)"
              type="number"
              min="0"
              value={foundingDraft.boostFixedBonus}
              onChange={(e) => setFoundingDraft({ ...foundingDraft, boostFixedBonus: Number(e.target.value) })}
            />
          </div>

          <div className="space-y-1.5">
            <label className="text-[10px] font-black text-zinc-400 uppercase tracking-widest block">Benefícios exclusivos</label>
            <textarea
              rows={2}
              value={foundingDraft.benefitsSummary}
              onChange={(e) => setFoundingDraft({ ...foundingDraft, benefitsSummary: e.target.value })}
              className="w-full bg-white/[0.03] border border-white/10 rounded-xl px-3.5 py-2 text-xs text-white focus:outline-none focus:border-vela-red/45"
            />
          </div>
        </GlassCard>

        <GlassCard className="p-5 space-y-4">
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-2">
              <Zap size={16} className="text-amber-400" />
              <h3 className="text-sm font-display font-semibold uppercase tracking-wide text-white">
                First Commission Boost (Normal)
              </h3>
            </div>
            <label className="inline-flex items-center gap-2 text-xs text-zinc-300 cursor-pointer">
              <input
                type="checkbox"
                checked={boostDraft.enabled}
                onChange={(e) => setBoostDraft({ ...boostDraft, enabled: e.target.checked })}
                className="accent-[#FF221C]"
              />
              Ativo
            </label>
          </div>

          <p className="text-[11px] text-amber-300/90 bg-amber-500/10 border border-amber-500/20 rounded-xl px-3 py-2">
            Regra ativa: o boost normal <strong>nunca acumula</strong> com o boost exclusivo dos Founding Partners.
          </p>

          <div className="grid grid-cols-2 gap-3">
            <Input
              label="Bónus percentual (+%)"
              type="number"
              step="0.5"
              min="0"
              value={boostDraft.percentBonus}
              onChange={(e) => setBoostDraft({ ...boostDraft, percentBonus: Number(e.target.value) })}
            />
            <Input
              label="Bónus fixo (€)"
              type="number"
              min="0"
              value={boostDraft.fixedBonus}
              onChange={(e) => setBoostDraft({ ...boostDraft, fixedBonus: Number(e.target.value) })}
            />
            <Input
              label="Prazo validade (dias)"
              type="number"
              min="1"
              value={boostDraft.validityDays}
              onChange={(e) => setBoostDraft({ ...boostDraft, validityDays: Number(e.target.value) })}
            />
            <Input
              label="Valor mín. negócio (€)"
              type="number"
              min="0"
              value={boostDraft.minDealValue}
              onChange={(e) => setBoostDraft({ ...boostDraft, minDealValue: Number(e.target.value) })}
            />
          </div>

          <div className="space-y-1.5">
            <label className="text-[10px] font-black text-zinc-400 uppercase tracking-widest block">Condições de elegibilidade</label>
            <textarea
              rows={2}
              value={boostDraft.eligibilityDescription}
              onChange={(e) => setBoostDraft({ ...boostDraft, eligibilityDescription: e.target.value })}
              className="w-full bg-white/[0.03] border border-white/10 rounded-xl px-3.5 py-2 text-xs text-white focus:outline-none focus:border-vela-red/45"
            />
          </div>
        </GlassCard>
      </div>

      <div className="flex justify-end">
        <Button onClick={handleSave} disabled={saving}>
          <Save size={14} />
          {saving ? 'A guardar...' : 'Guardar configuração Founding & Boost'}
        </Button>
      </div>

      {/* Founding Partners Table */}
      <GlassCard className="p-0 overflow-hidden">
        <div className="px-5 py-4 border-b border-white/[0.07]">
          <h3 className="text-sm font-display font-semibold uppercase tracking-wide text-white">
            Fundadores Registados ({founders.length})
          </h3>
        </div>
        {founders.length === 0 ? (
          <div className="p-10 text-center text-xs text-zinc-500">
            Ainda não há Founding Partners. Atribua o estatuto a partir do separador Parceiros.
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse min-w-[740px]">
              <thead>
                <tr className="border-b border-white/[0.07] text-[10px] font-black uppercase tracking-wider text-zinc-500">
                  <th className="py-3 px-4">Vaga</th>
                  <th className="py-3 px-3">Parceiro</th>
                  <th className="py-3 px-3">Boost</th>
                  <th className="py-3 px-3">Validade</th>
                  <th className="py-3 px-3 text-right">Negócios</th>
                  <th className="py-3 px-3 text-right">Volume</th>
                  <th className="py-3 px-4 text-right">Ação</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-white/[0.05] text-xs">
                {founders.map((f) => (
                  <tr key={f.id} className="hover:bg-white/[0.03]">
                    <td className="py-3 px-4 font-mono font-bold text-vela-red tabular-nums">#{f.foundingSlot || '—'}</td>
                    <td className="py-3 px-3">
                      <p className="font-semibold text-white">{f.name}</p>
                      <p className="text-[11px] text-zinc-500">{f.email}</p>
                    </td>
                    <td className="py-3 px-3">
                      <Badge variant={BOOST_STATUS_META[f.boostStatus].variant}>
                        {BOOST_STATUS_META[f.boostStatus].label}
                      </Badge>
                    </td>
                    <td className="py-3 px-3 font-mono tabular-nums text-zinc-400 text-[11px]">
                      {formatDatePT(f.boostExpiresAt)}
                    </td>
                    <td className="py-3 px-3 text-right font-mono tabular-nums text-zinc-300">{f.totalDealsWon}</td>
                    <td className="py-3 px-3 text-right font-mono tabular-nums text-white font-semibold">{formatEUR(f.totalDealsValue)}</td>
                    <td className="py-3 px-4 text-right">
                      <Button variant="ghost" className="px-2.5 py-1 text-[10px] text-red-400" onClick={() => handleRemoveFounder(f)}>
                        Remover vaga
                      </Button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </GlassCard>

      {/* Boost Status Summary */}
      <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
        {[
          { label: 'Elegíveis / Disponíveis', list: boostBuckets.eligible, color: 'text-emerald-400' },
          { label: 'Utilizados', list: boostBuckets.used, color: 'text-sky-400' },
          { label: 'Expirados', list: boostBuckets.expired, color: 'text-amber-400' },
        ].map((bucket) => (
          <GlassCard key={bucket.label} className="p-4 space-y-2">
            <div className="flex items-center justify-between">
              <span className="text-[11px] font-bold uppercase tracking-wider text-zinc-400">{bucket.label}</span>
              <span className={`font-mono font-bold tabular-nums ${bucket.color}`}>{bucket.list.length}</span>
            </div>
            <div className="space-y-1 max-h-40 overflow-y-auto custom-scrollbar text-xs">
              {bucket.list.length === 0 ? (
                <p className="text-zinc-600 text-[11px]">Sem parceiros</p>
              ) : (
                bucket.list.map((p) => (
                  <div key={p.id} className="flex items-center justify-between text-[11px]">
                    <span className="text-zinc-200 truncate">{p.name}</span>
                    <span className="text-zinc-500 font-mono shrink-0 ml-2">
                      {p.isFounding ? 'Founding' : 'Normal'}
                    </span>
                  </div>
                ))
              )}
            </div>
          </GlassCard>
        ))}
      </div>
    </div>
  );
};
