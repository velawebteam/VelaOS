import {
  collection,
  doc,
  getDoc,
  getDocs,
  limit,
  orderBy,
  query,
  runTransaction,
  setDoc,
  updateDoc,
  where,
  writeBatch,
  deleteDoc,
  deleteField,
  onSnapshot,
  Unsubscribe,
} from 'firebase/firestore';
import { auth, db, OperationType, sanitizeFirestoreData } from './firebase';
import {
  DEFAULT_PARTNER_CONFIG,
  Partner,
  PartnerAuditLog,
  PartnerCommission,
  PartnerConfig,
  PartnerDeal,
  PartnerMeeting,
  PartnerMission,
  PartnerMissionProgress,
  PartnerNotification,
  PartnerPayout,
  PartnerStatus,
  PartnerTier,
  PartnerTierHistory,
  PartnerToolkitItem,
  PARTNER_TIERS,
  CommissionStatus,
  DealStatus,
  MeetingStatus,
  NotificationAudience,
  NotificationChannel,
  NotificationKind,
  WebhookInboxItem,
} from '../types/partners';
import {
  round2,
  slugifyDedupKey,
  generateReferralCode,
  normalizeAcquisitionSource,
  formatEUR,
  formatDateTimePT,
} from './partnersFormat';

const CONFIG_DOC_ID = 'default';
const VELA_CONTACT_EMAIL = 'contacto@agencia-vela.com';
const VELA_CONTACT_WHATSAPP = '968 334 043';

export type LifecycleEmailStatus = 'skipped' | 'sent' | 'partial' | 'not_configured' | 'failed';

export function summarizeEmailFeedback(status?: LifecycleEmailStatus): string {
  if (status === 'sent') return 'Email enviado ao parceiro.';
  if (status === 'not_configured') return 'SMTP não configurado — email não enviado.';
  if (status === 'failed' || status === 'partial') return 'Não foi possível enviar o email (ver Notificações).';
  return '';
}

