import React from 'react';
import { Globe, RefreshCw, Settings } from 'lucide-react';
import { GlassCard, Badge, Button } from '../UI';

interface PartnersSettingsTabProps {
  configured: boolean;
  pendingCount: number;
  syncing: boolean;
  onSyncNow: () => Promise<void>;
  onOpenSiteIntegration: () => void;
}

export const PartnersSettingsTab: React.FC<PartnersSettingsTabProps> = ({
  configured,
  pendingCount,
  syncing,
  onSyncNow,
  onOpenSiteIntegration,
}) => {
  return (
    <div className="space-y-5 max-w-4xl">
      <GlassCard className="p-6">
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div className="flex items-start gap-3.5 min-w-0">
            <div className="w-10 h-10 rounded-xl bg-white/[0.04] border border-white/10 flex items-center justify-center shrink-0">
              <Globe
                size={18}
                className={configured ? 'text-emerald-400' : 'text-amber-400'}
              />
            </div>
            <div className="min-w-0 space-y-1">
              <div className="flex items-center gap-2 flex-wrap">
                <h3 className="text-sm font-bold text-white">
                  Ligação ao Site (agencia-vela.com)
                </h3>
                <Badge variant={configured ? 'success' : 'warning'}>
                  {configured ? 'Webhook configurado' : 'Por configurar'}
                </Badge>
                {pendingCount > 0 && (
                  <Badge variant="warning">
                    {pendingCount} por tratar
                  </Badge>
                )}
              </div>
              <p className="text-xs text-zinc-400 leading-relaxed max-w-xl">
                Receção automática de novos parceiros e reuniões marcadas através de{' '}
                <span className="font-mono text-zinc-300">
                  agencia-vela.com/agendar?ref=vp-xxxxxx
                </span>
                . Consulte os endpoints públicos, os exemplos JSON e a fila de eventos por sincronizar.
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2 shrink-0 flex-wrap">
            <Button
              variant="secondary"
              onClick={onSyncNow}
              disabled={syncing}
            >
              <RefreshCw size={14} className={syncing ? 'animate-spin' : ''} />
              {syncing ? 'A sincronizar...' : 'Sincronizar agora'}
            </Button>
            <Button onClick={onOpenSiteIntegration}>
              <Globe size={14} />
              Ligação ao Site
              {pendingCount > 0 && (
                <span className="ml-0.5 inline-flex items-center justify-center min-w-[18px] h-[18px] px-1 rounded-full bg-amber-400 text-black text-[10px] font-black leading-none">
                  {pendingCount}
                </span>
              )}
            </Button>
          </div>
        </div>
      </GlassCard>

      <div className="rounded-2xl border border-dashed border-white/10 bg-white/[0.015] p-6 flex items-center gap-3.5 text-zinc-500">
        <Settings size={16} className="shrink-0 text-zinc-600" />
        <p className="text-xs">
          Outras definições e integrações do Vela Partners serão adicionadas aqui à medida que o programa evoluir.
        </p>
      </div>
    </div>
  );
};
