import database from "infra/database.js";
import email from "infra/email.js";
import { ValidationError } from "infra/errors.js";
import webserver from "infra/webserver.js";
import { renderBrandedEmailHtml } from "lib/emailLayout.js";
import { CONTATO_SUPORTE } from "lib/identidade.js";
import { buildAdminNewRequestEmailContent } from "lib/supportEmailTemplate.js";

const RECIPIENT_MODES = [
  "support_admins",
  "all_admins",
  "selected_admins",
  "custom_only",
];
const DELIVERY_MODES = ["individual", "bcc", "to_list"];
const CATEGORIES = [
  "missing_place",
  "nonexistent_place",
  "account_help",
  "general_help",
];

const UPDATE_KEYS = [
  "enabled",
  "recipient_mode",
  "selected_user_ids",
  "extra_emails",
  "delivery_mode",
  "categories",
  "notify_direct_requests",
  "notify_recovery_escalation",
];

const UUID_PATTERN =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const MAX_SELECTED_USERS = 50;
const MAX_EXTRA_EMAILS = 25;
const EMAIL_MAX_LENGTH = 254;

function createDefaultSettings() {
  return {
    enabled: true,
    recipient_mode: "support_admins",
    selected_user_ids: [],
    extra_emails: [],
    delivery_mode: "individual",
    categories: [...CATEGORIES],
    notify_direct_requests: true,
    notify_recovery_escalation: true,
    updated_by: null,
    updated_by_username: null,
    updated_at: null,
  };
}

function normalizeStoredRow(row) {
  if (!row) {
    return createDefaultSettings();
  }

  return {
    enabled: Boolean(row.enabled),
    recipient_mode: RECIPIENT_MODES.includes(row.recipient_mode)
      ? row.recipient_mode
      : "support_admins",
    selected_user_ids: Array.isArray(row.selected_user_ids)
      ? row.selected_user_ids.filter((id) => UUID_PATTERN.test(String(id)))
      : [],
    extra_emails: Array.isArray(row.extra_emails)
      ? deduplicateEmails(row.extra_emails)
      : [],
    delivery_mode: DELIVERY_MODES.includes(row.delivery_mode)
      ? row.delivery_mode
      : "individual",
    categories: Array.isArray(row.categories)
      ? row.categories.filter((cat) => CATEGORIES.includes(cat))
      : [...CATEGORIES],
    notify_direct_requests:
      row.notify_direct_requests === undefined
        ? true
        : Boolean(row.notify_direct_requests),
    notify_recovery_escalation:
      row.notify_recovery_escalation === undefined
        ? true
        : Boolean(row.notify_recovery_escalation),
    updated_by: row.updated_by || null,
    updated_by_username: row.updated_by_username || null,
    updated_at: row.updated_at || null,
  };
}

function deduplicateEmails(rawList) {
  const seen = new Set();
  const cleanList = [];
  for (const raw of rawList) {
    const clean = typeof raw === "string" ? raw.trim() : "";
    if (!clean || clean.length > EMAIL_MAX_LENGTH || !EMAIL_PATTERN.test(clean))
      continue;
    const key = clean.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    cleanList.push(clean);
  }
  return cleanList;
}

function parseExtraEmailsInput(rawValue) {
  if (rawValue === undefined || rawValue === null) {
    return [];
  }

  let tokens = [];
  if (typeof rawValue === "string") {
    tokens = rawValue
      .split(/[,;\r\n]+/)
      .map((item) => item.trim())
      .filter(Boolean);
  } else if (Array.isArray(rawValue)) {
    for (const item of rawValue) {
      if (typeof item !== "string") {
        throw new ValidationError({
          message: "Cada e-mail adicional precisa ser um texto válido.",
          action: "Revise a lista de e-mails adicionais e tente novamente.",
        });
      }
      const trimmed = item.trim();
      if (trimmed) tokens.push(trimmed);
    }
  } else {
    throw new ValidationError({
      message: "O campo de e-mails adicionais possui formato inválido.",
      action: "Informe uma lista de endereços de e-mail válidos.",
    });
  }

  const seen = new Set();
  const parsed = [];
  for (const token of tokens) {
    if (token.length > EMAIL_MAX_LENGTH || !EMAIL_PATTERN.test(token)) {
      throw new ValidationError({
        message: `O e-mail adicional "${token}" não é válido.`,
        action: "Corrija ou remova o endereço inválido antes de salvar.",
      });
    }
    const key = token.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    parsed.push(token);
  }

  if (parsed.length > MAX_EXTRA_EMAILS) {
    throw new ValidationError({
      message: `Informe no máximo ${MAX_EXTRA_EMAILS} e-mails adicionais.`,
      action: "Reduza a quantidade de endereços adicionais e tente novamente.",
    });
  }

  return parsed;
}

