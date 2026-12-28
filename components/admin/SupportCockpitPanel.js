import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import ConfirmModal from "components/admin/ConfirmModal.js";
import PanelCard, {
  PaginationBar,
  SearchIcon,
  SupportIcon,
} from "components/admin/PanelCard.js";
import SupportEmailSettingsBox from "components/admin/SupportEmailSettingsBox.js";
import { apiFetch, formatDateTime, formatShortDate } from "lib/adminApi.js";
import { buildResolutionNoteSuggestion } from "lib/supportEmailTemplate.js";

const CATEGORY_META = {
  missing_place: { label: "Adicionar local", pill: "adm-pill-blue" },
  nonexistent_place: { label: "Local inexistente", pill: "adm-pill-red" },
  account_help: { label: "Ajuda de conta", pill: "adm-pill-amber" },
  general_help: { label: "Ajuda geral", pill: "adm-pill-neutral" },
};

const STATUS_META = {
  open: { label: "Em aberto", pill: "adm-pill-amber", rail: "is-amber" },
  in_progress: { label: "Em análise", pill: "adm-pill-blue", rail: "is-blue" },
  resolved: { label: "Resolvida", pill: "adm-pill-green", rail: "is-green" },
  archived: { label: "Arquivada", pill: "adm-pill-neutral", rail: "" },
};

const RECOVERY_REASON_LABELS = {
  insufficient_private_history:
    "Histórico insuficiente (conta sem cardápios ou sugestões enviados)",
  inconclusive_answers:
    "Respostas não atingiram o critério automático de comprovação",
  admin_account_requires_manual_review:
    "Conta administrativa exige revisão manual",
  unactivated_account: "Conta ainda não ativada",
  account_not_found_or_inactive:
    "Identificador não localizado ou conta excluída",
  new_email_unavailable: "Novo e-mail já em uso ou igual ao atual",
  abuse_rate_limit: "Excesso de tentativas recentes para este identificador",
};

function getTitle(item) {
  if (item.category === "nonexistent_place") {
    return item.reported_place_name || item.place_name || "(local sem nome)";
  }
  if (item.category === "missing_place") {
    return item.place_name || "(local sem nome)";
  }
  return item.subject || CATEGORY_META[item.category]?.label || "Solicitação";
}

function getPreview(item) {
  if (item.category === "nonexistent_place") {
    return (
      item.message ||
      item.approximate_address ||
      "Relato de estabelecimento inexistente"
    );
  }
  if (item.category === "missing_place") {
    return item.approximate_address || item.message || "Sem endereço informado";
  }
  return item.message || "Sem mensagem";
}

