import Link from "next/link";
import { useState } from "react";
import AdminLayout from "components/admin/AdminLayout.js";
import ConfirmModal from "components/admin/ConfirmModal.js";
import EmailComposerModal from "components/admin/EmailComposerModal.js";
import PanelCard, { OpenIcon } from "components/admin/PanelCard.js";
import {
  apiFetch,
  formatDateTime,
  formatShortDate,
  hasFeature,
} from "lib/adminApi.js";
import { requireAdmin } from "lib/adminAuth.js";
import { formatAuditEntry } from "lib/auditLabels.js";
import { buildUserActionEmail } from "lib/supportEmailTemplate.js";
import authorization from "models/authorization.js";
import supportRequest from "models/supportRequest.js";
import user from "models/user.js";

function serialize(value) {
  return JSON.parse(JSON.stringify(value));
}

export async function getServerSideProps(context) {
  try {
    return await requireAdmin(context, {
      requiredFeature: "read:user:admin",
      fetchExtra: async (adminUser) => {
        const detail = await user.findAdminDetailById(context.params?.id);
        const canManageSupport = hasFeature(adminUser, "manage:support");
        const openSupportRaw = canManageSupport
          ? await supportRequest.listOpenByUserId(detail.id)
          : [];
        const openSupportRequests = openSupportRaw.map((item) =>
          authorization.filterOutput(adminUser, "read:support_request", item),
        );
        return {
          initialDetail: serialize(detail),
          initialOpenSupportRequests: serialize(openSupportRequests),
        };
      },
    });
  } catch (error) {
    if (error.name === "NotFoundError" || error.statusCode === 404) {
      return { notFound: true };
    }
    throw error;
  }
}

