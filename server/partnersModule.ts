import type { Express, NextFunction, Request, Response } from "express";
import fs from "fs";
import path from "path";
import crypto from "crypto";
import axios from "axios";
import nodemailer from "nodemailer";

const TEAM_ADMIN_EMAILS = new Set([
  "alexandrecpsousa@gmail.com",
  "vela.web.team@gmail.com",
  "andreafonso082@gmail.com",
]);

const SINGLE_EMAIL_REGEX = /^[a-zA-Z0-9._%+-]+@[a-zA-Z0-9.-]+\.[a-zA-Z]{2,}$/;

interface CachedAdminUser {
  uid: string;
  email: string;
  emailVerified: boolean;
  expiresAt: number;
}
const adminTokenCache = new Map<string, CachedAdminUser>();

function getFirebaseApiKey(): string {
  try {
    const cfgPath = path.resolve(process.cwd(), "firebase-applet-config.json");
    if (fs.existsSync(cfgPath)) {
      const parsed = JSON.parse(fs.readFileSync(cfgPath, "utf-8"));
      if (typeof parsed?.apiKey === "string" && parsed.apiKey.trim()) {
        return parsed.apiKey.trim();
      }
    }
  } catch {
    // ignore read error
  }
  return process.env.VITE_FIREBASE_API_KEY || "";
}

function getSmtpConfig() {
  const host = (process.env.SMTP_HOST || "").trim();
  const user = (process.env.SMTP_USER || "").trim();
  const pass = (process.env.SMTP_PASS || "").trim();
  if (!host || !user || !pass) return null;

  const portNum = parseInt(process.env.SMTP_PORT || "465", 10);
  const port = Number.isFinite(portNum) && portNum > 0 ? portNum : 465;
  const secureEnv = (process.env.SMTP_SECURE || "").trim().toLowerCase();
  const secure =
    secureEnv === "true" ? true : secureEnv === "false" ? false : port === 465;
  const from = (process.env.SMTP_FROM || user).replace(/[\r\n]/g, "").trim();

  return { host, port, secure, user, pass, from };
}

