export type PartnerStatus = 'active' | 'inactive' | 'suspended' | 'banned';
export type PartnerTier = 'Standard' | 'Bronze' | 'Silver' | 'Gold' | 'Elite';
export type BoostStatus = 'none' | 'eligible' | 'used' | 'expired' | 'founding_override';
export type BoostKind = 'none' | 'standard' | 'founding';
export type MeetingStatus = 'scheduled' | 'completed' | 'no_show' | 'cancelled';
export type DealStatus = 'open' | 'won' | 'lost' | 'cancelled';
export type CommissionSource =
  | 'standard'
  | 'first_commission_boost'
  | 'founding_boost'
  | 'mission_reward'
  | 'referral'
  | 'manual_adjustment';
export type CommissionStatus = 'pending' | 'approved' | 'paid' | 'voided';
export type TierChangeType =
  | 'upgrade'
  | 'demotion_inactivity'
  | 'recovery_started'
  | 'recovery_completed'
  | 'manual';
export type MissionStatus = 'draft' | 'active' | 'paused' | 'archived';
export type MissionTriggerType = 'meeting_scheduled' | 'deal_won';
export type ToolkitCategory = 'presentation' | 'document' | 'whatsapp_template' | 'link';
export type NotificationKind = 'mission' | 'campaign' | 'incentive' | 'announcement' | 'direct';
export type NotificationAudience = 'all' | 'tier' | 'founding' | 'individual';
export type NotificationChannel = 'in_app' | 'email' | 'both';
export type NotificationEmailStatus = 'skipped' | 'sent' | 'partial' | 'not_configured' | 'failed';

export const PARTNER_TIERS: PartnerTier[] = ['Standard', 'Bronze', 'Silver', 'Gold', 'Elite'];

export const PARTNER_SERVICES = [
  'Website & Perfil Google',
  'Gestão de Redes Sociais',
  'Tráfego Pago',
  'Identidade Visual & Branding',
  'Consultoria Digital',
  'Automação & CRM',
  'Outro Serviço',
];

export const PARTNER_CHANNELS = [
  'Recomendação Direta',
  'WhatsApp',
  'LinkedIn',
  'Instagram',
  'Networking / Eventos',
  'Email',
  'Outro',
];

export const PARTNER_ACQUISITION_SOURCES = [
  'Instagram',
  'Facebook',
  'LinkedIn',
  'Google/Pesquisa',
  'Recomendação pela IA',
  'Recomendação de um amigo',
  'Equipa da Agência Vela',
  'Sou cliente',
  'Outro',
] as const;

export type PartnerAcquisitionSource = (typeof PARTNER_ACQUISITION_SOURCES)[number];

export interface TierRule {
  tier: PartnerTier;
  commissionPercent: number;
  commissionCapPerDeal: number; // 0 = sem limite
  minProgressionVolume: number; // € acumulados para subir para este nível
  inactivityMonths: number; // meses sem negócio fechado antes de descida (Standard = 0, nunca desce)
  recoveryTargetVolume: number; // € necessários (acumuláveis por vários negócios, sem prazo fixo enquanto ativo) para recuperar o nível
}

export interface FoundingConfig {
  maxSlots: number; // 50
  boostPercentBonus: number; // ex: +5 p.p. na primeira comissão (ou fixo)
  boostFixedBonus: number; // € opcional
  boostValidityDays: number;
  benefitsSummary: string;
}

export interface FirstCommissionBoostConfig {
  enabled: boolean;
  percentBonus: number; // ex: +3 p.p.
  fixedBonus: number;
  validityDays: number;
  minDealValue: number;
  eligibilityDescription: string;
}

export interface ReferralProgramConfig {
  enabled: boolean;
  commissionPercent: number; // 10%
  durationMonths: number; // 12 meses
  maxRewardPerInvitee: number; // 100 € acumulado por convidado
  unlimitedInvites: boolean; // sem limite de convites
}

