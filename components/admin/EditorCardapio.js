import { useRef, useState } from "react";
import { apiFetch, centsToInput, parsePriceToCents } from "lib/adminApi.js";
import {
  applyMenuTextReplace,
  previewMenuTextReplace,
} from "lib/menuTextReplace.js";

function emptyItem() {
  return {
    id: undefined,
    name: "",
    ingredients: "",
    priceText: "",
  };
}

function fromMenuToState(menu) {
  if (!menu || !Array.isArray(menu.sections) || menu.sections.length === 0) {
    return [
      {
        title: "Pratos principais",
        items: [emptyItem()],
      },
    ];
  }

  return menu.sections.map((section) => ({
    title: section.title ?? "",
    items: (section.items || []).map((item) => ({
      id: item.id,
      name: item.name ?? "",
      ingredients: item.ingredients ?? "",
      priceText: centsToInput(item.price_cents),
    })),
  }));
}

export default function EditorCardapio({
  placeId,
  initialMenu = null,
  onSaved,
}) {
  const [menuAtual, setMenuAtual] = useState(initialMenu);
  const [currency, setCurrency] = useState(initialMenu?.currency || "BRL");
  const [sections, setSections] = useState(() => fromMenuToState(initialMenu));
  const [erro, setErro] = useState(null);
  const [sucesso, setSucesso] = useState(null);
  const [salvando, setSalvando] = useState(false);
  const [mostrarTroca, setMostrarTroca] = useState(false);
  const [buscaLote, setBuscaLote] = useState("");
  const [substituirLote, setSubstituirLote] = useState("");
  const [escopoLote, setEscopoLote] = useState("all");
  const [desfazerSections, setDesfazerSections] = useState(null);
  const [avisoLote, setAvisoLote] = useState(null);
  const buscaInputRef = useRef(null);

  function addSection() {
    setSections((prev) => [...prev, { title: "", items: [emptyItem()] }]);
  }

  function removeSection(sectionIdx) {
    setSections((prev) => prev.filter((_, idx) => idx !== sectionIdx));
  }

  function updateSectionTitle(sectionIdx, value) {
    setSections((prev) =>
      prev.map((sec, idx) =>
        idx === sectionIdx ? { ...sec, title: value } : sec,
      ),
    );
  }

  function addItem(sectionIdx) {
    setSections((prev) =>
      prev.map((sec, idx) =>
        idx === sectionIdx
          ? { ...sec, items: [...sec.items, emptyItem()] }
          : sec,
      ),
    );
  }

  function updateItem(sectionIdx, itemIdx, key, value) {
    setSections((prev) =>
      prev.map((sec, sIdx) =>
        sIdx === sectionIdx
          ? {
              ...sec,
              items: sec.items.map((item, iIdx) =>
                iIdx === itemIdx ? { ...item, [key]: value } : item,
              ),
            }
          : sec,
      ),
    );
  }

  function removeItem(sectionIdx, itemIdx) {
    setSections((prev) =>
      prev.map((sec, sIdx) =>
        sIdx === sectionIdx
          ? {
              ...sec,
              items: sec.items.filter((_, iIdx) => iIdx !== itemIdx),
            }
          : sec,
      ),
    );
  }

  function moveSection(sectionIdx, delta) {
    const target = sectionIdx + delta;
    if (target < 0 || target >= sections.length) return;
    setSections((prev) => {
      const next = [...prev];
      const [moved] = next.splice(sectionIdx, 1);
      next.splice(target, 0, moved);
      return next;
    });
  }

  const parsedSectionScope =
    escopoLote === "all" ? null : Number.parseInt(escopoLote, 10);
  const sectionScopeIndex =
    Number.isInteger(parsedSectionScope) &&
    parsedSectionScope >= 0 &&
    parsedSectionScope < sections.length
      ? parsedSectionScope
      : null;

  const previaLote = previewMenuTextReplace(
    sections,
    buscaLote,
    substituirLote,
    { sectionIndex: sectionScopeIndex },
  );

  function abrirTrocaEmLote(targetScope = "all") {
    setEscopoLote(targetScope);
    setMostrarTroca(true);
    setAvisoLote(null);
    setTimeout(() => {
      buscaInputRef.current?.focus();
    }, 0);
  }

  function aplicarTrocaEmLote() {
    setErro(null);
    setSucesso(null);
    setAvisoLote(null);

    if (!buscaLote.trim()) {
      setAvisoLote({
        tone: "warn",
        text: "Informe o texto que deseja trocar.",
      });
      return;
    }

    const result = applyMenuTextReplace(sections, buscaLote, substituirLote, {
      sectionIndex: sectionScopeIndex,
    });

    if (result.wouldEmptyName) {
      setAvisoLote({
        tone: "error",
        text: "Essa substituição deixaria pelo menos um prato sem nome.",
      });
      return;
    }

    if (result.itemCount === 0) {
      setAvisoLote({
        tone: "warn",
        text: "Nenhum prato alterado com esse texto.",
      });
      return;
    }

    setDesfazerSections(sections);
    setSections(result.sections);
    setAvisoLote({
      tone: "info",
      text: `${result.itemCount} prato(s) alterado(s) (${result.occurrenceCount} ocorrência(s)). Salve o cardápio para publicar.`,
    });
  }

  function desfazerTrocaEmLote() {
    if (!desfazerSections) return;
    setSections(desfazerSections);
    setDesfazerSections(null);
    setAvisoLote({
      tone: "info",
      text: "Substituição em lote desfeita.",
    });
  }

  async function handleSubmit(event) {
    event.preventDefault();
    setErro(null);
    setSucesso(null);

    const payloadSections = [];
    for (let sIdx = 0; sIdx < sections.length; sIdx++) {
      const sec = sections[sIdx];
      const payloadItems = [];
      for (let iIdx = 0; iIdx < sec.items.length; iIdx++) {
        const item = sec.items[iIdx];
        const priceCents = parsePriceToCents(item.priceText);
        if (Number.isNaN(priceCents)) {
          setErro(
            `O preço "${item.priceText}" do prato "${item.name || iIdx + 1}" é inválido.`,
          );
          return;
        }
        payloadItems.push({
          ...(menuAtual?.id && item.id ? { id: item.id } : {}),
          name: item.name,
          ingredients: item.ingredients,
          price_cents: priceCents,
        });
      }
      payloadSections.push({
        title: sec.title,
        items: payloadItems,
      });
    }

    setSalvando(true);
    try {
      const saved = await apiFetch(
        `/api/v1/admin/menus/${encodeURIComponent(placeId)}`,
        {
          method: "PUT",
          body: {
            currency,
            ...(menuAtual?.id ? { replaces: menuAtual.id } : {}),
            sections: payloadSections,
          },
        },
      );
      setMenuAtual(saved);
      setSections(fromMenuToState(saved));
      setSucesso("Nova revisão do cardápio salva e publicada para o app.");
      onSaved?.(saved);
    } catch (error) {
      setErro(error.message);
    } finally {
      setSalvando(false);
    }
  }

  return (
    <form onSubmit={handleSubmit}>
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

      <div className="adm-row-between" style={{ marginBottom: 10 }}>
        <div className="adm-row">
          <label htmlFor="menu-currency" className="adm-field-label">
            Moeda
          </label>
          <select
            id="menu-currency"
            className="adm-select adm-select-inline"
            value={currency}
            onChange={(event) => setCurrency(event.target.value)}
          >
            <option value="BRL">BRL (R$)</option>
            <option value="USD">USD (US$)</option>
            <option value="EUR">EUR (€)</option>
          </select>
        </div>

        <div className="adm-row">
          <button
            type="button"
            onClick={() => {
              if (mostrarTroca) {
                setMostrarTroca(false);
              } else {
                abrirTrocaEmLote("all");
              }
            }}
            className="adm-btn adm-btn-secondary adm-btn-sm"
          >
            {mostrarTroca ? "Fechar troca em lote" : "Trocar texto em lote"}
          </button>
          <button
            type="button"
            onClick={addSection}
            className="adm-btn adm-btn-secondary adm-btn-sm"
          >
            + Seção
          </button>
        </div>
      </div>

      {mostrarTroca ? (
        <div className="adm-section-box" style={{ marginBottom: 12 }}>
          <div className="adm-row-between" style={{ marginBottom: 6 }}>
            <strong>Substituir texto nos pratos</strong>
            <span className="adm-muted">
              {!buscaLote.trim()
                ? "Busca em nomes e ingredientes (sem diferenciar maiúsculas)."
                : previaLote.wouldEmptyName
                  ? "Essa troca deixaria um prato sem nome."
                  : previaLote.itemCount === 0
                    ? "Nenhuma ocorrência encontrada."
                    : `${previaLote.itemCount} prato(s) e ${previaLote.occurrenceCount} ocorrência(s) serão alterados.`}
            </span>
          </div>

          <div className="adm-form-grid">
            <div className="adm-field">
              <label htmlFor="batch-find" className="adm-field-label">
                Trocar
              </label>
              <input
                ref={buscaInputRef}
                id="batch-find"
                type="text"
                maxLength={200}
                placeholder="ex.: 800ml"
                className="adm-input"
                value={buscaLote}
                onChange={(event) => {
                  setBuscaLote(event.target.value);
                  setAvisoLote(null);
                }}
              />
            </div>

            <div className="adm-field">
              <label htmlFor="batch-replace" className="adm-field-label">
                Por
              </label>
              <input
                id="batch-replace"
                type="text"
                maxLength={200}
                placeholder="ex.: 600ml (vazio para remover)"
                className="adm-input"
                value={substituirLote}
                onChange={(event) => {
                  setSubstituirLote(event.target.value);
                  setAvisoLote(null);
                }}
              />
            </div>

            <div className="adm-field">
              <label htmlFor="batch-scope" className="adm-field-label">
                Onde aplicar
              </label>
              <select
                id="batch-scope"
                className="adm-select"
                value={
                  sectionScopeIndex === null ? "all" : String(sectionScopeIndex)
                }
                onChange={(event) => {
                  setEscopoLote(event.target.value);
                  setAvisoLote(null);
                }}
              >
                <option value="all">Cardápio todo</option>
                {sections.map((sec, idx) => (
                  <option key={idx} value={String(idx)}>
                    {sec.title.trim()
                      ? `Seção ${idx + 1}: ${sec.title.trim()}`
                      : `Seção ${idx + 1} (sem título)`}
                  </option>
                ))}
              </select>
            </div>
          </div>

          <div className="adm-row">
            <button
              type="button"
              onClick={aplicarTrocaEmLote}
              disabled={previaLote.itemCount === 0 || previaLote.wouldEmptyName}
              className="adm-btn adm-btn-primary adm-btn-xs"
            >
              Aplicar substituição
            </button>
            {desfazerSections ? (
              <button
                type="button"
                onClick={desfazerTrocaEmLote}
                className="adm-btn adm-btn-secondary adm-btn-xs"
              >
                Desfazer última troca
              </button>
            ) : null}
          </div>

          {avisoLote ? (
            <div
              className={`adm-alert adm-alert-${avisoLote.tone}`}
              role="status"
              style={{ marginTop: 8, marginBottom: 0 }}
            >
              {avisoLote.text}
            </div>
          ) : null}
        </div>
      ) : null}

      {sections.map((section, sIdx) => (
        <div key={sIdx} className="adm-section-box">
          <div className="adm-row-between">
            <div style={{ flex: 1, minWidth: 200 }}>
              <input
                type="text"
                maxLength={200}
                placeholder="Título da seção (ex.: Entradas, Bebidas — opcional)"
                aria-label={`Título da seção ${sIdx + 1}`}
                className="adm-input"
                value={section.title}
                onChange={(event) =>
                  updateSectionTitle(sIdx, event.target.value)
                }
              />
            </div>

            <div className="adm-row">
              <button
                type="button"
                onClick={() => abrirTrocaEmLote(String(sIdx))}
                className="adm-btn adm-btn-secondary adm-btn-sm"
              >
                Trocar texto
              </button>
              <button
                type="button"
                onClick={() => moveSection(sIdx, -1)}
                disabled={sIdx === 0}
                className="adm-btn adm-btn-secondary adm-btn-sm"
              >
                Subir
              </button>
              <button
                type="button"
                onClick={() => moveSection(sIdx, 1)}
                disabled={sIdx === sections.length - 1}
                className="adm-btn adm-btn-secondary adm-btn-sm"
              >
                Descer
              </button>
              <button
                type="button"
                onClick={() => removeSection(sIdx)}
                disabled={sections.length <= 1}
                className="adm-btn adm-btn-danger adm-btn-sm"
              >
                Remover seção
              </button>
            </div>
          </div>

          {section.items.map((item, iIdx) => (
            <div
              key={item.id || `new-${sIdx}-${iIdx}`}
              className="adm-item-row"
            >
              <input
                type="text"
                required
                maxLength={200}
                placeholder="Nome do prato *"
                aria-label="Nome do prato"
                className="adm-input"
                value={item.name}
                onChange={(event) =>
                  updateItem(sIdx, iIdx, "name", event.target.value)
                }
              />
              <input
                type="text"
                maxLength={1000}
                placeholder="Ingredientes / descrição"
                aria-label="Ingredientes ou descrição"
                className="adm-input"
                value={item.ingredients}
                onChange={(event) =>
                  updateItem(sIdx, iIdx, "ingredients", event.target.value)
                }
              />
              <input
                type="text"
                placeholder="42,00"
                aria-label="Preço"
                className="adm-input"
                value={item.priceText}
                onChange={(event) =>
                  updateItem(sIdx, iIdx, "priceText", event.target.value)
                }
              />
              <button
                type="button"
                onClick={() => removeItem(sIdx, iIdx)}
                className="adm-btn adm-btn-secondary adm-btn-sm"
              >
                Remover
              </button>
            </div>
          ))}

          <div style={{ marginTop: 8 }}>
            <button
              type="button"
              onClick={() => addItem(sIdx)}
              className="adm-btn adm-btn-secondary adm-btn-xs"
            >
              + Prato
            </button>
          </div>
        </div>
      ))}

      <button
        type="submit"
        disabled={salvando}
        className="adm-btn adm-btn-primary adm-btn-sm"
      >
        {salvando ? "Salvando..." : "Salvar cardápio"}
      </button>
    </form>
  );
}
