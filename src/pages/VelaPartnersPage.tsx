import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { auth } from '../lib/firebase';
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
  PartnerTierHistory,
  PartnerToolkitItem,
  WebhookInboxItem,
} from '../types/partners';
import {
  extractFriendlyError,
  fetchAuditLogs,
  fetchMissionProgress,
  fetchMissions,
  fetchNotifications,
  fetchPartnerPayouts,
  fetchTierHistory,
  fetchToolkitItems,
  loadPartnerConfig,
  subscribePartnerCommissions,
  subscribePartnerDeals,
  subscribePartnerMeetings,
  subscribePartners,
  syncWebhookInboxItems,
} from '../lib/partnersService';
import { PartnersOverviewTab } from '../components/partners/PartnersOverviewTab';
import { PartnersDirectoryTab } from '../components/partners/PartnersDirectoryTab';
import { PartnersDealsTab } from '../components/partners/PartnersDealsTab';
import { PartnersCommissionsTab } from '../components/partners/PartnersCommissionsTab';
import { PartnersTiersTab } from '../components/partners/PartnersTiersTab';
import { PartnersFoundingBoostTab } from '../components/partners/PartnersFoundingBoostTab';
import { PartnersReferralsTab } from '../components/partners/PartnersReferralsTab';
import { PartnersMissionsTab } from '../components/partners/PartnersMissionsTab';
import { PartnersToolkitTab } from '../components/partners/PartnersToolkitTab';
import { PartnersNotificationsTab } from '../components/partners/PartnersNotificationsTab';
import { PartnersAuditTab } from '../components/partners/PartnersAuditTab';
import { SiteIntegrationModal } from '../components/partners/SiteIntegrationModal';
import { PartnersSettingsTab } from '../components/partners/PartnersSettingsTab';

export type PartnerSubTabId =
  | 'overview'
  | 'partners'
  | 'deals'
  | 'commissions'
  | 'tiers'
  | 'founding'
  | 'referrals'
  | 'missions'
  | 'toolkit'
  | 'notifications'
  | 'audit'
  | 'settings';

interface VelaPartnersPageProps {
  activeSubTab: PartnerSubTabId;
  onSubTabChange: (tab: PartnerSubTabId) => void;
  refreshSignal?: number;
  onRefreshingChange?: (refreshing: boolean) => void;
  onPendingSiteCountChange?: (count: number) => void;
}