function parseSelectedUserIds(rawValue) {
  if (rawValue === undefined || rawValue === null) {
    return [];
  }
  if (!Array.isArray(rawValue)) {
    throw new ValidationError({
      message: "A lista de administradores selecionados precisa ser um array.",
      action: "Selecione as contas administrativas desejadas e tente de novo.",
    });
  }

  const seen = new Set();
  const parsed = [];
  for (const item of rawValue) {
    if (typeof item !== "string" || !UUID_PATTERN.test(item.trim())) {
      throw new ValidationError({
        message:
          "Um dos administradores selecionados possui identificador inválido.",
        action: "Atualize a página e selecione novamente os destinatários.",
      });
    }
    const normalized = item.trim().toLowerCase();
    if (seen.has(normalized)) continue;
    seen.add(normalized);
    parsed.push(normalized);
  }

  if (parsed.length > MAX_SELECTED_USERS) {
    throw new ValidationError({
      message: `Selecione no máximo ${MAX_SELECTED_USERS} contas administrativas.`,
      action: "Reduza a seleção ou use a opção Todos os administradores.",
    });
  }

  return parsed;
}

function parseCategories(rawValue) {
  if (!Array.isArray(rawValue)) {
    throw new ValidationError({
      message: "As categorias monitoradas precisam ser enviadas em lista.",
      action: "Marque ao menos as categorias que deseja receber.",
    });
  }

  const seen = new Set();
  const parsed = [];
  for (const item of rawValue) {
    if (!CATEGORIES.includes(item)) {
      throw new ValidationError({
        message: `A categoria "${item}" não é reconhecida.`,
        action: `Use apenas categorias válidas (${CATEGORIES.join(", ")}).`,
      });
    }
    if (seen.has(item)) continue;
    seen.add(item);
    parsed.push(item);
  }

  return parsed;
}

function validateBooleanField(value, label) {
  if (typeof value !== "boolean") {
    throw new ValidationError({
      message: `O campo "${label}" precisa ser verdadeiro ou falso.`,
      action: "Revise as opções marcadas e tente salvar novamente.",
    });
  }
  return value;
}

function validateUpdateInput(current, rawInput) {
  if (
    typeof rawInput !== "object" ||
    rawInput === null ||
    Array.isArray(rawInput)
  ) {
    throw new ValidationError({
      message: "Os dados de configuração precisam ser um objeto.",
      action: "Envie as opções de notificação em formato JSON.",
    });
  }

  const unknown = Object.keys(rawInput).filter((k) => !UPDATE_KEYS.includes(k));
  if (unknown.length > 0) {
    throw new ValidationError({
      message: `Campo desconhecido na configuração: ${unknown.join(", ")}.`,
      action: `Envie apenas os campos aceitos (${UPDATE_KEYS.join(", ")}).`,
    });
  }

  const enabled =
    rawInput.enabled !== undefined
      ? validateBooleanField(rawInput.enabled, "enabled")
      : current.enabled;

  const recipientMode =
    rawInput.recipient_mode !== undefined
      ? rawInput.recipient_mode
      : current.recipient_mode;
  if (!RECIPIENT_MODES.includes(recipientMode)) {
    throw new ValidationError({
      message: `O modo de destinatários "${recipientMode}" não é válido.`,
      action: `Escolha um destes modos: ${RECIPIENT_MODES.join(", ")}.`,
    });
  }

  const deliveryMode =
    rawInput.delivery_mode !== undefined
      ? rawInput.delivery_mode
      : current.delivery_mode;
  if (!DELIVERY_MODES.includes(deliveryMode)) {
    throw new ValidationError({
      message: `O modo de envio "${deliveryMode}" não é válido.`,
      action: `Escolha um destes modos: ${DELIVERY_MODES.join(", ")}.`,
    });
  }

  const selectedUserIds =
    rawInput.selected_user_ids !== undefined
      ? parseSelectedUserIds(rawInput.selected_user_ids)
      : current.selected_user_ids;

  const extraEmails =
    rawInput.extra_emails !== undefined
      ? parseExtraEmailsInput(rawInput.extra_emails)
      : current.extra_emails;

  const categories =
    rawInput.categories !== undefined
      ? parseCategories(rawInput.categories)
      : current.categories;

  const notifyDirectRequests =
    rawInput.notify_direct_requests !== undefined
      ? validateBooleanField(
          rawInput.notify_direct_requests,
          "notify_direct_requests",
        )
      : current.notify_direct_requests;

  const notifyRecoveryEscalation =
    rawInput.notify_recovery_escalation !== undefined
      ? validateBooleanField(
          rawInput.notify_recovery_escalation,
          "notify_recovery_escalation",
        )
      : current.notify_recovery_escalation;

  if (
    enabled &&
    recipientMode === "selected_admins" &&
    selectedUserIds.length === 0 &&
    extraEmails.length === 0
  ) {
    throw new ValidationError({
      message:
        "Selecione ao menos um administrador ou informe um e-mail adicional.",
      action:
        "Marque quem deve receber os avisos ou desative temporariamente o envio.",
    });
  }

  if (enabled && recipientMode === "custom_only" && extraEmails.length === 0) {
    throw new ValidationError({
      message:
        "Informe ao menos um endereço em e-mails adicionais para usar este modo.",
      action:
        "Preencha os e-mails personalizados ou escolha outra regra de destinatários.",
    });
  }

  return {
    enabled,
    recipient_mode: recipientMode,
    selected_user_ids: selectedUserIds,
    extra_emails: extraEmails,
    delivery_mode: deliveryMode,
    categories,
    notify_direct_requests: notifyDirectRequests,
    notify_recovery_escalation: notifyRecoveryEscalation,
  };
}

