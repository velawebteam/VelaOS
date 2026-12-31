import type { Express, NextFunction, Request, Response } from "express";
import fs from "fs";
import path from "path";
import crypto from "crypto";
import dns from "dns/promises";
import net from "net";
import axios from "axios";
import nodemailer from "nodemailer";

const TEAM_ADMIN_EMAILS = new Set([
  "alexandrecpsousa@gmail.com",
  "vela.web.team@gmail.com",
  "andreafonso082@gmail.com",
]);

const SINGLE_EMAIL_REGEX = /^[a-zA-Z0-9._%+-]+@[a-zA-Z0-9.-]+\.[a-zA-Z]{2,}$/;
const REFERRAL_CODE_REGEX = /^[A-Za-z0-9_-]{3,40}$/;
const SAFE_EVENT_ID_REGEX = /^[A-Za-z0-9_.-]{3,120}$/;

const PARTNERS_DATA_DIR = path.resolve(process.cwd(), "data", "partners");
const WEBHOOK_INBOX_FILE = path.join(PARTNERS_DATA_DIR, "webhook_inbox.json");
const WEBHOOK_RATE_WINDOW_MS = 10 * 60 * 1000;
const WEBHOOK_RATE_MAX = 60;
const webhookRateMap = new Map<string, number[]>();

type WebhookItemStatus = "pending" | "synced" | "unmatched" | "ignored";

interface StoredWebhookItem {
  id: string;
  kind: "partner" | "meeting";
  status: WebhookItemStatus;
  receivedAt: string;
  processedAt?: string;
  linkedEntityId?: string;
  note?: string;
  payload: Record<string, string>;
}

function getWebhookSecret(): string {
  return String(process.env.PARTNERS_WEBHOOK_SECRET || "").trim();
}

function safeEqualSecret(provided: string, expected: string): boolean {
  if (!provided || !expected) return false;
  const h1 = crypto.createHash("sha256").update(provided).digest();
  const h2 = crypto.createHash("sha256").update(expected).digest();
  return crypto.timingSafeEqual(h1, h2);
}

function checkWebhookRateLimit(ip: string): boolean {
  const now = Date.now();
  const list = (webhookRateMap.get(ip) || []).filter(
    (t) => now - t < WEBHOOK_RATE_WINDOW_MS
  );
  if (list.length >= WEBHOOK_RATE_MAX) {
    webhookRateMap.set(ip, list);
    return false;
  }
  list.push(now);
  webhookRateMap.set(ip, list);
  if (webhookRateMap.size > 500) {
    webhookRateMap.clear();
  }
  return true;
}

function ensurePartnersDataDir(): void {
  if (!fs.existsSync(PARTNERS_DATA_DIR)) {
    fs.mkdirSync(PARTNERS_DATA_DIR, { recursive: true });
  }
}