export const VelaPartnersPage: React.FC<VelaPartnersPageProps> = ({
  activeSubTab,
  onSubTabChange,
  refreshSignal = 0,
  onRefreshingChange,
  onPendingSiteCountChange,
}) => {
  const [toast, setToast] = useState<{ msg: string; type: 'success' | 'error' } | null>(null);
  const [globalError, setGlobalError] = useState<string | null>(null);

  const [config, setConfig] = useState<PartnerConfig>(DEFAULT_PARTNER_CONFIG);
  const [partners, setPartners] = useState<Partner[]>([]);
  const [meetings, setMeetings] = useState<PartnerMeeting[]>([]);
  const [deals, setDeals] = useState<PartnerDeal[]>([]);
  const [commissions, setCommissions] = useState<PartnerCommission[]>([]);
  const [liveLoading, setLiveLoading] = useState(true);

  const [payouts, setPayouts] = useState<PartnerPayout[]>([]);
  const [tierHistory, setTierHistory] = useState<PartnerTierHistory[]>([]);
  const [missions, setMissions] = useState<PartnerMission[]>([]);
  const [missionProgress, setMissionProgress] = useState<PartnerMissionProgress[]>([]);
  const [toolkitItems, setToolkitItems] = useState<PartnerToolkitItem[]>([]);
  const [notifications, setNotifications] = useState<PartnerNotification[]>([]);
  const [auditLogs, setAuditLogs] = useState<PartnerAuditLog[]>([]);
  const [secondaryLoading, setSecondaryLoading] = useState(false);

  const [siteModalOpen, setSiteModalOpen] = useState(false);
  const [webhookConfigured, setWebhookConfigured] = useState(false);
  const [webhookItems, setWebhookItems] = useState<WebhookInboxItem[]>([]);
  const [webhookSyncing, setWebhookSyncing] = useState(false);

  const partnersRef = useRef<Partner[]>([]);
  const meetingsRef = useRef<PartnerMeeting[]>([]);
  const configRef = useRef<PartnerConfig>(DEFAULT_PARTNER_CONFIG);
  const autoSyncedRef = useRef(false);
  const syncingRef = useRef(false);

  useEffect(() => {
    partnersRef.current = partners;
  }, [partners]);

  useEffect(() => {
    meetingsRef.current = meetings;
  }, [meetings]);

  useEffect(() => {
    configRef.current = config;
  }, [config]);

  const pendingSiteCount = useMemo(
    () => webhookItems.filter((i) => i.status === 'pending' || i.status === 'unmatched').length,
    [webhookItems]
  );

  const showToast = useCallback((msg: string, type: 'success' | 'error' = 'success') => {
    setToast({ msg, type });
    setTimeout(() => {
      setToast((prev) => (prev?.msg === msg ? null : prev));
    }, 4500);
  }, []);

  const runSiteSync = useCallback(
    async (silent = false) => {
      if (!auth.currentUser || syncingRef.current) return;
      syncingRef.current = true;
      setWebhookSyncing(true);
      try {
        const res = await syncWebhookInboxItems({
          partners: partnersRef.current,
          meetings: meetingsRef.current,
          config: configRef.current,
        });
        setWebhookConfigured(res.configured);
        setWebhookItems(res.items);

        const parts: string[] = [];
        if (res.importedPartners > 0) {
          parts.push(
            `${res.importedPartners} parceiro${res.importedPartners > 1 ? 's' : ''} importado${res.importedPartners > 1 ? 's' : ''}`
          );
        }
        if (res.importedMeetings > 0) {
          parts.push(
            `${res.importedMeetings} reuni${res.importedMeetings > 1 ? 'ões' : 'ão'} importada${res.importedMeetings > 1 ? 's' : ''}`
          );
        }
        if (res.unmatchedMeetings > 0) {
          parts.push(
            `${res.unmatchedMeetings} reuni${res.unmatchedMeetings > 1 ? 'ões' : 'ão'} sem correspondência`
          );
        }

        if (parts.length > 0) {
          showToast(
            `Site agencia-vela.com: ${parts.join(' · ')}.`,
            res.unmatchedMeetings > 0 && res.importedPartners === 0 && res.importedMeetings === 0
              ? 'error'
              : 'success'
          );
        } else if (!silent) {
          showToast('Sincronização concluída. Sem novos eventos pendentes do site.');
        }
      } catch (err) {
        if (!silent) {
          showToast(extractFriendlyError(err), 'error');
        }
      } finally {
        syncingRef.current = false;
        setWebhookSyncing(false);
      }
    },
    [showToast]
  );

  useEffect(() => {
    onRefreshingChange?.(secondaryLoading || webhookSyncing);
  }, [secondaryLoading, webhookSyncing, onRefreshingChange]);

  useEffect(() => {
    onPendingSiteCountChange?.(pendingSiteCount);
  }, [pendingSiteCount, onPendingSiteCountChange]);

  // Load config + real-time core streams
  useEffect(() => {
    if (!auth.currentUser) {
      setLiveLoading(false);
      setGlobalError('Inicie sessão com uma conta Google verificada da equipa Vela para gerir o Vela Partners.');
      return;
    }

    setGlobalError(null);
    setLiveLoading(true);
    let mounted = true;
    let firstSnapshot = true;

    loadPartnerConfig()
      .then((cfg) => {
        if (mounted) setConfig(cfg);
      })
      .catch((err) => {
        if (mounted) setGlobalError(extractFriendlyError(err));
      });

    fetchMissions()
      .then((items) => {
        if (mounted) setMissions(items);
      })
      .catch(() => {});

    const onSubError = (err: Error) => {
      if (mounted) {
        setLiveLoading(false);
        setGlobalError(extractFriendlyError(err));
      }
    };

    const unsubPartners = subscribePartners((items) => {
      if (!mounted) return;
      setPartners(items);
      if (firstSnapshot) {
        firstSnapshot = false;
        setLiveLoading(false);
      }
    }, onSubError);

    const unsubMeetings = subscribePartnerMeetings((items) => {
      if (mounted) setMeetings(items);
    }, onSubError);

    const unsubDeals = subscribePartnerDeals((items) => {
      if (mounted) setDeals(items);
    }, onSubError);

    const unsubComms = subscribePartnerCommissions((items) => {
      if (mounted) setCommissions(items);
    }, onSubError);

    return () => {
      mounted = false;
      unsubPartners();
      unsubMeetings();
      unsubDeals();
      unsubComms();
    };
  }, []);

  const loadSecondaryForTab = useCallback(
    async (tab: PartnerSubTabId) => {
      if (!auth.currentUser) return;
      setSecondaryLoading(true);
      try {
        if (tab === 'commissions') {
          setPayouts(await fetchPartnerPayouts());
        } else if (tab === 'tiers') {
          setTierHistory(await fetchTierHistory());
        } else if (tab === 'missions' || tab === 'partners') {
          const [ms, mp] = await Promise.all([fetchMissions(), fetchMissionProgress()]);
          setMissions(ms);
          setMissionProgress(mp);
        } else if (tab === 'toolkit') {
          setToolkitItems(await fetchToolkitItems());
        } else if (tab === 'notifications') {
          setNotifications(await fetchNotifications());
        } else if (tab === 'audit') {
          setAuditLogs(await fetchAuditLogs());
        } else if (tab === 'overview') {
          const [cfg, ms] = await Promise.all([loadPartnerConfig(), fetchMissions()]);
          setConfig(cfg);
          setMissions(ms);
        }
      } catch (err) {
        showToast(extractFriendlyError(err), 'error');
      } finally {
        setSecondaryLoading(false);
      }
    },
    [showToast]
  );

  useEffect(() => {
    if (
      activeSubTab === 'commissions' ||
      activeSubTab === 'tiers' ||
      activeSubTab === 'missions' ||
      activeSubTab === 'toolkit' ||
      activeSubTab === 'notifications' ||
      activeSubTab === 'audit'
    ) {
      loadSecondaryForTab(activeSubTab);
    }
  }, [activeSubTab, loadSecondaryForTab]);

  // Auto-sync arriving site events once core snapshots are loaded
  useEffect(() => {
    if (!liveLoading && auth.currentUser && !autoSyncedRef.current) {
      autoSyncedRef.current = true;
      runSiteSync(true);
    }
  }, [liveLoading, runSiteSync]);

  // Triggered when user clicks the Atualizar button in the top header
  useEffect(() => {
    if (refreshSignal > 0) {
      loadSecondaryForTab(activeSubTab);
      runSiteSync(true);
    }
  }, [refreshSignal, activeSubTab, loadSecondaryForTab, runSiteSync]);

  return (
    <div className="space-y-5">
      {/* Global Permission / Error Banner */}
      {globalError && (
        <div className="p-4 rounded-2xl bg-red-500/10 border border-red-500/25 text-xs text-red-300">
          {globalError}
        </div>
      )}

      {/* Toast Feedback */}
      {toast && (
        <div
          className={`p-3.5 rounded-xl border text-xs font-medium ${
            toast.type === 'error'
              ? 'bg-red-500/15 border-red-500/30 text-red-200'
              : 'bg-emerald-500/15 border-emerald-500/30 text-emerald-200'
          }`}
        >
          {toast.msg}
        </div>
      )}

      {/* Active Section Content (navigation now lives entirely in the sidebar) */}
      {activeSubTab === 'overview' && (
        <PartnersOverviewTab
          partners={partners}
          meetings={meetings}
          deals={deals}
          commissions={commissions}
          missions={missions}
          config={config}
          loading={liveLoading}
          onNavigateTab={(t) => onSubTabChange(t as PartnerSubTabId)}
        />
      )}

      {activeSubTab === 'partners' && (
        <PartnersDirectoryTab
          partners={partners}
          meetings={meetings}
          deals={deals}
          commissions={commissions}
          missionProgress={missionProgress}
          config={config}
          loading={liveLoading}
          onNotify={showToast}
          onEnsureMissionsLoaded={() => loadSecondaryForTab('partners')}
        />
      )}

      {activeSubTab === 'deals' && (
        <PartnersDealsTab
          partners={partners}
          meetings={meetings}
          deals={deals}
          config={config}
          loading={liveLoading}
          onNotify={showToast}
        />
      )}

      {activeSubTab === 'commissions' && (
        <PartnersCommissionsTab
          partners={partners}
          commissions={commissions}
          payouts={payouts}
          loading={liveLoading || secondaryLoading}
          onNotify={showToast}
        />
      )}

      {activeSubTab === 'tiers' && (
        <PartnersTiersTab
          partners={partners}
          tierHistory={tierHistory}
          config={config}
          onConfigUpdated={setConfig}
          onNotify={showToast}
        />
      )}

      {activeSubTab === 'founding' && (
        <PartnersFoundingBoostTab
          partners={partners}
          config={config}
          onConfigUpdated={setConfig}
          onNotify={showToast}
        />
      )}

      {activeSubTab === 'referrals' && (
        <PartnersReferralsTab
          partners={partners}
          commissions={commissions}
          config={config}
          onConfigUpdated={setConfig}
          onNotify={showToast}
        />
      )}

      {activeSubTab === 'missions' && (
        <PartnersMissionsTab
          partners={partners}
          missions={missions}
          missionProgress={missionProgress}
          loading={secondaryLoading}
          onRefresh={() => loadSecondaryForTab('missions')}
          onNotify={showToast}
        />
      )}

      {activeSubTab === 'toolkit' && (
        <PartnersToolkitTab
          items={toolkitItems}
          loading={secondaryLoading}
          onRefresh={() => loadSecondaryForTab('toolkit')}
          onNotify={showToast}
        />
      )}

      {activeSubTab === 'notifications' && (
        <PartnersNotificationsTab
          partners={partners}
          notifications={notifications}
          loading={secondaryLoading}
          onRefresh={() => loadSecondaryForTab('notifications')}
          onNotify={showToast}
        />
      )}

      {activeSubTab === 'audit' && (
        <PartnersAuditTab logs={auditLogs} loading={secondaryLoading} />
      )}

      {activeSubTab === 'settings' && (
        <PartnersSettingsTab
          configured={webhookConfigured}
          pendingCount={pendingSiteCount}
          syncing={webhookSyncing}
          onSyncNow={() => runSiteSync(false)}
          onOpenSiteIntegration={() => setSiteModalOpen(true)}
        />
      )}

      <SiteIntegrationModal
        isOpen={siteModalOpen}
        onClose={() => setSiteModalOpen(false)}
        configured={webhookConfigured}
        items={webhookItems}
        partners={partners}
        syncing={webhookSyncing}
        onSyncNow={() => runSiteSync(false)}
        onItemsChanged={setWebhookItems}
        onNotify={showToast}
      />
    </div>
  );
};