function resolveRecipientEmails(settings, adminAccounts = []) {
  const safeSettings = normalizeStoredRow(settings);
  const selectedSet = new Set(
    safeSettings.selected_user_ids.map((id) => String(id).toLowerCase()),
  );

  let fromAdmins = [];
  if (safeSettings.recipient_mode === "support_admins") {
    fromAdmins = adminAccounts
      .filter((acc) => acc.has_manage_support)
      .map((acc) => acc.email);
  } else if (safeSettings.recipient_mode === "all_admins") {
    fromAdmins = adminAccounts.map((acc) => acc.email);
  } else if (safeSettings.recipient_mode === "selected_admins") {
    fromAdmins = adminAccounts
      .filter((acc) => selectedSet.has(String(acc.id).toLowerCase()))
      .map((acc) => acc.email);
  }

  return deduplicateEmails([...fromAdmins, ...safeSettings.extra_emails]);
}

async function getSettings() {
  try {
    const result = await database.query({
      text: `
        SELECT
          sns.*,
          u.username AS updated_by_username
        FROM
          support_notification_settings sns
          LEFT JOIN users u ON u.id = sns.updated_by
        WHERE
          sns.singleton = true
        LIMIT 1
      ;`,
    });

    return normalizeStoredRow(result.rows[0] || null);
  } catch (error) {
    if (error?.cause?.code === "42P01") {
      return createDefaultSettings();
    }
    throw error;
  }
}

async function listEligibleAdminAccounts() {
  const result = await database.query({
    text: `
      SELECT
        id,
        username,
        TRIM(email) AS email,
        ('manage:support' = ANY(features)) AS has_manage_support
      FROM
        users
      WHERE
        deleted_at IS NULL
        AND email IS NOT NULL
        AND TRIM(email) <> ''
        AND 'admin' = ANY(features)
      ORDER BY
        LOWER(COALESCE(username, email)) ASC,
        created_at ASC,
        id ASC
    ;`,
  });

  return result.rows.filter(
    (row) =>
      typeof row.email === "string" &&
      row.email.length <= EMAIL_MAX_LENGTH &&
      EMAIL_PATTERN.test(row.email),
  );
}

async function getForAdminPanel() {
  const [settings, adminAccounts] = await Promise.all([
    getSettings(),
    listEligibleAdminAccounts(),
  ]);

  return {
    settings,
    admin_accounts: adminAccounts,
    resolved_recipients: resolveRecipientEmails(settings, adminAccounts),
  };
}

