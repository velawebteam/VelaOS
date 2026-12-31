import React, { useMemo, useState } from 'react';
import {
  ResponsiveContainer,
  AreaChart,
  Area,
  BarChart,
  Bar,
  XAxis,
  YAxis,
  Tooltip,
  CartesianGrid,
} from 'recharts';
import {
  Users,
  CalendarCheck,
  Briefcase,
  CircleDollarSign,
  Award,
  UserPlus,
  Flag,
} from 'lucide-react';
import { GlassCard } from '../UI';
import {
  Partner,
  PartnerCommission,
  PartnerConfig,
  PartnerDeal,
  PartnerMeeting,
  PartnerMission,
  PARTNER_TIERS,
} from '../../types/partners';
import { formatEUR, normalizeAcquisitionSource } from '../../lib/partnersFormat';

interface PartnersOverviewTabProps {
  partners: Partner[];
  meetings: PartnerMeeting[];
  deals: PartnerDeal[];
  commissions: PartnerCommission[];
  missions: PartnerMission[];
  config: PartnerConfig;
  loading: boolean;
  onNavigateTab: (tab: string) => void;
}

type RangeKey = '30d' | '90d' | '12m' | 'all';

const RANGE_LABELS: Record<RangeKey, string> = {
  '30d': '30 dias',
  '90d': '90 dias',
  '12m': '12 meses',
  all: 'Total',
};