function readWebhookInbox(): StoredWebhookItem[] {
  ensurePartnersDataDir();
  const resolved = path.resolve(WEBHOOK_INBOX_FILE);
  if (!resolved.startsWith(PARTNERS_DATA_DIR + path.sep)) return [];
  try {
    if (!fs.existsSync(resolved)) return [];
    const parsed = JSON.parse(fs.readFileSync(resolved, "utf-8"));
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

function writeWebhookInbox(items: StoredWebhookItem[]): void {
  ensurePartnersDataDir();
  const resolved = path.resolve(WEBHOOK_INBOX_FILE);
  if (!resolved.startsWith(PARTNERS_DATA_DIR + path.sep)) {
    throw new Error("Invalid storage path");
  }
  // Retain all pending/unmatched items plus the 200 most recent processed items
  const active = items.filter(
    (i) => i.status === "pending" || i.status === "unmatched"
  );
  const done = items
    .filter((i) => i.status === "synced" || i.status === "ignored")
    .slice(0, 200);
  fs.writeFileSync(resolved, JSON.stringify([...active, ...done], null, 2), "utf-8");
}

function sanitizeText(raw: unknown, maxLen: number): string {
  return String(raw || "")
    .replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/g, "")
    .trim()
    .slice(0, maxLen);
}

function requireWebhookSecret(
  req: Request,
  res: Response,
  next: NextFunction
): void {
  const clientIp =
    String(req.headers["x-forwarded-for"] || "").split(",")[0].trim() ||
    req.ip ||
    "unknown";
  if (!checkWebhookRateLimit(clientIp)) {
    res.status(429).json({
      ok: false,
      error: "Demasiados pedidos. Tente novamente mais tarde.",
    });
    return;
  }

  const expected = getWebhookSecret();
  if (!expected) {
    res.status(503).json({
      ok: false,
      error: "PARTNERS_WEBHOOK_SECRET não está configurado no servidor.",
    });
    return;
  }

  const headerSecret = String(req.headers["x-webhook-secret"] || "").trim();
  const authHeader = String(req.headers.authorization || "");
  const bearerMatch = authHeader.match(/^Bearer\s+(.+)$/i);
  const provided = headerSecret || bearerMatch?.[1]?.trim() || "";

  if (!safeEqualSecret(provided, expected)) {
    res.status(401).json({ ok: false, error: "Chave de webhook inválida." });
    return;
  }

  next();
}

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

interface SmtpTransportCandidate {
  host: string;
  servername: string;
  port: number;
  secure: boolean;
  requireTLS: boolean;
}

async function resolveSmtpConnectHost(host: string): Promise<string> {
  if (net.isIP(host)) return host;
  try {
    const ipv4List = await Promise.race<string[]>([
      dns.resolve4(host),
      new Promise<string[]>((_, reject) =>
        setTimeout(() => reject(new Error("DNS IPv4 lookup timeout")), 3000)
      ),
    ]);
    if (Array.isArray(ipv4List) && ipv4List.length > 0 && net.isIPv4(ipv4List[0])) {
      return ipv4List[0];
    }
  } catch {
    // Fall back to original hostname for IPv6-only or custom DNS setups
  }
  return host;
}

function buildSmtpCandidates(
  smtp: { host: string; port: number; secure: boolean },
  connectHost: string
): SmtpTransportCandidate[] {
  const candidates: SmtpTransportCandidate[] = [];
  const pushUnique = (port: number, secure: boolean, requireTLS: boolean) => {
    if (!candidates.some((c) => c.port === port && c.secure === secure)) {
      candidates.push({
        host: connectHost,
        servername: smtp.host,
        port,
        secure,
        requireTLS,
      });
    }
  };

  pushUnique(smtp.port, smtp.secure, !smtp.secure);

  if (smtp.port === 465) {
    // Guard against mismatched SMTP_SECURE=false on 465, then fall back to STARTTLS 587
    pushUnique(465, true, false);
    pushUnique(587, false, true);
  } else if (smtp.port === 587) {
    // Guard against mismatched SMTP_SECURE=true on 587, then fall back to implicit TLS 465
    pushUnique(587, false, true);
    pushUnique(465, true, false);
  }

  return candidates;
}

function isRetriableSmtpError(err: any): boolean {
  const code = String(err?.code || "").toUpperCase();
  const responseCode = Number(err?.responseCode || 0);
  if (
    code === "EAUTH" ||
    code === "EENVELOPE" ||
    responseCode === 535 ||
    responseCode === 534 ||
    responseCode === 530
  ) {
    return false;
  }
  if (
    [
      "ETIMEDOUT",
      "ESOCKET",
      "ECONNECTION",
      "ECONNREFUSED",
      "ECONNRESET",
      "EHOSTUNREACH",
      "ENETUNREACH",
      "EDNS",
      "EAI_AGAIN",
      "ETLS",
    ].includes(code)
  ) {
    return true;
  }
  const msg = String(err?.message || "");
  return /timeout|greeting never received|wrong version number|refused|unreachable/i.test(
    msg
  );
}

function createSmtpTransporter(
  candidate: SmtpTransportCandidate,
  auth: { user: string; pass: string }
) {
  return nodemailer.createTransport({
    host: candidate.host,
    port: candidate.port,
    secure: candidate.secure,
    requireTLS: candidate.requireTLS,
    tls: {
      servername: candidate.servername,
      rejectUnauthorized: true,
    },
    auth,
    connectionTimeout: 8000,
    greetingTimeout: 8000,
    socketTimeout: 12000,
    dnsTimeout: 4000,
  });
}

function formatSmtpFailureMessage(
  err: any,
  smtpHost: string,
  triedPorts: number[]
): string {
  const raw = String(err?.message || "Erro ao enviar lote de emails.").slice(0, 200);
  const uniquePorts = Array.from(new Set(triedPorts));
  if (/timeout/i.test(raw) || String(err?.code || "").toUpperCase() === "ETIMEDOUT") {
    const portsLabel = uniquePorts.length > 0 ? uniquePorts.join("/") : "—";
    return `Tempo limite ao ligar ao servidor SMTP (${smtpHost}, portas testadas: ${portsLabel}). Verifique SMTP_HOST/SMTP_PORT e se a rede do servidor permite ligações SMTP de saída.`;
  }
  return raw;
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
    const customTag = String(req.body?.tag || "").replace(/[\r\n]/g, " ").trim().slice(0, 40);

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

    const connectHost = await resolveSmtpConnectHost(smtp.host);
    const candidates = buildSmtpCandidates(smtp, connectHost);

    const kindLabel = customTag || KIND_LABELS[kind] || "Comunicado";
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
    <div style="padding:18px 28px;background:#f4f4f5;border-top:1px solid #e4e4e7;font-size:12px;line-height:1.6;color:#52525b;">
      <strong style="color:#18181b;">Precisa de falar connosco ou levantar o seu saldo?</strong><br/>
      Email: <a href="mailto:contacto@agencia-vela.com" style="color:#FF221C;text-decoration:none;font-weight:600;">contacto@agencia-vela.com</a><br/>
      WhatsApp: <a href="https://wa.me/351968334043" style="color:#FF221C;text-decoration:none;font-weight:600;">968 334 043</a>
    </div>
  </div>
</body>
</html>`;

    const textBody = `Vela Partners — ${kindLabel}\n\n${title}\n\n${message}\n\n---\nPrecisa de falar connosco ou levantar o seu saldo?\nEmail: contacto@agencia-vela.com\nWhatsApp: 968 334 043\nEquipa Vela Partners`;

    // Send in BCC batches of 25 so partner email addresses stay private from each other
    const batchSize = 25;
    let sentCount = 0;
    let failedCount = 0;
    let lastError = "";
    let activeTransporter: ReturnType<typeof createSmtpTransporter> | null = null;
    const triedPorts: number[] = [];

    const closeTransporter = (t: ReturnType<typeof createSmtpTransporter> | null) => {
      try {
        t?.close();
      } catch {
        // ignore close errors
      }
    };

    try {
      for (let i = 0; i < recipients.length; i += batchSize) {
        const batch = recipients.slice(i, i + batchSize);
        const mailPayload = {
          from: smtp.from,
          to: smtp.from,
          bcc: batch,
          subject: safeSubject,
          text: textBody,
          html: htmlBody,
        };

        let batchSent = false;
        let batchErr: any = null;

        if (activeTransporter) {
          try {
            await activeTransporter.sendMail(mailPayload);
            batchSent = true;
          } catch (err: any) {
            batchErr = err;
            if (!isRetriableSmtpError(err)) {
              // Do not retry non-connection errors on other ports
            } else {
              closeTransporter(activeTransporter);
              activeTransporter = null;
            }
          }
        }

        if (!batchSent && (!batchErr || isRetriableSmtpError(batchErr))) {
          for (const candidate of candidates) {
            const t = createSmtpTransporter(candidate, {
              user: smtp.user,
              pass: smtp.pass,
            });
            triedPorts.push(candidate.port);
            try {
              await t.sendMail(mailPayload);
              activeTransporter = t;
              batchSent = true;
              batchErr = null;
              break;
            } catch (err: any) {
              closeTransporter(t);
              batchErr = err;
              if (!isRetriableSmtpError(err)) {
                break;
              }
            }
          }
        }

        if (batchSent) {
          sentCount += batch.length;
        } else {
          failedCount += batch.length;
          lastError = formatSmtpFailureMessage(batchErr, smtp.host, triedPorts);
          console.warn(
            `[PARTNERS EMAIL] Batch send failed (${smtp.host}, ports ${Array.from(new Set(triedPorts)).join("/") || smtp.port}):`,
            String(batchErr?.message || lastError).slice(0, 200)
          );
        }
      }
    } finally {
      closeTransporter(activeTransporter);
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

  // --- Site Webhook Integration (agencia-vela.com -> CRM Vela Partners) ---

  app.post("/api/partners/webhook/partner", requireWebhookSecret, (req, res) => {
    const body = req.body && typeof req.body === "object" ? req.body : {};
    const name = sanitizeText(body.name, 120);
    const email = sanitizeText(body.email, 160).toLowerCase();
    const referralCode = sanitizeText(body.referralCode || body.ref, 40);
    const phone = sanitizeText(body.phone, 40);
    const company = sanitizeText(body.company, 120);
    const area = sanitizeText(body.area, 80);
    const referredByCode = sanitizeText(
      body.referredByCode || body.friendCode || body.referrerCode,
      40
    );
    const acquisitionSource = sanitizeText(
      body.acquisitionSource || body.source || body.howDidYouHear || body.origin,
      80
    );
    const acquisitionSourceOther = sanitizeText(
      body.acquisitionSourceOther || body.sourceOther || body.otherSource || body.sourceDetails,
      200
    );
    const notes = sanitizeText(body.notes, 1000);
    const rawEventId = sanitizeText(body.sourceEventId, 120);

    if (!name) {
      return res.status(400).json({ ok: false, error: "Campo 'name' é obrigatório." });
    }
    if (!SINGLE_EMAIL_REGEX.test(email)) {
      return res.status(400).json({ ok: false, error: "Campo 'email' inválido." });
    }
    if (!REFERRAL_CODE_REGEX.test(referralCode)) {
      return res.status(400).json({
        ok: false,
        error: "Campo 'referralCode' inválido (3-40 caracteres: letras, números, _ ou -).",
      });
    }
    if (referredByCode && !REFERRAL_CODE_REGEX.test(referredByCode)) {
      return res.status(400).json({
        ok: false,
        error: "Campo 'referredByCode' inválido.",
      });
    }

    const eventId = SAFE_EVENT_ID_REGEX.test(rawEventId)
      ? rawEventId
      : `prt_${referralCode.toLowerCase()}`;

    const items = readWebhookInbox();
    const codeLower = referralCode.toLowerCase();
    const duplicate = items.find(
      (item) =>
        item.kind === "partner" &&
        (item.id === eventId ||
          (item.payload.referralCode || "").toLowerCase() === codeLower ||
          (item.payload.email || "").toLowerCase() === email)
    );

    if (duplicate) {
      return res.status(200).json({
        ok: true,
        duplicate: true,
        eventId: duplicate.id,
        status: duplicate.status,
      });
    }

    const entry: StoredWebhookItem = {
      id: eventId,
      kind: "partner",
      status: "pending",
      receivedAt: new Date().toISOString(),
      payload: {
        name,
        email,
        referralCode,
        ...(phone ? { phone } : {}),
        ...(company ? { company } : {}),
        ...(area ? { area } : {}),
        ...(referredByCode ? { referredByCode } : {}),
        ...(acquisitionSource ? { acquisitionSource } : {}),
        ...(acquisitionSourceOther ? { acquisitionSourceOther } : {}),
        ...(notes ? { notes } : {}),
      },
    };

    writeWebhookInbox([entry, ...items]);
    return res.status(201).json({ ok: true, duplicate: false, eventId: entry.id });
  });

  app.post("/api/partners/webhook/meeting", requireWebhookSecret, (req, res) => {
    const body = req.body && typeof req.body === "object" ? req.body : {};
    const referralCode = sanitizeText(body.referralCode || body.ref, 40);
    const clientName = sanitizeText(body.clientName || body.name, 160);
    const clientContact = sanitizeText(
      body.clientContact || body.clientEmail || body.clientPhone || body.email || body.phone,
      160
    );
    const service = sanitizeText(body.service, 120);
    const area = sanitizeText(body.area, 80);
    const channel = sanitizeText(body.channel, 80) || "Link de Parceiro (Site)";
    const rawScheduledAt = sanitizeText(body.scheduledAt || body.date, 40);
    const calendarEventId = sanitizeText(body.calendarEventId, 120);
    const notes = sanitizeText(body.notes || body.description, 800);
    const rawEventId = sanitizeText(body.sourceEventId, 120);

    if (!REFERRAL_CODE_REGEX.test(referralCode)) {
      return res.status(400).json({
        ok: false,
        error: "Campo 'referralCode' (ref) inválido ou em falta.",
      });
    }
    if (!clientName) {
      return res.status(400).json({ ok: false, error: "Campo 'clientName' é obrigatório." });
    }

    let scheduledAt = new Date().toISOString();
    if (rawScheduledAt) {
      const parsed = new Date(rawScheduledAt);
      if (Number.isNaN(parsed.getTime())) {
        return res.status(400).json({
          ok: false,
          error: "Campo 'scheduledAt' inválido (use formato ISO 8601).",
        });
      }
      scheduledAt = parsed.toISOString();
    }

    const hashFallback = crypto
      .createHash("sha256")
      .update(`${referralCode.toLowerCase()}|${clientName.toLowerCase()}|${scheduledAt}`)
      .digest("hex")
      .slice(0, 16);

    const eventId = SAFE_EVENT_ID_REGEX.test(rawEventId)
      ? rawEventId
      : SAFE_EVENT_ID_REGEX.test(calendarEventId)
      ? `mtg_${calendarEventId}`
      : `mtg_${hashFallback}`;

    const items = readWebhookInbox();
    const duplicate = items.find(
      (item) =>
        item.kind === "meeting" &&
        (item.id === eventId ||
          (calendarEventId && item.payload.calendarEventId === calendarEventId))
    );

    if (duplicate) {
      return res.status(200).json({
        ok: true,
        duplicate: true,
        eventId: duplicate.id,
        status: duplicate.status,
      });
    }

    const entry: StoredWebhookItem = {
      id: eventId,
      kind: "meeting",
      status: "pending",
      receivedAt: new Date().toISOString(),
      payload: {
        referralCode,
        clientName,
        channel,
        scheduledAt,
        ...(clientContact ? { clientContact } : {}),
        ...(service ? { service } : {}),
        ...(area ? { area } : {}),
        ...(calendarEventId ? { calendarEventId } : {}),
        ...(notes ? { notes } : {}),
      },
    };

    writeWebhookInbox([entry, ...items]);
    return res.status(201).json({ ok: true, duplicate: false, eventId: entry.id });
  });

  app.get("/api/partners/webhook/status", requireTeamAdmin, (_req, res) => {
    const items = readWebhookInbox();
    return res.json({
      ok: true,
      configured: Boolean(getWebhookSecret()),
      pendingCount: items.filter((i) => i.status === "pending").length,
      unmatchedCount: items.filter((i) => i.status === "unmatched").length,
      syncedCount: items.filter((i) => i.status === "synced").length,
      totalCount: items.length,
    });
  });

  app.get("/api/partners/webhook/inbox", requireTeamAdmin, (_req, res) => {
    const items = readWebhookInbox().sort((a, b) =>
      b.receivedAt.localeCompare(a.receivedAt)
    );
    return res.json({
      ok: true,
      configured: Boolean(getWebhookSecret()),
      items,
    });
  });

  app.post("/api/partners/webhook/inbox/ack", requireTeamAdmin, (req, res) => {
    const id = sanitizeText(req.body?.id, 128);
    const status = sanitizeText(req.body?.status, 20) as WebhookItemStatus;
    const linkedEntityId = sanitizeText(req.body?.linkedEntityId, 128);
    const note = sanitizeText(req.body?.note, 240);

    if (!id || !["synced", "unmatched", "ignored"].includes(status)) {
      return res.status(400).json({ ok: false, error: "Parâmetros inválidos." });
    }

    const items = readWebhookInbox();
    const idx = items.findIndex((i) => i.id === id);
    if (idx === -1) {
      return res.status(404).json({ ok: false, error: "Evento não encontrado na fila." });
    }

    items[idx] = {
      ...items[idx],
      status,
      processedAt: new Date().toISOString(),
      ...(linkedEntityId ? { linkedEntityId } : {}),
      ...(note ? { note } : { note: undefined }),
    };

    writeWebhookInbox(items);
    return res.json({ ok: true, item: items[idx] });
  });
}