async function sendPartnerLifecycleEmail(params: {
  partnerId: string;
  partnerName: string;
  partnerEmail: string;
  title: string;
  message: string;
  tag: string;
}): Promise<{ status: LifecycleEmailStatus; error?: string }> {
  const cleanEmail = String(params.partnerEmail || '').trim().toLowerCase();
  if (!cleanEmail || !auth.currentUser) {
    return { status: 'skipped' };
  }

  let emailStatus: LifecycleEmailStatus = 'skipped';
  let emailError: string | undefined;

  try {
    const idToken = await auth.currentUser.getIdToken();
    const resp = await fetch('/api/partners/notifications/send-email', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${idToken}`,
      },
      body: JSON.stringify({
        recipients: [cleanEmail],
        title: params.title.slice(0, 160),
        message: params.message.slice(0, 4000),
        kind: 'direct',
        tag: params.tag.slice(0, 40),
      }),
    });
    const json = await resp.json().catch(() => ({}));
    if (!resp.ok) {
      emailStatus = 'failed';
      emailError = String(json?.error || 'Erro ao comunicar com o servidor SMTP.').slice(0, 400);
    } else {
      emailStatus = (json?.status as LifecycleEmailStatus) || 'sent';
      if (json?.error) emailError = String(json.error).slice(0, 400);
    }
  } catch (err: any) {
    emailStatus = 'failed';
    emailError = String(err?.message || 'Falha de rede ao enviar email.').slice(0, 400);
  }

  // Record in partner_notifications for full visibility (non-blocking)
  try {
    const ntfId = makeDocId('ntf');
    const actor = getActor();
    await setDoc(
      doc(db, 'partner_notifications', ntfId),
      sanitizeFirestoreData({
        title: params.title.trim().slice(0, 160),
        message: params.message.trim().slice(0, 4000),
        kind: 'direct' as NotificationKind,
        audienceType: 'individual' as NotificationAudience,
        targetPartnerIds: [params.partnerId],
        recipientCount: 1,
        channels: 'email' as NotificationChannel,
        emailStatus,
        emailError,
        sentBy: actor.email.slice(0, 160),
        createdAt: new Date().toISOString(),
      })
    );
  } catch {
    // Keep lifecycle flow resilient even if notification log fails
  }

  return { status: emailStatus, error: emailError };
}

function getTierBenefitsText(tier: PartnerTier, config: PartnerConfig): { rate: string; cap: string } {
  const rule = config.tiers.find((t) => t.tier === tier);
  const rate = `${rule?.commissionPercent ?? 0}%`;
  const cap =
    rule && rule.commissionCapPerDeal > 0
      ? formatEUR(rule.commissionCapPerDeal)
      : 'Sem limite máximo por negócio';
  return { rate, cap };
}

async function sendTierUpdateLifecycleEmail(params: {
  partnerId: string;
  partnerName: string;
  partnerEmail: string;
  previousTier: PartnerTier;
  newTier: PartnerTier;
  config: PartnerConfig;
  changeLabel: string;
  reason?: string;
}): Promise<LifecycleEmailStatus> {
  const benefits = getTierBenefitsText(params.newTier, params.config);
  const lines = [
    `Olá ${params.partnerName},`,
    '',
    `O seu nível no programa Vela Partners foi atualizado: ${params.previousTier} → ${params.newTier} (${params.changeLabel}).`,
    '',
    'As suas novas condições a partir de agora:',
    `• Comissão por negócio fechado: ${benefits.rate}`,
    `• Teto máximo por negócio: ${benefits.cap}`,
  ];
  if (params.reason) {
    lines.push('', `Motivo: ${params.reason}`);
  }
  lines.push(
    '',
    `Se tiver alguma dúvida, fale connosco por email (${VELA_CONTACT_EMAIL}) ou WhatsApp (${VELA_CONTACT_WHATSAPP}).`,
    '',
    'Obrigado por fazer parte da rede Vela Partners!'
  );

  const res = await sendPartnerLifecycleEmail({
    partnerId: params.partnerId,
    partnerName: params.partnerName,
    partnerEmail: params.partnerEmail,
    tag: 'Atualização de Nível',
    title: `O seu nível foi atualizado para ${params.newTier}`,
    message: lines.join('\n'),
  });
  return res.status;
}

function handlePartnersFirestoreError(
  error: unknown,
  operationType: OperationType,
  path: string | null
): never {
  const errInfo = {
    error: error instanceof Error ? error.message : String(error),
    authInfo: {
      userId: auth.currentUser?.uid,
      email: auth.currentUser?.email,
      emailVerified: auth.currentUser?.emailVerified,
    },
    operationType,
    path,
  };
  console.error('Firestore Error (Vela Partners):', JSON.stringify(errInfo));
  throw new Error(error instanceof Error ? error.message : String(error));
}

function getActor() {
  return {
    email: (auth.currentUser?.email || 'sistema@vela.pt').toLowerCase(),
    uid: auth.currentUser?.uid || 'system',
  };
}

function makeDocId(prefix: string): string {
  const rand = Math.random().toString(36).slice(2, 8);
  return `${prefix}_${Date.now()}_${rand}`;
}

export function extractFriendlyError(err: unknown): string {
  const raw = err instanceof Error ? err.message : String(err);
  if (raw.includes('Missing or insufficient permissions') || raw.includes('PERMISSION_DENIED')) {
    return 'Permissões insuficientes no Firestore. Confirme que iniciou sessão com uma conta verificada da equipa Vela.';
  }
  if (raw.includes('Quota exceeded')) {
    return 'Limite diário de quota do Firestore atingido. A quota repõe à meia-noite (hora do Pacífico).';
  }
  return raw;
}

export async function logAudit(entry: {
  action: string;
  entityType: string;
  entityId: string;
  entityLabel?: string;
  reason?: string;
  beforeSummary?: string;
  afterSummary?: string;
}): Promise<void> {
  const actor = getActor();
  const id = makeDocId('aud');
  const path = `partner_audit_logs/${id}`;
  try {
    await setDoc(
      doc(db, 'partner_audit_logs', id),
      sanitizeFirestoreData({
        action: entry.action.slice(0, 100),
        entityType: entry.entityType.slice(0, 60),
        entityId: entry.entityId.slice(0, 128),
        entityLabel: entry.entityLabel?.slice(0, 160),
        reason: entry.reason?.slice(0, 500),
        beforeSummary: entry.beforeSummary?.slice(0, 1500),
        afterSummary: entry.afterSummary?.slice(0, 1500),
        actorEmail: actor.email.slice(0, 160),
        actorUid: actor.uid,
        createdAt: new Date().toISOString(),
      })
    );
  } catch (err) {
    handlePartnersFirestoreError(err, OperationType.CREATE, path);
  }
}

// --- Config ---

export async function loadPartnerConfig(): Promise<PartnerConfig> {
  const path = `partner_config/${CONFIG_DOC_ID}`;
  try {
    const snap = await getDoc(doc(db, 'partner_config', CONFIG_DOC_ID));
    if (!snap.exists()) {
      return { ...DEFAULT_PARTNER_CONFIG };
    }
    const data = snap.data() as Partial<PartnerConfig>;
    return {
      ...DEFAULT_PARTNER_CONFIG,
      ...data,
      id: CONFIG_DOC_ID,
      referralBaseUrl:
        !data.referralBaseUrl ||
        data.referralBaseUrl.trim() === 'https://partners.vela.pt/r/' ||
        data.referralBaseUrl.trim() === 'https://agencia-vella.com/agendar?ref='
          ? DEFAULT_PARTNER_CONFIG.referralBaseUrl
          : data.referralBaseUrl,
      founding: { ...DEFAULT_PARTNER_CONFIG.founding, ...(data.founding || {}) },
      firstCommissionBoost: {
        ...DEFAULT_PARTNER_CONFIG.firstCommissionBoost,
        ...(data.firstCommissionBoost || {}),
      },
      referrals: { ...DEFAULT_PARTNER_CONFIG.referrals, ...(data.referrals || {}) },
      tiers:
        Array.isArray(data.tiers) && data.tiers.length > 0
          ? data.tiers.map((t) => {
              const raw = t as typeof t & {
                inactivityDays?: number;
                inactivityMonths?: number;
                recoveryWindowDays?: number;
              };
              const isStandard = raw.tier === 'Standard';
              const inactivityMonths = isStandard
                ? 0
                : typeof raw.inactivityMonths === 'number' && Number.isFinite(raw.inactivityMonths)
                ? raw.inactivityMonths
                : 12;
              const { inactivityDays: _legacyDays, recoveryWindowDays: _legacyWin, ...rest } = raw;
              void _legacyDays;
              void _legacyWin;
              return { ...rest, inactivityMonths };
            })
          : DEFAULT_PARTNER_CONFIG.tiers,
    };
  } catch (err) {
    handlePartnersFirestoreError(err, OperationType.GET, path);
  }
}

export async function savePartnerConfig(
  nextConfig: PartnerConfig,
  reason = 'Atualização das regras globais Vela Partners'
): Promise<PartnerConfig> {
  const path = `partner_config/${CONFIG_DOC_ID}`;
  const actor = getActor();
  const normalizedTiers = nextConfig.tiers.map((t) => {
    const { recoveryWindowDays: _legacyWin, ...rest } = t as typeof t & {
      recoveryWindowDays?: number;
    };
    void _legacyWin;
    return {
      ...rest,
      inactivityMonths: rest.tier === 'Standard' ? 0 : Math.max(1, Number(rest.inactivityMonths) || 12),
    };
  });
  const payload = sanitizeFirestoreData({
    id: CONFIG_DOC_ID,
    tiers: normalizedTiers,
    founding: nextConfig.founding,
    firstCommissionBoost: nextConfig.firstCommissionBoost,
    referrals: nextConfig.referrals,
    referralBaseUrl: (nextConfig.referralBaseUrl || DEFAULT_PARTNER_CONFIG.referralBaseUrl).slice(0, 300),
    updatedAt: new Date().toISOString(),
    updatedBy: actor.email.slice(0, 120),
  });
  try {
    await setDoc(doc(db, 'partner_config', CONFIG_DOC_ID), payload, { merge: true });
    await logAudit({
      action: 'Atualizar configuração global',
      entityType: 'partner_config',
      entityId: CONFIG_DOC_ID,
      entityLabel: 'Regras Vela Partners',
      reason,
      afterSummary: `Founding: ${nextConfig.founding.maxSlots} vagas (+${nextConfig.founding.boostPercentBonus}p.p.) · Boost normal: ${nextConfig.firstCommissionBoost.enabled ? 'Ativo' : 'Inativo'} (+${nextConfig.firstCommissionBoost.percentBonus}p.p.) · Convites: ${nextConfig.referrals.commissionPercent}%/${nextConfig.referrals.durationMonths}m/teto ${nextConfig.referrals.maxRewardPerInvitee}€`,
    });
    return {
      ...nextConfig,
      tiers: normalizedTiers,
      updatedAt: payload.updatedAt,
      updatedBy: payload.updatedBy,
    };
  } catch (err) {
    handlePartnersFirestoreError(err, OperationType.WRITE, path);
  }
}

// --- Subscriptions & bounded fetches ---

export function subscribePartners(
  onUpdate: (items: Partner[]) => void,
  onError?: (err: Error) => void
): Unsubscribe {
  if (!auth.currentUser) return () => {};
  const q = query(collection(db, 'partners'), orderBy('createdAt', 'desc'), limit(250));
  return onSnapshot(
    q,
    (snap) => {
      onUpdate(snap.docs.map((d) => ({ id: d.id, ...(d.data() as Omit<Partner, 'id'>) })));
    },
    (err) => {
      console.error('subscribePartners error:', err);
      onError?.(err);
    }
  );
}

export function subscribePartnerMeetings(
  onUpdate: (items: PartnerMeeting[]) => void,
  onError?: (err: Error) => void
): Unsubscribe {
  if (!auth.currentUser) return () => {};
  const q = query(collection(db, 'partner_meetings'), orderBy('scheduledAt', 'desc'), limit(250));
  return onSnapshot(
    q,
    (snap) => {
      onUpdate(snap.docs.map((d) => ({ id: d.id, ...(d.data() as Omit<PartnerMeeting, 'id'>) })));
    },
    (err) => {
      console.error('subscribePartnerMeetings error:', err);
      onError?.(err);
    }
  );
}

export function subscribePartnerDeals(
  onUpdate: (items: PartnerDeal[]) => void,
  onError?: (err: Error) => void
): Unsubscribe {
  if (!auth.currentUser) return () => {};
  const q = query(collection(db, 'partner_deals'), orderBy('createdAt', 'desc'), limit(250));
  return onSnapshot(
    q,
    (snap) => {
      onUpdate(snap.docs.map((d) => ({ id: d.id, ...(d.data() as Omit<PartnerDeal, 'id'>) })));
    },
    (err) => {
      console.error('subscribePartnerDeals error:', err);
      onError?.(err);
    }
  );
}

export function subscribePartnerCommissions(
  onUpdate: (items: PartnerCommission[]) => void,
  onError?: (err: Error) => void
): Unsubscribe {
  if (!auth.currentUser) return () => {};
  const q = query(collection(db, 'partner_commissions'), orderBy('createdAt', 'desc'), limit(350));
  return onSnapshot(
    q,
    (snap) => {
      onUpdate(snap.docs.map((d) => ({ id: d.id, ...(d.data() as Omit<PartnerCommission, 'id'>) })));
    },
    (err) => {
      console.error('subscribePartnerCommissions error:', err);
      onError?.(err);
    }
  );
}

export async function fetchPartnerPayouts(): Promise<PartnerPayout[]> {
  try {
    const q = query(collection(db, 'partner_payouts'), orderBy('createdAt', 'desc'), limit(200));
    const snap = await getDocs(q);
    return snap.docs.map((d) => ({ id: d.id, ...(d.data() as Omit<PartnerPayout, 'id'>) }));
  } catch (err) {
    handlePartnersFirestoreError(err, OperationType.LIST, 'partner_payouts');
  }
}

export async function fetchTierHistory(): Promise<PartnerTierHistory[]> {
  try {
    const q = query(collection(db, 'partner_tier_history'), orderBy('createdAt', 'desc'), limit(250));
    const snap = await getDocs(q);
    return snap.docs.map((d) => ({ id: d.id, ...(d.data() as Omit<PartnerTierHistory, 'id'>) }));
  } catch (err) {
    handlePartnersFirestoreError(err, OperationType.LIST, 'partner_tier_history');
  }
}

export async function fetchMissions(): Promise<PartnerMission[]> {
  try {
    const q = query(collection(db, 'partner_missions'), orderBy('createdAt', 'desc'), limit(150));
    const snap = await getDocs(q);
    return snap.docs.map((d) => ({ id: d.id, ...(d.data() as Omit<PartnerMission, 'id'>) }));
  } catch (err) {
    handlePartnersFirestoreError(err, OperationType.LIST, 'partner_missions');
  }
}

export async function fetchMissionProgress(): Promise<PartnerMissionProgress[]> {
  try {
    const q = query(
      collection(db, 'partner_mission_progress'),
      orderBy('updatedAt', 'desc'),
      limit(300)
    );
    const snap = await getDocs(q);
    return snap.docs.map((d) => ({
      id: d.id,
      ...(d.data() as Omit<PartnerMissionProgress, 'id'>),
    }));
  } catch (err) {
    handlePartnersFirestoreError(err, OperationType.LIST, 'partner_mission_progress');
  }
}

export async function fetchToolkitItems(): Promise<PartnerToolkitItem[]> {
  try {
    const q = query(collection(db, 'partner_toolkit_items'), orderBy('sortOrder', 'asc'), limit(150));
    const snap = await getDocs(q);
    return snap.docs.map((d) => ({ id: d.id, ...(d.data() as Omit<PartnerToolkitItem, 'id'>) }));
  } catch (err) {
    handlePartnersFirestoreError(err, OperationType.LIST, 'partner_toolkit_items');
  }
}

export async function fetchNotifications(): Promise<PartnerNotification[]> {
  try {
    const q = query(collection(db, 'partner_notifications'), orderBy('createdAt', 'desc'), limit(150));
    const snap = await getDocs(q);
    return snap.docs.map((d) => ({ id: d.id, ...(d.data() as Omit<PartnerNotification, 'id'>) }));
  } catch (err) {
    handlePartnersFirestoreError(err, OperationType.LIST, 'partner_notifications');
  }
}

export async function fetchAuditLogs(): Promise<PartnerAuditLog[]> {
  try {
    const q = query(collection(db, 'partner_audit_logs'), orderBy('createdAt', 'desc'), limit(250));
    const snap = await getDocs(q);
    return snap.docs.map((d) => ({ id: d.id, ...(d.data() as Omit<PartnerAuditLog, 'id'>) }));
  } catch (err) {
    handlePartnersFirestoreError(err, OperationType.LIST, 'partner_audit_logs');
  }
}

// --- Partner CRUD & Lifecycle ---

export async function createPartner(
  input: {
    name: string;
    email: string;
    phone?: string;
    company?: string;
    area?: string;
    nif?: string;
    iban?: string;
    acquisitionSource?: string;
    acquisitionSourceOther?: string;
    notes?: string;
    tier?: PartnerTier;
    isFounding?: boolean;
    referredByPartnerId?: string;
    referralCode?: string;
  },
  config: PartnerConfig,
  existingFoundingCount: number
): Promise<Partner> {
  if (input.isFounding && existingFoundingCount >= config.founding.maxSlots) {
    throw new Error(`Limite máximo de ${config.founding.maxSlots} vagas Founding Partners atingido.`);
  }

  const now = new Date().toISOString();
  const id = makeDocId('prt');
  const actor = getActor();
  const cleanCode =
    input.referralCode && /^[A-Za-z0-9_-]{3,40}$/.test(input.referralCode.trim())
      ? input.referralCode.trim()
      : generateReferralCode(input.name);

  let boostStatus: Partner['boostStatus'] = 'none';
  let boostKind: Partner['boostKind'] = 'none';
  let boostExpiresAt: string | undefined;

  if (input.isFounding) {
    boostStatus = 'founding_override';
    boostKind = 'founding';
    boostExpiresAt = new Date(
      Date.now() + Math.max(1, config.founding.boostValidityDays) * 86400000
    ).toISOString();
  } else if (config.firstCommissionBoost.enabled) {
    boostStatus = 'eligible';
    boostKind = 'standard';
    boostExpiresAt = new Date(
      Date.now() + Math.max(1, config.firstCommissionBoost.validityDays) * 86400000
    ).toISOString();
  }

  const referralWindowStartAt = input.referredByPartnerId ? now : undefined;
  const referralWindowEndsAt = input.referredByPartnerId
    ? new Date(Date.now() + config.referrals.durationMonths * 30.4375 * 86400000).toISOString()
    : undefined;

  const data: Omit<Partner, 'id'> = {
    name: input.name.trim().slice(0, 120),
    email: input.email.trim().toLowerCase().slice(0, 160),
    phone: input.phone?.trim().slice(0, 40),
    company: input.company?.trim().slice(0, 120),
    area: input.area?.trim().slice(0, 80),
    nif: input.nif?.trim().slice(0, 30),
    iban: input.iban?.trim().slice(0, 40),
    acquisitionSource: normalizeAcquisitionSource(input.acquisitionSource),
    acquisitionSourceOther: input.acquisitionSourceOther?.trim().slice(0, 200) || undefined,
    notes: input.notes?.trim().slice(0, 2000),
    status: 'active',
    tier: input.tier || 'Standard',
    isFounding: Boolean(input.isFounding),
    foundingSlot: input.isFounding ? existingFoundingCount + 1 : undefined,
    foundingJoinedAt: input.isFounding ? now : undefined,
    boostStatus,
    boostKind,
    boostExpiresAt,
    referralCode: cleanCode,
    referredByPartnerId: input.referredByPartnerId || undefined,
    referralWindowStartAt,
    referralWindowEndsAt,
    totalDealsWon: 0,
    totalDealsValue: 0,
    progressionVolume: 0,
    inRecovery: false,
    recoveryTargetVolume: 0,
    recoveryAccumulatedVolume: 0,
    availableBalance: 0,
    totalCommissionsGenerated: 0,
    totalCommissionsPaid: 0,
    createdAt: now,
    updatedAt: now,
    createdBy: actor.email.slice(0, 120),
  };

  try {
    await setDoc(doc(db, 'partners', id), sanitizeFirestoreData(data));
    await logAudit({
      action: 'Registar parceiro',
      entityType: 'partners',
      entityId: id,
      entityLabel: data.name,
      afterSummary: `Nível: ${data.tier} · Founding: ${data.isFounding ? 'Sim' : 'Não'} · Código: ${data.referralCode}${data.acquisitionSource ? ` · Origem: ${data.acquisitionSource}` : ''}`,
    });
    return { id, ...data };
  } catch (err) {
    handlePartnersFirestoreError(err, OperationType.CREATE, `partners/${id}`);
  }
}

export async function updatePartnerDetails(
  partner: Partner,
  updates: Partial<Partner>,
  reason: string
): Promise<void> {
  const path = `partners/${partner.id}`;
  const merged = sanitizeFirestoreData({
    ...partner,
    ...updates,
    id: undefined,
    updatedAt: new Date().toISOString(),
  });
  delete (merged as Record<string, unknown>).id;

  try {
    await setDoc(doc(db, 'partners', partner.id), merged);
    await logAudit({
      action: 'Editar dados do parceiro',
      entityType: 'partners',
      entityId: partner.id,
      entityLabel: partner.name,
      reason,
      beforeSummary: `Nome: ${partner.name} · Email: ${partner.email} · Nível: ${partner.tier} · Saldo: ${partner.availableBalance}€`,
      afterSummary: `Nome: ${merged.name} · Email: ${merged.email} · Nível: ${merged.tier} · Saldo: ${merged.availableBalance}€`,
    });
  } catch (err) {
    handlePartnersFirestoreError(err, OperationType.UPDATE, path);
  }
}

export async function changePartnerStatus(
  partner: Partner,
  newStatus: PartnerStatus,
  reason: string
): Promise<void> {
  const path = `partners/${partner.id}`;
  const merged = sanitizeFirestoreData({
    ...partner,
    status: newStatus,
    statusReason: reason.trim().slice(0, 500),
    updatedAt: new Date().toISOString(),
  });
  delete (merged as Record<string, unknown>).id;

  try {
    await setDoc(doc(db, 'partners', partner.id), merged);
    await logAudit({
      action: `Alterar estado para ${newStatus}`,
      entityType: 'partners',
      entityId: partner.id,
      entityLabel: partner.name,
      reason,
      beforeSummary: `Estado: ${partner.status}`,
      afterSummary: `Estado: ${newStatus}`,
    });
  } catch (err) {
    handlePartnersFirestoreError(err, OperationType.UPDATE, path);
  }
}

export async function toggleFoundingStatus(
  partner: Partner,
  enable: boolean,
  config: PartnerConfig,
  allPartners: Partner[],
  reason: string
): Promise<void> {
  const activeFounders = allPartners.filter((p) => p.isFounding && p.id !== partner.id);
  if (enable && activeFounders.length >= config.founding.maxSlots) {
    throw new Error(`Todas as ${config.founding.maxSlots} vagas de Founding Partners estão preenchidas.`);
  }

  const now = new Date().toISOString();
  const usedSlots = new Set(activeFounders.map((p) => p.foundingSlot).filter(Boolean));
  let nextSlot = 1;
  while (usedSlots.has(nextSlot) && nextSlot <= config.founding.maxSlots) nextSlot++;

  const updates: Partial<Partner> = enable
    ? {
        isFounding: true,
        foundingSlot: partner.foundingSlot || nextSlot,
        foundingJoinedAt: partner.foundingJoinedAt || now,
        // Never stacks with standard boost: if unused, override to founding boost
        ...(partner.boostStatus !== 'used'
          ? {
              boostStatus: 'founding_override',
              boostKind: 'founding',
              boostExpiresAt: new Date(
                Date.now() + Math.max(1, config.founding.boostValidityDays) * 86400000
              ).toISOString(),
            }
          : {}),
      }
    : {
        isFounding: false,
        ...(partner.boostStatus === 'founding_override'
          ? {
              boostStatus: config.firstCommissionBoost.enabled ? 'eligible' : 'none',
              boostKind: config.firstCommissionBoost.enabled ? 'standard' : 'none',
            }
          : {}),
      };

  const merged = sanitizeFirestoreData({
    ...partner,
    ...updates,
    updatedAt: now,
  });
  delete (merged as Record<string, unknown>).id;
  if (!enable) {
    delete (merged as Record<string, unknown>).foundingSlot;
  }

  try {
    await setDoc(doc(db, 'partners', partner.id), merged);
    await logAudit({
      action: enable ? 'Atribuir estatuto Founding Partner' : 'Remover estatuto Founding Partner',
      entityType: 'partners',
      entityId: partner.id,
      entityLabel: partner.name,
      reason,
      beforeSummary: `Founding: ${partner.isFounding ? `Sim (vaga #${partner.foundingSlot || '—'})` : 'Não'}`,
      afterSummary: `Founding: ${enable ? `Sim (vaga #${merged.foundingSlot})` : 'Não'}`,
    });
  } catch (err) {
    handlePartnersFirestoreError(err, OperationType.UPDATE, `partners/${partner.id}`);
  }
}

export async function changePartnerTierManual(
  partner: Partner,
  newTier: PartnerTier,
  reason: string,
  startRecovery?: { enabled: boolean; targetVolume: number },
  config?: PartnerConfig
): Promise<LifecycleEmailStatus> {
  const now = new Date().toISOString();
  const actor = getActor();
  const histId = makeDocId('trh');
  const isDemotion = PARTNER_TIERS.indexOf(newTier) < PARTNER_TIERS.indexOf(partner.tier);

  const updates: Partial<Partner> = {
    tier: newTier,
    updatedAt: now,
  };

  let changeType: PartnerTierHistory['changeType'] = isDemotion ? 'demotion_inactivity' : 'manual';
  if (startRecovery?.enabled) {
    changeType = isDemotion ? 'demotion_inactivity' : 'recovery_started';
    updates.inRecovery = true;
    updates.recoveryPreviousTier = partner.tier;
    updates.recoveryTargetVolume = Math.max(0, startRecovery.targetVolume);
    updates.recoveryAccumulatedVolume = 0;
    if (isDemotion) {
      updates.progressionVolume = 0;
    }
  } else if (startRecovery && !startRecovery.enabled && partner.inRecovery) {
    updates.inRecovery = false;
    updates.recoveryTargetVolume = 0;
    updates.recoveryAccumulatedVolume = 0;
  } else if (isDemotion) {
    updates.recoveryAccumulatedVolume = 0;
    updates.progressionVolume = 0;
  }

  const merged = sanitizeFirestoreData({ ...partner, ...updates }) as Record<string, unknown>;
  delete merged.id;
  delete merged.recoveryDeadlineAt;

  const batch = writeBatch(db);
  batch.set(doc(db, 'partners', partner.id), merged);
  batch.set(
    doc(db, 'partner_tier_history', histId),
    sanitizeFirestoreData({
      partnerId: partner.id,
      partnerName: partner.name,
      previousTier: partner.tier,
      newTier,
      changeType,
      reason: reason.trim().slice(0, 500) || 'Alteração manual pela equipa',
      actorEmail: actor.email.slice(0, 160),
      createdAt: now,
    })
  );

  try {
    await batch.commit();
    await logAudit({
      action: startRecovery?.enabled ? 'Iniciar recuperação de nível' : 'Alterar nível manualmente',
      entityType: 'partners',
      entityId: partner.id,
      entityLabel: partner.name,
      reason,
      beforeSummary: `Nível: ${partner.tier} · Em recuperação: ${partner.inRecovery ? 'Sim' : 'Não'}`,
      afterSummary: `Nível: ${newTier} · Em recuperação: ${updates.inRecovery ?? partner.inRecovery ? 'Sim' : 'Não'}`,
    });

    if (newTier !== partner.tier && partner.email) {
      const activeConfig = config || (await loadPartnerConfig());
      const changeLabel = isDemotion
        ? 'ajuste / inatividade'
        : startRecovery?.enabled
        ? 'início de recuperação'
        : 'subida de nível';
      return await sendTierUpdateLifecycleEmail({
        partnerId: partner.id,
        partnerName: partner.name,
        partnerEmail: partner.email,
        previousTier: partner.tier,
        newTier,
        config: activeConfig,
        changeLabel,
        reason: reason.trim() || undefined,
      });
    }
    return 'skipped';
  } catch (err) {
    handlePartnersFirestoreError(err, OperationType.WRITE, `partners/${partner.id}`);
  }
}

// --- Mission Evaluation Helper ---

function isMissionEligible(
  mission: PartnerMission,
  partner: Partner,
  context: { service?: string; value?: number; area?: string; channel?: string }
): boolean {
  if (mission.status !== 'active') return false;
  const nowMs = Date.now();
  if (mission.startsAt && new Date(mission.startsAt).getTime() > nowMs) return false;
  if (mission.endsAt && new Date(mission.endsAt).getTime() < nowMs) return false;
  if (mission.maxSlots > 0 && mission.claimedSlots >= mission.maxSlots) return false;
  if (mission.onlyFounding && !partner.isFounding) return false;
  if (mission.exclusiveTiers && mission.exclusiveTiers.length > 0 && !mission.exclusiveTiers.includes(partner.tier)) {
    return false;
  }
  if (
    mission.exclusivePartnerIds &&
    mission.exclusivePartnerIds.length > 0 &&
    !mission.exclusivePartnerIds.includes(partner.id)
  ) {
    return false;
  }
  if (mission.eligibilityService && mission.eligibilityService !== 'Todos') {
    if ((context.service || '').toLowerCase() !== mission.eligibilityService.toLowerCase()) return false;
  }
  if (mission.eligibilityMinDealValue && mission.eligibilityMinDealValue > 0) {
    if ((context.value || 0) < mission.eligibilityMinDealValue) return false;
  }
  if (mission.eligibilityArea && mission.eligibilityArea.trim()) {
    if ((context.area || '').toLowerCase() !== mission.eligibilityArea.trim().toLowerCase()) return false;
  }
  if (mission.eligibilityChannel && mission.eligibilityChannel !== 'Todos') {
    if ((context.channel || '').toLowerCase() !== mission.eligibilityChannel.toLowerCase()) return false;
  }
  return true;
}

async function evaluateMissionsForEvent(
  triggerType: 'meeting_scheduled' | 'deal_won',
  eventId: string,
  partner: Partner,
  context: { service?: string; value?: number; area?: string; channel?: string; dealId?: string }
): Promise<number> {
  const missionsSnap = await getDocs(
    query(
      collection(db, 'partner_missions'),
      where('status', '==', 'active'),
      limit(50)
    )
  );
  let totalRewardedNow = 0;
  const now = new Date().toISOString();

  for (const mDoc of missionsSnap.docs) {
    const mission = { id: mDoc.id, ...(mDoc.data() as Omit<PartnerMission, 'id'>) };
    if (mission.triggerType !== triggerType) continue;
    if (!isMissionEligible(mission, partner, context)) continue;

    const progressId = `${mission.id}__${partner.id}`;
    const progressRef = doc(db, 'partner_mission_progress', progressId);
    const missionRef = doc(db, 'partner_missions', mission.id);
    const partnerRef = doc(db, 'partners', partner.id);

    const rewarded = await runTransaction(db, async (tx) => {
      const [freshMissionSnap, freshProgSnap, freshPartnerSnap] = await Promise.all([
        tx.get(missionRef),
        tx.get(progressRef),
        tx.get(partnerRef),
      ]);
      if (!freshMissionSnap.exists() || !freshPartnerSnap.exists()) return 0;
      const fm = freshMissionSnap.data() as Omit<PartnerMission, 'id'>;
      const fp = freshPartnerSnap.data() as Omit<Partner, 'id'>;
      if (fm.status !== 'active') return 0;
      if (fm.maxSlots > 0 && fm.claimedSlots >= fm.maxSlots) return 0;

      const existingProg = freshProgSnap.exists()
        ? (freshProgSnap.data() as Omit<PartnerMissionProgress, 'id'>)
        : null;
      if (existingProg && existingProg.lastEventId === eventId) return 0;
      if (existingProg && !fm.repeatable && existingProg.completions >= 1) return 0;

      const nextCount = (existingProg?.currentCount || 0) + 1;
      let completions = existingProg?.completions || 0;
      let totalRewarded = existingProg?.totalRewarded || 0;
      let claimedSlots = fm.claimedSlots || 0;
      let rewardThisTime = 0;
      let remainingCount = nextCount;
      let status: PartnerMissionProgress['status'] = existingProg?.status || 'in_progress';

      if (nextCount >= fm.targetCount) {
        if (fm.maxSlots === 0 || claimedSlots < fm.maxSlots) {
          completions += 1;
          claimedSlots += 1;
          rewardThisTime = round2(fm.rewardAmount || 0);
          totalRewarded = round2(totalRewarded + rewardThisTime);
          remainingCount = fm.repeatable ? 0 : nextCount;
          status = fm.repeatable ? 'in_progress' : 'completed';
        }
      }

      tx.set(
        progressRef,
        sanitizeFirestoreData({
          missionId: mission.id,
          missionTitle: fm.title.slice(0, 140),
          partnerId: partner.id,
          partnerName: fp.name.slice(0, 120),
          currentCount: remainingCount,
          completions,
          totalRewarded,
          status,
          lastEventId: eventId,
          updatedAt: now,
          createdAt: existingProg?.createdAt || now,
        })
      );

      if (rewardThisTime > 0 || claimedSlots !== fm.claimedSlots) {
        tx.set(
          missionRef,
          sanitizeFirestoreData({
            ...fm,
            claimedSlots,
            updatedAt: now,
          })
        );
      }

      if (rewardThisTime > 0) {
        const commId = makeDocId('com');
        tx.set(
          doc(db, 'partner_commissions', commId),
          sanitizeFirestoreData({
            partnerId: partner.id,
            partnerName: fp.name,
            dealId: context.dealId,
            missionId: mission.id,
            source: 'mission_reward',
            baseAmount: 0,
            ratePercent: 0,
            amount: rewardThisTime,
            status: 'approved',
            description: `Recompensa da missão "${fm.title}"`,
            isManualCorrection: false,
            createdAt: now,
            updatedAt: now,
          })
        );
        tx.set(
          partnerRef,
          sanitizeFirestoreData({
            ...fp,
            availableBalance: round2((fp.availableBalance || 0) + rewardThisTime),
            totalCommissionsGenerated: round2((fp.totalCommissionsGenerated || 0) + rewardThisTime),
            updatedAt: now,
          })
        );
      }
      return rewardThisTime;
    });

    totalRewardedNow = round2(totalRewardedNow + rewarded);
  }

  return totalRewardedNow;
}

// --- Meetings ---

export async function createPartnerMeeting(
  input: {
    partnerId: string;
    partnerName: string;
    clientName: string;
    clientContact?: string;
    service?: string;
    area?: string;
    channel?: string;
    scheduledAt: string;
    notes?: string;
    customId?: string;
  },
  partner: Partner
): Promise<{ meeting: PartnerMeeting; missionReward: number }> {
  const now = new Date().toISOString();
  const safeCustomId =
    input.customId && /^[A-Za-z0-9_-]{3,120}$/.test(input.customId) ? input.customId : '';
  const id = safeCustomId || makeDocId('mtg');
  const data: Omit<PartnerMeeting, 'id'> = {
    partnerId: input.partnerId,
    partnerName: input.partnerName.slice(0, 120),
    clientName: input.clientName.trim().slice(0, 160),
    clientContact: input.clientContact?.trim().slice(0, 160),
    service: input.service?.trim().slice(0, 120),
    area: input.area?.trim().slice(0, 80),
    channel: input.channel?.trim().slice(0, 80),
    scheduledAt: input.scheduledAt || now,
    status: 'scheduled',
    notes: input.notes?.trim().slice(0, 1000),
    createdAt: now,
    updatedAt: now,
  };

  try {
    await setDoc(doc(db, 'partner_meetings', id), sanitizeFirestoreData(data));
    const missionReward = await evaluateMissionsForEvent('meeting_scheduled', id, partner, {
      service: data.service,
      area: data.area,
      channel: data.channel,
    });
    if (missionReward > 0 && partner.email) {
      const freshSnap = await getDoc(doc(db, 'partners', partner.id)).catch(() => null);
      const balance = freshSnap?.exists()
        ? Number((freshSnap.data() as Partner).availableBalance || 0)
        : round2((partner.availableBalance || 0) + missionReward);
      await sendPartnerLifecycleEmail({
        partnerId: partner.id,
        partnerName: partner.name,
        partnerEmail: partner.email,
        tag: 'Comissão / Missão',
        title: `Recebeu ${formatEUR(missionReward)} de recompensa`,
        message: [
          `Olá ${partner.name},`,
          '',
          `Concluiu uma missão com a reunião agendada para ${data.clientName} e recebeu ${formatEUR(missionReward)} de comissão.`,
          '',
          `• Saldo disponível atual: ${formatEUR(balance)}`,
          '',
          `O seu saldo está disponível para levantamento. Basta contactar-nos por email (${VELA_CONTACT_EMAIL}) ou WhatsApp (${VELA_CONTACT_WHATSAPP}).`,
        ].join('\n'),
      });
    }
    return { meeting: { id, ...data }, missionReward };
  } catch (err) {
    handlePartnersFirestoreError(err, OperationType.CREATE, `partner_meetings/${id}`);
  }
}

export async function updatePartnerMeeting(
  meeting: PartnerMeeting,
  updates: Partial<PartnerMeeting>,
  reason?: string
): Promise<LifecycleEmailStatus> {
  const merged = sanitizeFirestoreData({
    ...meeting,
    ...updates,
    updatedAt: new Date().toISOString(),
  });
  delete (merged as Record<string, unknown>).id;
  try {
    await setDoc(doc(db, 'partner_meetings', meeting.id), merged);
    if (updates.partnerId && updates.partnerId !== meeting.partnerId) {
      await logAudit({
        action: 'Reassociar reunião a parceiro',
        entityType: 'partner_meetings',
        entityId: meeting.id,
        entityLabel: meeting.clientName,
        reason,
        beforeSummary: `Parceiro: ${meeting.partnerName || meeting.partnerId}`,
        afterSummary: `Parceiro: ${updates.partnerName || updates.partnerId}`,
      });
    }

    const nextStatus = updates.status;
    if (
      nextStatus &&
      nextStatus !== meeting.status &&
      (nextStatus === 'completed' || nextStatus === 'no_show' || nextStatus === 'cancelled')
    ) {
      const targetPartnerId = updates.partnerId || meeting.partnerId;
      const pSnap = await getDoc(doc(db, 'partners', targetPartnerId)).catch(() => null);
      if (pSnap?.exists()) {
        const partner = { id: pSnap.id, ...(pSnap.data() as Omit<Partner, 'id'>) };
        const statusHeadline: Record<'completed' | 'no_show' | 'cancelled', { title: string; body: string }> = {
          completed: {
            title: `Reunião realizada: ${meeting.clientName}`,
            body: `A reunião com o cliente ${meeting.clientName}${meeting.service ? ` (${meeting.service})` : ''}, agendada para ${formatDateTimePT(meeting.scheduledAt)}, foi realizada com sucesso.\n\nAssim que houver novidades sobre a proposta ou fecho do negócio, avisá-lo-emos por email.`,
          },
          no_show: {
            title: `Cliente não compareceu: ${meeting.clientName}`,
            body: `Informamos que o cliente ${meeting.clientName}${meeting.service ? ` (${meeting.service})` : ''} não compareceu à reunião agendada para ${formatDateTimePT(meeting.scheduledAt)}.\n\nSe tiver contacto direto com o cliente, pode ajudá-lo a reagendar ou falar connosco para tentarmos novo horário.`,
          },
          cancelled: {
            title: `Reunião cancelada: ${meeting.clientName}`,
            body: `A reunião com o cliente ${meeting.clientName}${meeting.service ? ` (${meeting.service})` : ''}, prevista para ${formatDateTimePT(meeting.scheduledAt)}, foi cancelada.\n\nSe precisar de reagendar ou quiser algum esclarecimento, fale connosco.`,
          },
        };
        const tpl = statusHeadline[nextStatus];
        const res = await sendPartnerLifecycleEmail({
          partnerId: partner.id,
          partnerName: partner.name,
          partnerEmail: partner.email,
          tag: 'Atualização de Reunião',
          title: tpl.title,
          message: [
            `Olá ${partner.name},`,
            '',
            tpl.body,
            '',
            `Para qualquer questão, contacte-nos por email (${VELA_CONTACT_EMAIL}) ou WhatsApp (${VELA_CONTACT_WHATSAPP}).`,
          ].join('\n'),
        });
        return res.status;
      }
    }
    return 'skipped';
  } catch (err) {
    handlePartnersFirestoreError(err, OperationType.UPDATE, `partner_meetings/${meeting.id}`);
  }
}

// --- Deals & Atomic Financial Processing Engine ---

export interface DealProcessingResult {
  deal: PartnerDeal;
  baseCommission: number;
  boostCommission: number;
  boostTypeApplied: 'none' | 'standard' | 'founding';
  referralCommission: number;
  missionReward: number;
  appliedToRecovery: boolean;
  recoveredTier: boolean;
  upgradedToTier?: PartnerTier;
  emailStatus?: LifecycleEmailStatus;
}

export async function createOrClosePartnerDeal(
  input: {
    dedupKey: string;
    partnerId: string;
    clientName: string;
    service: string;
    area?: string;
    channel?: string;
    value: number;
    status: DealStatus;
    meetingId?: string;
    notes?: string;
    existingDealId?: string;
  },
  config: PartnerConfig
): Promise<DealProcessingResult> {
  const normalizedDedup = slugifyDedupKey(input.dedupKey || `${input.clientName}-${input.service}-${input.value}`);
  if (!normalizedDedup || normalizedDedup.length < 2) {
    throw new Error('Indique uma referência única válida para evitar duplicação do negócio.');
  }

  // Deterministic deal ID derived from dedupKey for new deals prevents duplicate accounting at DB level
  const dealId = input.existingDealId || `dl_${normalizedDedup}`;
  const dealRef = doc(db, 'partner_deals', dealId);
  const partnerRef = doc(db, 'partners', input.partnerId);
  const now = new Date().toISOString();
  const actor = getActor();

  // Check duplicate key on existing deals if editing a different ID
  if (!input.existingDealId) {
    const existingSnap = await getDoc(dealRef);
    if (existingSnap.exists()) {
      throw new Error(
        `Já existe um negócio registado com a chave "${normalizedDedup}". O sistema bloqueou a duplicação.`
      );
    }
  }

  let processedSummary: DealProcessingResult = {
    deal: {} as PartnerDeal,
    baseCommission: 0,
    boostCommission: 0,
    boostTypeApplied: 'none',
    referralCommission: 0,
    missionReward: 0,
    appliedToRecovery: false,
    recoveredTier: false,
  };

  let partnerSnapshotForMissions: Partner | null = null;

  try {
    await runTransaction(db, async (tx) => {
      const [dealSnap, partnerSnap] = await Promise.all([tx.get(dealRef), tx.get(partnerRef)]);
      if (!partnerSnap.exists()) {
        throw new Error('Parceiro selecionado não encontrado.');
      }

      const partner = { id: partnerSnap.id, ...(partnerSnap.data() as Omit<Partner, 'id'>) };
      partnerSnapshotForMissions = partner;

      const existingDeal = dealSnap.exists()
        ? ({ id: dealSnap.id, ...(dealSnap.data() as Omit<PartnerDeal, 'id'>) } as PartnerDeal)
        : null;

      if (existingDeal?.processedFinancially && input.status === 'won') {
        throw new Error('Este negócio já foi contabilizado financeiramente e não pode ser processado novamente.');
      }

      const dealValue = Math.max(0, round2(input.value));
      const baseDealData: Omit<PartnerDeal, 'id'> = {
        dedupKey: existingDeal?.dedupKey || normalizedDedup,
        partnerId: partner.id,
        partnerName: partner.name,
        meetingId: input.meetingId || existingDeal?.meetingId,
        clientName: input.clientName.trim().slice(0, 160),
        service: input.service.trim().slice(0, 120),
        area: input.area?.trim().slice(0, 80),
        channel: input.channel?.trim().slice(0, 80),
        value: dealValue,
        status: input.status,
        processedFinancially: existingDeal?.processedFinancially || false,
        processedAt: existingDeal?.processedAt,
        closedAt: input.status === 'won' ? now : existingDeal?.closedAt,
        notes: input.notes?.trim().slice(0, 1000),
        createdAt: existingDeal?.createdAt || now,
        updatedAt: now,
      };

      // Non-won deal just saves the deal record
      if (input.status !== 'won') {
        tx.set(dealRef, sanitizeFirestoreData(baseDealData));
        processedSummary = { ...processedSummary, deal: { id: dealId, ...baseDealData } };
        return;
      }

      const meetingIdToLink = input.meetingId || existingDeal?.meetingId;
      const mtgSnap = meetingIdToLink
        ? await tx.get(doc(db, 'partner_meetings', meetingIdToLink))
        : null;

      // Check referrer doc BEFORE writes if partner was referred
      let referrerSnapData: Partner | null = null;
      let inviteeAlreadyEarnedReferral = 0;
      const withinReferralWindow =
        Boolean(config.referrals.enabled) &&
        Boolean(partner.referredByPartnerId) &&
        (!partner.referralWindowEndsAt || new Date(partner.referralWindowEndsAt).getTime() >= Date.now());

      if (withinReferralWindow && partner.referredByPartnerId) {
        const refDoc = await tx.get(doc(db, 'partners', partner.referredByPartnerId));
        if (refDoc.exists()) {
          referrerSnapData = { id: refDoc.id, ...(refDoc.data() as Omit<Partner, 'id'>) };
        }
      }

      // Query prior referral commissions outside tx writes? Wait: Firestore web tx cannot run query inside tx.
      // Instead we read prior referral cap via a deterministic summary read BEFORE tx or compute safely below!
      // Let's handle referral commission right after tx or via a pre-loaded accumulator passed inside tx.

      // 1) Base commission by current tier
      const tierRule =
        config.tiers.find((t) => t.tier === partner.tier) || config.tiers[0];
      let baseCommission = round2((dealValue * tierRule.commissionPercent) / 100);
      if (tierRule.commissionCapPerDeal > 0 && baseCommission > tierRule.commissionCapPerDeal) {
        baseCommission = round2(tierRule.commissionCapPerDeal);
      }

      // 2) Boost check — STRICTLY mutually exclusive: Founding Boost vs First Commission Boost
      let boostCommission = 0;
      let boostTypeApplied: 'none' | 'standard' | 'founding' = 'none';
      let nextBoostStatus = partner.boostStatus;
      let nextBoostKind = partner.boostKind || 'none';
      let nextBoostUsedAt = partner.boostUsedAt;
      let nextBoostDealId = partner.boostDealId;

      const boostNotExpired =
        !partner.boostExpiresAt || new Date(partner.boostExpiresAt).getTime() >= Date.now();

      if (partner.isFounding && partner.boostStatus === 'founding_override') {
        if (boostNotExpired) {
          const pctBonus = (dealValue * (config.founding.boostPercentBonus || 0)) / 100;
          const fixedBonus = config.founding.boostFixedBonus || 0;
          boostCommission = round2(pctBonus + fixedBonus);
          if (boostCommission > 0) {
            boostTypeApplied = 'founding';
            nextBoostStatus = 'used';
            nextBoostKind = 'founding';
            nextBoostUsedAt = now;
            nextBoostDealId = dealId;
          }
        } else {
          nextBoostStatus = 'expired';
        }
      } else if (
        !partner.isFounding &&
        config.firstCommissionBoost.enabled &&
        partner.boostStatus === 'eligible' &&
        dealValue >= (config.firstCommissionBoost.minDealValue || 0)
      ) {
        if (boostNotExpired) {
          const pctBonus = (dealValue * (config.firstCommissionBoost.percentBonus || 0)) / 100;
          const fixedBonus = config.firstCommissionBoost.fixedBonus || 0;
          boostCommission = round2(pctBonus + fixedBonus);
          if (boostCommission > 0) {
            boostTypeApplied = 'standard';
            nextBoostStatus = 'used';
            nextBoostKind = 'standard';
            nextBoostUsedAt = now;
            nextBoostDealId = dealId;
          }
        } else {
          nextBoostStatus = 'expired';
        }
      }

      // 3) Recovery vs Progression Rule (STRICT non-double-counting!)
      let nextInRecovery = Boolean(partner.inRecovery);
      let nextRecoveryAccumulated = partner.recoveryAccumulatedVolume || 0;
      let nextProgressionVolume = partner.progressionVolume || 0;
      let nextTier: PartnerTier = partner.tier;
      let appliedToRecovery = false;
      let recoveryAmountUsed = 0;
      let progressionAmountUsed = 0;
      let recoveredTier = false;
      let upgradedToTier: PartnerTier | undefined;

      if (nextInRecovery && (partner.recoveryTargetVolume || 0) > 0) {
        // Recovery consumes deal value FIRST; does NOT simultaneously count toward next tier progression
        appliedToRecovery = true;
        recoveryAmountUsed = dealValue;
        progressionAmountUsed = 0;
        nextRecoveryAccumulated = round2(nextRecoveryAccumulated + dealValue);

        if (nextRecoveryAccumulated >= (partner.recoveryTargetVolume || 0)) {
          nextInRecovery = false;
          recoveredTier = true;
          const restoredTier = partner.recoveryPreviousTier || partner.tier;
          const histId = makeDocId('trh');
          tx.set(
            doc(db, 'partner_tier_history', histId),
            sanitizeFirestoreData({
              partnerId: partner.id,
              partnerName: partner.name,
              previousTier: partner.tier,
              newTier: restoredTier,
              changeType: 'recovery_completed',
              reason: `Meta de recuperação atingida (${nextRecoveryAccumulated}€ / ${partner.recoveryTargetVolume}€). Valor usado exclusivamente para recuperação.`,
              dealId,
              actorEmail: actor.email.slice(0, 160),
              createdAt: now,
            })
          );
          nextTier = restoredTier;
          nextRecoveryAccumulated = 0;
        }
      } else {
        // Normal progression toward next tier
        progressionAmountUsed = dealValue;
        nextProgressionVolume = round2(nextProgressionVolume + dealValue);

        // A partner can only advance ONE tier per closed deal (even if accumulated volume exceeds higher tiers)
        const currentIdx = PARTNER_TIERS.indexOf(partner.tier);
        if (currentIdx >= 0 && currentIdx < PARTNER_TIERS.length - 1) {
          const nextCandidateTier = PARTNER_TIERS[currentIdx + 1];
          const rule = config.tiers.find((t) => t.tier === nextCandidateTier);
          if (rule && nextProgressionVolume >= rule.minProgressionVolume) {
            nextTier = nextCandidateTier;
            upgradedToTier = nextCandidateTier;
          }
        }

        if (upgradedToTier) {
          const histId = makeDocId('trh');
          tx.set(
            doc(db, 'partner_tier_history', histId),
            sanitizeFirestoreData({
              partnerId: partner.id,
              partnerName: partner.name,
              previousTier: partner.tier,
              newTier: upgradedToTier,
              changeType: 'upgrade',
              reason: `Progressão automática ao atingir ${nextProgressionVolume}€ acumulados.`,
              dealId,
              actorEmail: actor.email.slice(0, 160),
              createdAt: now,
            })
          );
        }
      }

      // 4) Persist deal marked as processedFinancially
      const finalDealData: Omit<PartnerDeal, 'id'> = {
        ...baseDealData,
        processedFinancially: true,
        processedAt: now,
        closedAt: now,
        appliedToRecovery,
        recoveryAmountUsed,
        progressionAmountUsed,
      };
      tx.set(dealRef, sanitizeFirestoreData(finalDealData));

      // 5) Write standard commission
      const totalNewCommission = round2(baseCommission + boostCommission);
      if (baseCommission > 0) {
        const commId = makeDocId('com');
        tx.set(
          doc(db, 'partner_commissions', commId),
          sanitizeFirestoreData({
            partnerId: partner.id,
            partnerName: partner.name,
            dealId,
            source: 'standard',
            baseAmount: dealValue,
            ratePercent: tierRule.commissionPercent,
            amount: baseCommission,
            status: 'pending',
            description: `Comissão ${partner.tier} (${tierRule.commissionPercent}%) — ${finalDealData.clientName} (${finalDealData.service})`,
            isManualCorrection: false,
            createdAt: now,
            updatedAt: now,
          })
        );
      }

      // 6) Write boost commission (Founding OR Standard, never both)
      if (boostCommission > 0 && boostTypeApplied !== 'none') {
        const boostCommId = makeDocId('com');
        const rateUsed =
          boostTypeApplied === 'founding'
            ? config.founding.boostPercentBonus
            : config.firstCommissionBoost.percentBonus;
        tx.set(
          doc(db, 'partner_commissions', boostCommId),
          sanitizeFirestoreData({
            partnerId: partner.id,
            partnerName: partner.name,
            dealId,
            source: boostTypeApplied === 'founding' ? 'founding_boost' : 'first_commission_boost',
            baseAmount: dealValue,
            ratePercent: rateUsed,
            amount: boostCommission,
            status: 'pending',
            description:
              boostTypeApplied === 'founding'
                ? `Boost exclusivo Founding Partner — ${finalDealData.clientName}`
                : `First Commission Boost — ${finalDealData.clientName}`,
            isManualCorrection: false,
            createdAt: now,
            updatedAt: now,
          })
        );
      }

      // 7) Update partner totals
      const updatedPartner: Omit<Partner, 'id'> = {
        ...partner,
        tier: nextTier,
        boostStatus: nextBoostStatus,
        boostKind: nextBoostKind,
        boostUsedAt: nextBoostUsedAt,
        boostDealId: nextBoostDealId,
        totalDealsWon: (partner.totalDealsWon || 0) + 1,
        totalDealsValue: round2((partner.totalDealsValue || 0) + dealValue),
        progressionVolume: nextProgressionVolume,
        inRecovery: nextInRecovery,
        recoveryAccumulatedVolume: nextRecoveryAccumulated,
        availableBalance: round2((partner.availableBalance || 0) + totalNewCommission),
        totalCommissionsGenerated: round2((partner.totalCommissionsGenerated || 0) + totalNewCommission),
        lastDealClosedAt: now,
        updatedAt: now,
      };
      delete (updatedPartner as Record<string, unknown>).id;
      tx.set(partnerRef, sanitizeFirestoreData(updatedPartner));

      // Keep meeting linked if provided (snap fetched before writes)
      if (finalDealData.meetingId && mtgSnap && mtgSnap.exists()) {
        const mtgData = mtgSnap.data() as Omit<PartnerMeeting, 'id'>;
        tx.set(
          doc(db, 'partner_meetings', finalDealData.meetingId),
          sanitizeFirestoreData({
            ...mtgData,
            status: 'completed',
            linkedDealId: dealId,
            updatedAt: now,
          })
        );
      }

      void referrerSnapData;
      void inviteeAlreadyEarnedReferral;

      processedSummary = {
        deal: { id: dealId, ...finalDealData },
        baseCommission,
        boostCommission,
        boostTypeApplied,
        referralCommission: 0,
        missionReward: 0,
        appliedToRecovery,
        recoveredTier,
        upgradedToTier,
      };
    });

    // Post-transaction referral commission (10% over invitee's generated commission, 12m, max 100€ cumulative per invitee)
    if (
      input.status === 'won' &&
      partnerSnapshotForMissions &&
      (partnerSnapshotForMissions as Partner).referredByPartnerId &&
      config.referrals.enabled
    ) {
      const invitee = partnerSnapshotForMissions as Partner;
      const withinWindow =
        !invitee.referralWindowEndsAt ||
        new Date(invitee.referralWindowEndsAt).getTime() >= Date.now();
      const baseForReferral = round2(processedSummary.baseCommission + processedSummary.boostCommission);

      if (withinWindow && baseForReferral > 0 && invitee.referredByPartnerId) {
        const prevRefSnap = await getDocs(
          query(
            collection(db, 'partner_commissions'),
            where('source', '==', 'referral'),
            where('sourcePartnerId', '==', invitee.id),
            limit(200)
          )
        );
        const earnedSoFar = prevRefSnap.docs.reduce((acc, d) => {
          const c = d.data() as PartnerCommission;
          return c.status === 'voided' ? acc : acc + (c.amount || 0);
        }, 0);
        const remainingCap = Math.max(0, round2(config.referrals.maxRewardPerInvitee - earnedSoFar));
        const rawReward = round2((baseForReferral * config.referrals.commissionPercent) / 100);
        const referralReward = Math.min(rawReward, remainingCap);

        if (referralReward > 0) {
          const referrerRef = doc(db, 'partners', invitee.referredByPartnerId);
          let referrerEmailInfo: { id: string; name: string; email: string; balance: number } | null = null;
          await runTransaction(db, async (tx) => {
            const refSnap = await tx.get(referrerRef);
            if (!refSnap.exists()) return;
            const rf = refSnap.data() as Omit<Partner, 'id'>;
            const nextRefBalance = round2((rf.availableBalance || 0) + referralReward);
            const commId = makeDocId('com');
            tx.set(
              doc(db, 'partner_commissions', commId),
              sanitizeFirestoreData({
                partnerId: refSnap.id,
                partnerName: rf.name,
                dealId,
                sourcePartnerId: invitee.id,
                source: 'referral',
                baseAmount: baseForReferral,
                ratePercent: config.referrals.commissionPercent,
                amount: referralReward,
                status: 'pending',
                description: `Convite (${config.referrals.commissionPercent}%) sobre comissão de ${invitee.name} (limite ${config.referrals.maxRewardPerInvitee}€)`,
                isManualCorrection: false,
                createdAt: now,
                updatedAt: now,
              })
            );
            tx.set(
              referrerRef,
              sanitizeFirestoreData({
                ...rf,
                availableBalance: nextRefBalance,
                totalCommissionsGenerated: round2((rf.totalCommissionsGenerated || 0) + referralReward),
                updatedAt: now,
              })
            );
            referrerEmailInfo = {
              id: refSnap.id,
              name: rf.name,
              email: rf.email,
              balance: nextRefBalance,
            };
          });
          processedSummary.referralCommission = referralReward;

          if (referrerEmailInfo) {
            const rfInfo = referrerEmailInfo as { id: string; name: string; email: string; balance: number };
            await sendPartnerLifecycleEmail({
              partnerId: rfInfo.id,
              partnerName: rfInfo.name,
              partnerEmail: rfInfo.email,
              tag: 'Comissão de Convite',
              title: `Recebeu ${formatEUR(referralReward)} de comissão de convite`,
              message: [
                `Olá ${rfInfo.name},`,
                '',
                `O parceiro que convidou (${invitee.name}) fechou um negócio e gerou uma comissão de convite de ${formatEUR(referralReward)} (${config.referrals.commissionPercent}%) para si.`,
                '',
                `• Saldo disponível atual: ${formatEUR(rfInfo.balance)}`,
                '',
                `O seu saldo está disponível para levantamento. Basta contactar-nos por email (${VELA_CONTACT_EMAIL}) ou WhatsApp (${VELA_CONTACT_WHATSAPP}).`,
              ].join('\n'),
            });
          }
        }
      }
    }

    // Post-transaction mission evaluation
    if (input.status === 'won' && partnerSnapshotForMissions) {
      processedSummary.missionReward = await evaluateMissionsForEvent(
        'deal_won',
        dealId,
        partnerSnapshotForMissions,
        {
          service: input.service,
          value: input.value,
          area: input.area,
          channel: input.channel,
          dealId,
        }
      );
    }

    // Automated partner emails when deal is closed (commission + available balance + optional tier update)
    if (input.status === 'won' && partnerSnapshotForMissions) {
      const prevPartner = partnerSnapshotForMissions as Partner;
      const freshSnap = await getDoc(doc(db, 'partners', prevPartner.id)).catch(() => null);
      const freshPartner = freshSnap?.exists()
        ? ({ id: freshSnap.id, ...(freshSnap.data() as Omit<Partner, 'id'>) } as Partner)
        : prevPartner;

      const totalEarnedNow = round2(
        processedSummary.baseCommission +
          processedSummary.boostCommission +
          processedSummary.missionReward
      );
      const summaryLines = [
        `Olá ${freshPartner.name},`,
        '',
        `Boas notícias! O cliente ${input.clientName} (${input.service}) foi fechado com sucesso.`,
        '',
        'Resumo financeiro deste negócio:',
        `• Valor do negócio: ${formatEUR(input.value)}`,
        `• Comissão atribuída: ${formatEUR(processedSummary.baseCommission)}`,
      ];
      if (processedSummary.boostCommission > 0) {
        summaryLines.push(`• Boost aplicado: ${formatEUR(processedSummary.boostCommission)}`);
      }
      if (processedSummary.missionReward > 0) {
        summaryLines.push(`• Recompensa de missão: ${formatEUR(processedSummary.missionReward)}`);
      }
      if (totalEarnedNow !== processedSummary.baseCommission) {
        summaryLines.push(`• Total ganho neste negócio: ${formatEUR(totalEarnedNow)}`);
      }
      summaryLines.push(`• Saldo disponível atual: ${formatEUR(freshPartner.availableBalance || 0)}`);

      if ((freshPartner.availableBalance || 0) > 0) {
        summaryLines.push(
          '',
          `O seu saldo de ${formatEUR(freshPartner.availableBalance || 0)} está agora disponível para levantamento! Para solicitar o levantamento, basta contactar-nos através de email (${VELA_CONTACT_EMAIL}) ou WhatsApp (${VELA_CONTACT_WHATSAPP}).`
        );
      }

      if (processedSummary.upgradedToTier) {
        const nextBenefits = getTierBenefitsText(processedSummary.upgradedToTier, config);
        summaryLines.push(
          '',
          `Parabéns! Também subiu de nível: ${prevPartner.tier} → ${processedSummary.upgradedToTier} (nova comissão: ${nextBenefits.rate} · teto máximo: ${nextBenefits.cap}).`
        );
      } else if (processedSummary.recoveredTier) {
        const nextBenefits = getTierBenefitsText(freshPartner.tier, config);
        summaryLines.push(
          '',
          `Parabéns! Recuperou o nível ${freshPartner.tier} (comissão: ${nextBenefits.rate} · teto máximo: ${nextBenefits.cap}).`
        );
      }

      const dealEmailRes = await sendPartnerLifecycleEmail({
        partnerId: freshPartner.id,
        partnerName: freshPartner.name,
        partnerEmail: freshPartner.email,
        tag: 'Negócio Fechado',
        title:
          totalEarnedNow > 0
            ? `Cliente fechado! Ganhou ${formatEUR(totalEarnedNow)} de comissão`
            : `Cliente fechado: ${input.clientName}`,
        message: summaryLines.join('\n'),
      });
      processedSummary.emailStatus = dealEmailRes.status;

      // Also send a dedicated tier update email when the partner upgrades or recovers a tier
      if (processedSummary.upgradedToTier) {
        await sendTierUpdateLifecycleEmail({
          partnerId: freshPartner.id,
          partnerName: freshPartner.name,
          partnerEmail: freshPartner.email,
          previousTier: prevPartner.tier,
          newTier: processedSummary.upgradedToTier,
          config,
          changeLabel: 'subida automática de nível',
          reason: `Progresso alcançado com o fecho do cliente ${input.clientName}.`,
        });
      } else if (processedSummary.recoveredTier && freshPartner.tier !== prevPartner.tier) {
        await sendTierUpdateLifecycleEmail({
          partnerId: freshPartner.id,
          partnerName: freshPartner.name,
          partnerEmail: freshPartner.email,
          previousTier: prevPartner.tier,
          newTier: freshPartner.tier,
          config,
          changeLabel: 'nível recuperado',
          reason: `Meta de recuperação concluída com o fecho do cliente ${input.clientName}.`,
        });
      }
    }

    await logAudit({
      action: input.status === 'won' ? 'Fechar e processar negócio' : 'Registar/atualizar negócio',
      entityType: 'partner_deals',
      entityId: dealId,
      entityLabel: `${input.clientName} (${input.service})`,
      afterSummary:
        input.status === 'won'
          ? `Valor: ${input.value}€ · Comissão: ${processedSummary.baseCommission}€ · Boost: ${processedSummary.boostCommission}€ (${processedSummary.boostTypeApplied}) · Convite: ${processedSummary.referralCommission}€ · Missões: ${processedSummary.missionReward}€`
          : `Estado: ${input.status} · Valor: ${input.value}€`,
    });

    return processedSummary;
  } catch (err) {
    if (err instanceof Error && (err.message.includes('duplicação') || err.message.includes('contabilizado') || err.message.includes('Parceiro'))) {
      throw err;
    }
    handlePartnersFirestoreError(err, OperationType.WRITE, `partner_deals/${dealId}`);
  }
}

export async function reassignDealPartner(
  deal: PartnerDeal,
  newPartner: Partner,
  reason: string
): Promise<void> {
  const merged = sanitizeFirestoreData({
    ...deal,
    partnerId: newPartner.id,
    partnerName: newPartner.name,
    updatedAt: new Date().toISOString(),
  });
  delete (merged as Record<string, unknown>).id;
  try {
    await setDoc(doc(db, 'partner_deals', deal.id), merged);
    await logAudit({
      action: 'Corrigir associação de negócio a parceiro',
      entityType: 'partner_deals',
      entityId: deal.id,
      entityLabel: deal.clientName,
      reason,
      beforeSummary: `Parceiro: ${deal.partnerName || deal.partnerId}`,
      afterSummary: `Parceiro: ${newPartner.name}`,
    });
  } catch (err) {
    handlePartnersFirestoreError(err, OperationType.UPDATE, `partner_deals/${deal.id}`);
  }
}

// --- Commissions & Payouts ---

export async function updateCommissionStatus(
  commission: PartnerCommission,
  newStatus: CommissionStatus,
  reason?: string
): Promise<void> {
  const now = new Date().toISOString();
  const commRef = doc(db, 'partner_commissions', commission.id);
  const partnerRef = doc(db, 'partners', commission.partnerId);

  try {
    await runTransaction(db, async (tx) => {
      const [cSnap, pSnap] = await Promise.all([tx.get(commRef), tx.get(partnerRef)]);
      if (!cSnap.exists() || !pSnap.exists()) throw new Error('Comissão ou parceiro não encontrado.');

      const cur = cSnap.data() as Omit<PartnerCommission, 'id'>;
      const partner = pSnap.data() as Omit<Partner, 'id'>;

      let nextBalance = partner.availableBalance || 0;
      let nextGenerated = partner.totalCommissionsGenerated || 0;
      let nextPaid = partner.totalCommissionsPaid || 0;

      // Voiding removes from balance/generated
      if (newStatus === 'voided' && cur.status !== 'voided') {
        if (cur.status === 'paid') {
          nextPaid = round2(nextPaid - cur.amount);
        } else {
          nextBalance = round2(nextBalance - cur.amount);
        }
        nextGenerated = round2(nextGenerated - cur.amount);
      }

      // Paying moves from available balance to paid
      if (newStatus === 'paid' && cur.status !== 'paid') {
        if (cur.status !== 'voided') {
          nextBalance = round2(nextBalance - cur.amount);
        }
        nextPaid = round2(nextPaid + cur.amount);
      }

      tx.set(
        commRef,
        sanitizeFirestoreData({
          ...cur,
          status: newStatus,
          paidAt: newStatus === 'paid' ? now : cur.paidAt,
          correctionReason: reason?.trim().slice(0, 500) || cur.correctionReason,
          updatedAt: now,
        })
      );

      tx.set(
        partnerRef,
        sanitizeFirestoreData({
          ...partner,
          availableBalance: nextBalance,
          totalCommissionsGenerated: nextGenerated,
          totalCommissionsPaid: nextPaid,
          updatedAt: now,
        })
      );
    });

    await logAudit({
      action: `Alterar estado de comissão para ${newStatus}`,
      entityType: 'partner_commissions',
      entityId: commission.id,
      entityLabel: commission.partnerName || commission.partnerId,
      reason,
      beforeSummary: `Estado: ${commission.status} · Valor: ${commission.amount}€`,
      afterSummary: `Estado: ${newStatus} · Valor: ${commission.amount}€`,
    });
  } catch (err) {
    handlePartnersFirestoreError(err, OperationType.UPDATE, `partner_commissions/${commission.id}`);
  }
}

export async function createManualCommissionAdjustment(
  partner: Partner,
  amount: number,
  description: string,
  reason: string
): Promise<LifecycleEmailStatus> {
  const now = new Date().toISOString();
  const commId = makeDocId('com');
  const rounded = round2(amount);
  if (!Number.isFinite(rounded) || rounded === 0) {
    throw new Error('O valor do ajuste deve ser diferente de 0.');
  }

  let nextBalanceAfter = round2((partner.availableBalance || 0) + rounded);

  try {
    await runTransaction(db, async (tx) => {
      const pRef = doc(db, 'partners', partner.id);
      const pSnap = await tx.get(pRef);
      if (!pSnap.exists()) throw new Error('Parceiro não encontrado.');
      const cur = pSnap.data() as Omit<Partner, 'id'>;
      nextBalanceAfter = round2((cur.availableBalance || 0) + rounded);

      tx.set(
        doc(db, 'partner_commissions', commId),
        sanitizeFirestoreData({
          partnerId: partner.id,
          partnerName: cur.name,
          source: 'manual_adjustment',
          baseAmount: 0,
          ratePercent: 0,
          amount: rounded,
          status: 'approved',
          description: description.trim().slice(0, 400),
          isManualCorrection: true,
          correctionReason: reason.trim().slice(0, 500),
          createdAt: now,
          updatedAt: now,
        })
      );

      tx.set(
        pRef,
        sanitizeFirestoreData({
          ...cur,
          availableBalance: nextBalanceAfter,
          totalCommissionsGenerated: round2((cur.totalCommissionsGenerated || 0) + rounded),
          updatedAt: now,
        })
      );
    });

    await logAudit({
      action: 'Correção manual de comissão / saldo',
      entityType: 'partner_commissions',
      entityId: commId,
      entityLabel: partner.name,
      reason,
      beforeSummary: `Saldo anterior: ${partner.availableBalance}€`,
      afterSummary: `Ajuste: ${rounded > 0 ? '+' : ''}${rounded}€ · ${description}`,
    });

    if (rounded > 0 && partner.email) {
      const res = await sendPartnerLifecycleEmail({
        partnerId: partner.id,
        partnerName: partner.name,
        partnerEmail: partner.email,
        tag: 'Comissão Atribuída',
        title: `Recebeu uma comissão de ${formatEUR(rounded)}`,
        message: [
          `Olá ${partner.name},`,
          '',
          `Foi creditado um valor de ${formatEUR(rounded)} na sua conta Vela Partners.`,
          '',
          `• Descrição: ${description.trim()}`,
          `• Saldo disponível atual: ${formatEUR(nextBalanceAfter)}`,
          '',
          `O seu saldo está disponível para levantamento. Basta contactar-nos por email (${VELA_CONTACT_EMAIL}) ou WhatsApp (${VELA_CONTACT_WHATSAPP}).`,
        ].join('\n'),
      });
      return res.status;
    }
    return 'skipped';
  } catch (err) {
    handlePartnersFirestoreError(err, OperationType.CREATE, `partner_commissions/${commId}`);
  }
}

export async function recordPartnerPayout(
  partner: Partner,
  commissionIds: string[],
  amount: number,
  method: string,
  reference: string,
  notes?: string
): Promise<void> {
  const now = new Date().toISOString();
  const payoutId = makeDocId('pay');
  const actor = getActor();
  const roundedAmount = round2(amount);
  if (roundedAmount <= 0) throw new Error('O valor do pagamento tem de ser superior a zero.');

  try {
    await runTransaction(db, async (tx) => {
      const pRef = doc(db, 'partners', partner.id);
      const pSnap = await tx.get(pRef);
      if (!pSnap.exists()) throw new Error('Parceiro não encontrado.');
      const curPartner = pSnap.data() as Omit<Partner, 'id'>;

      const commSnaps = await Promise.all(
        commissionIds.map((cid) => tx.get(doc(db, 'partner_commissions', cid)))
      );

      tx.set(
        doc(db, 'partner_payouts', payoutId),
        sanitizeFirestoreData({
          partnerId: partner.id,
          partnerName: curPartner.name,
          amount: roundedAmount,
          commissionIds: commissionIds.slice(0, 100),
          method: method.trim().slice(0, 60),
          reference: reference.trim().slice(0, 120),
          notes: notes?.trim().slice(0, 500),
          paidAt: now,
          processedBy: actor.email.slice(0, 120),
          createdAt: now,
        })
      );

      for (const cs of commSnaps) {
        if (!cs.exists()) continue;
        const cData = cs.data() as Omit<PartnerCommission, 'id'>;
        tx.set(
          doc(db, 'partner_commissions', cs.id),
          sanitizeFirestoreData({
            ...cData,
            status: 'paid',
            payoutId,
            paidAt: now,
            updatedAt: now,
          })
        );
      }

      tx.set(
        pRef,
        sanitizeFirestoreData({
          ...curPartner,
          availableBalance: round2((curPartner.availableBalance || 0) - roundedAmount),
          totalCommissionsPaid: round2((curPartner.totalCommissionsPaid || 0) + roundedAmount),
          updatedAt: now,
        })
      );
    });

    await logAudit({
      action: 'Registar pagamento a parceiro',
      entityType: 'partner_payouts',
      entityId: payoutId,
      entityLabel: partner.name,
      afterSummary: `Valor: ${roundedAmount}€ · Método: ${method} · Ref: ${reference || '—'} · ${commissionIds.length} comissões`,
    });
  } catch (err) {
    handlePartnersFirestoreError(err, OperationType.CREATE, `partner_payouts/${payoutId}`);
  }
}

// --- Missions CRUD ---

export async function saveMission(
  mission: Partial<PartnerMission> & { title: string },
  existingId?: string
): Promise<string> {
  const now = new Date().toISOString();
  const id = existingId || makeDocId('mis');
  const existing = existingId ? await getDoc(doc(db, 'partner_missions', existingId)) : null;
  const prev = existing?.exists() ? (existing.data() as Omit<PartnerMission, 'id'>) : null;

  const data: Omit<PartnerMission, 'id'> = {
    title: mission.title.trim().slice(0, 140),
    description: mission.description?.trim().slice(0, 1500),
    status: mission.status || prev?.status || 'active',
    triggerType: mission.triggerType || prev?.triggerType || 'deal_won',
    rewardAmount: Math.max(0, round2(mission.rewardAmount ?? prev?.rewardAmount ?? 0)),
    rewardDescription: mission.rewardDescription?.trim().slice(0, 300),
    targetCount: Math.max(1, Math.round(mission.targetCount ?? prev?.targetCount ?? 1)),
    maxSlots: Math.max(0, Math.round(mission.maxSlots ?? prev?.maxSlots ?? 0)),
    claimedSlots: prev?.claimedSlots ?? 0,
    repeatable: Boolean(mission.repeatable ?? prev?.repeatable ?? false),
    startsAt: mission.startsAt || undefined,
    endsAt: mission.endsAt || undefined,
    eligibilityService: mission.eligibilityService || undefined,
    eligibilityMinDealValue: mission.eligibilityMinDealValue ?? 0,
    eligibilityArea: mission.eligibilityArea?.trim() || undefined,
    eligibilityChannel: mission.eligibilityChannel || undefined,
    exclusiveTiers: mission.exclusiveTiers?.length ? mission.exclusiveTiers : undefined,
    exclusivePartnerIds: mission.exclusivePartnerIds?.length ? mission.exclusivePartnerIds : undefined,
    onlyFounding: Boolean(mission.onlyFounding),
    createdAt: prev?.createdAt || now,
    updatedAt: now,
  };

  try {
    await setDoc(doc(db, 'partner_missions', id), sanitizeFirestoreData(data));
    await logAudit({
      action: existingId ? 'Editar missão Vela' : 'Criar missão Vela',
      entityType: 'partner_missions',
      entityId: id,
      entityLabel: data.title,
      afterSummary: `Estado: ${data.status} · Gatilho: ${data.triggerType} · Recompensa: ${data.rewardAmount}€ · Vagas: ${data.maxSlots || 'ilimitadas'}`,
    });
    return id;
  } catch (err) {
    handlePartnersFirestoreError(err, OperationType.WRITE, `partner_missions/${id}`);
  }
}

export async function deleteMission(mission: PartnerMission): Promise<void> {
  try {
    await deleteDoc(doc(db, 'partner_missions', mission.id));
    await logAudit({
      action: 'Eliminar missão Vela',
      entityType: 'partner_missions',
      entityId: mission.id,
      entityLabel: mission.title,
    });
  } catch (err) {
    handlePartnersFirestoreError(err, OperationType.DELETE, `partner_missions/${mission.id}`);
  }
}

// --- Toolkit CRUD ---

export async function saveToolkitItem(
  item: Partial<PartnerToolkitItem> & { title: string },
  existingId?: string
): Promise<string> {
  const now = new Date().toISOString();
  const id = existingId || makeDocId('tkt');
  const existing = existingId ? await getDoc(doc(db, 'partner_toolkit_items', existingId)) : null;
  const prev = existing?.exists() ? (existing.data() as Omit<PartnerToolkitItem, 'id'>) : null;

  const data: Omit<PartnerToolkitItem, 'id'> = {
    title: item.title.trim().slice(0, 140),
    category: item.category || prev?.category || 'document',
    description: item.description?.trim().slice(0, 600),
    content: item.content?.trim().slice(0, 4000),
    url: item.url?.trim().slice(0, 500),
    sortOrder: Number.isFinite(Number(item.sortOrder)) ? Number(item.sortOrder) : prev?.sortOrder ?? 10,
    active: item.active ?? prev?.active ?? true,
    createdAt: prev?.createdAt || now,
    updatedAt: now,
  };

  try {
    await setDoc(doc(db, 'partner_toolkit_items', id), sanitizeFirestoreData(data));
    await logAudit({
      action: existingId ? 'Atualizar material do Toolkit' : 'Adicionar material ao Toolkit',
      entityType: 'partner_toolkit_items',
      entityId: id,
      entityLabel: data.title,
      afterSummary: `Categoria: ${data.category} · Ativo: ${data.active ? 'Sim' : 'Não'}`,
    });
    return id;
  } catch (err) {
    handlePartnersFirestoreError(err, OperationType.WRITE, `partner_toolkit_items/${id}`);
  }
}

export async function deleteToolkitItem(item: PartnerToolkitItem): Promise<void> {
  try {
    await deleteDoc(doc(db, 'partner_toolkit_items', item.id));
    await logAudit({
      action: 'Remover material do Toolkit',
      entityType: 'partner_toolkit_items',
      entityId: item.id,
      entityLabel: item.title,
    });
  } catch (err) {
    handlePartnersFirestoreError(err, OperationType.DELETE, `partner_toolkit_items/${item.id}`);
  }
}

// --- Notifications & SMTP Email ---

export async function checkPartnersEmailStatus(): Promise<{ configured: boolean; from?: string }> {
  try {
    const idToken = await auth.currentUser?.getIdToken();
    if (!idToken) return { configured: false };
    const resp = await fetch('/api/partners/email-status', {
      headers: { Authorization: `Bearer ${idToken}` },
    });
    if (!resp.ok) return { configured: false };
    const json = await resp.json();
    return { configured: Boolean(json?.configured), from: json?.from };
  } catch {
    return { configured: false };
  }
}

export async function sendPartnerNotification(
  input: {
    title: string;
    message: string;
    kind: NotificationKind;
    audienceType: NotificationAudience;
    targetTier?: PartnerTier;
    targetPartnerIds?: string[];
    channels: NotificationChannel;
  },
  recipients: Partner[]
): Promise<PartnerNotification> {
  const now = new Date().toISOString();
  const id = makeDocId('ntf');
  const actor = getActor();

  let emailStatus: PartnerNotification['emailStatus'] = 'skipped';
  let emailError: string | undefined;

  if (input.channels === 'email' || input.channels === 'both') {
    try {
      const idToken = await auth.currentUser?.getIdToken();
      const emails = recipients.map((p) => p.email).filter(Boolean);
      const resp = await fetch('/api/partners/notifications/send-email', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          ...(idToken ? { Authorization: `Bearer ${idToken}` } : {}),
        },
        body: JSON.stringify({
          recipients: emails,
          title: input.title,
          message: input.message,
          kind: input.kind,
        }),
      });
      const json = await resp.json().catch(() => ({}));
      if (!resp.ok) {
        emailStatus = 'failed';
        emailError = json?.error || 'Erro ao comunicar com o servidor SMTP.';
      } else {
        emailStatus = json?.status || 'sent';
        if (json?.error) emailError = String(json.error).slice(0, 400);
      }
    } catch (err: any) {
      emailStatus = 'failed';
      emailError = String(err?.message || 'Falha de rede ao enviar emails.').slice(0, 400);
    }
  }

  const data: Omit<PartnerNotification, 'id'> = {
    title: input.title.trim().slice(0, 160),
    message: input.message.trim().slice(0, 4000),
    kind: input.kind,
    audienceType: input.audienceType,
    targetTier: input.audienceType === 'tier' ? input.targetTier : undefined,
    targetPartnerIds:
      input.audienceType === 'individual' && input.targetPartnerIds?.length
        ? input.targetPartnerIds.slice(0, 150)
        : undefined,
    recipientCount: recipients.length,
    channels: input.channels,
    emailStatus,
    emailError,
    sentBy: actor.email.slice(0, 160),
    createdAt: now,
  };

  try {
    await setDoc(doc(db, 'partner_notifications', id), sanitizeFirestoreData(data));
    await logAudit({
      action: 'Enviar comunicação a parceiros',
      entityType: 'partner_notifications',
      entityId: id,
      entityLabel: data.title,
      afterSummary: `Audiência: ${data.audienceType} (${data.recipientCount} destinatários) · Canais: ${data.channels} · Email: ${emailStatus}`,
    });
    return { id, ...data };
  } catch (err) {
    handlePartnersFirestoreError(err, OperationType.CREATE, `partner_notifications/${id}`);
  }
}

export async function retryPartnerNotificationEmail(
  notification: PartnerNotification,
  recipients: Partner[]
): Promise<{ emailStatus: PartnerNotification['emailStatus']; emailError?: string }> {
  const emails = Array.from(
    new Set(
      recipients
        .map((p) => String(p.email || '').trim().toLowerCase())
        .filter(Boolean)
    )
  );
  if (emails.length === 0) {
    throw new Error('Nenhum destinatário com email válido encontrado para reenviar.');
  }

  let emailStatus: PartnerNotification['emailStatus'] = 'failed';
  let emailError: string | undefined;

  try {
    const idToken = await auth.currentUser?.getIdToken();
    const resp = await fetch('/api/partners/notifications/send-email', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        ...(idToken ? { Authorization: `Bearer ${idToken}` } : {}),
      },
      body: JSON.stringify({
        recipients: emails,
        title: notification.title.slice(0, 160),
        message: notification.message.slice(0, 4000),
        kind: notification.kind,
      }),
    });
    const json = await resp.json().catch(() => ({}));
    if (!resp.ok) {
      emailStatus = 'failed';
      emailError = String(json?.error || 'Erro ao comunicar com o servidor SMTP.').slice(0, 400);
    } else {
      emailStatus = (json?.status as PartnerNotification['emailStatus']) || 'sent';
      if (json?.error) emailError = String(json.error).slice(0, 400);
    }
  } catch (err: any) {
    emailStatus = 'failed';
    emailError = String(err?.message || 'Falha de rede ao reenviar emails.').slice(0, 400);
  }

  try {
    await updateDoc(doc(db, 'partner_notifications', notification.id), {
      emailStatus,
      emailError: emailError ? emailError.slice(0, 400) : deleteField(),
    });
    await logAudit({
      action: 'Reenviar email de notificação',
      entityType: 'partner_notifications',
      entityId: notification.id,
      entityLabel: notification.title,
      afterSummary: `Destinatários: ${emails.length} · Estado: ${emailStatus}`,
    });
    return { emailStatus, emailError };
  } catch (err) {
    handlePartnersFirestoreError(
      err,
      OperationType.UPDATE,
      `partner_notifications/${notification.id}`
    );
  }
}

export async function deletePartnerNotification(
  notification: PartnerNotification
): Promise<void> {
  try {
    await deleteDoc(doc(db, 'partner_notifications', notification.id));
    await logAudit({
      action: 'Excluir notificação',
      entityType: 'partner_notifications',
      entityId: notification.id,
      entityLabel: notification.title,
      beforeSummary: `Estado email: ${notification.emailStatus || '—'} · Destinatários: ${notification.recipientCount}`,
    });
  } catch (err) {
    handlePartnersFirestoreError(
      err,
      OperationType.DELETE,
      `partner_notifications/${notification.id}`
    );
  }
}

// --- Site Webhook Inbox Sync (agencia-vela.com -> Firestore via Verified Admin) ---

export async function fetchWebhookInbox(): Promise<{
  configured: boolean;
  items: WebhookInboxItem[];
}> {
  if (!auth.currentUser) {
    return { configured: false, items: [] };
  }
  const idToken = await auth.currentUser.getIdToken();
  const resp = await fetch('/api/partners/webhook/inbox', {
    headers: { Authorization: `Bearer ${idToken}` },
  });
  const json = await resp.json().catch(() => ({}));
  if (!resp.ok) {
    throw new Error(json?.error || 'Não foi possível carregar a fila do site.');
  }
  return {
    configured: Boolean(json.configured),
    items: Array.isArray(json.items) ? (json.items as WebhookInboxItem[]) : [],
  };
}

export async function ackWebhookInboxItem(
  id: string,
  status: 'synced' | 'unmatched' | 'ignored',
  linkedEntityId?: string,
  note?: string
): Promise<WebhookInboxItem | null> {
  if (!auth.currentUser) return null;
  const idToken = await auth.currentUser.getIdToken();
  const resp = await fetch('/api/partners/webhook/inbox/ack', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${idToken}`,
    },
    body: JSON.stringify({ id, status, linkedEntityId, note }),
  });
  const json = await resp.json().catch(() => ({}));
  if (!resp.ok) {
    throw new Error(json?.error || 'Erro ao atualizar estado do evento do site.');
  }
  return (json.item as WebhookInboxItem) || null;
}