function escapeHtml(str: string): string {
  return String(str || "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

async function verifyTeamAdminToken(token: string): Promise<CachedAdminUser | null> {
  const apiKey = getFirebaseApiKey();
  if (!token || !apiKey) return null;

  const tokenHash = crypto.createHash("sha256").update(token).digest("hex");
  const cached = adminTokenCache.get(tokenHash);
  if (cached && cached.expiresAt > Date.now()) {
    return cached;
  }

  try {
    const resp = await axios.post(
      `https://identitytoolkit.googleapis.com/v1/accounts:lookup?key=${encodeURIComponent(apiKey)}`,
      { idToken: token },
      { timeout: 6000 }
    );
    const user = resp.data?.users?.[0];
    const email = String(user?.email || "").toLowerCase();
    const emailVerified = Boolean(user?.emailVerified);
    if (!user || user.disabled || !user.localId || !email || !emailVerified) {
      return null;
    }
    if (!TEAM_ADMIN_EMAILS.has(email)) {
      return null;
    }

    const entry: CachedAdminUser = {
      uid: String(user.localId),
      email,
      emailVerified,
      expiresAt: Date.now() + 60 * 1000,
    };
    if (adminTokenCache.size > 200) adminTokenCache.clear();
    adminTokenCache.set(tokenHash, entry);
    return entry;
  } catch {
    return null;
  }
}

async function requireTeamAdmin(
  req: Request,
  res: Response,
  next: NextFunction
): Promise<void> {
  const authHeader = req.headers.authorization || "";
  const match = authHeader.match(/^Bearer\s+(.+)$/i);
  const token = match?.[1]?.trim() || "";
  if (!token) {
    res.status(401).json({ ok: false, error: "Autenticação necessária." });
    return;
  }

  const admin = await verifyTeamAdminToken(token);
  if (!admin) {
    res.status(403).json({
      ok: false,
      error: "Apenas membros verificados da equipa Vela podem enviar comunicações.",
    });
    return;
  }

  (req as Request & { adminUser?: CachedAdminUser }).adminUser = admin;
  next();
}

const KIND_LABELS: Record<string, string> = {
  mission: "Nova Missão",
  campaign: "Campanha",
  incentive: "Incentivo",
  announcement: "Comunicado",
  direct: "Mensagem Direta",
};

export function registerPartnersRoutes(app: Express): void {
  app.get("/api/partners/email-status", requireTeamAdmin, (_req, res) => {
    const smtp = getSmtpConfig();
    return res.json({
      ok: true,
      configured: Boolean(smtp),
      from: smtp?.from || undefined,
    });
  });

  app.post("/api/partners/notifications/send-email", requireTeamAdmin, async (req, res) => {
    const rawRecipients = Array.isArray(req.body?.recipients) ? req.body.recipients : [];
    const recipients = Array.from(
      new Set(
        rawRecipients
          .map((e: unknown) => String(e || "").replace(/[\r\n]/g, "").trim().toLowerCase())
          .filter((e: string) => SINGLE_EMAIL_REGEX.test(e))
      )
    ).slice(0, 150) as string[];

    const title = String(req.body?.title || "").replace(/[\r\n]/g, " ").trim().slice(0, 160);
    const message = String(req.body?.message || "").trim().slice(0, 4000);
    const kind = String(req.body?.kind || "announcement").trim();

    if (!title || !message) {
      return res.status(400).json({ ok: false, error: "Título e mensagem são obrigatórios." });
    }
    if (recipients.length === 0) {
      return res.status(400).json({ ok: false, error: "Sem destinatários de email válidos." });
    }

    const smtp = getSmtpConfig();
    if (!smtp) {
      return res.json({
        ok: true,
        status: "not_configured",
        sentCount: 0,
        failedCount: 0,
        error: "SMTP não configurado no servidor. A notificação foi guardada na aplicação.",
      });
    }

    const transporter = nodemailer.createTransport({
      host: smtp.host,
      port: smtp.port,
      secure: smtp.secure,
      auth: { user: smtp.user, pass: smtp.pass },
      connectionTimeout: 10000,
      greetingTimeout: 10000,
      socketTimeout: 15000,
    });

    const kindLabel = KIND_LABELS[kind] || "Comunicado";
    const safeSubject = `[Vela Partners] ${title}`.slice(0, 180);

    const htmlBody = `<!DOCTYPE html>
<html lang="pt">
<body style="margin:0;padding:24px;background:#0d0d0f;font-family:system-ui,-apple-system,Segoe UI,Roboto,sans-serif;color:#18181b;">
  <div style="max-width:600px;margin:0 auto;background:#ffffff;border-radius:16px;overflow:hidden;border:1px solid #e4e4e7;">
    <div style="background:#111115;color:#ffffff;padding:24px 28px;border-bottom:3px solid #FF221C;">
      <p style="margin:0 0 6px;font-size:11px;letter-spacing:0.14em;text-transform:uppercase;color:#a1a1aa;">Vela Partners · ${escapeHtml(kindLabel)}</p>
      <h1 style="margin:0;font-size:20px;font-weight:700;line-height:1.3;">${escapeHtml(title)}</h1>
    </div>
    <div style="padding:28px;font-size:14px;line-height:1.65;color:#27272a;white-space:pre-wrap;">${escapeHtml(message)}</div>
    <div style="padding:16px 28px;background:#f4f4f5;font-size:12px;color:#71717a;">
      Esta comunicação foi enviada pela equipa Vela Partners através do Vela OS.
    </div>
  </div>
</body>
</html>`;

    const textBody = `Vela Partners — ${kindLabel}\n\n${title}\n\n${message}\n\n---\nEquipa Vela Partners`;

    // Send in BCC batches of 25 so partner email addresses stay private from each other
    const batchSize = 25;
    let sentCount = 0;
    let failedCount = 0;
    let lastError = "";

    for (let i = 0; i < recipients.length; i += batchSize) {
      const batch = recipients.slice(i, i + batchSize);
      try {
        await transporter.sendMail({
          from: smtp.from,
          to: smtp.from,
          bcc: batch,
          subject: safeSubject,
          text: textBody,
          html: htmlBody,
        });
        sentCount += batch.length;
      } catch (err: any) {
        failedCount += batch.length;
        lastError = String(err?.message || "Erro ao enviar lote de emails.").slice(0, 200);
        console.warn("[PARTNERS EMAIL] Batch send failed:", lastError);
      }
    }

    const status =
      failedCount === 0 ? "sent" : sentCount > 0 ? "partial" : "failed";

    return res.json({
      ok: true,
      status,
      sentCount,
      failedCount,
      ...(lastError ? { error: lastError } : {}),
    });
  });
}
