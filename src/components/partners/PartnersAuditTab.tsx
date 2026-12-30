import React, { useMemo, useState } from 'react';
import { Search, ShieldCheck } from 'lucide-react';
import { GlassCard, Input, Select } from '../UI';
import { PartnerAuditLog } from '../../types/partners';
import { formatDateTimePT } from '../../lib/partnersFormat';

interface PartnersAuditTabProps {
  logs: PartnerAuditLog[];
  loading: boolean;
}

export const PartnersAuditTab: React.FC<PartnersAuditTabProps> = ({ logs, loading }) => {
  const [search, setSearch] = useState('');
  const [entityFilter, setEntityFilter] = useState('all');

  const entities = useMemo(() => {
    return Array.from(new Set(logs.map((l) => l.entityType))).sort();
  }, [logs]);

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return logs.filter((l) => {
      if (entityFilter !== 'all' && l.entityType !== entityFilter) return false;
      if (!q) return true;
      return (
        l.action.toLowerCase().includes(q) ||
        l.actorEmail.toLowerCase().includes(q) ||
        (l.entityLabel || '').toLowerCase().includes(q) ||
        (l.reason || '').toLowerCase().includes(q) ||
        (l.afterSummary || '').toLowerCase().includes(q)
      );
    });
  }, [logs, search, entityFilter]);

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-2.5">
          <Input
            placeholder="Pesquisar ação, administrador ou motivo..."
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            icon={<Search size={14} />}
            containerClassName="w-72"
          />
          <Select
            value={entityFilter}
            onChange={(e) => setEntityFilter(e.target.value)}
            containerClassName="w-48"
          >
            <option value="all">Todas as áreas</option>
            {entities.map((ent) => (
              <option key={ent} value={ent}>{ent}</option>
            ))}
          </Select>
        </div>

        <span className="text-[11px] text-zinc-400 inline-flex items-center gap-1.5">
          <ShieldCheck size={13} className="text-emerald-400" />
          Registo imutável (apenas leitura)
        </span>
      </div>

      <GlassCard className="p-0 overflow-hidden">
        {loading ? (
          <div className="p-6 space-y-3">
            {Array.from({ length: 5 }).map((_, i) => (
              <div key={i} className="h-12 rounded-lg bg-white/[0.03] animate-pulse" />
            ))}
          </div>
        ) : filtered.length === 0 ? (
          <div className="p-12 text-center text-xs text-zinc-500">
            Sem registos de auditoria correspondentes.
          </div>
        ) : (
          <div className="divide-y divide-white/[0.05] text-xs">
            {filtered.map((l) => (
              <div key={l.id} className="px-5 py-4 space-y-1.5 hover:bg-white/[0.02]">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <span className="font-bold text-white">{l.action}</span>
                    {l.entityLabel && <span className="text-zinc-400"> · {l.entityLabel}</span>}
                  </div>
                  <div className="text-right text-[11px] text-zinc-500 font-mono tabular-nums">
                    {formatDateTimePT(l.createdAt)} · <span className="font-sans text-zinc-300">{l.actorEmail}</span>
                  </div>
                </div>
                {l.reason && (
                  <p className="text-[11px] text-amber-300/90">Motivo: {l.reason}</p>
                )}
                {(l.beforeSummary || l.afterSummary) && (
                  <div className="grid grid-cols-1 md:grid-cols-2 gap-2 pt-1 text-[11px]">
                    {l.beforeSummary && (
                      <div className="p-2.5 rounded-lg bg-white/[0.02] border border-white/[0.05] text-zinc-400">
                        <span className="uppercase text-[9px] font-black tracking-wider text-zinc-500 block mb-0.5">Antes</span>
                        {l.beforeSummary}
                      </div>
                    )}
                    {l.afterSummary && (
                      <div className="p-2.5 rounded-lg bg-emerald-500/[0.04] border border-emerald-500/15 text-zinc-200">
                        <span className="uppercase text-[9px] font-black tracking-wider text-emerald-400/80 block mb-0.5">Depois</span>
                        {l.afterSummary}
                      </div>
                    )}
                  </div>
                )}
              </div>
            ))}
          </div>
        )}
      </GlassCard>
    </div>
  );
};
