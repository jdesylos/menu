import database from "infra/database.js";

const UUID_PATTERN =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

const SENSITIVE_METADATA_KEYS = new Set([
  "token",
  "token_id",
  "password",
  "secret",
  "ip",
  "ip_hash",
]);

function sanitizeMetadata(metadata) {
  if (!metadata || typeof metadata !== "object" || Array.isArray(metadata)) {
    return {};
  }

  const clean = {};
  for (const [key, value] of Object.entries(metadata)) {
    if (!SENSITIVE_METADATA_KEYS.has(key.toLowerCase())) {
      clean[key] = value;
    }
  }
  return clean;
}

function sanitizeEntry(row) {
  if (!row || typeof row !== "object") return row;
  return {
    ...row,
    metadata: sanitizeMetadata(row.metadata),
  };
}

async function record({
  action,
  actorUserId,
  targetUserId,
  ip,
  metadata = null,
}) {
  try {
    await database.query({
      text: `
        INSERT INTO
          audit_logs (action, actor_user_id, target_user_id, ip, metadata)
        VALUES
          ($1, $2, $3, $4, $5::jsonb)
      ;`,
      values: [
        action,
        actorUserId || null,
        targetUserId || null,
        ip || null,
        JSON.stringify(sanitizeMetadata(metadata)),
      ],
    });
  } catch (error) {
    // Audit log nunca deve quebrar o fluxo principal.
    // Apenas registra falha no console (sanitizado, sem cause chain).
    console.error({
      name: "AuditLogWriteError",
      action,
      underlyingErrorName: error?.name,
    });
  }
}

async function findByUserId(userId, { limit = 50 } = {}) {
  if (typeof userId !== "string" || !UUID_PATTERN.test(userId)) {
    return [];
  }

  const safeLimit = Math.min(Math.max(Number(limit) || 50, 1), 100);
  const results = await database.query({
    text: `
      SELECT
        id,
        actor_user_id,
        target_user_id,
        action,
        metadata,
        created_at
      FROM
        audit_logs
      WHERE
        actor_user_id = $1
        OR target_user_id = $1
      ORDER BY
        created_at DESC
      LIMIT
        $2
    ;`,
    values: [userId, safeLimit],
  });

  return results.rows.map(sanitizeEntry);
}

async function findRecentForAdmin(adminUser, { limit = 8 } = {}) {
  const features = Array.isArray(adminUser?.features) ? adminUser.features : [];
  const allowedClauses = [];
  const values = [];

  if (features.includes("manage:place")) {
    allowedClauses.push(
      "a.action LIKE 'admin.place.%'",
      "a.action LIKE 'suggestion.%'",
    );
  }

  if (features.includes("manage:menu")) {
    allowedClauses.push(
      "a.action LIKE 'admin.menu.%'",
      "a.action IN ('menu.replace', 'vision.read')",
    );
  }

  if (features.includes("manage:support")) {
    allowedClauses.push(
      "a.action LIKE 'admin.support_request.%'",
      "a.action LIKE 'admin.support_notifications.%'",
      "a.action LIKE 'support.%'",
    );
  }

  if (features.includes("read:user:admin")) {
    allowedClauses.push(
      "a.action LIKE 'admin.user_%'",
      "a.action LIKE 'user.%'",
      "a.action LIKE 'session.%'",
      "a.action LIKE 'admin.session.%'",
      "a.action LIKE 'recovery.%'",
      "a.action LIKE 'admin.recovery.%'",
      "a.action LIKE 'account_recovery.%'",
      "a.action = 'admin.dev_session.created'",
    );
  } else if (
    typeof adminUser?.id === "string" &&
    UUID_PATTERN.test(adminUser.id)
  ) {
    values.push(adminUser.id);
    allowedClauses.push(
      `(a.actor_user_id = $${values.length} AND a.target_user_id IS NULL)`,
    );
  }

  if (allowedClauses.length === 0) {
    return [];
  }

  const safeLimit = Math.min(Math.max(Number(limit) || 8, 1), 50);
  values.push(safeLimit);

  const results = await database.query({
    text: `
      SELECT
        a.id,
        a.action,
        a.metadata,
        a.created_at,
        u.username AS actor_username
      FROM
        audit_logs a
        LEFT JOIN users u ON u.id = a.actor_user_id
      WHERE
        (${allowedClauses.join(" OR ")})
      ORDER BY
        a.created_at DESC
      LIMIT
        $${values.length}
    ;`,
    values,
  });

  return results.rows.map(sanitizeEntry);
}

const auditLog = {
  record,
  findByUserId,
  findRecentForAdmin,
  sanitizeMetadata,
};

export default auditLog;