export default function AdminUsuarioDetalhe({
  adminUser,
  forbidden,
  forbiddenMessage,
  initialDetail,
  initialOpenSupportRequests,
}) {
  const [conta, setConta] = useState(initialDetail);
  const [openRequests, setOpenRequests] = useState(
    initialOpenSupportRequests || [],
  );
  const [username, setUsername] = useState(initialDetail?.username || "");
  const [newEmail, setNewEmail] = useState("");
  const [emailMode, setEmailMode] = useState("verify");

  const [salvando, setSalvando] = useState(false);
  const [confirmAdmin, setConfirmAdmin] = useState(false);
  const [alterandoAdmin, setAlterandoAdmin] = useState(false);
  const [confirmExcluir, setConfirmExcluir] = useState(false);
  const [excluindo, setExcluindo] = useState(false);
  const [emailModal, setEmailModal] = useState(null);
  const [erro, setErro] = useState(null);
  const [sucesso, setSucesso] = useState(null);

  const canEditUser = hasFeature(adminUser, "update:user:others");
  const canEraseUser = hasFeature(adminUser, "erase:user:others");
  const canManageAdmins = hasFeature(adminUser, "manage:admins");
  const canToggleAdmin = canManageAdmins && canEditUser;
  const isSelf = adminUser?.id === conta?.id;
  const isTargetAdmin = Boolean(conta?.features?.includes("admin"));
  const isTargetPending = Boolean(
    conta?.features?.includes("read:activation_token"),
  );

  function abrirModalEmailUsuario({
    action,
    details = {},
    targetEmail = null,
    supportRequestItem = openRequests[0] || null,
    eraseAfter = false,
  }) {
    const emailDestino =
      targetEmail || supportRequestItem?.contact_email || conta?.email || null;
    if (!emailDestino) return;

    const defaults = buildUserActionEmail({ action, details });
    const badgeMap = {
      change_username: { label: "Nome atualizado", tone: "blue" },
      change_email: { label: "E-mail atualizado", tone: "blue" },
      grant_admin: { label: "Privilégio admin concedido", tone: "green" },
      revoke_admin: { label: "Privilégio admin removido", tone: "amber" },
      erase: { label: "Confirmar exclusão e aviso", tone: "red" },
      manual: { label: "Atendimento de conta", tone: "blue" },
    };
    const meta = badgeMap[action] || badgeMap.manual;

    setEmailModal({
      action,
      eraseAfter,
      supportRequestId: supportRequestItem?.id || null,
      contactEmail: emailDestino,
      badge: meta.label,
      badgeTone: meta.tone,
      subject: defaults.subject,
      body: defaults.text,
      error: null,
      sending: false,
    });
  }

  async function confirmarEmailModal({ notifyUser }) {
    if (!emailModal || emailModal.sending) return;

    const subject = emailModal.subject.trim();
    const body = emailModal.body.trim();
    if (notifyUser && (!subject || !body)) {
      setEmailModal((prev) =>
        prev
          ? {
              ...prev,
              error: "Preencha o assunto e a mensagem antes de enviar.",
            }
          : null,
      );
      return;
    }

    setEmailModal((prev) =>
      prev ? { ...prev, sending: true, error: null } : null,
    );

    try {
      if (emailModal.eraseAfter) {
        const res = await apiFetch(
          `/api/v1/admin/users/${encodeURIComponent(conta.id)}`,
          {
            method: "DELETE",
            body: {
              notify_user: notifyUser,
              ...(notifyUser
                ? { email_subject: subject, email_body: body }
                : {}),
              ...(emailModal.supportRequestId
                ? { support_request_id: emailModal.supportRequestId }
                : {}),
            },
          },
        );
        if (emailModal.supportRequestId) {
          setOpenRequests((prev) =>
            prev.filter((item) => item.id !== emailModal.supportRequestId),
          );
        }
        setEmailModal(null);
        await recarregar();
        setSucesso(
          res?.email_notified
            ? "Conta excluída, sessões encerradas e aviso enviado por e-mail."
            : res?.email_error
              ? "Conta excluída com sucesso, mas houve falha ao enviar o e-mail de aviso."
              : "Conta excluída com sucesso e sessões encerradas.",
        );
        return;
      }

      if (notifyUser) {
        const res = await apiFetch(
          `/api/v1/admin/users/${encodeURIComponent(conta.id)}/notify`,
          {
            method: "POST",
            body: {
              subject,
              body,
              badge: emailModal.badge,
              ...(emailModal.supportRequestId
                ? { support_request_id: emailModal.supportRequestId }
                : {}),
            },
          },
        );
        if (res?.support_request_resolved) {
          setOpenRequests((prev) =>
            prev.filter((item) => item.id !== res.support_request_resolved),
          );
        }
      } else if (emailModal.supportRequestId) {
        await apiFetch(
          `/api/v1/admin/support-requests/${encodeURIComponent(emailModal.supportRequestId)}`,
          {
            method: "PATCH",
            body: {
              status: "resolved",
              resolution_note: "Atendimento de conta realizado pela equipe.",
              notify_user: false,
            },
          },
        );
        setOpenRequests((prev) =>
          prev.filter((item) => item.id !== emailModal.supportRequestId),
        );
      }

      const notifiedTarget = emailModal.contactEmail;
      setEmailModal(null);
      await recarregar();
      setSucesso(
        notifyUser
          ? `E-mail enviado para ${notifiedTarget} e registrado na auditoria.`
          : "Solicitação vinculada concluída sem envio de e-mail.",
      );
    } catch (error) {
      setEmailModal((prev) =>
        prev ? { ...prev, sending: false, error: error.message } : null,
      );
    }
  }

  async function recarregar() {
    const fresh = await apiFetch(
      `/api/v1/admin/users/${encodeURIComponent(conta.id)}`,
    );
    setConta(fresh);
    setUsername(fresh.username || "");
  }

  async function salvarUsername(event) {
    event.preventDefault();
    setErro(null);
    setSucesso(null);
    setSalvando(true);
    try {
      const updated = await apiFetch(
        `/api/v1/admin/users/${encodeURIComponent(conta.id)}`,
        {
          method: "PATCH",
          body: { action: "change_username", username },
        },
      );
      await recarregar();
      setSucesso("Nome de usuário atualizado e registrado na auditoria.");
      if (canEditUser) {
        abrirModalEmailUsuario({
          action: "change_username",
          details: { username: updated?.username || username },
        });
      }
    } catch (error) {
      setErro(error.message);
    } finally {
      setSalvando(false);
    }
  }

  async function salvarEmail(event) {
    event.preventDefault();
    setErro(null);
    setSucesso(null);
    setSalvando(true);
    try {
      const requestedEmail = newEmail;
      const response = await apiFetch(
        `/api/v1/admin/users/${encodeURIComponent(conta.id)}`,
        {
          method: "PATCH",
          body: {
            action: "change_email",
            email: newEmail,
            mode: emailMode,
          },
        },
      );
      setNewEmail("");
      await recarregar();
      setSucesso(
        response.mode === "immediate"
          ? "E-mail atualizado imediatamente e registrado na auditoria."
          : "Link de confirmação enviado ao novo e-mail.",
      );
      if (canEditUser && openRequests.length > 0) {
        abrirModalEmailUsuario({
          action: "change_email",
          details: { mode: response.mode },
          targetEmail:
            response.mode === "immediate"
              ? requestedEmail
              : openRequests[0]?.contact_email || conta?.email,
        });
      }
    } catch (error) {
      setErro(error.message);
    } finally {
      setSalvando(false);
    }
  }

  async function alternarAdmin() {
    if (!conta?.id) return;
    setErro(null);
    setSucesso(null);
    setAlterandoAdmin(true);
    try {
      const action = isTargetAdmin ? "revoke_admin" : "grant_admin";
      await apiFetch(`/api/v1/admin/users/${encodeURIComponent(conta.id)}`, {
        method: "PATCH",
        body: { action },
      });
      setConfirmAdmin(false);
      await recarregar();
      setSucesso(
        isTargetAdmin
          ? "Acesso administrativo removido desta conta."
          : "Conta promovida a administradora com acesso completo.",
      );
      if (canEditUser) {
        abrirModalEmailUsuario({ action });
      }
    } catch (error) {
      setErro(error.message);
      setConfirmAdmin(false);
    } finally {
      setAlterandoAdmin(false);
    }
  }

  async function excluirUsuario() {
    if (conta?.email) {
      setConfirmExcluir(false);
      abrirModalEmailUsuario({
        action: "erase",
        targetEmail: conta.email,
        eraseAfter: true,
      });
      return;
    }

    setErro(null);
    setExcluindo(true);
    try {
      await apiFetch(`/api/v1/admin/users/${encodeURIComponent(conta.id)}`, {
        method: "DELETE",
      });
      setConfirmExcluir(false);
      await recarregar();
      setSucesso("Conta excluída com sucesso e sessões encerradas.");
    } catch (error) {
      setErro(error.message);
      setConfirmExcluir(false);
    } finally {
      setExcluindo(false);
    }
  }

  return (
    <AdminLayout
      titulo={conta?.username || "Conta excluída"}
      subtitulo={`${conta?.id} • ${formatShortDate(conta?.created_at)}`}
      adminUser={adminUser}
      forbidden={forbidden}
      forbiddenMessage={forbiddenMessage}
      acoes={
        <>
          {!conta?.deleted_at && conta?.email && canEditUser ? (
            <button
              type="button"
              onClick={() => abrirModalEmailUsuario({ action: "manual" })}
              className="adm-btn adm-btn-primary adm-btn-sm"
            >
              Enviar e-mail
            </button>
          ) : null}
          <Link
            href="/admin#usuarios"
            className="adm-btn adm-btn-secondary adm-btn-sm"
          >
            Voltar
          </Link>
        </>
      }
    >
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

      {openRequests.length > 0 ? (
        <div className="adm-alert adm-alert-info">
          <div style={{ fontWeight: 600, marginBottom: 4 }}>
            Solicitação de suporte em aberto vinculada a esta conta
          </div>
          {openRequests.map((reqItem) => (
            <div
              key={reqItem.id}
              style={{
                marginTop: 6,
                paddingTop: 6,
                borderTop: "1px solid #bdeaf9",
              }}
            >
              <div>
                <strong>{reqItem.subject || "Solicitação de conta"}</strong> •{" "}
                <span className="adm-muted">
                  {formatShortDate(reqItem.created_at)}
                </span>
              </div>
              {reqItem.message ? (
                <div className="adm-support-message-box">
                  <span className="adm-support-location-label">
                    Mensagem enviada pelo usuário
                  </span>
                  <div>{reqItem.message}</div>
                </div>
              ) : null}
              {canEditUser && (reqItem.contact_email || conta?.email) ? (
                <div className="adm-row" style={{ marginTop: 6 }}>
                  <button
                    type="button"
                    onClick={() =>
                      abrirModalEmailUsuario({
                        action: "manual",
                        supportRequestItem: reqItem,
                      })
                    }
                    className="adm-btn adm-btn-primary adm-btn-xs"
                  >
                    Concluir e enviar e-mail
                  </button>
                </div>
              ) : null}
            </div>
          ))}
        </div>
      ) : null}

      {conta?.deleted_at ? (
        <div className="adm-alert adm-alert-warn">
          Conta excluída em {formatDateTime(conta.deleted_at)}. Dados pessoais
          removidos, histórico mantido.
        </div>
      ) : null}

      <div className="adm-split">
        <div>
          <PanelCard title="Dados da conta">
            <div className="adm-kv-line">
              <span className="adm-kv-key">Usuário</span>
              <span>{conta?.username || "—"}</span>
            </div>
            <div className="adm-kv-line">
              <span className="adm-kv-key">E-mail atual</span>
              <span>{conta?.email || "—"}</span>
            </div>

            {conta?.pending_email_change ? (
              <div
                className="adm-alert adm-alert-info"
                style={{ marginTop: 8, marginBottom: 0 }}
              >
                Troca pendente para{" "}
                <strong>{conta.pending_email_change.new_email}</strong> até{" "}
                {formatDateTime(conta.pending_email_change.expires_at)}.
              </div>
            ) : null}

            {!conta?.deleted_at && canEditUser ? (
              <form
                onSubmit={salvarUsername}
                style={{
                  marginTop: 10,
                  paddingTop: 10,
                  borderTop: "1px solid #E3E9ED",
                }}
              >
                <div className="adm-field" style={{ marginBottom: 0 }}>
                  <label htmlFor="edit-username" className="adm-field-label">
                    Alterar nome de usuário
                  </label>
                  <div className="adm-row">
                    <input
                      id="edit-username"
                      type="text"
                      required
                      maxLength={30}
                      className="adm-input"
                      style={{ flex: 1 }}
                      value={username}
                      onChange={(event) => setUsername(event.target.value)}
                    />
                    <button
                      type="submit"
                      disabled={salvando}
                      className="adm-btn adm-btn-dark adm-btn-sm"
                    >
                      Salvar nome
                    </button>
                  </div>
                </div>
              </form>
            ) : null}

            {!conta?.deleted_at && canEditUser ? (
              <form
                onSubmit={salvarEmail}
                style={{
                  marginTop: 10,
                  paddingTop: 10,
                  borderTop: "1px solid #E3E9ED",
                }}
              >
                <div className="adm-field">
                  <label htmlFor="edit-email" className="adm-field-label">
                    Alterar e-mail
                  </label>
                  <input
                    id="edit-email"
                    type="email"
                    required
                    placeholder="novo@email.com"
                    className="adm-input"
                    value={newEmail}
                    onChange={(event) => setNewEmail(event.target.value)}
                  />
                </div>
                <div className="adm-row">
                  <select
                    id="edit-email-mode"
                    aria-label="Modo de alteração de e-mail"
                    className="adm-select"
                    style={{ flex: 1 }}
                    value={emailMode}
                    onChange={(event) => setEmailMode(event.target.value)}
                  >
                    <option value="verify">
                      Enviar link de confirmação (recomendado)
                    </option>
                    <option value="immediate">
                      Aplicar troca imediata (suporte 1.4)
                    </option>
                  </select>
                  <button
                    type="submit"
                    disabled={salvando}
                    className="adm-btn adm-btn-primary adm-btn-sm"
                  >
                    {emailMode === "immediate" ? "Aplicar" : "Enviar link"}
                  </button>
                </div>
              </form>
            ) : null}
          </PanelCard>

          {!conta?.deleted_at ? (
            <PanelCard title="Acesso administrativo">
              <div
                className="adm-row-between"
                style={{ gap: 10, flexWrap: "wrap" }}
              >
                <div
                  style={{
                    display: "flex",
                    alignItems: "center",
                    gap: 8,
                    flexWrap: "wrap",
                  }}
                >
                  <span
                    className={`adm-pill ${
                      isTargetAdmin
                        ? "adm-pill-blue"
                        : isTargetPending
                          ? "adm-pill-amber"
                          : "adm-pill-green"
                    }`}
                  >
                    {isTargetAdmin
                      ? "Administrador"
                      : isTargetPending
                        ? "Pendente"
                        : "Usuário comum"}
                  </span>
                  <span className="adm-muted">
                    {isTargetAdmin
                      ? "Acesso completo ao painel administrativo."
                      : isTargetPending
                        ? "A conta precisa concluir a ativação por e-mail antes de virar admin."
                        : "Sem acesso ao painel administrativo."}
                  </span>
                </div>

                {canToggleAdmin && !isSelf && !isTargetPending ? (
                  <button
                    type="button"
                    onClick={() => setConfirmAdmin(true)}
                    disabled={alterandoAdmin}
                    className={
                      isTargetAdmin
                        ? "adm-btn adm-btn-secondary adm-btn-sm"
                        : "adm-btn adm-btn-primary adm-btn-sm"
                    }
                  >
                    {isTargetAdmin ? "Remover admin" : "Tornar admin"}
                  </button>
                ) : isSelf && isTargetAdmin ? (
                  <span className="adm-muted">Sua própria conta</span>
                ) : null}
              </div>
            </PanelCard>
          ) : null}

          {!conta?.deleted_at && canEraseUser && !isSelf ? (
            <PanelCard title="Exclusão definitiva">
              <div className="adm-row-between">
                <span className="adm-muted">
                  Remove dados pessoais e sessões, mantendo contribuições.
                </span>
                <button
                  type="button"
                  onClick={() => setConfirmExcluir(true)}
                  className="adm-btn adm-btn-danger adm-btn-sm"
                >
                  Excluir conta
                </button>
              </div>
            </PanelCard>
          ) : null}
        </div>

        <div>
          <PanelCard
            title="Auditoria recente"
            actions={
              <span className="adm-muted adm-tnum">
                {(conta?.audit_logs || []).length} registro(s)
              </span>
            }
          >
            {(conta?.audit_logs || []).length === 0 ? (
              <p className="adm-muted" style={{ margin: 0 }}>
                Nenhum registro de auditoria.
              </p>
            ) : (
              <ul className="adm-list">
                {conta.audit_logs.map((log) => {
                  const entry = formatAuditEntry(log);
                  return (
                    <li
                      key={log.id}
                      className="adm-list-row"
                      title={entry.rawAction}
                    >
                      <span
                        aria-hidden="true"
                        className={`adm-rail ${entry.rail}`}
                      />
                      <div className="adm-row-main">
                        <div className="adm-row-title">
                          <span className={`adm-pill ${entry.pill}`}>
                            {entry.badge}
                          </span>
                          <span>{entry.title}</span>
                        </div>
                        {entry.summary ? (
                          <div className="adm-audit-sub">{entry.summary}</div>
                        ) : null}
                      </div>
                      <div className="adm-row-right">
                        <span className="adm-muted adm-tnum">
                          {formatShortDate(log.created_at)}
                        </span>
                      </div>
                    </li>
                  );
                })}
              </ul>
            )}
          </PanelCard>

          <PanelCard
            title="Cardápios enviados"
            actions={
              <span className="adm-muted adm-tnum">
                {(conta?.recent_menus || []).length}
              </span>
            }
          >
            {(conta?.recent_menus || []).length === 0 ? (
              <p className="adm-muted" style={{ margin: 0 }}>
                Nenhum cardápio enviado por esta conta.
              </p>
            ) : (
              <ul className="adm-list">
                {conta.recent_menus.map((item) => (
                  <li key={item.id} className="adm-list-row">
                    <span aria-hidden="true" className="adm-rail is-green" />
                    <div className="adm-row-main">
                      <div className="adm-row-title">
                        <span>{item.place_name}</span>
                        <span className="adm-pill adm-pill-neutral">
                          {item.currency}
                        </span>
                      </div>
                    </div>
                    <div className="adm-row-right">
                      <span className="adm-muted adm-tnum">
                        {formatShortDate(item.created_at)}
                      </span>
                      <Link
                        href={`/admin/estabelecimentos/${item.place_id}#cardapio`}
                        title="Abrir cardápio"
                        aria-label={`Abrir cardápio de ${item.place_name}`}
                        className="adm-btn adm-btn-secondary adm-btn-icon"
                      >
                        <OpenIcon />
                      </Link>
                    </div>
                  </li>
                ))}
              </ul>
            )}
          </PanelCard>
        </div>
      </div>

      <ConfirmModal
        aberto={confirmAdmin}
        titulo={
          isTargetAdmin ? "Remover administrador" : "Tornar administrador"
        }
        mensagem={
          isTargetAdmin
            ? `Confirma remover o acesso administrativo da conta "${conta?.username || conta?.email}"?`
            : `Confirma conceder acesso total ao painel administrativo para "${conta?.username || conta?.email}"?`
        }
        textoConfirmar={isTargetAdmin ? "Remover admin" : "Tornar admin"}
        perigoso={isTargetAdmin}
        carregando={alterandoAdmin}
        onConfirmar={alternarAdmin}
        onCancelar={() => setConfirmAdmin(false)}
      />

      <ConfirmModal
        aberto={confirmExcluir}
        titulo="Excluir conta de usuário"
        mensagem={`Confirma a exclusão permanente da conta "${conta?.username}" (${conta?.email})?`}
        textoConfirmar="Confirmar exclusão"
        exigirTexto={conta?.username}
        carregando={excluindo}
        onConfirmar={excluirUsuario}
        onCancelar={() => setConfirmExcluir(false)}
      />

      <EmailComposerModal
        aberto={Boolean(emailModal)}
        badge={emailModal?.badge || "Atendimento"}
        badgeTone={emailModal?.badgeTone || "blue"}
        titulo={
          emailModal?.eraseAfter
            ? "Avisar usuário e confirmar exclusão da conta"
            : "Enviar aviso por e-mail ao usuário"
        }
        subtitulo={
          emailModal
            ? `Personalize o e-mail para ${emailModal.contactEmail}${emailModal.supportRequestId ? " (também conclui a solicitação em aberto)" : ""}.`
            : null
        }
        summaryTitle={conta?.username || conta?.email}
        summaryMeta={conta?.email || null}
        subject={emailModal?.subject || ""}
        body={emailModal?.body || ""}
        erro={emailModal?.error || null}
        enviando={Boolean(emailModal?.sending)}
        confirmLabel={
          emailModal?.eraseAfter
            ? "Excluir conta e enviar e-mail"
            : emailModal?.supportRequestId
              ? "Enviar e-mail e concluir solicitação"
              : "Enviar e-mail"
        }
        sendingLabel="Processando…"
        skipLabel={
          emailModal?.eraseAfter
            ? "Excluir sem enviar e-mail"
            : emailModal?.supportRequestId
              ? "Concluir solicitação sem e-mail"
              : null
        }
        closeLabel={emailModal?.eraseAfter ? "Cancelar exclusão" : "Agora não"}
        onChangeSubject={(value) =>
          setEmailModal((prev) => (prev ? { ...prev, subject: value } : null))
        }
        onChangeBody={(value) =>
          setEmailModal((prev) => (prev ? { ...prev, body: value } : null))
        }
        onConfirm={() => confirmarEmailModal({ notifyUser: true })}
        onSkip={
          emailModal?.eraseAfter || emailModal?.supportRequestId
            ? () => confirmarEmailModal({ notifyUser: false })
            : null
        }
        onClose={() => {
          if (!emailModal?.sending) setEmailModal(null);
        }}
      />
    </AdminLayout>
  );
}
