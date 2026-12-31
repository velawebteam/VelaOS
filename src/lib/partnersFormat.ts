import {
  PartnerStatus,
  PartnerTier,
  BoostStatus,
  MeetingStatus,
  DealStatus,
  CommissionSource,
  CommissionStatus,
  TierChangeType,
  MissionStatus,
  ToolkitCategory,
  NotificationKind,
  NotificationAudience,
  NotificationChannel,
} from '../types/partners';

export function formatEUR(value: number | undefined | null): string {
  const num = Number.isFinite(Number(value)) ? Number(value) : 0;
  return new Intl.NumberFormat('pt-PT', {
    style: 'currency',
    currency: 'EUR',
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  }).format(num);
}

export function formatDatePT(iso?: string | null): string {
  if (!iso) return '—';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '—';
  return d.toLocaleDateString('pt-PT', {
    day: '2-digit',
    month: '2-digit',
    year: 'numeric',
  });
}

export function formatDateTimePT(iso?: string | null): string {
  if (!iso) return '—';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '—';
  return d.toLocaleString('pt-PT', {
    day: '2-digit',
    month: '2-digit',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  });
}

export function slugifyDedupKey(raw: string): string {
  return raw
    .trim()
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 100);
}

export function generateReferralCode(name: string): string {
  const prefix = name
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-zA-Z0-9]/g, '')
    .toUpperCase()
    .slice(0, 5) || 'VELA';
  const rand = Math.random().toString(36).slice(2, 6).toUpperCase();
  return `${prefix}-${rand}`;
}

export const STATUS_META: Record<PartnerStatus, { label: string; variant: 'success' | 'warning' | 'orange' | 'red' }> = {
  active: { label: 'Ativo', variant: 'success' },
  inactive: { label: 'Inativo', variant: 'warning' },
  suspended: { label: 'Suspenso', variant: 'orange' },
  banned: { label: 'Banido', variant: 'red' },
};

export const TIER_COLORS: Record<PartnerTier, string> = {
  Standard: 'text-zinc-300',
  Bronze: 'text-amber-500',
  Silver: 'text-slate-300',
  Gold: 'text-yellow-400',
  Elite: 'text-vela-red',
};

export const BOOST_STATUS_META: Record<BoostStatus, { label: string; variant: 'default' | 'success' | 'warning' | 'info' | 'primary' }> = {
  none: { label: 'Sem boost', variant: 'default' },
  eligible: { label: 'Disponível', variant: 'success' },
  used: { label: 'Utilizado', variant: 'info' },
  expired: { label: 'Expirado', variant: 'warning' },
  founding_override: { label: 'Founding (exclusivo)', variant: 'primary' },
};

export const MEETING_STATUS_META: Record<MeetingStatus, { label: string; variant: 'info' | 'success' | 'warning' | 'red' }> = {
  scheduled: { label: 'Agendada', variant: 'info' },
  completed: { label: 'Realizada', variant: 'success' },
  no_show: { label: 'Não compareceu', variant: 'warning' },
  cancelled: { label: 'Cancelada', variant: 'red' },
};

export const DEAL_STATUS_META: Record<DealStatus, { label: string; variant: 'info' | 'success' | 'warning' | 'red' }> = {
  open: { label: 'Em aberto', variant: 'info' },
  won: { label: 'Fechado', variant: 'success' },
  lost: { label: 'Perdido', variant: 'warning' },
  cancelled: { label: 'Cancelado', variant: 'red' },
};

export const COMMISSION_SOURCE_LABELS: Record<CommissionSource, string> = {
  standard: 'Comissão normal',
  first_commission_boost: 'First Commission Boost',
  founding_boost: 'Boost Founding Partner',
  mission_reward: 'Recompensa de missão',
  referral: 'Comissão de convite',
  manual_adjustment: 'Ajuste manual',
};

export const COMMISSION_STATUS_META: Record<CommissionStatus, { label: string; variant: 'warning' | 'info' | 'success' | 'red' }> = {
  pending: { label: 'Pendente', variant: 'warning' },
  approved: { label: 'Aprovada', variant: 'info' },
  paid: { label: 'Paga', variant: 'success' },
  voided: { label: 'Anulada', variant: 'red' },
};

export const TIER_CHANGE_LABELS: Record<TierChangeType, string> = {
  upgrade: 'Subida de nível',
  demotion_inactivity: 'Descida por inatividade',
  recovery_started: 'Recuperação iniciada',
  recovery_completed: 'Nível recuperado',
  manual: 'Alteração manual',
};