export const PartnersOverviewTab: React.FC<PartnersOverviewTabProps> = ({
  partners,
  meetings,
  deals,
  commissions,
  missions,
  config,
  loading,
  onNavigateTab,
}) => {
  const [range, setRange] = useState<RangeKey>('90d');

  const cutoffMs = useMemo(() => {
    if (range === 'all') return 0;
    const days = range === '30d' ? 30 : range === '90d' ? 90 : 365;
    return Date.now() - days * 86400000;
  }, [range]);

  const metrics = useMemo(() => {
    const active = partners.filter((p) => p.status === 'active').length;
    const inactive = partners.filter((p) => p.status === 'inactive').length;
    const suspended = partners.filter((p) => p.status === 'suspended').length;
    const banned = partners.filter((p) => p.status === 'banned').length;
    const foundingCount = partners.filter((p) => p.isFounding).length;
    const invitedCount = partners.filter((p) => Boolean(p.referredByPartnerId)).length;

    const rangeMeetings = meetings.filter(
      (m) => m.status !== 'cancelled' && (!cutoffMs || new Date(m.scheduledAt).getTime() >= cutoffMs)
    );
    const wonDeals = deals.filter(
      (d) =>
        d.status === 'won' &&
        (!cutoffMs || new Date(d.closedAt || d.createdAt).getTime() >= cutoffMs)
    );
    const totalDealsValue = wonDeals.reduce((sum, d) => sum + (d.value || 0), 0);

    const validComms = commissions.filter(
      (c) => c.status !== 'voided' && (!cutoffMs || new Date(c.createdAt).getTime() >= cutoffMs)
    );
    const commsGenerated = validComms.reduce((sum, c) => sum + (c.amount || 0), 0);
    const commsPending = validComms
      .filter((c) => c.status === 'pending' || c.status === 'approved')
      .reduce((sum, c) => sum + (c.amount || 0), 0);
    const commsPaid = validComms
      .filter((c) => c.status === 'paid')
      .reduce((sum, c) => sum + (c.amount || 0), 0);
    const referralComms = validComms
      .filter((c) => c.source === 'referral')
      .reduce((sum, c) => sum + (c.amount || 0), 0);

    const activeMissions = missions.filter((m) => m.status === 'active').length;
    const missionRewards = validComms
      .filter((c) => c.source === 'mission_reward')
      .reduce((sum, c) => sum + (c.amount || 0), 0);

    return {
      total: partners.length,
      active,
      inactive,
      suspended,
      banned,
      foundingCount,
      invitedCount,
      meetingsCount: rangeMeetings.length,
      wonDealsCount: wonDeals.length,
      totalDealsValue,
      commsGenerated,
      commsPending,
      commsPaid,
      referralComms,
      activeMissions,
      missionRewards,
    };
  }, [partners, meetings, deals, commissions, missions, cutoffMs]);

  const tierDistribution = useMemo(() => {
    return PARTNER_TIERS.map((tier) => ({
      tier,
      parceiros: partners.filter((p) => p.tier === tier).length,
    }));
  }, [partners]);

  const sourceBreakdown = useMemo(() => {
    const counts = new Map<string, number>();
    for (const p of partners) {
      const src = normalizeAcquisitionSource(p.acquisitionSource) || 'Não indicada';
      counts.set(src, (counts.get(src) || 0) + 1);
    }
    return Array.from(counts.entries())
      .map(([label, count]) => ({
        label,
        count,
        pct: partners.length > 0 ? Math.round((count / partners.length) * 100) : 0,
      }))
      .sort((a, b) => b.count - a.count);
  }, [partners]);

  const evolutionSeries = useMemo(() => {
    const monthsCount = range === '30d' ? 4 : range === '90d' ? 6 : 6;
    const now = new Date();
    const buckets: Array<{ key: string; label: string; volume: number; comissoes: number; reunioes: number }> = [];

    for (let i = monthsCount - 1; i >= 0; i--) {
      const d = new Date(now.getFullYear(), now.getMonth() - i, 1);
      const key = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;
      const label = d.toLocaleDateString('pt-PT', { month: 'short' }).replace('.', '');
      buckets.push({ key, label, volume: 0, comissoes: 0, reunioes: 0 });
    }

    const bucketMap = new Map(buckets.map((b) => [b.key, b]));

    for (const d of deals) {
      if (d.status !== 'won') continue;
      const dt = new Date(d.closedAt || d.createdAt);
      const key = `${dt.getFullYear()}-${String(dt.getMonth() + 1).padStart(2, '0')}`;
      const b = bucketMap.get(key);
      if (b) b.volume += d.value || 0;
    }

    for (const c of commissions) {
      if (c.status === 'voided') continue;
      const dt = new Date(c.createdAt);
      const key = `${dt.getFullYear()}-${String(dt.getMonth() + 1).padStart(2, '0')}`;
      const b = bucketMap.get(key);
      if (b) b.comissoes += c.amount || 0;
    }

    for (const m of meetings) {
      if (m.status === 'cancelled') continue;
      const dt = new Date(m.scheduledAt);
      const key = `${dt.getFullYear()}-${String(dt.getMonth() + 1).padStart(2, '0')}`;
      const b = bucketMap.get(key);
      if (b) b.reunioes += 1;
    }

    return buckets;
  }, [deals, commissions, meetings, range]);

  if (loading) {
    return (
      <div className="space-y-6">
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
          {Array.from({ length: 4 }).map((_, i) => (
            <div key={i} className="h-28 rounded-2xl bg-white/[0.03] border border-white/[0.06] animate-pulse" />
          ))}
        </div>
        <div className="grid grid-cols-1 lg:grid-cols-3 gap-4">
          <div className="lg:col-span-2 h-72 rounded-2xl bg-white/[0.03] border border-white/[0.06] animate-pulse" />
          <div className="h-72 rounded-2xl bg-white/[0.03] border border-white/[0.06] animate-pulse" />
        </div>
      </div>
    );
  }

  return (
    <div className="space-y-6">
      {/* Period filter */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <p className="text-xs text-zinc-400">
          Resultados reais da rede Vela Partners · cliques em links de recomendação não contam como resultados.
        </p>
        <div className="inline-flex items-center p-1 rounded-xl bg-white/[0.03] border border-white/[0.07]">
          {(Object.keys(RANGE_LABELS) as RangeKey[]).map((key) => (
            <button
              key={key}
              type="button"
              onClick={() => setRange(key)}
              className={`px-3 py-1.5 rounded-lg text-[11px] font-bold transition-colors whitespace-nowrap shrink-0 ${
                range === key
                  ? 'bg-vela-red text-white'
                  : 'text-zinc-400 hover:text-white'
              }`}
            >
              {RANGE_LABELS[key]}
            </button>
          ))}
        </div>
      </div>

      {/* Primary KPI Grid */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        <GlassCard hoverable onClick={() => onNavigateTab('partners')} className="cursor-pointer p-5">
          <div className="flex items-center justify-between mb-3">
            <span className="text-[11px] font-bold uppercase tracking-wider text-zinc-400">Parceiros</span>
            <Users size={16} className="text-zinc-500" />
          </div>
          <p className="text-3xl font-display font-bold text-white tabular-nums">{metrics.total}</p>
          <p className="mt-2 text-[11px] text-zinc-400 tabular-nums">
            <span className="text-emerald-400">{metrics.active} ativos</span> · {metrics.inactive} inativos ·{' '}
            {metrics.suspended} susp. · <span className="text-red-400">{metrics.banned} banidos</span>
          </p>
        </GlassCard>

        <GlassCard hoverable onClick={() => onNavigateTab('deals')} className="cursor-pointer p-5">
          <div className="flex items-center justify-between mb-3">
            <span className="text-[11px] font-bold uppercase tracking-wider text-zinc-400">Reuniões & Negócios</span>
            <CalendarCheck size={16} className="text-zinc-500" />
          </div>
          <p className="text-3xl font-display font-bold text-white tabular-nums">{metrics.wonDealsCount}</p>
          <p className="mt-2 text-[11px] text-zinc-400 tabular-nums">
            {metrics.wonDealsCount} fechados · {metrics.meetingsCount} reuniões marcadas
          </p>
        </GlassCard>

        <GlassCard hoverable onClick={() => onNavigateTab('deals')} className="cursor-pointer p-5">
          <div className="flex items-center justify-between mb-3">
            <span className="text-[11px] font-bold uppercase tracking-wider text-zinc-400">Valor Gerado</span>
            <Briefcase size={16} className="text-zinc-500" />
          </div>
          <p className="text-3xl font-display font-bold text-white tabular-nums font-mono tracking-tight">
            {formatEUR(metrics.totalDealsValue)}
          </p>
          <p className="mt-2 text-[11px] text-zinc-400">Negócios fechados via parceiros</p>
        </GlassCard>

        <GlassCard hoverable onClick={() => onNavigateTab('commissions')} className="cursor-pointer p-5">
          <div className="flex items-center justify-between mb-3">
            <span className="text-[11px] font-bold uppercase tracking-wider text-zinc-400">Comissões</span>
            <CircleDollarSign size={16} className="text-vela-red" />
          </div>
          <p className="text-3xl font-display font-bold text-white tabular-nums font-mono tracking-tight">
            {formatEUR(metrics.commsGenerated)}
          </p>
          <p className="mt-2 text-[11px] text-zinc-400 tabular-nums">
            <span className="text-amber-400">{formatEUR(metrics.commsPending)} pendentes</span> ·{' '}
            <span className="text-emerald-400">{formatEUR(metrics.commsPaid)} pagas</span>
          </p>
        </GlassCard>
      </div>

      {/* Program Indicators (flat horizontal strip, single-elevation) */}
      <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
        <GlassCard hoverable onClick={() => onNavigateTab('founding')} className="cursor-pointer p-5">
          <div className="flex items-center justify-between mb-2">
            <span className="text-[11px] font-bold uppercase tracking-wider text-zinc-400">Founding Partners</span>
            <Award size={15} className="text-vela-red" />
          </div>
          <div className="flex items-baseline gap-2 tabular-nums">
            <span className="text-2xl font-display font-bold text-white">{metrics.foundingCount}</span>
            <span className="text-xs text-zinc-500 font-mono">/ {config.founding.maxSlots} vagas</span>
          </div>
          <div className="mt-3 h-1.5 w-full rounded-full bg-white/[0.06] overflow-hidden">
            <div
              className="h-full bg-vela-red rounded-full transition-all duration-300"
              style={{
                width: `${Math.min(100, (metrics.foundingCount / Math.max(1, config.founding.maxSlots)) * 100)}%`,
              }}
            />
          </div>
        </GlassCard>

        <GlassCard hoverable onClick={() => onNavigateTab('referrals')} className="cursor-pointer p-5">
          <div className="flex items-center justify-between mb-2">
            <span className="text-[11px] font-bold uppercase tracking-wider text-zinc-400">Programa de Convites</span>
            <UserPlus size={15} className="text-sky-400" />
          </div>
          <div className="flex items-baseline gap-2 tabular-nums">
            <span className="text-2xl font-display font-bold text-white">{metrics.invitedCount}</span>
            <span className="text-xs text-zinc-500">parceiros convidados</span>
          </div>
          <p className="mt-2 text-[11px] text-zinc-400 tabular-nums">
            {formatEUR(metrics.referralComms)} em comissões · {config.referrals.commissionPercent}% /{' '}
            {config.referrals.durationMonths}m / teto {formatEUR(config.referrals.maxRewardPerInvitee)}
          </p>
        </GlassCard>

        <GlassCard hoverable onClick={() => onNavigateTab('missions')} className="cursor-pointer p-5">
          <div className="flex items-center justify-between mb-2">
            <span className="text-[11px] font-bold uppercase tracking-wider text-zinc-400">Vela Missions</span>
            <Flag size={15} className="text-emerald-400" />
          </div>
          <div className="flex items-baseline gap-2 tabular-nums">
            <span className="text-2xl font-display font-bold text-white">{metrics.activeMissions}</span>
            <span className="text-xs text-zinc-500">missões ativas</span>
          </div>
          <p className="mt-2 text-[11px] text-zinc-400 tabular-nums">
            {formatEUR(metrics.missionRewards)} atribuídos em recompensas
          </p>
        </GlassCard>
      </div>

      {/* Charts */}
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-4">
        <GlassCard className="lg:col-span-2 p-5">
          <div className="flex items-center justify-between mb-4">
            <div>
              <h3 className="text-sm font-display font-semibold uppercase tracking-wide text-white">
                Evolução de Negócios e Comissões
              </h3>
              <p className="text-[11px] text-zinc-500">Volume mensal de negócios fechados vs comissões geradas (€)</p>
            </div>
          </div>
          <div className="h-64 w-full">
            <ResponsiveContainer width="100%" height="100%">
              <AreaChart data={evolutionSeries} margin={{ top: 8, right: 12, left: 0, bottom: 0 }}>
                <defs>
                  <linearGradient id="velaVolumeGrad" x1="0" y1="0" x2="0" y2="1">
                    <stop offset="5%" stopColor="#FF221C" stopOpacity={0.35} />
                    <stop offset="95%" stopColor="#FF221C" stopOpacity={0} />
                  </linearGradient>
                  <linearGradient id="velaCommsGrad" x1="0" y1="0" x2="0" y2="1">
                    <stop offset="5%" stopColor="#10B981" stopOpacity={0.3} />
                    <stop offset="95%" stopColor="#10B981" stopOpacity={0} />
                  </linearGradient>
                </defs>
                <CartesianGrid strokeDasharray="3 3" stroke="rgba(255,255,255,0.06)" vertical={false} />
                <XAxis dataKey="label" stroke="#71717A" fontSize={11} tickLine={false} axisLine={false} />
                <YAxis stroke="#71717A" fontSize={11} tickLine={false} axisLine={false} tickFormatter={(v) => `${v}€`} />
                <Tooltip
                  contentStyle={{
                    backgroundColor: '#141418',
                    border: '1px solid rgba(255,255,255,0.1)',
                    borderRadius: '12px',
                    fontSize: '12px',
                  }}
                  formatter={(value: unknown, name: unknown) => [
                    formatEUR(Number(value || 0)),
                    name === 'volume' ? 'Negócios fechados' : 'Comissões',
                  ]}
                />
                <Area type="monotone" dataKey="volume" stroke="#FF221C" strokeWidth={2} fillOpacity={1} fill="url(#velaVolumeGrad)" />
                <Area type="monotone" dataKey="comissoes" stroke="#10B981" strokeWidth={2} fillOpacity={1} fill="url(#velaCommsGrad)" />
              </AreaChart>
            </ResponsiveContainer>
          </div>
        </GlassCard>

        <GlassCard className="p-5">
          <div className="mb-4">
            <h3 className="text-sm font-display font-semibold uppercase tracking-wide text-white">
              Distribuição por Nível
            </h3>
            <p className="text-[11px] text-zinc-500">Parceiros registados em cada patamar</p>
          </div>
          <div className="h-64 w-full">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={tierDistribution} margin={{ top: 8, right: 8, left: -16, bottom: 0 }}>
                <CartesianGrid strokeDasharray="3 3" stroke="rgba(255,255,255,0.06)" vertical={false} />
                <XAxis dataKey="tier" stroke="#71717A" fontSize={11} tickLine={false} axisLine={false} />
                <YAxis stroke="#71717A" fontSize={11} tickLine={false} axisLine={false} allowDecimals={false} />
                <Tooltip
                  cursor={{ fill: 'rgba(255,255,255,0.04)' }}
                  contentStyle={{
                    backgroundColor: '#141418',
                    border: '1px solid rgba(255,255,255,0.1)',
                    borderRadius: '12px',
                    fontSize: '12px',
                  }}
                />
                <Bar dataKey="parceiros" name="Parceiros" fill="#FF221C" radius={[6, 6, 0, 0]} />
              </BarChart>
            </ResponsiveContainer>
          </div>
        </GlassCard>
      </div>

      {/* Partner Acquisition Sources */}
      {partners.length > 0 && (
        <GlassCard className="p-5">
          <div className="mb-4 flex items-center justify-between gap-2 flex-wrap">
            <div>
              <h3 className="text-sm font-display font-semibold uppercase tracking-wide text-white">
                Origem dos Parceiros
              </h3>
              <p className="text-[11px] text-zinc-500">
                Canais indicados no formulário de inscrição (agencia-vela.com) ou manualmente
              </p>
            </div>
            <span className="text-[11px] text-zinc-500 font-mono tabular-nums">
              {partners.length} {partners.length === 1 ? 'parceiro' : 'parceiros'}
            </span>
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
            {sourceBreakdown.map((item) => (
              <div
                key={item.label}
                className="p-3 rounded-xl bg-white/[0.02] border border-white/[0.06] space-y-2"
              >
                <div className="flex items-center justify-between gap-2 text-xs">
                  <span className="text-zinc-200 font-medium truncate" title={item.label}>
                    {item.label}
                  </span>
                  <span className="font-mono tabular-nums text-zinc-400 shrink-0">
                    <strong className="text-white">{item.count}</strong> ({item.pct}%)
                  </span>
                </div>
                <div className="h-1.5 w-full rounded-full bg-white/[0.06] overflow-hidden">
                  <div
                    className="h-full bg-vela-red rounded-full transition-all duration-300"
                    style={{ width: `${Math.max(4, item.pct)}%` }}
                  />
                </div>
              </div>
            ))}
          </div>
        </GlassCard>
      )}
    </div>
  );
};
