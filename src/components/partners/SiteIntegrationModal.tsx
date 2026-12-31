import React, { useMemo, useState } from 'react';
import {
  Copy,
  Check,
  RefreshCw,
  Globe,
  AlertTriangle,
  Link2,
  XCircle,
  CheckCircle2,
} from 'lucide-react';
import { Modal, GlassCard, Badge, Button, Select } from '../UI';
import { Partner, PARTNER_ACQUISITION_SOURCES, WebhookInboxItem } from '../../types/partners';
import { formatAcquisitionSource, formatDateTimePT } from '../../lib/partnersFormat';
import {
  ackWebhookInboxItem,
  extractFriendlyError,
  linkUnmatchedMeetingToPartner,
} from '../../lib/partnersService';

interface SiteIntegrationModalProps {
  isOpen: boolean;
  onClose: () => void;
  configured: boolean;
  items: WebhookInboxItem[];
  partners: Partner[];
  syncing: boolean;
  onSyncNow: () => Promise<void>;
  onItemsChanged: (items: WebhookInboxItem[]) => void;
  onNotify: (msg: string, type?: 'success' | 'error') => void;
}

const PUBLIC_HOSTINGER_ORIGIN = 'https://grassy-springgreen-woodcock-69.hostingersite.com';

function resolvePublicBaseUrl(): string {
  if (typeof window === 'undefined') return PUBLIC_HOSTINGER_ORIGIN;
  const host = window.location.hostname.toLowerCase();
  if (
    host === 'localhost' ||
    host === '127.0.0.1' ||
    host.startsWith('ais-dev-') ||
    host.startsWith('ais-pre-')
  ) {
    return PUBLIC_HOSTINGER_ORIGIN;
  }
  return window.location.origin;
}

