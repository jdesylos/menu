import Link from "next/link";
import { useRouter } from "next/router";
import { useEffect, useRef, useState } from "react";
import EmailComposerModal from "components/admin/EmailComposerModal.js";
import PanelCard, {
  PaginationBar,
  SearchIcon,
  StoreIcon,
} from "components/admin/PanelCard.js";
import PlaceForm from "components/admin/PlaceForm.js";
import { apiFetch } from "lib/adminApi.js";
import { parseApproximateAddress } from "lib/geocode.js";
import { buildResolutionEmailContent } from "lib/supportEmailTemplate.js";

const REASON_LABELS = {
  admin_removed: "Excluído no painel",
  reported_closed: "Fechado (usuário)",
  reported_duplicate: "Duplicata (usuário)",
  closed: "Fechado (fonte)",
  duplicate: "Duplicata (fonte)",
  missing_from_source: "Ausente na fonte",
};

function formatAddress(item) {
  const parts = [
    item.street,
    item.neighborhood,
    item.locality,
    item.region,
    item.postcode,
  ].filter(Boolean);
  return parts.length > 0 ? parts.join(" • ") : "Sem endereço informado";
}

export default function PlacesCockpitPanel({
  initialQuery,
  initialPlaces,
  filterCommand = null,
  onFilterStateChange = null,
  prefillCommand = null,
  onSupportLinked = null,
}) {
  const router = useRouter();
  const [mostrarNovo, setMostrarNovo] = useState(false);
  const [activePrefill, setActivePrefill] = useState(null);
  const [concluirSolicitacao, setConcluirSolicitacao] = useState(true);
  const [notificarSolicitante, setNotificarSolicitante] = useState(true);
  const [q, setQ] = useState(initialQuery?.q || "");
  const [visibility, setVisibility] = useState(
    initialQuery?.visibility || "all",
  );
  const [hasMenu, setHasMenu] = useState(initialQuery?.has_menu || "all");
  const [resultado, setResultado] = useState(initialPlaces);
  const [buscando, setBuscando] = useState(false);
  const [criando, setCriando] = useState(false);
  const [emailModal, setEmailModal] = useState(null);
  const [erro, setErro] = useState(null);
  const lastSeqRef = useRef(0);
  const lastPrefillSeqRef = useRef(0);
  const qRef = useRef(q);
  qRef.current = q;

  async function buscarLocais({
    nextPage = 1,
    nextQ = qRef.current,
    nextVis = visibility,
    nextMenu = hasMenu,
  } = {}) {
    setErro(null);
    setBuscando(true);
    onFilterStateChange?.({ visibility: nextVis, hasMenu: nextMenu });
    try {
      const params = new URLSearchParams({
        page: String(nextPage),
        limit: "12",
        visibility: nextVis,
        has_menu: nextMenu,
      });
      if (nextQ.trim()) {
        params.set("q", nextQ.trim());
      }
      const data = await apiFetch(`/api/v1/admin/places?${params.toString()}`);
      setResultado(data);
    } catch (error) {
      setErro(error.message);
    } finally {
      setBuscando(false);
    }
  }

  useEffect(() => {
    if (!filterCommand || filterCommand.seq === lastSeqRef.current) return;
    lastSeqRef.current = filterCommand.seq;
    const nextVis = filterCommand.visibility ?? "all";
    const nextMenu = filterCommand.hasMenu ?? "all";
    setVisibility(nextVis);
    setHasMenu(nextMenu);
    buscarLocais({
      nextPage: 1,
      nextQ: qRef.current,
      nextVis,
      nextMenu,
    });
    // Disparado apenas por incremento explícito de `filterCommand.seq` nos KPIs.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [filterCommand]);

  useEffect(() => {
    if (!prefillCommand || prefillCommand.seq === lastPrefillSeqRef.current) {
      return;
    }
    lastPrefillSeqRef.current = prefillCommand.seq;
    setErro(null);
    setActivePrefill(prefillCommand);
    setConcluirSolicitacao(true);
    setNotificarSolicitante(Boolean(prefillCommand.contactEmail));
    setMostrarNovo(true);
  }, [prefillCommand]);

  function fecharModalParaEdicao() {
    if (!emailModal || emailModal.sending) return;
    if (emailModal.createdPlaceId) {
      const targetPlaceId = emailModal.createdPlaceId;
      setEmailModal(null);
      router.push(`/admin/estabelecimentos/${targetPlaceId}`);
      return;
    }
    setEmailModal(null);
  }

  async function persistirLocalEFinalizar({
    payload,
    requestId = null,
    conclude = false,
    notifyUser = false,
    emailSubject = null,
    emailBody = null,
    existingPlaceId = null,
  }) {
    let placeId = existingPlaceId;
    if (!placeId) {
      const created = await apiFetch("/api/v1/admin/places", {
        method: "POST",
        body: payload,
      });
      placeId = created.id;
    }

    if (requestId && conclude) {
      const saved = await apiFetch(
        `/api/v1/admin/support-requests/${encodeURIComponent(requestId)}`,
        {
          method: "PATCH",
          body: {
            status: "resolved",
            resolved_place_id: placeId,
            resolution_note: "Estabelecimento cadastrado pelo painel.",
            notify_user: notifyUser,
            ...(notifyUser && emailSubject
              ? { email_subject: emailSubject }
              : {}),
            ...(notifyUser && emailBody ? { email_body: emailBody } : {}),
          },
        },
      );
      onSupportLinked?.();

      if (notifyUser && saved?.email_error) {
        return { placeId, emailError: true };
      }
    }

    return { placeId, emailError: false };
  }

  async function criarLocal(payload) {
    setErro(null);

    if (
      activePrefill?.requestId &&
      concluirSolicitacao &&
      activePrefill.contactEmail &&
      notificarSolicitante
    ) {
      const defaults = buildResolutionEmailContent({
        category: "missing_place",
        resolved_place_id: "pending",
        resolved_place_name: payload.name,
        place_name: payload.name,
      });
      setEmailModal({
        requestId: activePrefill.requestId,
        payload,
        createdPlaceId: null,
        contactEmail: activePrefill.contactEmail,
        subject: defaults.subject,
        body: defaults.text,
        error: null,
        sending: false,
      });
      return;
    }

    setCriando(true);
    try {
      const { placeId } = await persistirLocalEFinalizar({
        payload,
        requestId: activePrefill?.requestId || null,
        conclude: Boolean(activePrefill?.requestId && concluirSolicitacao),
        notifyUser: false,
      });
      router.push(`/admin/estabelecimentos/${placeId}`);
    } catch (error) {
      setErro(error.message);
      setCriando(false);
    }
  }

  async function confirmarCriacaoNoPopup({ notifyUser }) {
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

    let createdPlaceId = emailModal.createdPlaceId;
    try {
      const result = await persistirLocalEFinalizar({
        payload: emailModal.payload,
        requestId: emailModal.requestId,
        conclude: true,
        notifyUser,
        emailSubject: subject,
        emailBody: body,
        existingPlaceId: createdPlaceId,
      });
      createdPlaceId = result.placeId;

      if (result.emailError) {
        setEmailModal((prev) =>
          prev
            ? {
                ...prev,
                createdPlaceId,
                sending: false,
                error:
                  "O estabelecimento foi criado e a solicitação foi concluída, mas houve falha ao enviar o e-mail. Tente novamente ou abra o local sem enviar.",
              }
            : null,
        );
        return;
      }

      setEmailModal(null);
      router.push(`/admin/estabelecimentos/${createdPlaceId}`);
    } catch (error) {
      setEmailModal((prev) =>
        prev
          ? {
              ...prev,
              createdPlaceId,
              sending: false,
              error:
                error.message ||
                "Não foi possível concluir o cadastro. Feche para revisar os campos do estabelecimento.",
            }
          : null,
      );
    }
  }

  function limparFiltros() {
    setQ("");
    setVisibility("all");
    setHasMenu("all");
    buscarLocais({ nextPage: 1, nextQ: "", nextVis: "all", nextMenu: "all" });
  }

  const items = resultado?.items || [];
  const hasActiveFilters =
    Boolean(q.trim()) || visibility !== "all" || hasMenu !== "all";

  return (
    <PanelCard
      id="locais"
      title="Estabelecimentos e cardápios"
      subtitle="Base ~600k"
      icon={<StoreIcon />}
      tone="primary"
      actions={
        <>
          <span className="adm-muted adm-tnum">
            {resultado?.total !== null && resultado?.total !== undefined
              ? `${resultado.total} encontrado(s)`
              : "Listagem aberta"}
          </span>
          {hasActiveFilters ? (
            <button
              type="button"
              onClick={limparFiltros}
              disabled={buscando}
              className="adm-btn adm-btn-secondary adm-btn-xs"
            >
              Limpar
            </button>
          ) : null}
          <button
            type="button"
            onClick={() => {
              if (mostrarNovo) {
                setMostrarNovo(false);
                setActivePrefill(null);
              } else {
                setMostrarNovo(true);
              }
            }}
            className="adm-btn adm-btn-primary adm-btn-xs"
          >
            {mostrarNovo ? "Fechar" : "+ Adicionar local"}
          </button>
        </>
      }
    >
      {erro ? (
        <div className="adm-alert adm-alert-error" role="alert">
          {erro}
        </div>
      ) : null}

      {mostrarNovo ? (
        <div
          style={{
            marginBottom: 12,
            paddingBottom: 12,
            borderBottom: "1px solid #E3E9ED",
          }}
        >
          {activePrefill ? (
            <div
              className="adm-alert adm-alert-info"
              style={{ marginBottom: 10 }}
            >
              <div style={{ fontWeight: 600, marginBottom: 4 }}>
                Pré-preenchido a partir da solicitação de suporte
              </div>
              <div className="adm-support-location-grid">
                <div className="adm-support-location-box">
                  <span className="adm-support-location-label">
                    Endereço informado pelo usuário
                  </span>
                  <span>
                    {activePrefill.approximateAddress || "Não informado"}
                  </span>
                  {activePrefill.message ? (
                    <div className="adm-muted" style={{ marginTop: 2 }}>
                      Obs.: {activePrefill.message}
                    </div>
                  ) : null}
                </div>
                <div className="adm-support-location-box is-gps">
                  <span className="adm-support-location-label">
                    Localização GPS capturada
                  </span>
                  {activePrefill.latitude !== null &&
                  activePrefill.latitude !== undefined ? (
                    <span className="adm-mono adm-tnum">
                      {Number(activePrefill.latitude).toFixed(5)},{" "}
                      {Number(activePrefill.longitude).toFixed(5)}
                    </span>
                  ) : (
                    <span>Não enviada pelo aparelho</span>
                  )}
                </div>
              </div>
              <div className="adm-row" style={{ marginTop: 6 }}>
                <label
                  style={{
                    display: "inline-flex",
                    alignItems: "center",
                    gap: 6,
                    fontSize: "0.75rem",
                    cursor: "pointer",
                  }}
                >
                  <input
                    type="checkbox"
                    checked={concluirSolicitacao}
                    onChange={(event) =>
                      setConcluirSolicitacao(event.target.checked)
                    }
                  />
                  <span>
                    Concluir solicitação automaticamente ao criar local
                  </span>
                </label>
                {concluirSolicitacao && activePrefill.contactEmail ? (
                  <label
                    style={{
                      display: "inline-flex",
                      alignItems: "center",
                      gap: 6,
                      fontSize: "0.75rem",
                      cursor: "pointer",
                    }}
                  >
                    <input
                      type="checkbox"
                      checked={notificarSolicitante}
                      onChange={(event) =>
                        setNotificarSolicitante(event.target.checked)
                      }
                    />
                    <span>
                      Avisar por e-mail ({activePrefill.contactEmail})
                    </span>
                  </label>
                ) : null}
              </div>
            </div>
          ) : null}

          <PlaceForm
            key={activePrefill ? `prefill-${activePrefill.seq}` : "new-place"}
            initialValues={(() => {
              if (!activePrefill) return null;
              const parsed = parseApproximateAddress(
                activePrefill.approximateAddress || "",
              );
              const details = activePrefill.placeDetails || {};
              return {
                name: activePrefill.name || "",
                category: details.category || "",
                street: details.street || parsed.street,
                number: details.number || parsed.number,
                neighborhood: details.neighborhood || parsed.neighborhood,
                locality: details.locality || parsed.locality,
                region: details.region || parsed.region,
                postcode: details.postcode || parsed.postcode,
                latitude:
                  activePrefill.latitude !== null &&
                  activePrefill.latitude !== undefined
                    ? activePrefill.latitude
                    : -23.55052,
                longitude:
                  activePrefill.longitude !== null &&
                  activePrefill.longitude !== undefined
                    ? activePrefill.longitude
                    : -46.633308,
              };
            })()}
            autoGeocodeOnMount={Boolean(
              activePrefill?.approximateAddress ||
              activePrefill?.placeDetails?.street ||
              activePrefill?.placeDetails?.postcode,
            )}
            referencia={
              activePrefill?.latitude !== null &&
              activePrefill?.latitude !== undefined
                ? {
                    latitude: activePrefill.latitude,
                    longitude: activePrefill.longitude,
                    label: "Localização GPS capturada pelo aparelho",
                  }
                : null
            }
            submitLabel="Criar estabelecimento"
            salvando={criando}
            onSubmit={criarLocal}
            extraActions={
              <button
                type="button"
                onClick={() => {
                  setMostrarNovo(false);
                  setActivePrefill(null);
                }}
                className="adm-btn adm-btn-secondary adm-btn-sm"
              >
                Cancelar
              </button>
            }
          />
        </div>
      ) : null}

      <form
        onSubmit={(event) => {
          event.preventDefault();
          buscarLocais({ nextPage: 1, nextQ: q });
        }}
        className="adm-toolbar"
      >
        <label className="adm-search-box">
          <SearchIcon />
          <input
            id="busca-local"
            name="place_search"
            type="text"
            autoComplete="off"
            spellCheck={false}
            placeholder="Nome, endereço, bairro ou UUID…"
            aria-label="Nome, endereço, bairro ou UUID"
            className="adm-search-input"
            value={q}
            onChange={(event) => setQ(event.target.value)}
          />
        </label>

        <select
          id="filtro-vis"
          aria-label="Visibilidade no mapa"
          className="adm-select adm-select-inline"
          value={visibility}
          onChange={(event) => {
            const next = event.target.value;
            setVisibility(next);
            buscarLocais({ nextPage: 1, nextQ: q, nextVis: next });
          }}
        >
          <option value="all">Todos status</option>
          <option value="visible">Visíveis</option>
          <option value="hidden">Excluídos</option>
        </select>

        <select
          id="filtro-menu"
          aria-label="Cardápio"
          className="adm-select adm-select-inline"
          value={hasMenu}
          onChange={(event) => {
            const next = event.target.value;
            setHasMenu(next);
            buscarLocais({ nextPage: 1, nextQ: q, nextMenu: next });
          }}
        >
          <option value="all">Cardápio: todos</option>
          <option value="true">Com cardápio</option>
          <option value="false">Sem cardápio</option>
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
          Nenhum estabelecimento encontrado para este filtro.
        </p>
      ) : (
        <ul className="adm-list adm-list-compact">
          {items.map((item) => {
            const railClass = item.hidden_at
              ? "is-amber"
              : item.has_menu
                ? "is-green"
                : "is-blue";

            return (
              <li key={item.id} className="adm-list-row">
                <span aria-hidden="true" className={`adm-rail ${railClass}`} />

                <div className="adm-row-main">
                  <div className="adm-row-title">
                    <span>{item.name}</span>
                    {item.hidden_at ? (
                      <span className="adm-pill adm-pill-amber">
                        {REASON_LABELS[item.hidden_reason] || "Excluído"}
                      </span>
                    ) : (
                      <span className="adm-pill adm-pill-green">Visível</span>
                    )}
                    {item.has_menu ? (
                      <span className="adm-pill adm-pill-blue">Cardápio</span>
                    ) : null}
                  </div>
                  <div className="adm-row-sub">
                    {formatAddress(item)} • {item.category || "Sem categoria"} •{" "}
                    <span className="adm-mono adm-tnum">
                      {Number(item.latitude).toFixed(4)},
                      {Number(item.longitude).toFixed(4)}
                    </span>
                  </div>
                </div>

                <div className="adm-row-right">
                  <Link
                    href={`/admin/estabelecimentos/${item.id}`}
                    className="adm-btn adm-btn-secondary adm-btn-xs"
                  >
                    Editar
                  </Link>
                </div>
              </li>
            );
          })}
        </ul>
      )}

      <PaginationBar
        page={resultado?.page || 1}
        hasNext={Boolean(resultado?.has_next)}
        busy={buscando}
        onPageChange={(nextPage) => buscarLocais({ nextPage, nextQ: q })}
      />

      <EmailComposerModal
        aberto={Boolean(emailModal)}
        badge={
          emailModal?.createdPlaceId
            ? "Local já salvo no mapa"
            : "Revisão final antes de salvar"
        }
        badgeTone={emailModal?.createdPlaceId ? "green" : "blue"}
        titulo="Confirmar criação e personalizar e-mail"
        subtitulo={
          emailModal
            ? `Personalize o aviso de conclusão para ${emailModal.contactEmail} antes de finalizar.`
            : null
        }
        summaryTitle={
          emailModal
            ? `${emailModal.payload?.name || ""}${emailModal.payload?.category ? ` • ${emailModal.payload.category}` : ""}`
            : null
        }
        summaryMeta={
          emailModal
            ? `${formatAddress(emailModal.payload || {})} • ${Number(emailModal.payload?.latitude).toFixed(5)}, ${Number(emailModal.payload?.longitude).toFixed(5)}`
            : null
        }
        subject={emailModal?.subject || ""}
        body={emailModal?.body || ""}
        erro={emailModal?.error || null}
        enviando={Boolean(emailModal?.sending)}
        confirmLabel={
          emailModal?.createdPlaceId
            ? "Tentar enviar e-mail"
            : "Criar local e enviar e-mail"
        }
        sendingLabel="Finalizando…"
        skipLabel={
          emailModal?.createdPlaceId
            ? "Abrir sem enviar e-mail"
            : "Criar sem enviar e-mail"
        }
        closeLabel={
          emailModal?.createdPlaceId
            ? "Fechar e abrir local"
            : "Fechar e voltar à edição"
        }
        onChangeSubject={(value) =>
          setEmailModal((prev) => (prev ? { ...prev, subject: value } : null))
        }
        onChangeBody={(value) =>
          setEmailModal((prev) => (prev ? { ...prev, body: value } : null))
        }
        onConfirm={() => confirmarCriacaoNoPopup({ notifyUser: true })}
        onSkip={() => confirmarCriacaoNoPopup({ notifyUser: false })}
        onClose={fecharModalParaEdicao}
      />
    </PanelCard>
  );
}