export const MISSION_STATUS_META: Record<MissionStatus, { label: string; variant: 'default' | 'success' | 'warning' | 'red' }> = {
  draft: { label: 'Rascunho', variant: 'default' },
  active: { label: 'Ativa', variant: 'success' },
  paused: { label: 'Pausada', variant: 'warning' },
  archived: { label: 'Arquivada', variant: 'red' },
};

export const TOOLKIT_CATEGORY_LABELS: Record<ToolkitCategory, string> = {
  presentation: 'Apresentação comercial',
  document: 'Documento / Material',
  whatsapp_template: 'Modelo WhatsApp',
  link: 'Link / Recurso',
};

export const NOTIFICATION_KIND_LABELS: Record<NotificationKind, string> = {
  mission: 'Nova missão',
  campaign: 'Campanha',
  incentive: 'Incentivo',
  announcement: 'Alteração / Comunicado',
  direct: 'Comunicação individual',
};

export const NOTIFICATION_AUDIENCE_LABELS: Record<NotificationAudience, string> = {
  all: 'Todos os parceiros',
  tier: 'Por nível',
  founding: 'Founding Partners',
  individual: 'Parceiros selecionados',
};

export const NOTIFICATION_CHANNEL_LABELS: Record<NotificationChannel, string> = {
  in_app: 'App Vela Partners',
  email: 'Email SMTP',
  both: 'App + Email SMTP',
};

export function daysSince(iso?: string | null): number | null {
  if (!iso) return null;
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return null;
  return Math.max(0, Math.floor((Date.now() - d.getTime()) / (1000 * 60 * 60 * 24)));
}

export function monthsSince(iso?: string | null): number | null {
  if (!iso) return null;
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return null;
  const now = new Date();
  let months = (now.getFullYear() - d.getFullYear()) * 12 + (now.getMonth() - d.getMonth());
  if (now.getDate() < d.getDate()) {
    months -= 1;
  }
  return Math.max(0, months);
}

export function round2(n: number): number {
  return Math.round((Number(n) + Number.EPSILON) * 100) / 100;
}

const ACQUISITION_SOURCE_ALIASES: Record<string, string> = {
  instagram: 'Instagram',
  ig: 'Instagram',
  facebook: 'Facebook',
  fb: 'Facebook',
  linkedin: 'LinkedIn',
  'google/pesquisa': 'Google/Pesquisa',
  google: 'Google/Pesquisa',
  pesquisa: 'Google/Pesquisa',
  search: 'Google/Pesquisa',
  'google/search': 'Google/Pesquisa',
  'recomendacao pela ia': 'Recomendação pela IA',
  'recomendacao ia': 'Recomendação pela IA',
  ia: 'Recomendação pela IA',
  ai: 'Recomendação pela IA',
  chatgpt: 'Recomendação pela IA',
  gemini: 'Recomendação pela IA',
  'ai_recommendation': 'Recomendação pela IA',
  'recomendacao de um amigo': 'Recomendação de um amigo',
  'recomendacao de um amigo ao partner': 'Recomendação de um amigo',
  'recomendacao de um amigo/parceiro': 'Recomendação de um amigo',
  'recomendacao de amigo': 'Recomendação de um amigo',
  'recomendacao de parceiro': 'Recomendação de um amigo',
  amigo: 'Recomendação de um amigo',
  friend: 'Recomendação de um amigo',
  referral: 'Recomendação de um amigo',
  'equipa da agencia vela': 'Equipa da Agência Vela',
  'equipa vela': 'Equipa da Agência Vela',
  'equipa': 'Equipa da Agência Vela',
  team: 'Equipa da Agência Vela',
  vela_team: 'Equipa da Agência Vela',
  'sou cliente': 'Sou cliente',
  cliente: 'Sou cliente',
  client: 'Sou cliente',
  existing_client: 'Sou cliente',
  outro: 'Outro',
  other: 'Outro',
};

export function normalizeAcquisitionSource(raw?: string | null): string | undefined {
  const cleaned = String(raw || '').trim().slice(0, 80);
  if (!cleaned) return undefined;
  const key = cleaned
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/\s+/g, ' ');
  return ACQUISITION_SOURCE_ALIASES[key] || cleaned;
}

export function formatAcquisitionSource(source?: string | null, other?: string | null): string {
  const cleanSource = normalizeAcquisitionSource(source);
  const cleanOther = String(other || '').trim();
  if (!cleanSource) return cleanOther ? `Outro: ${cleanOther}` : '—';
  if (cleanSource === 'Outro' && cleanOther) return `Outro: ${cleanOther}`;
  if (cleanOther && cleanSource !== 'Recomendação de um amigo') return `${cleanSource} (${cleanOther})`;
  return cleanSource;
}