async function updateSettings(adminUser, rawInput) {
  const current = await getSettings();
  const next = validateUpdateInput(current, rawInput);

  await database.query({
    text: `
      INSERT INTO
        support_notification_settings (
          singleton,
          enabled,
          recipient_mode,
          selected_user_ids,
          extra_emails,
          delivery_mode,
          categories,
          notify_direct_requests,
          notify_recovery_escalation,
          updated_by,
          updated_at
        )
      VALUES
        (true, $1, $2, $3::uuid[], $4::text[], $5, $6::text[], $7, $8, $9, timezone('utc', now()))
      ON CONFLICT (singleton) DO UPDATE SET
        enabled = EXCLUDED.enabled,
        recipient_mode = EXCLUDED.recipient_mode,
        selected_user_ids = EXCLUDED.selected_user_ids,
        extra_emails = EXCLUDED.extra_emails,
        delivery_mode = EXCLUDED.delivery_mode,
        categories = EXCLUDED.categories,
        notify_direct_requests = EXCLUDED.notify_direct_requests,
        notify_recovery_escalation = EXCLUDED.notify_recovery_escalation,
        updated_by = EXCLUDED.updated_by,
        updated_at = timezone('utc', now())
    ;`,
    values: [
      next.enabled,
      next.recipient_mode,
      next.selected_user_ids,
      next.extra_emails,
      next.delivery_mode,
      next.categories,
      next.notify_direct_requests,
      next.notify_recovery_escalation,
      adminUser?.id || null,
    ],
  });

  return await getForAdminPanel();
}

// Dispara aviso por e-mail sobre nova solicitação respeitando as opções salvas
// no painel (destinatários, modo de entrega SMTP e filtros de origem/categoria).
async function notifyNewRequest(requestItem, { source = "direct" } = {}) {
  if (!requestItem) {
    return { sent: 0, failed: 0 };
  }

  try {
    const settings = await getSettings();
    if (!settings.enabled) {
      return { sent: 0, failed: 0 };
    }

    if (
      source === "recovery_escalation" &&
      !settings.notify_recovery_escalation
    ) {
      return { sent: 0, failed: 0 };
    }
    if (source === "direct" && !settings.notify_direct_requests) {
      return { sent: 0, failed: 0 };
    }
    if (
      requestItem.category &&
      !settings.categories.includes(requestItem.category)
    ) {
      return { sent: 0, failed: 0 };
    }

    const adminAccounts =
      settings.recipient_mode === "custom_only"
        ? []
        : await listEligibleAdminAccounts();
    const recipients = resolveRecipientEmails(settings, adminAccounts);
    if (recipients.length === 0) {
      return { sent: 0, failed: 0 };
    }

    const supportEmail =
      process.env.SUPPORT_CONTACT_EMAIL?.trim() || CONTATO_SUPORTE;
    const content = buildAdminNewRequestEmailContent(requestItem, {
      origin: webserver.origin,
      supportEmail,
    });
    const html = renderBrandedEmailHtml(content);
    const from = `Menu Spoiler <${CONTATO_SUPORTE}>`;

    if (settings.delivery_mode === "bcc") {
      await email.send({
        from,
        bcc: recipients,
        subject: content.subject,
        text: content.text,
        html,
      });
      return { sent: recipients.length, failed: 0 };
    }

    if (settings.delivery_mode === "to_list") {
      await email.send({
        from,
        to: recipients,
        subject: content.subject,
        text: content.text,
        html,
      });
      return { sent: recipients.length, failed: 0 };
    }

    const outcomes = await Promise.allSettled(
      recipients.map((recipient) =>
        email.send({
          from,
          to: recipient,
          subject: content.subject,
          text: content.text,
          html,
        }),
      ),
    );

    let sent = 0;
    let failed = 0;
    for (const outcome of outcomes) {
      if (outcome.status === "fulfilled") {
        sent += 1;
      } else {
        failed += 1;
        console.error({
          name: "SupportAdminNotificationEmailError",
          requestId: requestItem.id || null,
          underlyingErrorName: outcome.reason?.name,
        });
      }
    }

    return { sent, failed };
  } catch (error) {
    console.error({
      name: "SupportAdminNotificationEmailError",
      requestId: requestItem.id || null,
      underlyingErrorName: error?.name,
    });
    return { sent: 0, failed: 1 };
  }
}

const supportNotification = {
  RECIPIENT_MODES,
  DELIVERY_MODES,
  CATEGORIES,
  createDefaultSettings,
  resolveRecipientEmails,
  getSettings,
  listEligibleAdminAccounts,
  getForAdminPanel,
  updateSettings,
  notifyNewRequest,
};

export default supportNotification;