export interface WebhookSyncSummary {
  configured: boolean;
  importedPartners: number;
  importedMeetings: number;
  unmatchedMeetings: number;
  skippedDuplicates: number;
  items: WebhookInboxItem[];
}

export async function syncWebhookInboxItems(params: {
  partners: Partner[];
  meetings: PartnerMeeting[];
  config: PartnerConfig;
}): Promise<WebhookSyncSummary> {
  const { configured, items } = await fetchWebhookInbox();
  const workingPartners = [...params.partners];
  const workingMeetings = [...params.meetings];
  const nextItems = [...items];

  let importedPartners = 0;
  let importedMeetings = 0;
  let unmatchedMeetings = 0;
  let skippedDuplicates = 0;

  const updateLocalItem = (updated: WebhookInboxItem | null) => {
    if (!updated) return;
    const idx = nextItems.findIndex((i) => i.id === updated.id);
    if (idx !== -1) nextItems[idx] = updated;
  };

  // 1) Process pending partners first so meetings from the same batch match right away
  const pendingPartners = items.filter((i) => i.kind === 'partner' && i.status === 'pending');
  for (const item of pendingPartners) {
    const p = item.payload;
    const code = (p.referralCode || '').trim();
    const codeLower = code.toLowerCase();
    const emailLower = (p.email || '').trim().toLowerCase();

    const existing = workingPartners.find(
      (x) =>
        x.referralCode.toLowerCase() === codeLower ||
        x.email.toLowerCase() === emailLower
    );

    if (existing) {
      skippedDuplicates += 1;
      const acked = await ackWebhookInboxItem(
        item.id,
        'synced',
        existing.id,
        'Parceiro já existente no CRM (duplicado evitado)'
      );
      updateLocalItem(acked);
      continue;
    }

    const inviter = p.referredByCode
      ? workingPartners.find(
          (x) => x.referralCode.toLowerCase() === p.referredByCode.trim().toLowerCase()
        )
      : undefined;

    const created = await createPartner(
      {
        name: p.name || 'Parceiro do Site',
        email: emailLower,
        phone: p.phone,
        company: p.company,
        area: p.area,
        acquisitionSource: p.acquisitionSource,
        acquisitionSourceOther: p.acquisitionSourceOther,
        notes: p.notes
          ? `[Origem: agencia-vela.com] ${p.notes}`
          : '[Origem: agencia-vela.com]',
        tier: 'Standard',
        isFounding: false,
        referredByPartnerId: inviter?.id,
        referralCode: code,
      },
      params.config,
      workingPartners.filter((x) => x.isFounding).length
    );

    workingPartners.push(created);
    importedPartners += 1;
    const acked = await ackWebhookInboxItem(item.id, 'synced', created.id);
    updateLocalItem(acked);
  }

  // 2) Process pending & unmatched meetings (retry unmatched automatically in case partner arrived)
  const candidateMeetings = items.filter(
    (i) => i.kind === 'meeting' && (i.status === 'pending' || i.status === 'unmatched')
  );

  for (const item of candidateMeetings) {
    const m = item.payload;
    const refLower = (m.referralCode || '').trim().toLowerCase();
    const matchedPartner = workingPartners.find(
      (x) => x.referralCode.toLowerCase() === refLower
    );

    if (!matchedPartner) {
      if (item.status !== 'unmatched') {
        const acked = await ackWebhookInboxItem(
          item.id,
          'unmatched',
          undefined,
          `Código "${m.referralCode}" sem parceiro correspondente no CRM`
        );
        updateLocalItem(acked);
      }
      unmatchedMeetings += 1;
      continue;
    }

    const deterministicId = `mtg_ext_${item.id.replace(/[^A-Za-z0-9_-]/g, '_').slice(0, 100)}`;
    const alreadyExists = workingMeetings.some(
      (x) =>
        x.id === deterministicId ||
        (m.calendarEventId && (x.notes || '').includes(m.calendarEventId))
    );

    if (!alreadyExists) {
      const existingSnap = await getDoc(doc(db, 'partner_meetings', deterministicId));
      if (existingSnap.exists()) {
        skippedDuplicates += 1;
        const acked = await ackWebhookInboxItem(
          item.id,
          'synced',
          deterministicId,
          'Reunião já existente no CRM (duplicado evitado)'
        );
        updateLocalItem(acked);
        continue;
      }
    } else {
      skippedDuplicates += 1;
      const acked = await ackWebhookInboxItem(
        item.id,
        'synced',
        deterministicId,
        'Reunião já existente no CRM (duplicado evitado)'
      );
      updateLocalItem(acked);
      continue;
    }

    const noteParts: string[] = [`[Origem: agencia-vela.com · ref=${m.referralCode}]`];
    if (m.calendarEventId) noteParts.push(`[ID Calendário: ${m.calendarEventId}]`);
    if (m.notes) noteParts.push(m.notes);

    const { meeting } = await createPartnerMeeting(
      {
        customId: deterministicId,
        partnerId: matchedPartner.id,
        partnerName: matchedPartner.name,
        clientName: m.clientName || 'Cliente agendado',
        clientContact: m.clientContact,
        service: m.service,
        area: m.area,
        channel: m.channel || 'Link de Parceiro (Site)',
        scheduledAt: m.scheduledAt || item.receivedAt,
        notes: noteParts.join('\n'),
      },
      matchedPartner
    );

    workingMeetings.push(meeting);
    importedMeetings += 1;
    const acked = await ackWebhookInboxItem(item.id, 'synced', meeting.id);
    updateLocalItem(acked);
  }

  return {
    configured,
    importedPartners,
    importedMeetings,
    unmatchedMeetings,
    skippedDuplicates,
    items: nextItems,
  };
}

export async function linkUnmatchedMeetingToPartner(
  item: WebhookInboxItem,
  partner: Partner
): Promise<PartnerMeeting> {
  const m = item.payload;
  const deterministicId = `mtg_ext_${item.id.replace(/[^A-Za-z0-9_-]/g, '_').slice(0, 100)}`;
  const noteParts: string[] = [`[Origem: agencia-vela.com · ref=${m.referralCode || 'manual'}]`];
  if (m.calendarEventId) noteParts.push(`[ID Calendário: ${m.calendarEventId}]`);
  if (m.notes) noteParts.push(m.notes);

  const { meeting } = await createPartnerMeeting(
    {
      customId: deterministicId,
      partnerId: partner.id,
      partnerName: partner.name,
      clientName: m.clientName || 'Cliente agendado',
      clientContact: m.clientContact,
      service: m.service,
      area: m.area,
      channel: m.channel || 'Link de Parceiro (Site)',
      scheduledAt: m.scheduledAt || item.receivedAt,
      notes: noteParts.join('\n'),
    },
    partner
  );

  await ackWebhookInboxItem(
    item.id,
    'synced',
    meeting.id,
    `Associada manualmente a ${partner.name}`
  );
  return meeting;
}

