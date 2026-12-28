import { useMemo, useState } from "react";
import { apiFetch, formatDateTime } from "lib/adminApi.js";

const CATEGORY_OPTIONS = [
  { id: "missing_place", label: "Adicionar local" },
  { id: "nonexistent_place", label: "Local inexistente" },
  { id: "account_help", label: "Ajuda de conta" },
  { id: "general_help", label: "Ajuda geral" },
];

const DELIVERY_DESCRIPTIONS = {
  individual:
    "Cada destinatário recebe sua própria mensagem, sem expor os demais endereços e isolando falhas.",
  bcc: "Envia uma única mensagem SMTP em cópia oculta (BCC), sem exibir os destinatários entre si.",
  to_list:
    "Envia uma única mensagem com todos visíveis no campo Para, permitindo responder em grupo.",
};

const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

function parseDraftEmails(text) {
  return String(text || "")
    .split(/[,;\r\n]+/)
    .map((item) => item.trim())
    .filter((item) => item.length > 0 && EMAIL_PATTERN.test(item));
}

function computePreviewRecipients({
  recipientMode,
  selectedUserIds,
  extraEmailsText,
  adminAccounts,
}) {
  const selectedSet = new Set(
    (selectedUserIds || []).map((id) => String(id).toLowerCase()),
  );
  let fromAdmins = [];

  if (recipientMode === "support_admins") {
    fromAdmins = adminAccounts
      .filter((acc) => acc.has_manage_support)
      .map((acc) => acc.email);
  } else if (recipientMode === "all_admins") {
    fromAdmins = adminAccounts.map((acc) => acc.email);
  } else if (recipientMode === "selected_admins") {
    fromAdmins = adminAccounts
      .filter((acc) => selectedSet.has(String(acc.id).toLowerCase()))
      .map((acc) => acc.email);
  }

  const extras = parseDraftEmails(extraEmailsText);
  const seen = new Set();
  const list = [];
  for (const raw of [...fromAdmins, ...extras]) {
    const clean = String(raw || "").trim();
    if (!clean) continue;
    const key = clean.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    list.push(clean);
  }
  return list;
}

function buildInitialDraft(data) {
  const s = data?.settings || {};
  return {
    enabled: s.enabled !== false,
    recipientMode: s.recipient_mode || "support_admins",
    selectedUserIds: Array.isArray(s.selected_user_ids)
      ? s.selected_user_ids
      : [],
    extraEmailsText: Array.isArray(s.extra_emails)
      ? s.extra_emails.join(", ")
      : "",
    deliveryMode: s.delivery_mode || "individual",
    categories: Array.isArray(s.categories)
      ? s.categories
      : CATEGORY_OPTIONS.map((c) => c.id),
    notifyDirectRequests: s.notify_direct_requests !== false,
    notifyRecoveryEscalation: s.notify_recovery_escalation !== false,
  };
}

