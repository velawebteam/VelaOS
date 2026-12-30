import React, { useEffect, useMemo, useState } from 'react';
import { Send, Mail, Bell } from 'lucide-react';
import { GlassCard, Badge, Button, Input, Select } from '../UI';
import {
  NotificationAudience,
  NotificationChannel,
  NotificationKind,
  Partner,
  PartnerNotification,
  PartnerTier,
  PARTNER_TIERS,
} from '../../types/partners';
import {
  formatDateTimePT,
  NOTIFICATION_AUDIENCE_LABELS,
  NOTIFICATION_CHANNEL_LABELS,
  NOTIFICATION_KIND_LABELS,
} from '../../lib/partnersFormat';
import {
  checkPartnersEmailStatus,
  extractFriendlyError,
  sendPartnerNotification,
} from '../../lib/partnersService';

interface PartnersNotificationsTabProps {
  partners: Partner[];
  notifications: PartnerNotification[];
  loading: boolean;
  onRefresh: () => void;
  onNotify: (msg: string, type?: 'success' | 'error') => void;
}

export const PartnersNotificationsTab: React.FC<PartnersNotificationsTabProps> = ({
  partners,
  notifications,
  loading,
  onRefresh,
  onNotify,
}) => {
  const [smtpReady, setSmtpReady] = useState<boolean | null>(null);
  const [smtpFrom, setSmtpFrom] = useState<string | undefined>(undefined);

  const [title, setTitle] = useState('');
  const [message, setMessage] = useState('');
  const [kind, setKind] = useState<NotificationKind>('announcement');
  const [audienceType, setAudienceType] = useState<NotificationAudience>('all');
  const [targetTier, setTargetTier] = useState<PartnerTier>('Standard');
  const [selectedIds, setSelectedIds] = useState<string[]>([]);
  const [channels, setChannels] = useState<NotificationChannel>('both');
  const [sending, setSending] = useState(false);

  useEffect(() => {
    let active = true;
    checkPartnersEmailStatus().then((st) => {
      if (!active) return;
      setSmtpReady(st.configured);
      setSmtpFrom(st.from);
    });
    return () => {
      active = false;
    };
  }, []);

  const targetRecipients = useMemo(() => {
    if (audienceType === 'all') return partners.filter((p) => p.status !== 'banned');
    if (audienceType === 'founding') return partners.filter((p) => p.isFounding && p.status !== 'banned');
    if (audienceType === 'tier') return partners.filter((p) => p.tier === targetTier && p.status !== 'banned');
    return partners.filter((p) => selectedIds.includes(p.id));
  }, [partners, audienceType, targetTier, selectedIds]);

  const handleSend = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!title.trim() || !message.trim()) {
      onNotify('Preencha título e mensagem.', 'error');
      return;
    }
    if (targetRecipients.length === 0) {
      onNotify('Nenhum parceiro selecionado para esta audiência.', 'error');
      return;
    }
    setSending(true);
    try {
      const sent = await sendPartnerNotification(
        {
          title: title.trim(),
          message: message.trim(),
          kind,
          audienceType,
          targetTier: audienceType === 'tier' ? targetTier : undefined,
          targetPartnerIds: audienceType === 'individual' ? selectedIds : undefined,
          channels,
        },
        targetRecipients
      );
      setTitle('');
      setMessage('');
      setSelectedIds([]);
      onRefresh();
      if (sent.emailStatus === 'not_configured') {
        onNotify('Guardada na app! Para entrega por email, configure as variáveis SMTP no servidor.');
      } else if (sent.emailStatus === 'failed') {
        onNotify(`Guardada na app, mas falha no email SMTP: ${sent.emailError || ''}`, 'error');
      } else {
        onNotify(`Comunicação enviada para ${sent.recipientCount} parceiro(s).`);
      }
    } catch (err) {
      onNotify(extractFriendlyError(err), 'error');
    } finally {
      setSending(false);
    }
  };

  return (
    <div className="space-y-6">
      <GlassCard className="p-5 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h3 className="text-sm font-display font-semibold uppercase tracking-wide text-white">
              Enviar Comunicação aos Parceiros
            </h3>
            <p className="text-[11px] text-zinc-400">
              Entrega em tempo real na aplicação Vela Partners e/ou por email SMTP autenticado.
            </p>
          </div>
          {smtpReady !== null && (
            <span className={`text-[11px] font-semibold inline-flex items-center gap-1.5 ${smtpReady ? 'text-emerald-400' : 'text-amber-400'}`}>
              <Mail size={13} />
              {smtpReady ? `SMTP ativo${smtpFrom ? ` (${smtpFrom})` : ''}` : 'SMTP por configurar no servidor'}
            </span>
          )}
        </div>

        <form onSubmit={handleSend} className="space-y-4">
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
            <Select label="Tipo" value={kind} onChange={(e) => setKind(e.target.value as NotificationKind)}>
              {(Object.keys(NOTIFICATION_KIND_LABELS) as NotificationKind[]).map((k) => (
                <option key={k} value={k}>{NOTIFICATION_KIND_LABELS[k]}</option>
              ))}
            </Select>
            <Select label="Audiência" value={audienceType} onChange={(e) => setAudienceType(e.target.value as NotificationAudience)}>
              {(Object.keys(NOTIFICATION_AUDIENCE_LABELS) as NotificationAudience[]).map((a) => (
                <option key={a} value={a}>{NOTIFICATION_AUDIENCE_LABELS[a]}</option>
              ))}
            </Select>
            <Select label="Canais" value={channels} onChange={(e) => setChannels(e.target.value as NotificationChannel)}>
              {(Object.keys(NOTIFICATION_CHANNEL_LABELS) as NotificationChannel[]).map((ch) => (
                <option key={ch} value={ch}>{NOTIFICATION_CHANNEL_LABELS[ch]}</option>
              ))}
            </Select>
          </div>

          {audienceType === 'tier' && (
            <Select label="Nível de destino" value={targetTier} onChange={(e) => setTargetTier(e.target.value as PartnerTier)} containerClassName="max-w-xs">
              {PARTNER_TIERS.map((t) => (
                <option key={t} value={t}>{t}</option>
              ))}
            </Select>
          )}

          {audienceType === 'individual' && (
            <div className="space-y-1.5">
              <p className="text-[10px] font-black text-zinc-400 uppercase tracking-widest">Selecionar parceiros</p>
              <div className="max-h-32 overflow-y-auto custom-scrollbar flex flex-wrap gap-1.5 p-2.5 rounded-xl bg-white/[0.02] border border-white/[0.07]">
                {partners.map((p) => {
                  const active = selectedIds.includes(p.id);
                  return (
                    <button
                      key={p.id}
                      type="button"
                      onClick={() =>
                        setSelectedIds((prev) =>
                          active ? prev.filter((id) => id !== p.id) : [...prev, p.id]
                        )
                      }
                      className={`px-2.5 py-1 rounded-md text-[11px] font-semibold border transition-colors ${
                        active
                          ? 'bg-vela-red/20 border-vela-red/40 text-white'
                          : 'bg-white/[0.02] border-white/10 text-zinc-400 hover:text-white'
                      }`}
                    >
                      {p.name}
                    </button>
                  );
                })}
              </div>
            </div>
          )}

          <Input
            label="Título / Assunto"
            required
            value={title}
            onChange={(e) => setTitle(e.target.value)}
            placeholder="Ex: Nova Missão Exclusiva de Abril"
          />

          <div className="space-y-1.5">
            <label className="text-[10px] font-black text-zinc-400 uppercase tracking-widest block">Mensagem</label>
            <textarea
              rows={4}
              required
              value={message}
              onChange={(e) => setMessage(e.target.value)}
              placeholder="Escreva a comunicação para os parceiros..."
              className="w-full bg-white/[0.03] border border-white/10 rounded-xl px-4 py-2.5 text-sm text-white focus:outline-none focus:border-vela-red/45"
            />
          </div>

          <div className="flex flex-wrap items-center justify-between gap-3 pt-1">
            <span className="text-xs text-zinc-400 tabular-nums">
              Destinatários estimados: <strong className="text-white">{targetRecipients.length}</strong>
            </span>
            <Button type="submit" disabled={sending || targetRecipients.length === 0}>
              <Send size={14} />
              {sending ? 'A enviar...' : 'Enviar comunicação'}
            </Button>
          </div>
        </form>
      </GlassCard>

      {/* History */}
      <GlassCard className="p-0 overflow-hidden">
        <div className="px-5 py-4 border-b border-white/[0.07] flex items-center gap-2">
          <Bell size={15} className="text-zinc-400" />
          <h3 className="text-sm font-display font-semibold uppercase tracking-wide text-white">
            Histórico de Comunicações ({notifications.length})
          </h3>
        </div>
        {loading ? (
          <div className="p-6 space-y-3">
            {Array.from({ length: 3 }).map((_, i) => (
              <div key={i} className="h-14 rounded-lg bg-white/[0.03] animate-pulse" />
            ))}
          </div>
        ) : notifications.length === 0 ? (
          <div className="p-10 text-center text-xs text-zinc-500">Nenhuma comunicação enviada ainda.</div>
        ) : (
          <div className="divide-y divide-white/[0.05] text-xs">
            {notifications.map((n) => (
              <div key={n.id} className="px-5 py-4 flex flex-col sm:flex-row sm:items-start justify-between gap-3">
                <div className="space-y-1">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="font-bold text-white">{n.title}</span>
                    <Badge variant="default">{NOTIFICATION_KIND_LABELS[n.kind]}</Badge>
                    {n.emailStatus === 'sent' && <Badge variant="success">Email enviado</Badge>}
                    {n.emailStatus === 'not_configured' && <Badge variant="warning">SMTP por configurar</Badge>}
                    {n.emailStatus === 'failed' && <Badge variant="red">Falha email</Badge>}
                  </div>
                  <p className="text-zinc-400 whitespace-pre-wrap">{n.message}</p>
                  <p className="text-[11px] text-zinc-500">
                    {NOTIFICATION_AUDIENCE_LABELS[n.audienceType]}
                    {n.targetTier ? ` (${n.targetTier})` : ''} · {n.recipientCount} destinatários ·{' '}
                    {NOTIFICATION_CHANNEL_LABELS[n.channels]}
                  </p>
                </div>
                <div className="text-right text-[11px] text-zinc-500 font-mono tabular-nums shrink-0">
                  <p>{formatDateTimePT(n.createdAt)}</p>
                  <p className="font-sans">{n.sentBy}</p>
                </div>
              </div>
            ))}
          </div>
        )}
      </GlassCard>
    </div>
  );
};
