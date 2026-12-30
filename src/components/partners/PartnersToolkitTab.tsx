import React, { useState } from 'react';
import { Plus, Edit3, Trash2, ExternalLink, Copy, Check, FileText, MessageSquare, Presentation, Link2 } from 'lucide-react';
import { GlassCard, Badge, Button, Modal, Input, Select } from '../UI';
import { PartnerToolkitItem, ToolkitCategory } from '../../types/partners';
import { TOOLKIT_CATEGORY_LABELS } from '../../lib/partnersFormat';
import { deleteToolkitItem, extractFriendlyError, saveToolkitItem } from '../../lib/partnersService';

interface PartnersToolkitTabProps {
  items: PartnerToolkitItem[];
  loading: boolean;
  onRefresh: () => void;
  onNotify: (msg: string, type?: 'success' | 'error') => void;
}

const CAT_ICONS: Record<ToolkitCategory, React.FC<{ size?: number; className?: string }>> = {
  presentation: Presentation,
  document: FileText,
  whatsapp_template: MessageSquare,
  link: Link2,
};

export const PartnersToolkitTab: React.FC<PartnersToolkitTabProps> = ({
  items,
  loading,
  onRefresh,
  onNotify,
}) => {
  const [filter, setFilter] = useState<'all' | ToolkitCategory>('all');
  const [showModal, setShowModal] = useState(false);
  const [editing, setEditing] = useState<PartnerToolkitItem | null>(null);
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  const [title, setTitle] = useState('');
  const [category, setCategory] = useState<ToolkitCategory>('presentation');
  const [description, setDescription] = useState('');
  const [content, setContent] = useState('');
  const [url, setUrl] = useState('');
  const [sortOrder, setSortOrder] = useState('10');
  const [active, setActive] = useState(true);

  const visible = items.filter((i) => filter === 'all' || i.category === filter);

  const openCreate = () => {
    setEditing(null);
    setTitle('');
    setCategory('presentation');
    setDescription('');
    setContent('');
    setUrl('');
    setSortOrder(String((items.length + 1) * 10));
    setActive(true);
    setShowModal(true);
  };

  const openEdit = (item: PartnerToolkitItem) => {
    setEditing(item);
    setTitle(item.title);
    setCategory(item.category);
    setDescription(item.description || '');
    setContent(item.content || '');
    setUrl(item.url || '');
    setSortOrder(String(item.sortOrder ?? 10));
    setActive(item.active);
    setShowModal(true);
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!title.trim()) return;
    setSaving(true);
    try {
      await saveToolkitItem(
        {
          title: title.trim(),
          category,
          description: description.trim(),
          content: content.trim(),
          url: url.trim(),
          sortOrder: Number(sortOrder) || 10,
          active,
        },
        editing?.id
      );
      setShowModal(false);
      onRefresh();
      onNotify(editing ? 'Recurso atualizado.' : 'Recurso adicionado ao Toolkit.');
    } catch (err) {
      onNotify(extractFriendlyError(err), 'error');
    } finally {
      setSaving(false);
    }
  };

  const handleCopy = async (id: string, text: string) => {
    try {
      await navigator.clipboard.writeText(text);
      setCopiedId(id);
      setTimeout(() => setCopiedId(null), 1600);
    } catch {
      // ignore
    }
  };

  const handleDelete = async (item: PartnerToolkitItem) => {
    try {
      await deleteToolkitItem(item);
      onRefresh();
      onNotify('Material removido do Toolkit.');
    } catch (err) {
      onNotify(extractFriendlyError(err), 'error');
    }
  };

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-1.5">
          {(['all', 'presentation', 'document', 'whatsapp_template', 'link'] as const).map((cat) => (
            <button
              key={cat}
              type="button"
              onClick={() => setFilter(cat)}
              className={`px-3 py-1.5 rounded-xl text-[11px] font-bold border transition-colors whitespace-nowrap shrink-0 ${
                filter === cat
                  ? 'bg-vela-red border-vela-red text-white'
                  : 'bg-white/[0.03] border-white/10 text-zinc-400 hover:text-white'
              }`}
            >
              {cat === 'all' ? 'Todos' : TOOLKIT_CATEGORY_LABELS[cat]}
            </button>
          ))}
        </div>

        <Button onClick={openCreate}>
          <Plus size={14} />
          Adicionar material
        </Button>
      </div>

      {loading ? (
        <div className="space-y-3">
          {Array.from({ length: 3 }).map((_, i) => (
            <div key={i} className="h-24 rounded-2xl bg-white/[0.03] animate-pulse" />
          ))}
        </div>
      ) : visible.length === 0 ? (
        <GlassCard className="p-12 text-center space-y-3">
          <p className="text-sm font-semibold text-white">Toolkit sem materiais nesta categoria</p>
          <p className="text-xs text-zinc-500">
            Os materiais publicados aqui ficam sincronizados diretamente com a aplicação Vela Partners.
          </p>
          <Button onClick={openCreate}>
            <Plus size={14} />
            Publicar primeiro recurso
          </Button>
        </GlassCard>
      ) : (
        <div className="space-y-3">
          {visible.map((item) => {
            const Icon = CAT_ICONS[item.category];
            return (
              <GlassCard key={item.id} className="p-5 flex flex-col sm:flex-row sm:items-start justify-between gap-4">
                <div className="flex items-start gap-3.5 min-w-0 flex-1">
                  <div className="w-9 h-9 rounded-xl bg-white/[0.04] border border-white/10 flex items-center justify-center shrink-0 text-zinc-300">
                    <Icon size={16} />
                  </div>
                  <div className="min-w-0 flex-1 space-y-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <h4 className="text-sm font-bold text-white">{item.title}</h4>
                      <Badge variant={item.active ? 'success' : 'default'}>
                        {item.active ? 'Publicado' : 'Oculto'}
                      </Badge>
                    </div>
                    <p className="text-[11px] text-zinc-500">
                      {TOOLKIT_CATEGORY_LABELS[item.category]} · Ordem {item.sortOrder}
                    </p>
                    {item.description && <p className="text-xs text-zinc-400">{item.description}</p>}
                    {item.content && (
                      <pre className="mt-2 p-3 rounded-xl bg-black/40 border border-white/[0.06] text-xs text-zinc-200 whitespace-pre-wrap font-sans">
                        {item.content}
                      </pre>
                    )}
                    {item.url && (
                      <a
                        href={item.url}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="inline-flex items-center gap-1.5 text-xs text-sky-400 hover:underline pt-1"
                      >
                        <ExternalLink size={12} />
                        {item.url}
                      </a>
                    )}
                  </div>
                </div>

                <div className="flex items-center gap-1 shrink-0">
                  {item.content && (
                    <button
                      type="button"
                      onClick={() => handleCopy(item.id, item.content || '')}
                      className="p-2 rounded-lg text-zinc-400 hover:text-white hover:bg-white/10"
                      title="Copiar texto"
                    >
                      {copiedId === item.id ? <Check size={14} className="text-emerald-400" /> : <Copy size={14} />}
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={() => openEdit(item)}
                    className="p-2 rounded-lg text-zinc-400 hover:text-white hover:bg-white/10"
                    title="Editar"
                  >
                    <Edit3 size={14} />
                  </button>
                  <button
                    type="button"
                    onClick={() => handleDelete(item)}
                    className="p-2 rounded-lg text-red-400 hover:bg-red-500/15"
                    title="Remover"
                  >
                    <Trash2 size={14} />
                  </button>
                </div>
              </GlassCard>
            );
          })}
        </div>
      )}

      <Modal
        isOpen={showModal}
        onClose={() => setShowModal(false)}
        title={editing ? 'Editar Material do Toolkit' : 'Novo Material no Partner Toolkit'}
        size="md"
      >
        <form onSubmit={handleSave} className="space-y-4">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <Input label="Título" required value={title} onChange={(e) => setTitle(e.target.value)} containerClassName="sm:col-span-2" />
            <Select label="Categoria" value={category} onChange={(e) => setCategory(e.target.value as ToolkitCategory)}>
              <option value="presentation">Apresentação comercial</option>
              <option value="document">Documento / Material</option>
              <option value="whatsapp_template">Modelo de WhatsApp</option>
              <option value="link">Link / Recurso</option>
            </Select>
            <Input label="Ordem" type="number" value={sortOrder} onChange={(e) => setSortOrder(e.target.value)} />
          </div>

          <Input label="Descrição breve" value={description} onChange={(e) => setDescription(e.target.value)} />
          <Input label="Link / URL do ficheiro" value={url} onChange={(e) => setUrl(e.target.value)} placeholder="https://..." />

          <div className="space-y-1.5">
            <label className="text-[10px] font-black text-zinc-400 uppercase tracking-widest block">
              Conteúdo / Modelo de mensagem WhatsApp
            </label>
            <textarea
              rows={4}
              value={content}
              onChange={(e) => setContent(e.target.value)}
              placeholder="Escreva aqui o texto do modelo..."
              className="w-full bg-white/[0.03] border border-white/10 rounded-xl px-4 py-2 text-sm text-white focus:outline-none focus:border-vela-red/45"
            />
          </div>

          <label className="inline-flex items-center gap-2 text-xs text-zinc-300 cursor-pointer">
            <input type="checkbox" checked={active} onChange={(e) => setActive(e.target.checked)} className="accent-[#FF221C]" />
            Visível na aplicação Vela Partners
          </label>

          <div className="flex justify-end gap-2 pt-2">
            <Button type="button" variant="secondary" onClick={() => setShowModal(false)}>Cancelar</Button>
            <Button type="submit" disabled={saving}>{saving ? 'A guardar...' : 'Guardar recurso'}</Button>
          </div>
        </form>
      </Modal>
    </div>
  );
};