export default function SupportEmailSettingsBox({
  initialData = null,
  onSettingsChange = null,
  onClose = null,
}) {
  const [adminAccounts, setAdminAccounts] = useState(
    initialData?.admin_accounts || [],
  );
  const [metaInfo, setMetaInfo] = useState({
    updatedAt: initialData?.settings?.updated_at || null,
    updatedByUsername: initialData?.settings?.updated_by_username || null,
  });
  const [draft, setDraft] = useState(() => buildInitialDraft(initialData));
  const [carregando, setCarregando] = useState(false);
  const [salvando, setSalvando] = useState(false);
  const [erro, setErro] = useState(null);
  const [sucesso, setSucesso] = useState(null);

  const previewRecipients = useMemo(
    () =>
      computePreviewRecipients({
        recipientMode: draft.recipientMode,
        selectedUserIds: draft.selectedUserIds,
        extraEmailsText: draft.extraEmailsText,
        adminAccounts,
      }),
    [
      adminAccounts,
      draft.extraEmailsText,
      draft.recipientMode,
      draft.selectedUserIds,
    ],
  );

  function aplicarDadosServidor(data) {
    setAdminAccounts(data?.admin_accounts || []);
    setMetaInfo({
      updatedAt: data?.settings?.updated_at || null,
      updatedByUsername: data?.settings?.updated_by_username || null,
    });
    setDraft(buildInitialDraft(data));
    onSettingsChange?.(data);
  }

  async function recarregar() {
    setErro(null);
    setSucesso(null);
    setCarregando(true);
    try {
      const fresh = await apiFetch("/api/v1/admin/support-notifications");
      aplicarDadosServidor(fresh);
    } catch (error) {
      setErro(error.message);
    } finally {
      setCarregando(false);
    }
  }

  function toggleSelectedUser(userId) {
    setDraft((prev) => {
      const exists = prev.selectedUserIds.includes(userId);
      const nextIds = exists
        ? prev.selectedUserIds.filter((id) => id !== userId)
        : [...prev.selectedUserIds, userId];
      return { ...prev, selectedUserIds: nextIds };
    });
  }

  function toggleCategory(categoryId) {
    setDraft((prev) => {
      const exists = prev.categories.includes(categoryId);
      const nextCategories = exists
        ? prev.categories.filter((id) => id !== categoryId)
        : [...prev.categories, categoryId];
      return { ...prev, categories: nextCategories };
    });
  }

  async function handleSubmit(event) {
    event.preventDefault();
    setErro(null);
    setSucesso(null);
    setSalvando(true);
    try {
      const saved = await apiFetch("/api/v1/admin/support-notifications", {
        method: "PUT",
        body: {
          enabled: draft.enabled,
          recipient_mode: draft.recipientMode,
          selected_user_ids: draft.selectedUserIds,
          extra_emails: draft.extraEmailsText,
          delivery_mode: draft.deliveryMode,
          categories: draft.categories,
          notify_direct_requests: draft.notifyDirectRequests,
          notify_recovery_escalation: draft.notifyRecoveryEscalation,
        },
      });
      aplicarDadosServidor(saved);
      setSucesso("Preferências de aviso por e-mail salvas com sucesso.");
    } catch (error) {
      setErro(error.message);
    } finally {
      setSalvando(false);
    }
  }

  return (
    <div id="config-avisos-email" className="adm-section-box">
      <div className="adm-row-between" style={{ marginBottom: 8 }}>
        <div className="adm-row" style={{ gap: 6 }}>
          <strong style={{ fontSize: "0.8125rem" }}>
            Avisos por e-mail de novas solicitações
          </strong>
          {!draft.enabled ? (
            <span className="adm-pill adm-pill-neutral">Pausados</span>
          ) : previewRecipients.length > 0 ? (
            <span className="adm-pill adm-pill-green adm-tnum">
              {previewRecipients.length} destinatário(s)
            </span>
          ) : (
            <span className="adm-pill adm-pill-amber">Sem destinatários</span>
          )}
        </div>
        {onClose ? (
          <button
            type="button"
            onClick={onClose}
            className="adm-btn adm-btn-secondary adm-btn-xs"
          >
            Fechar
          </button>
        ) : null}
      </div>

      {erro ? (
        <div className="adm-alert adm-alert-error" role="alert">
          {erro}
        </div>
      ) : null}
      {sucesso ? (
        <div className="adm-alert adm-alert-success" role="status">
          {sucesso}
        </div>
      ) : null}

      <form onSubmit={handleSubmit}>
        <div className="adm-field">
          <label
            className="adm-check-item"
            style={{ background: "#ffffff", fontWeight: 600 }}
          >
            <input
              type="checkbox"
              checked={draft.enabled}
              onChange={(event) =>
                setDraft((prev) => ({
                  ...prev,
                  enabled: event.target.checked,
                }))
              }
            />
            <span>
              Enviar aviso por e-mail quando chegar uma nova solicitação no
              painel
            </span>
          </label>
        </div>

        <div className="adm-form-grid">
          <div className="adm-field">
            <label
              htmlFor="sup-notif-recipient-mode"
              className="adm-field-label"
            >
              Para quem enviar
            </label>
            <select
              id="sup-notif-recipient-mode"
              className="adm-select"
              value={draft.recipientMode}
              onChange={(event) =>
                setDraft((prev) => ({
                  ...prev,
                  recipientMode: event.target.value,
                }))
              }
            >
              <option value="support_admins">
                Admins com permissão de suporte (padrão)
              </option>
              <option value="all_admins">
                Todos os administradores ativos
              </option>
              <option value="selected_admins">
                Apenas administradores selecionados
              </option>
              <option value="custom_only">
                Apenas e-mails adicionais personalizados
              </option>
            </select>
          </div>

          <div className="adm-field">
            <label
              htmlFor="sup-notif-delivery-mode"
              className="adm-field-label"
            >
              Como enviar o e-mail
            </label>
            <select
              id="sup-notif-delivery-mode"
              className="adm-select"
              value={draft.deliveryMode}
              onChange={(event) =>
                setDraft((prev) => ({
                  ...prev,
                  deliveryMode: event.target.value,
                }))
              }
            >
              <option value="individual">
                Individual por destinatário (recomendado)
              </option>
              <option value="bcc">Disparo único em cópia oculta (BCC)</option>
              <option value="to_list">
                Disparo único visível em grupo (Para todos)
              </option>
            </select>
          </div>
        </div>

        <div className="adm-muted" style={{ marginBottom: 10 }}>
          {DELIVERY_DESCRIPTIONS[draft.deliveryMode] ||
            DELIVERY_DESCRIPTIONS.individual}
        </div>

        {draft.recipientMode === "selected_admins" ? (
          <div className="adm-field">
            <div className="adm-row-between">
              <span className="adm-field-label">
                Administradores que devem receber
              </span>
              {adminAccounts.length > 0 ? (
                <div className="adm-row" style={{ gap: 4 }}>
                  <button
                    type="button"
                    onClick={() =>
                      setDraft((prev) => ({
                        ...prev,
                        selectedUserIds: adminAccounts.map((acc) => acc.id),
                      }))
                    }
                    className="adm-btn adm-btn-secondary adm-btn-xs"
                  >
                    Marcar todos
                  </button>
                  <button
                    type="button"
                    onClick={() =>
                      setDraft((prev) => ({ ...prev, selectedUserIds: [] }))
                    }
                    className="adm-btn adm-btn-secondary adm-btn-xs"
                  >
                    Limpar
                  </button>
                </div>
              ) : null}
            </div>

            {adminAccounts.length === 0 ? (
              <p className="adm-muted" style={{ margin: "4px 0" }}>
                Nenhuma conta administrativa ativa com e-mail encontrada.
              </p>
            ) : (
              <div className="adm-check-list">
                {adminAccounts.map((acc) => (
                  <label
                    key={acc.id}
                    className="adm-check-item"
                    style={{ background: "#ffffff" }}
                  >
                    <input
                      type="checkbox"
                      checked={draft.selectedUserIds.includes(acc.id)}
                      onChange={() => toggleSelectedUser(acc.id)}
                    />
                    <span
                      style={{
                        overflow: "hidden",
                        textOverflow: "ellipsis",
                      }}
                    >
                      <strong>{acc.username || "admin"}</strong>{" "}
                      <span className="adm-muted">({acc.email})</span>
                    </span>
                  </label>
                ))}
              </div>
            )}
          </div>
        ) : null}

        <div className="adm-field">
          <label htmlFor="sup-notif-extra-emails" className="adm-field-label">
            {draft.recipientMode === "custom_only"
              ? "E-mails destinatários (separados por vírgula)"
              : "E-mails adicionais (opcional, separados por vírgula)"}
          </label>
          <input
            id="sup-notif-extra-emails"
            type="text"
            autoComplete="off"
            spellCheck={false}
            placeholder="ex.: atendimento@menuspoiler.com.br, equipe@menuspoiler.com.br"
            className="adm-input"
            value={draft.extraEmailsText}
            onChange={(event) =>
              setDraft((prev) => ({
                ...prev,
                extraEmailsText: event.target.value,
              }))
            }
          />
        </div>

        <div className="adm-field">
          <span className="adm-field-label">Categorias que disparam aviso</span>
          <div className="adm-check-list">
            {CATEGORY_OPTIONS.map((cat) => (
              <label
                key={cat.id}
                className="adm-check-item"
                style={{ background: "#ffffff" }}
              >
                <input
                  type="checkbox"
                  checked={draft.categories.includes(cat.id)}
                  onChange={() => toggleCategory(cat.id)}
                />
                <span>{cat.label}</span>
              </label>
            ))}
          </div>
        </div>

        <div className="adm-field">
          <span className="adm-field-label">Origens monitoradas</span>
          <div className="adm-check-list">
            <label className="adm-check-item" style={{ background: "#ffffff" }}>
              <input
                type="checkbox"
                checked={draft.notifyDirectRequests}
                onChange={(event) =>
                  setDraft((prev) => ({
                    ...prev,
                    notifyDirectRequests: event.target.checked,
                  }))
                }
              />
              <span>Formulário direto de solicitações</span>
            </label>
            <label className="adm-check-item" style={{ background: "#ffffff" }}>
              <input
                type="checkbox"
                checked={draft.notifyRecoveryEscalation}
                onChange={(event) =>
                  setDraft((prev) => ({
                    ...prev,
                    notifyRecoveryEscalation: event.target.checked,
                  }))
                }
              />
              <span>Triagem de recuperação sem e-mail</span>
            </label>
          </div>
        </div>

        <div
          className="adm-muted"
          style={{
            marginBottom: 10,
            paddingTop: 6,
            borderTop: "1px solid #e3e9ed",
          }}
        >
          <div>
            <strong>Destinatários resolvidos:</strong>{" "}
            {previewRecipients.length > 0
              ? previewRecipients.join(", ")
              : "nenhum endereço selecionado"}
          </div>
          {metaInfo.updatedAt ? (
            <div style={{ marginTop: 2 }}>
              Última atualização
              {metaInfo.updatedByUsername
                ? ` por @${metaInfo.updatedByUsername}`
                : ""}{" "}
              em {formatDateTime(metaInfo.updatedAt)}
            </div>
          ) : null}
        </div>

        <div className="adm-row">
          <button
            type="submit"
            disabled={salvando || carregando}
            className="adm-btn adm-btn-primary adm-btn-sm"
          >
            {salvando ? "Salvando…" : "Salvar opções de e-mail"}
          </button>
          <button
            type="button"
            disabled={salvando || carregando}
            onClick={recarregar}
            className="adm-btn adm-btn-secondary adm-btn-sm"
          >
            {carregando ? "Carregando…" : "Recarregar"}
          </button>
        </div>
      </form>
    </div>
  );
}