export const SiteIntegrationModal: React.FC<SiteIntegrationModalProps> = ({
  isOpen,
  onClose,
  configured,
  items,
  partners,
  syncing,
  onSyncNow,
  onItemsChanged,
  onNotify,
}) => {
  const [copiedKey, setCopiedKey] = useState<string | null>(null);
  const [manualPartnerMap, setManualPartnerMap] = useState<Record<string, string>>({});
  const [busyId, setBusyId] = useState<string | null>(null);

  const baseOrigin = useMemo(() => resolvePublicBaseUrl(), []);
  const partnerWebhookUrl = `${baseOrigin}/api/partners/webhook/partner`;
  const meetingWebhookUrl = `${baseOrigin}/api/partners/webhook/meeting`;

  const partnerPayloadSample = JSON.stringify(
    {
      name: 'Joana Silva',
      email: 'joana@exemplo.pt',
      phone: '912345678',
      company: 'Silva Studio',
      area: 'Porto',
      referralCode: 'vp-a1b2c3',
      referredByCode: 'vp-x9y8z7',
      acquisitionSource: 'Instagram',
      acquisitionSourceOther: '',
    },
    null,
    2
  );

  const meetingPayloadSample = JSON.stringify(
    {
      referralCode: 'vp-a1b2c3',
      clientName: 'Cliente Exemplo Lda',
      clientContact: 'geral@cliente.pt',
      service: 'Website & Perfil Google',
      scheduledAt: '2026-12-31T14:30:00.000Z',
      calendarEventId: 'google-cal-event-id-123',
      notes: 'Agendado através de agencia-vela.com/agendar?ref=vp-a1b2c3',
    },
    null,
    2
  );

  const copyText = async (key: string, value: string) => {
    try {
      await navigator.clipboard.writeText(value);
      setCopiedKey(key);
      setTimeout(() => setCopiedKey((prev) => (prev === key ? null : prev)), 1800);
    } catch {
      onNotify('Não foi possível copiar para a área de transferência.', 'error');
    }
  };

  const activeItems = useMemo(
    () => items.filter((i) => i.status === 'pending' || i.status === 'unmatched'),
    [items]
  );

  const recentDoneItems = useMemo(
    () => items.filter((i) => i.status === 'synced' || i.status === 'ignored').slice(0, 8),
    [items]
  );

  const handleLinkPartner = async (item: WebhookInboxItem) => {
    const selectedPartnerId = manualPartnerMap[item.id] || partners[0]?.id;
    const target = partners.find((p) => p.id === selectedPartnerId);
    if (!target) {
      onNotify('Selecione um parceiro para associar a reunião.', 'error');
      return;
    }
    setBusyId(item.id);
    try {
      await linkUnmatchedMeetingToPartner(item, target);
      const next = items.map((i) =>
        i.id === item.id
          ? {
              ...i,
              status: 'synced' as const,
              processedAt: new Date().toISOString(),
              note: `Associada manualmente a ${target.name}`,
            }
          : i
      );
      onItemsChanged(next);
      onNotify(`Reunião associada a ${target.name} com sucesso.`);
    } catch (err) {
      onNotify(extractFriendlyError(err), 'error');
    } finally {
      setBusyId(null);
    }
  };

  const handleIgnore = async (item: WebhookInboxItem) => {
    setBusyId(item.id);
    try {
      await ackWebhookInboxItem(item.id, 'ignored', undefined, 'Ignorado manualmente pela equipa');
      const next = items.map((i) =>
        i.id === item.id
          ? {
              ...i,
              status: 'ignored' as const,
              processedAt: new Date().toISOString(),
              note: 'Ignorado manualmente pela equipa',
            }
          : i
      );
      onItemsChanged(next);
      onNotify('Evento marcado como ignorado.');
    } catch (err) {
      onNotify(extractFriendlyError(err), 'error');
    } finally {
      setBusyId(null);
    }
  };

  return (
    <Modal
      isOpen={isOpen}
      onClose={onClose}
      title="Ligação ao Site agencia-vela.com"
      subtitle="Receção segura de novos parceiros e reuniões marcadas via ?ref=vp-xxxxxx"
      size="lg"
    >
      <div className="space-y-5">
        {/* Status Bar */}
        <div className="flex flex-wrap items-center justify-between gap-3 p-4 rounded-xl bg-white/[0.03] border border-white/[0.08]">
          <div className="flex items-center gap-3 min-w-0">
            <Globe size={18} className={configured ? 'text-emerald-400 shrink-0' : 'text-amber-400 shrink-0'} />
            <div className="min-w-0">
              <div className="flex items-center gap-2 flex-wrap">
                <span className="text-xs font-bold text-white">Estado do Webhook</span>
                <Badge variant={configured ? 'success' : 'warning'}>
                  {configured ? 'Segredo configurado' : 'Por configurar'}
                </Badge>
              </div>
              <p className="text-[11px] text-zinc-400 mt-0.5">
                {configured
                  ? 'Pronto para receber POST autenticados com o cabeçalho X-Webhook-Secret.'
                  : 'Defina a variável PARTNERS_WEBHOOK_SECRET nas definições do servidor publicado.'}
              </p>
            </div>
          </div>

          <Button onClick={onSyncNow} disabled={syncing} variant="secondary" className="shrink-0">
            <RefreshCw size={13} className={syncing ? 'animate-spin' : ''} />
            {syncing ? 'A sincronizar...' : 'Sincronizar agora'}
          </Button>
        </div>

        {/* Pending / Unmatched Queue */}
        <div className="space-y-2.5">
          <div className="flex items-center justify-between">
            <h4 className="text-[10px] font-black uppercase tracking-widest text-zinc-400">
              Fila do Site ({activeItems.length} por tratar)
            </h4>
          </div>

          {activeItems.length === 0 ? (
            <div className="p-4 rounded-xl bg-white/[0.02] border border-white/[0.06] text-xs text-zinc-500 flex items-center gap-2">
              <CheckCircle2 size={14} className="text-emerald-400 shrink-0" />
              Sem parceiros ou reuniões pendentes na fila do site.
            </div>
          ) : (
            <div className="space-y-2.5 max-h-60 overflow-y-auto custom-scrollbar pr-1">
              {activeItems.map((item) => (
                <GlassCard key={item.id} className="p-3.5 space-y-2.5 border-amber-500/20">
                  <div className="flex flex-wrap items-start justify-between gap-2">
                    <div className="space-y-0.5 min-w-0">
                      <div className="flex items-center gap-2 flex-wrap">
                        <Badge variant={item.status === 'unmatched' ? 'warning' : 'info'}>
                          {item.kind === 'partner' ? 'Parceiro' : 'Reunião'} ·{' '}
                          {item.status === 'unmatched' ? 'Sem correspondência' : 'Pendente'}
                        </Badge>
                        <span className="text-xs font-semibold text-white">
                          {item.kind === 'partner'
                            ? item.payload.name
                            : item.payload.clientName}
                        </span>
                      </div>
                      <p className="text-[11px] text-zinc-400 font-mono">
                        ref={item.payload.referralCode || '—'} ·{' '}
                        {item.kind === 'partner'
                          ? item.payload.email
                          : item.payload.service || 'Serviço não indicado'}{' '}
                        · {formatDateTimePT(item.receivedAt)}
                      </p>
                      {item.kind === 'partner' && (item.payload.acquisitionSource || item.payload.acquisitionSourceOther) && (
                        <p className="text-[11px] text-zinc-300">
                          Origem:{' '}
                          <span className="font-semibold text-white">
                            {formatAcquisitionSource(
                              item.payload.acquisitionSource,
                              item.payload.acquisitionSourceOther
                            )}
                          </span>
                        </p>
                      )}
                      {item.note && (
                        <p className="text-[11px] text-amber-300 flex items-center gap-1.5">
                          <AlertTriangle size={12} className="shrink-0" />
                          {item.note}
                        </p>
                      )}
                    </div>

                    <button
                      type="button"
                      disabled={busyId === item.id}
                      onClick={() => handleIgnore(item)}
                      className="p-1.5 rounded-lg text-zinc-500 hover:text-red-400 hover:bg-red-500/10 transition-colors"
                      title="Ignorar evento"
                    >
                      <XCircle size={14} />
                    </button>
                  </div>

                  {item.kind === 'meeting' && item.status === 'unmatched' && partners.length > 0 && (
                    <div className="flex flex-wrap items-center gap-2 pt-1 border-t border-white/[0.06]">
                      <Select
                        value={manualPartnerMap[item.id] || partners[0]?.id || ''}
                        onChange={(e) =>
                          setManualPartnerMap((prev) => ({ ...prev, [item.id]: e.target.value }))
                        }
                        containerClassName="flex-1 min-w-[200px]"
                        className="py-1.5 text-xs"
                      >
                        {partners.map((p) => (
                          <option key={p.id} value={p.id}>
                            {p.name} ({p.referralCode})
                          </option>
                        ))}
                      </Select>
                      <Button
                        variant="secondary"
                        className="px-3 py-1.5 text-[11px]"
                        disabled={busyId === item.id}
                        onClick={() => handleLinkPartner(item)}
                      >
                        <Link2 size={12} />
                        Associar
                      </Button>
                    </div>
                  )}
                </GlassCard>
              ))}
            </div>
          )}
        </div>

        {/* Endpoints & Payloads */}
        <div className="space-y-3 pt-3 border-t border-white/[0.07]">
          <h4 className="text-[10px] font-black uppercase tracking-widest text-zinc-400">
            Endpoints para configurar em agencia-vela.com
          </h4>
          <p className="text-[11px] text-zinc-500">
            Use sempre o domínio público onde o CRM está alojado. Envie o cabeçalho{' '}
            <code className="text-zinc-200 bg-white/[0.06] px-1.5 py-0.5 rounded font-mono">
              X-Webhook-Secret
            </code>{' '}
            com o mesmo valor configurado em{' '}
            <code className="text-zinc-200 bg-white/[0.06] px-1.5 py-0.5 rounded font-mono">
              PARTNERS_WEBHOOK_SECRET
            </code>
            .
          </p>

          <div className="space-y-2.5">
            <div className="p-3 rounded-xl bg-white/[0.02] border border-white/[0.07] space-y-2">
              <div className="flex items-center justify-between gap-2">
                <span className="text-[11px] font-bold text-white">1. Novo parceiro registado (POST)</span>
                <button
                  type="button"
                  onClick={() => copyText('url-partner', partnerWebhookUrl)}
                  className="inline-flex items-center gap-1 text-[10px] font-bold text-zinc-400 hover:text-white"
                >
                  {copiedKey === 'url-partner' ? <Check size={12} className="text-emerald-400" /> : <Copy size={12} />}
                  {copiedKey === 'url-partner' ? 'Copiado' : 'Copiar URL'}
                </button>
              </div>
              <p className="text-[11px] font-mono text-zinc-300 break-all">{partnerWebhookUrl}</p>
              <div className="relative">
                <pre className="p-2.5 rounded-lg bg-black/40 border border-white/[0.05] text-[10px] font-mono text-zinc-400 overflow-x-auto">
                  {partnerPayloadSample}
                </pre>
                <button
                  type="button"
                  onClick={() => copyText('json-partner', partnerPayloadSample)}
                  className="absolute top-2 right-2 p-1 rounded bg-white/[0.06] hover:bg-white/[0.12] text-zinc-300"
                  title="Copiar JSON de exemplo"
                >
                  {copiedKey === 'json-partner' ? <Check size={11} className="text-emerald-400" /> : <Copy size={11} />}
                </button>
              </div>
              <p className="text-[10px] text-zinc-500 leading-relaxed">
                Valores aceites em <code className="text-zinc-300 font-mono">acquisitionSource</code>:{' '}
                {PARTNER_ACQUISITION_SOURCES.join(' · ')}. Se escolher <strong className="text-zinc-400">Outro</strong>, envie o texto em{' '}
                <code className="text-zinc-300 font-mono">acquisitionSourceOther</code>; se for <strong className="text-zinc-400">Recomendação de um amigo</strong>, envie o código do parceiro em{' '}
                <code className="text-zinc-300 font-mono">referredByCode</code>.
              </p>
            </div>

            <div className="p-3 rounded-xl bg-white/[0.02] border border-white/[0.07] space-y-2">
              <div className="flex items-center justify-between gap-2">
                <span className="text-[11px] font-bold text-white">2. Reunião marcada via ?ref= (POST)</span>
                <button
                  type="button"
                  onClick={() => copyText('url-meeting', meetingWebhookUrl)}
                  className="inline-flex items-center gap-1 text-[10px] font-bold text-zinc-400 hover:text-white"
                >
                  {copiedKey === 'url-meeting' ? <Check size={12} className="text-emerald-400" /> : <Copy size={12} />}
                  {copiedKey === 'url-meeting' ? 'Copiado' : 'Copiar URL'}
                </button>
              </div>
              <p className="text-[11px] font-mono text-zinc-300 break-all">{meetingWebhookUrl}</p>
              <div className="relative">
                <pre className="p-2.5 rounded-lg bg-black/40 border border-white/[0.05] text-[10px] font-mono text-zinc-400 overflow-x-auto">
                  {meetingPayloadSample}
                </pre>
                <button
                  type="button"
                  onClick={() => copyText('json-meeting', meetingPayloadSample)}
                  className="absolute top-2 right-2 p-1 rounded bg-white/[0.06] hover:bg-white/[0.12] text-zinc-300"
                  title="Copiar JSON de exemplo"
                >
                  {copiedKey === 'json-meeting' ? <Check size={11} className="text-emerald-400" /> : <Copy size={11} />}
                </button>
              </div>
            </div>
          </div>
        </div>

        {/* Recent Synced History */}
        {recentDoneItems.length > 0 && (
          <div className="space-y-2 pt-3 border-t border-white/[0.07]">
            <h4 className="text-[10px] font-black uppercase tracking-widest text-zinc-500">
              Últimos eventos processados
            </h4>
            <div className="divide-y divide-white/[0.05] rounded-xl border border-white/[0.06] bg-white/[0.01]">
              {recentDoneItems.map((item) => (
                <div
                  key={item.id}
                  className="px-3 py-2 flex items-center justify-between gap-2 text-[11px]"
                >
                  <div className="min-w-0 truncate">
                    <span className="text-zinc-300 font-semibold">
                      {item.kind === 'partner' ? item.payload.name : item.payload.clientName}
                    </span>{' '}
                    <span className="text-zinc-500 font-mono">
                      · {item.kind === 'partner' ? 'Parceiro' : 'Reunião'} ({item.payload.referralCode})
                    </span>
                  </div>
                  <Badge variant={item.status === 'synced' ? 'success' : 'default'}>
                    {item.status === 'synced' ? 'Sincronizado' : 'Ignorado'}
                  </Badge>
                </div>
              ))}
            </div>
          </div>
        )}
      </div>
    </Modal>
  );
};