export default function SupportCockpitPanel({
  initialRequests,
  initialNotificationData = null,
  canManagePlace = false,
  onOpenCountChange = null,
  onCreatePlaceFromSupport = null,
  refreshSignal = 0,
}) {
  const [q, setQ] = useState("");
  const [category, setCategory] = useState("all");
  const [status, setStatus] = useState("pending");
  const [resultado, setResultado] = useState(initialRequests);
  const [buscando, setBuscando] = useState(false);
  const [erro, setErro] = useState(null);
  const [sucesso, setSucesso] = useState(null);
  const [mostrarConfigEmail, setMostrarConfigEmail] = useState(false);
  const [notifData, setNotifData] = useState(initialNotificationData);

  const [expandedId, setExpandedId] = useState(null);
  const [editStatus, setEditStatus] = useState("open");
  const [editNote, setEditNote] = useState("");
  const [editPlaceId, setEditPlaceId] = useState("");
  const [notifyUser, setNotifyUser] = useState(false);
  const [salvandoId, setSalvandoId] = useState(null);
  const [confirmOcultarItem, setConfirmOcultarItem] = useState(null);
  const [ocultando, setOcultando] = useState(false);

  const lastRefreshRef = useRef(0);
  const queryRef = useRef({ q, category, status });
  queryRef.current = { q, category, status };

  async function buscar({
    nextPage = 1,
    nextCategory = queryRef.current.category,
    nextStatus = queryRef.current.status,
    nextQ = queryRef.current.q,
  } = {}) {
    setErro(null);
    setBuscando(true);
    try {
      const fetchPage = async (targetPage) => {
        const params = new URLSearchParams({
          page: String(targetPage),
          limit: "12",
          category: nextCategory,
          status: nextStatus,
        });
        if (nextQ.trim()) params.set("q", nextQ.trim());

        return await apiFetch(
          `/api/v1/admin/support-requests?${params.toString()}`,
        );
      };

      let data = await fetchPage(nextPage);
      // Ao concluir o último item de uma página posterior, recua para a página válida.
      if (
        Array.isArray(data?.items) &&
        data.items.length === 0 &&
        data.total > 0 &&
        nextPage > 1
      ) {
        const fallbackPage = Math.max(
          1,
          Math.min(nextPage - 1, Math.ceil(data.total / (data.limit || 12))),
        );
        data = await fetchPage(fallbackPage);
      }

      setResultado(data);
      const activeOpen =
        (data.counts?.open || 0) + (data.counts?.in_progress || 0);
      onOpenCountChange?.(activeOpen);
    } catch (error) {
      setErro(error.message);
    } finally {
      setBuscando(false);
    }
  }

  useEffect(() => {
    if (!refreshSignal || refreshSignal === lastRefreshRef.current) return;
    lastRefreshRef.current = refreshSignal;
    buscar({ nextPage: 1 });
    // Disparado apenas quando outro painel vincula/conclui uma solicitação.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [refreshSignal]);

  function toggleAtendimento(item) {
    if (expandedId === item.id) {
      setExpandedId(null);
      return;
    }
    setExpandedId(item.id);
    setEditStatus(item.status || "open");
    setEditNote(item.resolution_note || "");
    setEditPlaceId(item.resolved_place_id || "");
    setNotifyUser(Boolean(item.contact_email));
    setSucesso(null);
    setErro(null);
  }

  function handleStatusChange(item, nextStatus) {
    setEditStatus(nextStatus);
    if (nextStatus === "resolved" && !editNote.trim()) {
      setEditNote(buildResolutionNoteSuggestion(item));
    }
  }

  async function concluirEEnviarDireto(item) {
    setErro(null);
    setSucesso(null);
    setSalvandoId(item.id);
    try {
      const note =
        (expandedId === item.id ? editNote.trim() : "") ||
        item.resolution_note ||
        buildResolutionNoteSuggestion(item);
      const shouldNotify =
        expandedId === item.id ? notifyUser : Boolean(item.contact_email);

      const saved = await apiFetch(
        `/api/v1/admin/support-requests/${encodeURIComponent(item.id)}`,
        {
          method: "PATCH",
          body: {
            status: "resolved",
            resolution_note: note,
            notify_user: Boolean(item.contact_email) && shouldNotify,
          },
        },
      );
      setExpandedId(null);
      await buscar({ nextPage: resultado?.page || 1 });
      if (saved?.email_notified) {
        setSucesso(
          `Solicitação concluída e e-mail enviado para ${item.contact_email}.`,
        );
      } else if (saved?.email_error) {
        setSucesso(
          "Solicitação concluída na auditoria, mas houve falha ao enviar o e-mail.",
        );
      } else {
        setSucesso("Solicitação concluída e registrada na auditoria.");
      }
    } catch (error) {
      setErro(error.message);
    } finally {
      setSalvandoId(null);
    }
  }

  async function salvarAtendimento(event, item) {
    event.preventDefault();
    setErro(null);
    setSucesso(null);
    setSalvandoId(item.id);
    try {
      const payload = {
        status: editStatus,
        resolution_note: editNote.trim() || null,
        notify_user: Boolean(item.contact_email) && notifyUser,
      };
      if (item.category === "missing_place") {
        payload.resolved_place_id = editPlaceId.trim() || null;
      }

      const saved = await apiFetch(
        `/api/v1/admin/support-requests/${encodeURIComponent(item.id)}`,
        {
          method: "PATCH",
          body: payload,
        },
      );
      setExpandedId(null);
      await buscar({ nextPage: resultado?.page || 1 });
      if (saved?.email_notified) {
        setSucesso(
          `Atendimento salvo e e-mail de retorno enviado para ${item.contact_email}.`,
        );
      } else if (saved?.email_error) {
        setSucesso(
          "Atendimento salvo na auditoria, mas houve falha ao enviar o e-mail automático.",
        );
      } else {
        setSucesso("Atendimento atualizado e registrado na auditoria.");
      }
    } catch (error) {
      setErro(error.message);
    } finally {
      setSalvandoId(null);
    }
  }

  async function confirmarOcultacaoEResolver() {
    if (!confirmOcultarItem?.place_id) return;
    const item = confirmOcultarItem;
    setErro(null);
    setSucesso(null);
    setOcultando(true);
    try {
      await apiFetch(
        `/api/v1/admin/places/${encodeURIComponent(item.place_id)}`,
        {
          method: "PATCH",
          body: { action: "hide", reason: "reported_closed" },
        },
      );

      const saved = await apiFetch(
        `/api/v1/admin/support-requests/${encodeURIComponent(item.id)}`,
        {
          method: "PATCH",
          body: {
            status: "resolved",
            resolution_note:
              editNote.trim() || buildResolutionNoteSuggestion(item),
            notify_user: Boolean(item.contact_email) && notifyUser,
          },
        },
      );
      setConfirmOcultarItem(null);
      setExpandedId(null);
      await buscar({ nextPage: resultado?.page || 1 });
      if (saved?.email_notified) {
        setSucesso(
          `Local ocultado do mapa, solicitação resolvida e e-mail enviado para ${item.contact_email}.`,
        );
      } else {
        setSucesso(
          "Local ocultado do mapa e solicitação marcada como resolvida.",
        );
      }
    } catch (error) {
      setErro(error.message);
      setConfirmOcultarItem(null);
    } finally {
      setOcultando(false);
    }
  }

  const items = resultado?.items || [];
  const counts = resultado?.counts || {
    open: 0,
    in_progress: 0,
    resolved: 0,
    archived: 0,
  };
  const openQueue = (counts.open || 0) + (counts.in_progress || 0);
  const totalPages = Math.max(
    1,
    Math.ceil((resultado?.total || 0) / (resultado?.limit || 12)),
  );

  const notifEnabled = notifData?.settings?.enabled !== false;

  return (
    <PanelCard
      id="solicitacoes"
      title="Solicitações e ajuda"
      subtitle="Atendimento"
      icon={<SupportIcon />}
      tone="attention"
      actions={
        <>
          {openQueue > 0 ? (
            <span className="adm-pill adm-pill-amber adm-tnum">
              {openQueue} em aberto
            </span>
          ) : null}
          <button
            type="button"
            aria-expanded={mostrarConfigEmail}
            aria-controls="config-avisos-email"
            onClick={() => setMostrarConfigEmail((prev) => !prev)}
            className={`adm-btn ${mostrarConfigEmail ? "adm-btn-primary" : "adm-btn-secondary"} adm-btn-xs`}
          >
            {notifEnabled
              ? "Avisos por e-mail: ativos"
              : "Avisos por e-mail: pausados"}
          </button>
          <button
            type="button"
            disabled={buscando}
            onClick={() => buscar({ nextPage: resultado?.page || 1 })}
            className="adm-btn adm-btn-secondary adm-btn-xs"
          >
            {buscando ? "Atualizando…" : "Atualizar"}
          </button>
        </>
      }
    >
      {mostrarConfigEmail ? (
        <SupportEmailSettingsBox
          initialData={notifData}
          onSettingsChange={setNotifData}
          onClose={() => setMostrarConfigEmail(false)}
        />
      ) : null}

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

      <form
        onSubmit={(event) => {
          event.preventDefault();
          buscar({ nextPage: 1, nextQ: q });
        }}
        className="adm-toolbar"
      >
        <label className="adm-search-box">
          <SearchIcon />
          <input
            id="busca-suporte"
            name="support_search"
            type="text"
            autoComplete="off"
            spellCheck={false}
            placeholder="Local, e-mail, mensagem ou UUID…"
            aria-label="Local, e-mail, mensagem ou UUID"
            className="adm-search-input"
            value={q}
            onChange={(event) => setQ(event.target.value)}
          />
        </label>

        <select
          id="filtro-suporte-cat"
          aria-label="Categoria da solicitação"
          className="adm-select adm-select-inline"
          value={category}
          onChange={(event) => {
            const next = event.target.value;
            setCategory(next);
            buscar({ nextPage: 1, nextCategory: next });
          }}
        >
          <option value="all">Todas categorias</option>
          <option value="missing_place">Adicionar local</option>
          <option value="nonexistent_place">Local inexistente</option>
          <option value="account_help">Ajuda de conta</option>
          <option value="general_help">Ajuda geral</option>
        </select>

        <select
          id="filtro-suporte-status"
          aria-label="Situação do atendimento"
          className="adm-select adm-select-inline"
          value={status}
          onChange={(event) => {
            const next = event.target.value;
            setStatus(next);
            buscar({ nextPage: 1, nextStatus: next });
          }}
        >
          <option value="pending">Pendentes (fila ativa)</option>
          <option value="open">Em aberto</option>
          <option value="in_progress">Em análise</option>
          <option value="resolved">Resolvidas</option>
          <option value="archived">Arquivadas</option>
          <option value="all">Todas situações</option>
        </select>

        <button
          type="submit"
          disabled={buscando}
          className="adm-btn adm-btn-dark adm-btn-sm"
        >
          {buscando ? "Buscando…" : "Buscar"}
        </button>
      </form>

      {items.length === 0 ? (
        <p
          className="adm-muted"
          style={{ margin: "10px 0", textAlign: "center" }}
        >
          Nenhuma solicitação encontrada para este filtro.
        </p>
      ) : (
        <ul
          className={
            expandedId
              ? "adm-list adm-list--expanded"
              : "adm-list adm-list-compact"
          }
        >
          {items.map((item) => {
            const catMeta = CATEGORY_META[item.category] || {
              label: item.category,
              pill: "adm-pill-neutral",
            };
            const stMeta = STATUS_META[item.status] || STATUS_META.open;
            const isExpanded = expandedId === item.id;

            return (
              <li
                key={item.id}
                className="adm-list-row"
                style={{ flexDirection: "column", gap: 6 }}
              >
                <div
                  style={{ display: "flex", alignItems: "stretch", gap: 10 }}
                >
                  <span
                    aria-hidden="true"
                    className={`adm-rail ${stMeta.rail}`}
                  />

                  <div className="adm-row-main">
                    <div className="adm-row-title">
                      <span className={`adm-pill ${catMeta.pill}`}>
                        {catMeta.label}
                      </span>
                      <span className={`adm-pill ${stMeta.pill}`}>
                        {stMeta.label}
                      </span>
                      <span>{getTitle(item)}</span>
                    </div>
                    <div className="adm-row-sub">
                      {getPreview(item)} •{" "}
                      {item.contact_email ||
                        (item.user_username
                          ? `@${item.user_username}`
                          : "Sem login")}{" "}
                      •{" "}
                      <span className="adm-tnum">
                        {formatShortDate(item.created_at)}
                      </span>
                    </div>
                  </div>

                  <div className="adm-row-right">
                    {item.category === "missing_place" &&
                    canManagePlace &&
                    item.status !== "resolved" ? (
                      <button
                        type="button"
                        onClick={() => onCreatePlaceFromSupport?.(item)}
                        className="adm-btn adm-btn-primary adm-btn-xs"
                      >
                        Adicionar local
                      </button>
                    ) : null}
                    {item.category === "nonexistent_place" &&
                    item.place_id &&
                    canManagePlace ? (
                      <>
                        {item.reported_place_hidden_at &&
                        item.status !== "resolved" ? (
                          <button
                            type="button"
                            disabled={salvandoId === item.id}
                            onClick={() => concluirEEnviarDireto(item)}
                            className="adm-btn adm-btn-primary adm-btn-xs"
                          >
                            {item.contact_email
                              ? "Concluir e avisar"
                              : "Concluir"}
                          </button>
                        ) : null}
                        <Link
                          href={`/admin/estabelecimentos/${item.place_id}`}
                          className="adm-btn adm-btn-secondary adm-btn-xs"
                        >
                          Abrir local
                        </Link>
                      </>
                    ) : null}
                    <button
                      type="button"
                      onClick={() => toggleAtendimento(item)}
                      className="adm-btn adm-btn-secondary adm-btn-xs"
                    >
                      {isExpanded ? "Fechar" : "Atender"}
                    </button>
                  </div>
                </div>

                {isExpanded ? (
                  <div className="adm-support-detail">
                    <div
                      style={{
                        display: "grid",
                        gap: 4,
                        fontSize: "0.8125rem",
                        marginBottom: 8,
                      }}
                    >
                      <div>
                        <strong>Solicitante:</strong>{" "}
                        {item.contact_name ? `${item.contact_name} • ` : ""}
                        {item.contact_email || "Sem e-mail informado"}
                        {item.user_id ? (
                          <>
                            {" "}
                            •{" "}
                            <Link
                              href={`/admin/usuarios/${item.user_id}`}
                              className="adm-link"
                            >
                              {item.user_username || "Ver conta"}
                            </Link>
                          </>
                        ) : null}
                      </div>

                      {item.account_identifier ? (
                        <div>
                          <strong>Identificador da conta:</strong>{" "}
                          <span className="adm-mono">
                            {item.account_identifier}
                          </span>
                        </div>
                      ) : null}

                      {item.category === "missing_place" ? (
                        <div className="adm-support-location-grid">
                          <div className="adm-support-location-box">
                            <span className="adm-support-location-label">
                              Endereço informado pelo usuário
                            </span>
                            <span>
                              {item.approximate_address || "Não informado"}
                            </span>
                            {item.metadata?.place_details ? (
                              <div
                                className="adm-muted"
                                style={{ marginTop: 4 }}
                              >
                                {[
                                  item.metadata.place_details.category
                                    ? `Categoria: ${item.metadata.place_details.category}`
                                    : null,
                                  item.metadata.place_details.street
                                    ? `Rua: ${item.metadata.place_details.street}${
                                        item.metadata.place_details.number
                                          ? `, ${item.metadata.place_details.number}`
                                          : ""
                                      }`
                                    : null,
                                  item.metadata.place_details.neighborhood
                                    ? `Bairro: ${item.metadata.place_details.neighborhood}`
                                    : null,
                                  item.metadata.place_details.locality ||
                                  item.metadata.place_details.region
                                    ? `Cidade/UF: ${[
                                        item.metadata.place_details.locality,
                                        item.metadata.place_details.region,
                                      ]
                                        .filter(Boolean)
                                        .join("/")}`
                                    : null,
                                  item.metadata.place_details.postcode
                                    ? `CEP: ${item.metadata.place_details.postcode}`
                                    : null,
                                ]
                                  .filter(Boolean)
                                  .join(" • ")}
                              </div>
                            ) : null}
                          </div>
                          <div className="adm-support-location-box is-gps">
                            <span className="adm-support-location-label">
                              Localização GPS capturada
                            </span>
                            {item.latitude !== null &&
                            item.latitude !== undefined ? (
                              <>
                                <span className="adm-mono adm-tnum">
                                  {Number(item.latitude).toFixed(5)},{" "}
                                  {Number(item.longitude).toFixed(5)}
                                </span>
                                <div className="adm-muted">
                                  Referência do aparelho no envio (pode divergir
                                  do endereço real).
                                </div>
                              </>
                            ) : (
                              <span>Não enviada pelo aparelho</span>
                            )}
                          </div>
                        </div>
                      ) : null}

                      {item.category === "nonexistent_place" &&
                      item.place_id ? (
                        <div className="adm-support-location-grid">
                          <div className="adm-support-location-box">
                            <span className="adm-support-location-label">
                              Estabelecimento relatado
                            </span>
                            <div className="adm-row">
                              <Link
                                href={`/admin/estabelecimentos/${item.place_id}`}
                                className="adm-link"
                              >
                                {item.reported_place_name ||
                                  item.place_name ||
                                  item.place_id}
                              </Link>
                              {item.reported_place_hidden_at ? (
                                <span className="adm-pill adm-pill-amber">
                                  Já ocultado do mapa
                                </span>
                              ) : (
                                <span className="adm-pill adm-pill-green">
                                  Visível no mapa
                                </span>
                              )}
                            </div>
                            {item.approximate_address ? (
                              <div
                                className="adm-muted"
                                style={{ marginTop: 2 }}
                              >
                                {item.approximate_address}
                              </div>
                            ) : null}
                          </div>
                        </div>
                      ) : null}

                      {item.message ? (
                        <div className="adm-support-message-box">
                          <span className="adm-support-location-label">
                            Mensagem enviada pelo usuário
                          </span>
                          <div>{item.message}</div>
                        </div>
                      ) : null}

                      {item.metadata?.source === "recovery_without_email" ? (
                        <div className="adm-muted">
                          <strong>Triagem automática (1.4):</strong>{" "}
                          {RECOVERY_REASON_LABELS[item.metadata.reason] ||
                            item.metadata.reason ||
                            "Encaminhada para análise"}{" "}
                          • E-mail anterior:{" "}
                          {item.metadata.old_email_matched
                            ? "conferiu"
                            : "não conferiu"}{" "}
                          • Locais privados conferidos:{" "}
                          {Number(item.metadata.places_matched_count || 0)} •
                          Reforço:{" "}
                          {item.metadata.reinforcement_matched ? "sim" : "não"}
                          {Number(item.metadata.attempt_count || 1) > 1
                            ? ` • Tentativas registradas: ${item.metadata.attempt_count}`
                            : ""}
                        </div>
                      ) : null}

                      {item.resolved_place_id ? (
                        <div>
                          <strong>Local vinculado:</strong>{" "}
                          <Link
                            href={`/admin/estabelecimentos/${item.resolved_place_id}`}
                            className="adm-link"
                          >
                            {item.resolved_place_name || item.resolved_place_id}
                          </Link>
                        </div>
                      ) : null}

                      {item.handled_at ? (
                        <div className="adm-muted">
                          Última atualização por{" "}
                          {item.handled_username || "admin"} em{" "}
                          {formatDateTime(item.handled_at)}
                        </div>
                      ) : null}
                    </div>

                    <form onSubmit={(event) => salvarAtendimento(event, item)}>
                      <div className="adm-form-grid">
                        <div className="adm-field" style={{ marginBottom: 6 }}>
                          <label
                            htmlFor={`sup-status-${item.id}`}
                            className="adm-field-label"
                          >
                            Situação
                          </label>
                          <select
                            id={`sup-status-${item.id}`}
                            className="adm-select"
                            value={editStatus}
                            onChange={(e) =>
                              handleStatusChange(item, e.target.value)
                            }
                          >
                            <option value="open">Em aberto</option>
                            <option value="in_progress">Em análise</option>
                            <option value="resolved">Resolvida</option>
                            <option value="archived">Arquivada</option>
                          </select>
                        </div>

                        {item.category === "missing_place" ? (
                          <div
                            className="adm-field"
                            style={{ marginBottom: 6 }}
                          >
                            <label
                              htmlFor={`sup-place-${item.id}`}
                              className="adm-field-label"
                            >
                              UUID do local vinculado
                            </label>
                            <input
                              id={`sup-place-${item.id}`}
                              type="text"
                              placeholder="Opcional"
                              className="adm-input adm-mono"
                              value={editPlaceId}
                              onChange={(e) => setEditPlaceId(e.target.value)}
                            />
                          </div>
                        ) : null}
                      </div>

                      <div className="adm-field" style={{ marginBottom: 8 }}>
                        <div className="adm-row-between">
                          <label
                            htmlFor={`sup-note-${item.id}`}
                            className="adm-field-label"
                          >
                            Nota de atendimento / conclusão
                          </label>
                          <button
                            type="button"
                            onClick={() =>
                              setEditNote(buildResolutionNoteSuggestion(item))
                            }
                            className="adm-btn adm-btn-secondary adm-btn-xs"
                          >
                            Sugerir texto
                          </button>
                        </div>
                        <textarea
                          id={`sup-note-${item.id}`}
                          rows={3}
                          maxLength={2000}
                          placeholder="Registre o retorno dado ou o que foi ajustado…"
                          className="adm-textarea"
                          value={editNote}
                          onChange={(e) => setEditNote(e.target.value)}
                        />
                      </div>

                      {item.contact_email ? (
                        <label
                          style={{
                            display: "inline-flex",
                            alignItems: "center",
                            gap: 6,
                            marginBottom: 8,
                            fontSize: "0.75rem",
                            cursor: "pointer",
                          }}
                        >
                          <input
                            type="checkbox"
                            checked={notifyUser}
                            onChange={(event) =>
                              setNotifyUser(event.target.checked)
                            }
                          />
                          <span>
                            Enviar e-mail de retorno para {item.contact_email}
                          </span>
                        </label>
                      ) : null}

                      <div className="adm-row">
                        <button
                          type="submit"
                          disabled={salvandoId === item.id}
                          className="adm-btn adm-btn-dark adm-btn-xs"
                        >
                          {salvandoId === item.id
                            ? "Salvando…"
                            : "Salvar atendimento"}
                        </button>
                        {item.category === "nonexistent_place" &&
                        item.place_id &&
                        canManagePlace &&
                        !item.reported_place_hidden_at &&
                        item.status !== "resolved" ? (
                          <button
                            type="button"
                            disabled={ocultando}
                            onClick={() => setConfirmOcultarItem(item)}
                            className="adm-btn adm-btn-danger adm-btn-xs"
                          >
                            Ocultar do mapa e resolver
                          </button>
                        ) : null}
                        {item.category === "nonexistent_place" &&
                        item.place_id &&
                        canManagePlace &&
                        item.reported_place_hidden_at &&
                        item.status !== "resolved" ? (
                          <button
                            type="button"
                            disabled={salvandoId === item.id}
                            onClick={() => concluirEEnviarDireto(item)}
                            className="adm-btn adm-btn-primary adm-btn-xs"
                          >
                            {item.contact_email
                              ? "Concluir e enviar e-mail"
                              : "Concluir solicitação"}
                          </button>
                        ) : null}
                        {item.category === "account_help" && item.user_id ? (
                          <Link
                            href={`/admin/usuarios/${item.user_id}`}
                            className="adm-btn adm-btn-secondary adm-btn-xs"
                          >
                            Abrir ficha da conta →
                          </Link>
                        ) : null}
                      </div>
                    </form>
                  </div>
                ) : null}
              </li>
            );
          })}
        </ul>
      )}

      <PaginationBar
        page={resultado?.page || 1}
        totalPages={totalPages}
        busy={buscando}
        onPageChange={(nextPage) => buscar({ nextPage })}
      />

      <ConfirmModal
        aberto={Boolean(confirmOcultarItem)}
        titulo="Ocultar estabelecimento do mapa"
        mensagem={
          confirmOcultarItem
            ? `Confirma ocultar "${confirmOcultarItem.reported_place_name || confirmOcultarItem.place_name || "este estabelecimento"}" do mapa (pode ser restaurado depois) e marcar a solicitação como resolvida?${confirmOcultarItem.contact_email ? ` Um e-mail de retorno será enviado para ${confirmOcultarItem.contact_email}.` : ""}`
            : ""
        }
        textoConfirmar="Ocultar e resolver"
        perigoso={true}
        carregando={ocultando}
        onConfirmar={confirmarOcultacaoEResolver}
        onCancelar={() => setConfirmOcultarItem(null)}
      />
    </PanelCard>
  );
}
