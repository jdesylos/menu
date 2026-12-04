import Link from "next/link";
import { useRouter } from "next/router";
import { useState } from "react";
import AdminLayout from "components/admin/AdminLayout.js";
import ConfirmModal from "components/admin/ConfirmModal.js";
import EditorCardapio from "components/admin/EditorCardapio.js";
import EmailComposerModal from "components/admin/EmailComposerModal.js";
import PanelCard from "components/admin/PanelCard.js";
import PlaceForm from "components/admin/PlaceForm.js";
import database from "infra/database.js";
import { NotFoundError } from "infra/errors.js";
import {
  apiFetch,
  formatDateTime,
  formatShortDate,
  hasFeature,
} from "lib/adminApi.js";
import { requireAdmin } from "lib/adminAuth.js";
import { buildPlaceActionEmail } from "lib/supportEmailTemplate.js";
import authorization from "models/authorization.js";
import menuAdmin from "models/menuAdmin.js";
import supportRequest from "models/supportRequest.js";

function serialize(value) {
  return JSON.parse(JSON.stringify(value));
}

export async function getServerSideProps(context) {
  try {
    return await requireAdmin(context, {
      requiredFeature: "manage:place",
      fetchExtra: async (adminUser) => {
        const placeId = context.params?.id;
        const {
          place: found,
          latest_menu,
          history,
        } = await menuAdmin.findPlaceMenus(placeId);

        const canManageSupport = hasFeature(adminUser, "manage:support");

        const [sugResult, openSupportRaw] = await Promise.all([
          database.query({
            text: `
              SELECT id, kind, status, changes, created_at
              FROM place_suggestions
              WHERE place_id = $1 OR duplicate_of = $1
              ORDER BY created_at DESC
              LIMIT 10
            ;`,
            values: [found.id],
          }),
          canManageSupport
            ? supportRequest.listOpenByPlaceId(found.id)
            : Promise.resolve([]),
        ]);

        const refSuggestion = sugResult.rows.find(
          (row) =>
            row.changes &&
            Number.isFinite(Number(row.changes.latitude)) &&
            Number.isFinite(Number(row.changes.longitude)),
        );

        const openSupportRequests = openSupportRaw.map((item) =>
          authorization.filterOutput(adminUser, "read:support_request", item),
        );

        return {
          initialPlace: serialize(found),
          initialMenu: serialize(latest_menu),
          initialHistory: serialize(history),
          initialOpenSupportRequests: serialize(openSupportRequests),
          referencia: refSuggestion
            ? {
                latitude: Number(refSuggestion.changes.latitude),
                longitude: Number(refSuggestion.changes.longitude),
                label: "Coordenada da sugestão de usuário",
              }
            : null,
        };
      },
    });
  } catch (error) {
    if (error instanceof NotFoundError) {
      return { notFound: true };
    }
    throw error;
  }
}