export interface PartnerConfig {
  id: string;
  tiers: TierRule[];
  founding: FoundingConfig;
  firstCommissionBoost: FirstCommissionBoostConfig;
  referrals: ReferralProgramConfig;
  referralBaseUrl: string;
  updatedAt: string;
  updatedBy?: string;
}

export interface Partner {
  id: string;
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
  status: PartnerStatus;
  statusReason?: string;
  tier: PartnerTier;
  isFounding: boolean;
  foundingSlot?: number;
  foundingJoinedAt?: string;
  foundingBenefitsOverride?: string;
  boostStatus: BoostStatus;
  boostKind?: BoostKind;
  boostExpiresAt?: string;
  boostUsedAt?: string;
  boostDealId?: string;
  referralCode: string;
  referredByPartnerId?: string;
  referralWindowStartAt?: string;
  referralWindowEndsAt?: string;
  totalDealsWon: number;
  totalDealsValue: number;
  progressionVolume: number;
  inRecovery: boolean;
  recoveryTargetVolume: number;
  recoveryAccumulatedVolume: number;
  recoveryPreviousTier?: PartnerTier;
  availableBalance: number;
  totalCommissionsGenerated: number;
  totalCommissionsPaid: number;
  lastDealClosedAt?: string;
  createdAt: string;
  updatedAt: string;
  createdBy?: string;
}

export interface PartnerMeeting {
  id: string;
  partnerId: string;
  partnerName?: string;
  clientName: string;
  clientContact?: string;
  service?: string;
  area?: string;
  channel?: string;
  scheduledAt: string;
  status: MeetingStatus;
  linkedDealId?: string;
  notes?: string;
  createdAt: string;
  updatedAt: string;
}

export interface PartnerDeal {
  id: string;
  dedupKey: string;
  partnerId: string;
  partnerName?: string;
  meetingId?: string;
  clientName: string;
  service: string;
  area?: string;
  channel?: string;
  value: number;
  status: DealStatus;
  processedFinancially: boolean;
  processedAt?: string;
  closedAt?: string;
  appliedToRecovery?: boolean;
  recoveryAmountUsed?: number;
  progressionAmountUsed?: number;
  notes?: string;
  createdAt: string;
  updatedAt: string;
}

export interface PartnerCommission {
  id: string;
  partnerId: string;
  partnerName?: string;
  dealId?: string;
  sourcePartnerId?: string;
  missionId?: string;
  source: CommissionSource;
  baseAmount?: number;
  ratePercent?: number;
  amount: number;
  status: CommissionStatus;
  payoutId?: string;
  description?: string;
  isManualCorrection?: boolean;
  correctionReason?: string;
  createdAt: string;
  updatedAt: string;
  paidAt?: string;
}

export interface PartnerPayout {
  id: string;
  partnerId: string;
  partnerName?: string;
  amount: number;
  commissionIds?: string[];
  method: string;
  reference?: string;
  notes?: string;
  paidAt: string;
  processedBy: string;
  createdAt: string;
}

export interface PartnerTierHistory {
  id: string;
  partnerId: string;
  partnerName?: string;
  previousTier: string;
  newTier: string;
  changeType: TierChangeType;
  reason: string;
  dealId?: string;
  actorEmail: string;
  createdAt: string;
}

export interface PartnerMission {
  id: string;
  title: string;
  description?: string;
  status: MissionStatus;
  triggerType: MissionTriggerType;
  rewardAmount: number;
  rewardDescription?: string;
  targetCount: number;
  maxSlots: number; // 0 = ilimitado
  claimedSlots: number;
  repeatable: boolean;
  startsAt?: string;
  endsAt?: string;
  eligibilityService?: string;
  eligibilityMinDealValue?: number;
  eligibilityArea?: string;
  eligibilityChannel?: string;
  exclusiveTiers?: PartnerTier[];
  exclusivePartnerIds?: string[];
  onlyFounding?: boolean;
  createdAt: string;
  updatedAt: string;
}

