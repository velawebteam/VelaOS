import React, { useState } from 'react';
import { Plus, Edit3, Archive, Play, Pause, Trash2, Users } from 'lucide-react';
import { GlassCard, Badge, Button, Modal, Input, Select } from '../UI';
import {
  MissionStatus,
  MissionTriggerType,
  Partner,
  PartnerMission,
  PartnerMissionProgress,
  PartnerTier,
  PARTNER_CHANNELS,
  PARTNER_SERVICES,
  PARTNER_TIERS,
} from '../../types/partners';
import { formatDatePT, formatEUR, MISSION_STATUS_META } from '../../lib/partnersFormat';
import { deleteMission, extractFriendlyError, saveMission } from '../../lib/partnersService';

interface PartnersMissionsTabProps {
  partners: Partner[];
  missions: PartnerMission[];
  missionProgress: PartnerMissionProgress[];
  loading: boolean;
  onRefresh: () => void;
  onNotify: (msg: string, type?: 'success' | 'error') => void;
}

export const PartnersMissionsTab: React.FC<PartnersMissionsTabProps> = ({
  partners,
  missions,
  missionProgress,
  loading,
  onRefresh,
  onNotify,
}) => {
  const [showModal, setShowModal] = useState(false);
  const [editing, setEditing] = useState<PartnerMission | null>(null);
  const [inspectMission, setInspectMission] = useState<PartnerMission | null>(null);
  const [saving, setSaving] = useState(false);

  // Form
  const [title, setTitle] = useState('');
  const [description, setDescription] = useState('');
  const [status, setStatus] = useState<MissionStatus>('active');
  const [triggerType, setTriggerType] = useState<MissionTriggerType>('deal_won');
  const [rewardAmount, setRewardAmount] = useState('50');
  const [rewardDescription, setRewardDescription] = useState('');
  const [targetCount, setTargetCount] = useState('1');
  const [maxSlots, setMaxSlots] = useState('0');
  const [repeatable, setRepeatable] = useState(false);
  const [startsAt, setStartsAt] = useState('');
  const [endsAt, setEndsAt] = useState('');
  const [eligibilityService, setEligibilityService] = useState('Todos');
  const [eligibilityMinDealValue, setEligibilityMinDealValue] = useState('0');
  const [eligibilityArea, setEligibilityArea] = useState('');
  const [eligibilityChannel, setEligibilityChannel] = useState('Todos');
  const [exclusiveTiers, setExclusiveTiers] = useState<PartnerTier[]>([]);
  const [exclusivePartnerIds, setExclusivePartnerIds] = useState<string[]>([]);
  const [onlyFounding, setOnlyFounding] = useState(false);

  const openCreate = () => {
    setEditing(null);
    setTitle('');
    setDescription('');
    setStatus('active');
    setTriggerType('deal_won');
    setRewardAmount('50');
    setRewardDescription('');
    setTargetCount('1');
    setMaxSlots('0');
    setRepeatable(false);
    setStartsAt('');
    setEndsAt('');
    setEligibilityService('Todos');
    setEligibilityMinDealValue('0');
    setEligibilityArea('');
    setEligibilityChannel('Todos');
    setExclusiveTiers([]);
    setExclusivePartnerIds([]);
    setOnlyFounding(false);
    setShowModal(true);
  };

  const openEdit = (m: PartnerMission) => {
    setEditing(m);
    setTitle(m.title);
    setDescription(m.description || '');
    setStatus(m.status);
    setTriggerType(m.triggerType);
    setRewardAmount(String(m.rewardAmount));
    setRewardDescription(m.rewardDescription || '');
    setTargetCount(String(m.targetCount));
    setMaxSlots(String(m.maxSlots || 0));
    setRepeatable(m.repeatable);
    setStartsAt(m.startsAt ? m.startsAt.slice(0, 10) : '');
    setEndsAt(m.endsAt ? m.endsAt.slice(0, 10) : '');
    setEligibilityService(m.eligibilityService || 'Todos');
    setEligibilityMinDealValue(String(m.eligibilityMinDealValue || 0));
    setEligibilityArea(m.eligibilityArea || '');
    setEligibilityChannel(m.eligibilityChannel || 'Todos');
    setExclusiveTiers(m.exclusiveTiers || []);
    setExclusivePartnerIds(m.exclusivePartnerIds || []);
    setOnlyFounding(Boolean(m.onlyFounding));
    setShowModal(true);
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!title.trim()) return;
    setSaving(true);
    try {
      await saveMission(
        {
          title: title.trim(),
          description: description.trim(),
          status,
          triggerType,
          rewardAmount: Number(rewardAmount) || 0,
          rewardDescription: rewardDescription.trim(),
          targetCount: Number(targetCount) || 1,
          maxSlots: Number(maxSlots) || 0,
          repeatable,
          startsAt: startsAt ? new Date(startsAt).toISOString() : undefined,
          endsAt: endsAt ? new Date(`${endsAt}T23:59:59`).toISOString() : undefined,
          eligibilityService: eligibilityService !== 'Todos' ? eligibilityService : undefined,
          eligibilityMinDealValue: Number(eligibilityMinDealValue) || 0,
          eligibilityArea: eligibilityArea.trim() || undefined,
          eligibilityChannel: eligibilityChannel !== 'Todos' ? eligibilityChannel : undefined,
          exclusiveTiers,
          exclusivePartnerIds,
          onlyFounding,
        },
        editing?.id
      );
      setShowModal(false);
      onRefresh();
      onNotify(editing ? 'Missão atualizada.' : 'Missão criada com sucesso.');
    } catch (err) {
      onNotify(extractFriendlyError(err), 'error');
    } finally {
      setSaving(false);
    }
  };

  const handleQuickStatus = async (m: PartnerMission, next: MissionStatus) => {
    try {
      await saveMission({ ...m, status: next }, m.id);
      onRefresh();
      onNotify(`Missão "${m.title}" alterada para ${MISSION_STATUS_META[next].label}.`);
    } catch (err) {
      onNotify(extractFriendlyError(err), 'error');
    }
  };

  const handleDelete = async (m: PartnerMission) => {
    try {
      await deleteMission(m);
      onRefresh();
      onNotify('Missão eliminada.');
    } catch (err) {
      onNotify(extractFriendlyError(err), 'error');
    }
  };

  const toggleTier = (tier: PartnerTier) => {
    setExclusiveTiers((prev) =>
      prev.includes(tier) ? prev.filter((t) => t !== tier) : [...prev, tier]
    );
  };

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <p className="text-xs text-zinc-400">
          Defina gatilhos por marcação de reunião ou fecho de negócio, vagas, repetibilidade e exclusividade por nível ou parceiro.
        </p>
        <Button onClick={openCreate}>
          <Plus size={14} />
          Nova Missão
        </Button>
      </div>

      {loading ? (
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          {Array.from({ length: 2 }).map((_, i) => (
            <div key={i} className="h-44 rounded-2xl bg-white/[0.03] animate-pulse" />
          ))}
        </div>
      ) : missions.length === 0 ? (
        <GlassCard className="p-12 text-center space-y-3">
          <p className="text-sm font-semibold text-white">Sem missões configuradas</p>
          <p className="text-xs text-zinc-500">Crie a primeira Vela Mission para incentivar reuniões qualificadas ou negócios fechados.</p>
          <Button onClick={openCreate}>
            <Plus size={14} />
            Criar primeira missão
          </Button>
        </GlassCard>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          {missions.map((m) => {
            const participants = missionProgress.filter((mp) => mp.missionId === m.id);
            return (
              <GlassCard key={m.id} className="p-5 flex flex-col justify-between gap-4">
                <div className="space-y-2">
                  <div className="flex items-start justify-between gap-2">
                    <div>
                      <h4 className="text-sm font-bold text-white">{m.title}</h4>
                      <p className="text-[11px] text-zinc-500 mt-0.5">
                        {m.triggerType === 'meeting_scheduled' ? 'Gatilho: Reunião marcada' : 'Gatilho: Negócio fechado'} ·{' '}
                        Meta: {m.targetCount} · {m.repeatable ? 'Repetível' : 'Única'}
                      </p>
                    </div>
                    <Badge variant={MISSION_STATUS_META[m.status].variant}>
                      {MISSION_STATUS_META[m.status].label}
                    </Badge>
                  </div>

                  {m.description && (
                    <p className="text-xs text-zinc-400 line-clamp-2">{m.description}</p>
                  )}

                  <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-[11px] text-zinc-400 tabular-nums pt-1">
                    <span className="text-emerald-400 font-mono font-bold">{formatEUR(m.rewardAmount)}</span>
                    <span>· Vagas: {m.claimedSlots}/{m.maxSlots > 0 ? m.maxSlots : '∞'}</span>
                    {m.endsAt && <span>· Até {formatDatePT(m.endsAt)}</span>}
                    {m.onlyFounding && <span className="text-vela-red">· Só Founding</span>}
                    {m.exclusiveTiers && m.exclusiveTiers.length > 0 && (
                      <span>· Níveis: {m.exclusiveTiers.join(', ')}</span>
                    )}
                  </div>
                </div>

                <div className="flex flex-wrap items-center justify-between gap-2 pt-3 border-t border-white/[0.06]">
                  <button
                    type="button"
                    onClick={() => setInspectMission(m)}
                    className="text-[11px] font-bold text-zinc-300 hover:text-white inline-flex items-center gap-1.5"
                  >
                    <Users size={13} />
                    Participantes ({participants.length})
                  </button>

                  <div className="inline-flex items-center gap-1">
                    {m.status !== 'active' && m.status !== 'archived' && (
                      <button
                        type="button"
                        onClick={() => handleQuickStatus(m, 'active')}
                        className="p-1.5 rounded-lg text-emerald-400 hover:bg-emerald-500/15"
                        title="Ativar"
                      >
                        <Play size={13} />
                      </button>
                    )}
                    {m.status === 'active' && (
                      <button
                        type="button"
                        onClick={() => handleQuickStatus(m, 'paused')}
                        className="p-1.5 rounded-lg text-amber-400 hover:bg-amber-500/15"
                        title="Pausar"
                      >
                        <Pause size={13} />
                      </button>
                    )}
                    {m.status !== 'archived' && (
                      <button
                        type="button"
                        onClick={() => handleQuickStatus(m, 'archived')}
                        className="p-1.5 rounded-lg text-zinc-400 hover:bg-white/10"
                        title="Arquivar"
                      >
                        <Archive size={13} />
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={() => openEdit(m)}
                      className="p-1.5 rounded-lg text-zinc-400 hover:text-white hover:bg-white/10"
                      title="Editar"
                    >
                      <Edit3 size={13} />
                    </button>
                    <button
                      type="button"
                      onClick={() => handleDelete(m)}
                      className="p-1.5 rounded-lg text-red-400 hover:bg-red-500/15"
                      title="Eliminar"
                    >
                      <Trash2 size={13} />
                    </button>
                  </div>
                </div>
              </GlassCard>
            );
          })}
        </div>
      )}

      {/* Create / Edit Modal */}
      <Modal
        isOpen={showModal}
        onClose={() => setShowModal(false)}
        title={editing ? 'Editar Vela Mission' : 'Criar Nova Vela Mission'}
        size="lg"
      >
        <form onSubmit={handleSave} className="space-y-4">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <Input label="Título" required value={title} onChange={(e) => setTitle(e.target.value)} containerClassName="sm:col-span-2" />
            <Select label="Estado" value={status} onChange={(e) => setStatus(e.target.value as MissionStatus)}>
              <option value="active">Ativa</option>
              <option value="draft">Rascunho</option>
              <option value="paused">Pausada</option>
              <option value="archived">Arquivada</option>
            </Select>
            <Select label="Gatilho" value={triggerType} onChange={(e) => setTriggerType(e.target.value as MissionTriggerType)}>
              <option value="deal_won">Fecho de negócio</option>
              <option value="meeting_scheduled">Marcação de reunião</option>
            </Select>
            <Input label="Recompensa (€)" type="number" step="0.01" min="0" value={rewardAmount} onChange={(e) => setRewardAmount(e.target.value)} />
            <Input label="Meta (n.º eventos)" type="number" min="1" value={targetCount} onChange={(e) => setTargetCount(e.target.value)} />
            <Input label="Máximo de vagas (0 = ilimitado)" type="number" min="0" value={maxSlots} onChange={(e) => setMaxSlots(e.target.value)} />
            <Input label="Valor mín. negócio (€)" type="number" min="0" value={eligibilityMinDealValue} onChange={(e) => setEligibilityMinDealValue(e.target.value)} />
            <Input label="Início" type="date" value={startsAt} onChange={(e) => setStartsAt(e.target.value)} />
            <Input label="Prazo final" type="date" value={endsAt} onChange={(e) => setEndsAt(e.target.value)} />
            <Select label="Serviço elegível" value={eligibilityService} onChange={(e) => setEligibilityService(e.target.value)}>
              <option value="Todos">Todos os serviços</option>
              {PARTNER_SERVICES.map((s) => (
                <option key={s} value={s}>{s}</option>
              ))}
            </Select>
            <Select label="Canal elegível" value={eligibilityChannel} onChange={(e) => setEligibilityChannel(e.target.value)}>
              <option value="Todos">Todos os canais</option>
              {PARTNER_CHANNELS.map((c) => (
                <option key={c} value={c}>{c}</option>
              ))}
            </Select>
            <Input label="Área / Região (opcional)" value={eligibilityArea} onChange={(e) => setEligibilityArea(e.target.value)} />
            <Input label="Nota de recompensa (opcional)" value={rewardDescription} onChange={(e) => setRewardDescription(e.target.value)} />
          </div>

          <div className="space-y-1.5">
            <label className="text-[10px] font-black text-zinc-400 uppercase tracking-widest block">Descrição e condições</label>
            <textarea
              rows={2}
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              className="w-full bg-white/[0.03] border border-white/10 rounded-xl px-4 py-2 text-sm text-white focus:outline-none focus:border-vela-red/45"
            />
          </div>

          <div className="flex flex-wrap items-center gap-5 text-xs text-zinc-300">
            <label className="inline-flex items-center gap-2 cursor-pointer">
              <input type="checkbox" checked={repeatable} onChange={(e) => setRepeatable(e.target.checked)} className="accent-[#FF221C]" />
              Pode ser concluída várias vezes
            </label>
            <label className="inline-flex items-center gap-2 cursor-pointer">
              <input type="checkbox" checked={onlyFounding} onChange={(e) => setOnlyFounding(e.target.checked)} className="accent-[#FF221C]" />
              Exclusiva para Founding Partners
            </label>
          </div>

          <div className="space-y-1.5">
            <p className="text-[10px] font-black text-zinc-400 uppercase tracking-widest">Exclusiva para níveis (vazio = todos)</p>
            <div className="flex flex-wrap gap-2">
              {PARTNER_TIERS.map((tier) => (
                <button
                  key={tier}
                  type="button"
                  onClick={() => toggleTier(tier)}
                  className={`px-3 py-1 rounded-lg text-xs font-bold border transition-colors ${
                    exclusiveTiers.includes(tier)
                      ? 'bg-vela-red/20 border-vela-red/50 text-vela-red'
                      : 'bg-white/[0.03] border-white/10 text-zinc-400 hover:text-white'
                  }`}
                >
                  {tier}
                </button>
              ))}
            </div>
          </div>

          <div className="space-y-1.5">
            <p className="text-[10px] font-black text-zinc-400 uppercase tracking-widest">
              Exclusiva para parceiros específicos (vazio = todos)
            </p>
            <div className="max-h-28 overflow-y-auto custom-scrollbar flex flex-wrap gap-1.5 p-2 rounded-xl bg-white/[0.02] border border-white/[0.06]">
              {partners.map((p) => {
                const selected = exclusivePartnerIds.includes(p.id);
                return (
                  <button
                    key={p.id}
                    type="button"
                    onClick={() =>
                      setExclusivePartnerIds((prev) =>
                        selected ? prev.filter((id) => id !== p.id) : [...prev, p.id]
                      )
                    }
                    className={`px-2.5 py-1 rounded-md text-[11px] font-semibold border ${
                      selected
                        ? 'bg-sky-500/20 border-sky-500/40 text-sky-300'
                        : 'bg-white/[0.02] border-white/10 text-zinc-400 hover:text-white'
                    }`}
                  >
                    {p.name}
                  </button>
                );
              })}
            </div>
          </div>

          <div className="flex justify-end gap-2 pt-2">
            <Button type="button" variant="secondary" onClick={() => setShowModal(false)}>Cancelar</Button>
            <Button type="submit" disabled={saving}>{saving ? 'A guardar...' : 'Guardar missão'}</Button>
          </div>
        </form>
      </Modal>

      {/* Participants Modal */}
      <Modal
        isOpen={Boolean(inspectMission)}
        onClose={() => setInspectMission(null)}
        title="Participantes & Recompensas"
        subtitle={inspectMission?.title}
        size="md"
      >
        {inspectMission && (
          <div className="space-y-2 text-xs">
            {missionProgress.filter((mp) => mp.missionId === inspectMission.id).length === 0 ? (
              <p className="text-zinc-500 py-6 text-center">Nenhum parceiro registou progresso nesta missão ainda.</p>
            ) : (
              missionProgress
                .filter((mp) => mp.missionId === inspectMission.id)
                .map((mp) => (
                  <div key={mp.id} className="flex items-center justify-between gap-3 p-3 rounded-xl bg-white/[0.02] border border-white/[0.06]">
                    <div>
                      <p className="font-semibold text-white">{mp.partnerName || mp.partnerId}</p>
                      <p className="text-[11px] text-zinc-500 tabular-nums">
                        Progresso: {mp.currentCount}/{inspectMission.targetCount} · Conclusões: {mp.completions}
                      </p>
                    </div>
                    <span className="font-mono tabular-nums font-bold text-emerald-400">
                      {formatEUR(mp.totalRewarded)}
                    </span>
                  </div>
                ))
            )}
          </div>
        )}
      </Modal>
    </div>
  );
};