export default function AdminEstabelecimentoDetalhe({
  adminUser,
  forbidden,
  forbiddenMessage,
  initialPlace,
  initialMenu,
  initialHistory,
  initialOpenSupportRequests,
  referencia,
}) {
  const router = useRouter();
  const [local, setLocal] = useState(initialPlace);
  const [historico, setHistorico] = useState(initialHistory || []);
  const [openRequests, setOpenRequests] = useState(
    initialOpenSupportRequests || [],
  );
  const [salvandoLocal, setSalvandoLocal] = useState(false);
  const [reason, setReason] = useState("admin_removed");
  const [duplicateOf, setDuplicateOf] = useState("");
  const [processandoStatus, setProcessandoStatus] = useState(false);
  const [confirmExcluir, setConfirmExcluir] = useState(false);
  const [excluindo, setExcluindo] = useState(false);
  const [emailModal, setEmailModal] = useState(null);
  const [erro, setErro] = useState(null);
  const [sucesso, setSucesso] = useState(null);

  const canManageMenu = hasFeature(adminUser, "manage:menu");
  const canPhysicalDelete =
    local?.source === "admin" && historico.length === 0 && !local.duplicate_of;

  function abrirSugestaoEmail(action, placeObj, targetReq = openRequests[0]) {
    if (!targetReq) return;
    if (!targetReq.contact_email) {
      return;
    }
    const defaults = buildPlaceActionEmail({
      action,
      placeName: placeObj?.name || local?.name,
    });
    const badgeMap = {
      hide: { label: "Local ocultado do mapa", tone: "amber" },
      delete: { label: "Local excluído", tone: "red" },
      restore: { label: "Local restaurado no mapa", tone: "green" },
      update: { label: "Local atualizado", tone: "blue" },
    };
    const meta = badgeMap[action] || {
      label: "Solicitação em aberto",
      tone: "blue",
    };

    setEmailModal({
      requestId: targetReq.id,
      contactEmail: targetReq.contact_email,
      action,
      deleteAfter: false,
      badge: meta.label,
      badgeTone: meta.tone,
      placeName: placeObj?.name || local?.name,
      subject: defaults.subject,
      body: defaults.text,
      error: null,
      sending: false,
    });
  }

  async function concluirSolicitacaoDoBanner(reqItem) {
    setErro(null);
    setSucesso(null);
    try {
      await apiFetch(
        `/api/v1/admin/support-requests/${encodeURIComponent(reqItem.id)}`,
        {
          method: "PATCH",
          body: {
            status: "resolved",
            resolution_note: local?.hidden_at
              ? "Estabelecimento ocultado do mapa pela equipe."
              : "Solicitação conferida e resolvida pela equipe.",
            notify_user: false,
          },
        },
      );
      setOpenRequests((prev) => prev.filter((item) => item.id !== reqItem.id));
      setSucesso("Solicitação vinculada marcada como resolvida.");
    } catch (error) {
      setErro(error.message);
    }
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
      const saved = await apiFetch(
        `/api/v1/admin/support-requests/${encodeURIComponent(emailModal.requestId)}`,
        {
          method: "PATCH",
          body: {
            status: "resolved",
            resolution_note:
              emailModal.action === "hide" || emailModal.action === "delete"
                ? "Estabelecimento removido do mapa após verificação do relato."
                : "Solicitação atendida pela administração.",
            notify_user: notifyUser,
            ...(notifyUser ? { email_subject: subject, email_body: body } : {}),
          },
        },
      );

      if (notifyUser && saved?.email_error) {
        setEmailModal((prev) =>
          prev
            ? {
                ...prev,
                sending: false,
                error:
                  "A solicitação foi concluída, mas houve falha ao enviar o e-mail. Tente novamente ou conclua sem enviar.",
              }
            : null,
        );
        return;
      }

      setOpenRequests((prev) =>
        prev.filter((item) => item.id !== emailModal.requestId),
      );
      const shouldDelete = emailModal.deleteAfter;
      const notifiedEmail = emailModal.contactEmail;
      setEmailModal(null);

      if (shouldDelete) {
        await apiFetch(`/api/v1/admin/places/${encodeURIComponent(local.id)}`, {
          method: "DELETE",
        });
        router.push("/admin");
        return;
      }

      setSucesso(
        notifyUser
          ? `Solicitação concluída e e-mail enviado para ${notifiedEmail}.`
          : "Solicitação vinculada marcada como resolvida.",
      );
    } catch (error) {
      setEmailModal((prev) =>
        prev ? { ...prev, sending: false, error: error.message } : null,
      );
    }
  }

  async function salvarLocal(payload) {
    setErro(null);
    setSucesso(null);
    setSalvandoLocal(true);
    try {
      const updated = await apiFetch(
        `/api/v1/admin/places/${encodeURIComponent(local.id)}`,
        { method: "PATCH", body: payload },
      );
      setLocal(updated);
      setSucesso("Dados do estabelecimento atualizados.");
      abrirSugestaoEmail("update", updated);
    } catch (error) {
      setErro(error.message);
    } finally {
      setSalvandoLocal(false);
    }
  }

  async function ocultarLocal() {
    setErro(null);
    setSucesso(null);
    setProcessandoStatus(true);
    try {
      const updated = await apiFetch(
        `/api/v1/admin/places/${encodeURIComponent(local.id)}`,
        {
          method: "PATCH",
          body: {
            action: "hide",
            reason,
            duplicate_of: duplicateOf.trim() || null,
          },
        },
      );
      setLocal(updated);
      setSucesso("Estabelecimento excluído do mapa.");
      abrirSugestaoEmail("hide", updated);
    } catch (error) {
      setErro(error.message);
    } finally {
      setProcessandoStatus(false);
    }
  }

  async function restaurarLocal() {
    setErro(null);
    setSucesso(null);
    setProcessandoStatus(true);
    try {
      const updated = await apiFetch(
        `/api/v1/admin/places/${encodeURIComponent(local.id)}`,
        { method: "PATCH", body: { action: "restore" } },
      );
      setLocal(updated);
      setSucesso("Estabelecimento restaurado no mapa.");
      abrirSugestaoEmail("restore", updated);
    } catch (error) {
      setErro(error.message);
    } finally {
      setProcessandoStatus(false);
    }
  }

  async function excluirDefinitivo() {
    const reqComEmail = openRequests.find((item) => item.contact_email);
    if (reqComEmail) {
      const defaults = buildPlaceActionEmail({
        action: "delete",
        placeName: local?.name,
      });
      setConfirmExcluir(false);
      setEmailModal({
        requestId: reqComEmail.id,
        contactEmail: reqComEmail.contact_email,
        action: "delete",
        deleteAfter: true,
        badge: "Confirmar exclusão e e-mail",
        badgeTone: "red",
        placeName: local?.name,
        subject: defaults.subject,
        body: defaults.text,
        error: null,
        sending: false,
      });
      return;
    }

    setErro(null);
    setExcluindo(true);
    try {
      await apiFetch(`/api/v1/admin/places/${encodeURIComponent(local.id)}`, {
        method: "DELETE",
      });
      router.push("/admin");
    } catch (error) {
      setErro(error.message);
      setExcluindo(false);
      setConfirmExcluir(false);
    }
  }

  async function atualizarHistorico() {
    try {
      const refreshed = await apiFetch(
        `/api/v1/admin/menus/${encodeURIComponent(local.id)}`,
      );
      setHistorico(refreshed.history || []);
    } catch {
      // Silencioso: o cardápio já foi salvo.
    }
  }

  return (
    <AdminLayout
      titulo={local?.name || "Estabelecimento"}
      subtitulo={`${local?.source} • ${local?.id}`}
      adminUser={adminUser}
      forbidden={forbidden}
      forbiddenMessage={forbiddenMessage}
      acoes={
        <>
          <Link href="/admin" className="adm-btn adm-btn-secondary adm-btn-sm">
            Voltar
          </Link>
          <a
            href={`/cardapio/${local?.id}`}
            target="_blank"
            rel="noopener noreferrer"
            className="adm-btn adm-btn-secondary adm-btn-sm"
          >
            Link público
          </a>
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
            Solicitação de suporte em aberto para este estabelecimento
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
                <strong>Solicitante:</strong>{" "}
                {reqItem.contact_email || reqItem.user_username || "Usuário"} •{" "}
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
              <div className="adm-row" style={{ marginTop: 6 }}>
                {reqItem.contact_email ? (
                  <button
                    type="button"
                    onClick={() =>
                      abrirSugestaoEmail(
                        local?.hidden_at ? "hide" : "update",
                        local,
                        reqItem,
                      )
                    }
                    className="adm-btn adm-btn-primary adm-btn-xs"
                  >
                    Concluir e enviar e-mail
                  </button>
                ) : (
                  <button
                    type="button"
                    onClick={() => concluirSolicitacaoDoBanner(reqItem)}
                    className="adm-btn adm-btn-primary adm-btn-xs"
                  >
                    Concluir solicitação
                  </button>
                )}
              </div>
            </div>
          ))}
        </div>
      ) : null}

      <PanelCard
        title="Situação no mapa"
        actions={
          local?.hidden_at ? (
            <span className="adm-pill adm-pill-amber">
              Excluído ({local.hidden_reason}) •{" "}
              {formatDateTime(local.hidden_at)}
            </span>
          ) : (
            <span className="adm-pill adm-pill-green">Visível no app</span>
          )
        }
      >
        <div className="adm-row-between">
          {local?.hidden_at ? (
            <button
              type="button"
              disabled={processandoStatus}
              onClick={restaurarLocal}
              className="adm-btn adm-btn-primary adm-btn-sm"
            >
              {processandoStatus ? "Restaurando..." : "Restaurar no mapa"}
            </button>
          ) : (
            <div className="adm-row">
              <select
                aria-label="Motivo da exclusão"
                className="adm-select adm-select-inline"
                value={reason}
                onChange={(event) => setReason(event.target.value)}
              >
                <option value="admin_removed">Excluído pela equipe</option>
                <option value="reported_closed">Estabelecimento fechou</option>
                <option value="reported_duplicate">Duplicata de outro</option>
              </select>
              {reason === "reported_duplicate" ? (
                <input
                  type="text"
                  placeholder="UUID do local principal"
                  className="adm-input adm-mono"
                  style={{ width: 240 }}
                  value={duplicateOf}
                  onChange={(event) => setDuplicateOf(event.target.value)}
                />
              ) : null}
              <button
                type="button"
                disabled={processandoStatus}
                onClick={ocultarLocal}
                className="adm-btn adm-btn-danger adm-btn-sm"
              >
                {processandoStatus ? "Excluindo…" : "Excluir do mapa"}
              </button>
            </div>
          )}

          {canPhysicalDelete ? (
            <button
              type="button"
              onClick={() => setConfirmExcluir(true)}
              className="adm-btn adm-btn-danger adm-btn-sm"
            >
              Apagar permanentemente
            </button>
          ) : null}
        </div>
      </PanelCard>

      <PanelCard title="Dados cadastrais e coordenadas">
        <PlaceForm
          initialValues={local}
          referencia={referencia}
          submitLabel="Salvar alterações"
          salvando={salvandoLocal}
          onSubmit={salvarLocal}
        />
      </PanelCard>

      {canManageMenu ? (
        <PanelCard
          id="cardapio"
          title="Cardápio"
          actions={
            historico.length > 0 ? (
              <span className="adm-muted adm-tnum">
                {historico.length} revisão(ões)
              </span>
            ) : null
          }
        >
          <EditorCardapio
            placeId={local.id}
            initialMenu={initialMenu}
            onSaved={atualizarHistorico}
          />

          {historico.length > 0 ? (
            <div
              style={{
                marginTop: 14,
                paddingTop: 10,
                borderTop: "1px solid #E3E9ED",
              }}
            >
              <h3 className="adm-card-title">Histórico de revisões</h3>
              <ul className="adm-list">
                {historico.map((rev) => (
                  <li key={rev.id} className="adm-list-row">
                    <span aria-hidden="true" className="adm-rail is-blue" />
                    <div className="adm-row-main">
                      <div className="adm-row-title">
                        <span>{rev.author_username || "Conta removida"}</span>
                        <span className="adm-pill adm-pill-neutral">
                          {rev.currency}
                        </span>
                        <span className="adm-pill adm-pill-blue adm-tnum">
                          {rev.items_count} pratos
                        </span>
                      </div>
                    </div>
                    <div className="adm-row-right">
                      <span className="adm-muted adm-tnum">
                        {formatShortDate(rev.created_at)}
                      </span>
                    </div>
                  </li>
                ))}
              </ul>
            </div>
          ) : null}
        </PanelCard>
      ) : null}

      <ConfirmModal
        aberto={confirmExcluir}
        titulo="Apagar estabelecimento"
        mensagem={`Remove "${local?.name}" de forma permanente do banco (apenas locais admin sem histórico).`}
        textoConfirmar="Apagar definitivamente"
        exigirTexto={local?.name}
        carregando={excluindo}
        onConfirmar={excluirDefinitivo}
        onCancelar={() => setConfirmExcluir(false)}
      />

      <EmailComposerModal
        aberto={Boolean(emailModal)}
        badge={emailModal?.badge || "Atendimento"}
        badgeTone={emailModal?.badgeTone || "blue"}
        titulo={
          emailModal?.deleteAfter
            ? "Avisar solicitante e apagar estabelecimento"
            : "Enviar e-mail e concluir solicitação"
        }
        subtitulo={
          emailModal
            ? `Revise ou personalize o retorno para ${emailModal.contactEmail}.`
            : null
        }
        summaryTitle={emailModal?.placeName || local?.name}
        subject={emailModal?.subject || ""}
        body={emailModal?.body || ""}
        erro={emailModal?.error || null}
        enviando={Boolean(emailModal?.sending)}
        confirmLabel={
          emailModal?.deleteAfter
            ? "Enviar e-mail e apagar local"
            : "Enviar e-mail e concluir"
        }
        sendingLabel="Processando…"
        skipLabel={
          emailModal?.deleteAfter
            ? "Apagar sem enviar e-mail"
            : "Concluir sem enviar e-mail"
        }
        closeLabel="Agora não"
        onChangeSubject={(value) =>
          setEmailModal((prev) => (prev ? { ...prev, subject: value } : null))
        }
        onChangeBody={(value) =>
          setEmailModal((prev) => (prev ? { ...prev, body: value } : null))
        }
        onConfirm={() => confirmarEmailModal({ notifyUser: true })}
        onSkip={() => confirmarEmailModal({ notifyUser: false })}
        onClose={() => {
          if (!emailModal?.sending) setEmailModal(null);
        }}
      />
    </AdminLayout>
  );
}
