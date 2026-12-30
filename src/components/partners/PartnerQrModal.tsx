import React, { useEffect, useState } from 'react';
import QRCode from 'qrcode';
import { Copy, Check, Download, ExternalLink } from 'lucide-react';
import { Modal, Button } from '../UI';
import { Partner } from '../../types/partners';

interface PartnerQrModalProps {
  partner: Partner | null;
  baseUrl: string;
  onClose: () => void;
}

export const PartnerQrModal: React.FC<PartnerQrModalProps> = ({ partner, baseUrl, onClose }) => {
  const [qrDataUrl, setQrDataUrl] = useState<string>('');
  const [copied, setCopied] = useState(false);

  const normalizedBase = baseUrl.endsWith('/') || baseUrl.includes('?') ? baseUrl : `${baseUrl}/`;
  const referralUrl = partner ? `${normalizedBase}${encodeURIComponent(partner.referralCode)}` : '';

  useEffect(() => {
    let active = true;
    if (!referralUrl) {
      setQrDataUrl('');
      return;
    }
    QRCode.toDataURL(referralUrl, {
      width: 320,
      margin: 2,
      color: { dark: '#0D0D0F', light: '#FFFFFF' },
    })
      .then((url) => {
        if (active) setQrDataUrl(url);
      })
      .catch(() => {
        if (active) setQrDataUrl('');
      });
    return () => {
      active = false;
    };
  }, [referralUrl]);

  const handleCopy = async () => {
    if (!referralUrl) return;
    try {
      await navigator.clipboard.writeText(referralUrl);
      setCopied(true);
      setTimeout(() => setCopied(false), 1800);
    } catch {
      // clipboard unavailable
    }
  };

  const handleDownload = () => {
    if (!qrDataUrl || !partner) return;
    const link = document.createElement('a');
    link.href = qrDataUrl;
    link.download = `qr-vela-partner-${partner.referralCode.toLowerCase()}.png`;
    link.click();
  };

  return (
    <Modal
      isOpen={Boolean(partner)}
      onClose={onClose}
      title="Link de Recomendação & QR Code"
      subtitle={partner ? `${partner.name} · Código ${partner.referralCode}` : undefined}
      size="sm"
    >
      {partner && (
        <div className="flex flex-col items-center gap-5">
          <div className="p-4 rounded-2xl bg-white border border-white/20">
            {qrDataUrl ? (
              <img src={qrDataUrl} alt={`QR Code ${partner.name}`} className="w-56 h-56 block" />
            ) : (
              <div className="w-56 h-56 flex items-center justify-center text-xs text-zinc-500">
                A gerar QR Code...
              </div>
            )}
          </div>

          <div className="w-full space-y-2">
            <p className="text-[10px] font-black uppercase tracking-widest text-zinc-500">
              Link exclusivo do parceiro
            </p>
            <div className="flex items-center gap-2 bg-white/[0.03] border border-white/10 rounded-xl px-3 py-2.5">
              <span className="text-xs font-mono text-zinc-200 truncate flex-1">{referralUrl}</span>
              <button
                type="button"
                onClick={handleCopy}
                className="p-1.5 rounded-lg text-zinc-400 hover:text-white hover:bg-white/[0.08] transition-colors shrink-0"
                title="Copiar link"
              >
                {copied ? <Check size={14} className="text-emerald-400" /> : <Copy size={14} />}
              </button>
              <a
                href={referralUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="p-1.5 rounded-lg text-zinc-400 hover:text-white hover:bg-white/[0.08] transition-colors shrink-0"
                title="Abrir link"
              >
                <ExternalLink size={14} />
              </a>
            </div>
            <p className="text-[11px] text-zinc-500">
              Nota: cliques neste link não são contabilizados como reuniões ou resultados comerciais.
            </p>
          </div>

          <div className="flex items-center gap-3 w-full">
            <Button variant="secondary" className="flex-1" onClick={handleCopy}>
              {copied ? <Check size={14} /> : <Copy size={14} />}
              {copied ? 'Copiado' : 'Copiar link'}
            </Button>
            <Button variant="primary" className="flex-1" onClick={handleDownload} disabled={!qrDataUrl}>
              <Download size={14} />
              Descarregar QR
            </Button>
          </div>
        </div>
      )}
    </Modal>
  );
};