export interface PartnerMissionProgress {
  id: string;
  missionId: string;
  missionTitle?: string;
  partnerId: string;
  partnerName?: string;
  currentCount: number;
  completions: number;
  totalRewarded: number;
  status: 'in_progress' | 'completed';
  lastEventId?: string;
  updatedAt: string;
  createdAt: string;
}

export interface PartnerToolkitItem {
  id: string;
  title: string;
  category: ToolkitCategory;
  description?: string;
  content?: string;
  url?: string;
  sortOrder: number;
  active: boolean;
  createdAt: string;
  updatedAt: string;
}

export interface PartnerNotification {
  id: string;
  title: string;
  message: string;
  kind: NotificationKind;
  audienceType: NotificationAudience;
  targetTier?: PartnerTier;
  targetPartnerIds?: string[];
  recipientCount: number;
  channels: NotificationChannel;
  emailStatus?: NotificationEmailStatus;
  emailError?: string;
  sentBy: string;
  createdAt: string;
}

export interface PartnerAuditLog {
  id: string;
  action: string;
  entityType: string;
  entityId: string;
  entityLabel?: string;
  reason?: string;
  beforeSummary?: string;
  afterSummary?: string;
  actorEmail: string;
  actorUid: string;
  createdAt: string;
}

export interface WebhookInboxItem {
  id: string;
  kind: 'partner' | 'meeting';
  status: 'pending' | 'synced' | 'unmatched' | 'ignored';
  receivedAt: string;
  processedAt?: string;
  linkedEntityId?: string;
  note?: string;
  payload: Record<string, string>;
}

export interface WebhookStatusSummary {
  configured: boolean;
  pendingCount: number;
  unmatchedCount: number;
  syncedCount: number;
  totalCount: number;
}

export const DEFAULT_PARTNER_CONFIG: PartnerConfig = {
  id: 'default',
  referralBaseUrl: 'https://agencia-vela.com/agendar?ref=',
  tiers: [
    {
      tier: 'Standard',
      commissionPercent: 10,
      commissionCapPerDeal: 0,
      minProgressionVolume: 0,
      inactivityMonths: 0,
      recoveryTargetVolume: 0,
    },
    {
      tier: 'Bronze',
      commissionPercent: 12,
      commissionCapPerDeal: 0,
      minProgressionVolume: 2000,
      inactivityMonths: 12,
      recoveryTargetVolume: 1000,
    },
    {
      tier: 'Silver',
      commissionPercent: 15,
      commissionCapPerDeal: 0,
      minProgressionVolume: 5000,
      inactivityMonths: 12,
      recoveryTargetVolume: 2500,
    },
    {
      tier: 'Gold',
      commissionPercent: 18,
      commissionCapPerDeal: 0,
      minProgressionVolume: 12000,
      inactivityMonths: 12,
      recoveryTargetVolume: 5000,
    },
    {
      tier: 'Elite',
      commissionPercent: 20,
      commissionCapPerDeal: 0,
      minProgressionVolume: 25000,
      inactivityMonths: 12,
      recoveryTargetVolume: 10000,
    },
  ],
  founding: {
    maxSlots: 50,
    boostPercentBonus: 5,
    boostFixedBonus: 0,
    boostValidityDays: 90,
    benefitsSummary:
      'Estatuto vitalício de fundador (50 vagas), boost exclusivo na primeira comissão, acesso antecipado a missões e suporte prioritário.',
  },
  firstCommissionBoost: {
    enabled: false,
    percentBonus: 3,
    fixedBonus: 0,
    validityDays: 60,
    minDealValue: 0,
    eligibilityDescription:
      'Aplicável à primeira comissão elegível de novos parceiros não-fundadores. Não acumula com o boost exclusivo Founding Partners.',
  },
  referrals: {
    enabled: true,
    commissionPercent: 10,
    durationMonths: 12,
    maxRewardPerInvitee: 100,
    unlimitedInvites: true,
  },
  updatedAt: new Date().toISOString(),
  updatedBy: 'sistema',
};
