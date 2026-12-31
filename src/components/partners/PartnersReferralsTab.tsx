import React, { useMemo, useState } from 'react';
import { Save, UserPlus } from 'lucide-react';
import { GlassCard, Badge, Button, Input } from '../UI';
import { Partner, PartnerCommission, PartnerConfig } from '../../types/partners';
import { formatDatePT, formatEUR } from '../../lib/partnersFormat';
import { extractFriendlyError, savePartnerConfig } from '../../lib/partnersService';

interface PartnersReferralsTabProps {
  partners: Partner[];
  commissions: PartnerCommission[];
  config: PartnerConfig;
  onConfigUpdated: (cfg: PartnerConfig) => void;
  onNotify: (msg: string, type?: 'success' | 'error') => void;
}

export const PartnersReferralsTab: React.FC<PartnersReferralsTabProps> = ({
  partners,
  commissions,
  config,
  onConfigUpdated,
  onNotify,
}) => {
  const [draft, setDraft] = useState(config.referrals);
  const [baseUrl, setBaseUrl] = useState(config.referralBaseUrl);
  const [saving, setSaving] = useState(false);

  React.useEffect(() => {
    setDraft(config.referrals);
    setBaseUrl(config.referralBaseUrl);
  }, [config.updatedAt]);

  const referralRows = useMemo(() => {
    const map = new Map(partners.map((p) => [p.id, p]));
    return partners
      .filter((p) => Boolean(p.referredByPartnerId))
      .map((invitee) => {
        const inviter = invitee.referredByPartnerId ? map.get(invitee.referredByPartnerId) : undefined;
        const earned = commissions
          .filter(
            (c) =>
              c.source === 'referral' &&
              c.sourcePartnerId === invitee.id &&
              c.status !== 'voided'
          )
          .reduce((s, c) => s + (c.amount || 0), 0);
        const expiresMs = invitee.referralWindowEndsAt
          ? new Date(invitee.referralWindowEndsAt).getTime()
          : Infinity;
        const active = expiresMs >= Date.now();
        const capReached = earned >= draft.maxRewardPerInvitee;
        return {
          invitee,
          inviter,
          earned,
          active,
          capReached,
          pct: Math.min(100, (earned / Math.max(1, draft.maxRewardPerInvitee)) * 100),
        };
      });
  }, [partners, commissions, draft.maxRewardPerInvitee]);

  const totalReferralComms = useMemo(
    () =>
      commissions
        .filter((c) => c.source === 'referral' && c.status !== 'voided')
        .reduce((s, c) => s + (c.amount || 0), 0),
    [commissions]
  );

  const handleSave = async () => {
    setSaving(true);
    try {
      const updated = await savePartnerConfig(
        {
          ...config,
          referrals: draft,
          referralBaseUrl: baseUrl.trim() || 'https://agencia-vela.com/agendar?ref=',
        },
        'Atualização das condições do programa de convites'
      );
      onConfigUpdated(updated);
      onNotify('Condições do programa de convites atualizadas.');
    } catch (err) {
      onNotify(extractFriendlyError(err), 'error');
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="space-y-6">
      <GlassCard className="p-5 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2">
            <UserPlus size={16} className="text-sky-400" />
            <div>
              <h3 className="text-sm font-display font-semibold uppercase tracking-wide text-white">
                Condições do Programa de Convites
              </h3>
              <p className="text-[11px] text-zinc-400">
                Base ativa: {draft.commissionPercent}% sobre comissões do convidado · {draft.durationMonths} meses · limite acumulado {formatEUR(draft.maxRewardPerInvitee)} por convidado · sem limite de convites.
              </p>
            </div>
          </div>
          <Button onClick={handleSave} disabled={saving}>
            <Save size={14} />
            {saving ? 'A guardar...' : 'Guardar regras'}
          </Button>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
          <Input
            label="Percentagem (%)"
            type="number"
            step="0.5"
            min="0"
            value={draft.commissionPercent}
            onChange={(e) => setDraft({ ...draft, commissionPercent: Number(e.target.value) })}
          />
          <Input
            label="Duração (meses)"
            type="number"
            min="1"
            value={draft.durationMonths}
            onChange={(e) => setDraft({ ...draft, durationMonths: Number(e.target.value) })}
          />
          <Input
            label="Limite / convidado (€)"
            type="number"
            min="0"
            value={draft.maxRewardPerInvitee}
            onChange={(e) => setDraft({ ...draft, maxRewardPerInvitee: Number(e.target.value) })}
          />
          <Input
            label="URL base dos links"
            value={baseUrl}
            onChange={(e) => setBaseUrl(e.target.value)}
            placeholder="https://agencia-vela.com/agendar?ref="
          />
        </div>

        <div className="flex flex-wrap items-center gap-6 text-xs text-zinc-300">
          <label className="inline-flex items-center gap-2 cursor-pointer">
            <input
              type="checkbox"
              checked={draft.enabled}
              onChange={(e) => setDraft({ ...draft, enabled: e.target.checked })}
              className="accent-[#FF221C]"
            />
            Programa ativo
          </label>
          <span className="text-zinc-500">
            Total gerado em comissões de convite:{' '}
            <strong className="text-sky-400 font-mono tabular-nums">{formatEUR(totalReferralComms)}</strong>
          </span>
        </div>
      </GlassCard>

      <GlassCard className="p-0 overflow-hidden">
        <div className="px-5 py-4 border-b border-white/[0.07]">
          <h3 className="text-sm font-display font-semibold uppercase tracking-wide text-white">
            Relações de Convite & Limite por Convidado ({referralRows.length})
          </h3>
        </div>
        {referralRows.length === 0 ? (
          <div className="p-12 text-center text-xs text-zinc-500">
            Nenhum parceiro foi registado através de convite ainda. Associe o parceiro convidante ao criar ou editar um parceiro.
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse min-w-[780px]">
              <thead>
                <tr className="border-b border-white/[0.07] text-[10px] font-black uppercase tracking-wider text-zinc-500">
                  <th className="py-3 px-4">Parceiro Convidado</th>
                  <th className="py-3 px-3">Convidado por</th>
                  <th className="py-3 px-3">Validade (12m)</th>
                  <th className="py-3 px-3">Progresso limite</th>
                  <th className="py-3 px-4">Estado</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-white/[0.05] text-xs">
                {referralRows.map(({ invitee, inviter, earned, active, capReached, pct }) => (
                  <tr key={invitee.id} className="hover:bg-white/[0.03]">
                    <td className="py-3 px-4">
                      <p className="font-semibold text-white">{invitee.name}</p>
                      <p className="text-[11px] text-zinc-500">{invitee.email}</p>
                    </td>
                    <td className="py-3 px-3 text-zinc-200">{inviter?.name || invitee.referredByPartnerId}</td>
                    <td className="py-3 px-3 font-mono tabular-nums text-zinc-400 text-[11px]">
                      {formatDatePT(invitee.referralWindowEndsAt)}
                    </td>
                    <td className="py-3 px-3">
                      <div className="space-y-1 max-w-[180px]">
                        <div className="flex justify-between font-mono tabular-nums text-[11px] text-zinc-300">
                          <span>{formatEUR(earned)}</span>
                          <span className="text-zinc-500">{formatEUR(draft.maxRewardPerInvitee)}</span>
                        </div>
                        <div className="h-1.5 rounded-full bg-white/[0.06] overflow-hidden">
                          <div className="h-full bg-sky-400 rounded-full" style={{ width: `${pct}%` }} />
                        </div>
                      </div>
                    </td>
                    <td className="py-3 px-4">
                      <Badge variant={capReached ? 'info' : active ? 'success' : 'warning'}>
                        {capReached ? 'Limite atingido' : active ? 'Ativo' : 'Expirado'}
                      </Badge>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </GlassCard>
    </div>
  );
};
