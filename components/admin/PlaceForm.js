import dynamic from "next/dynamic";
import { useEffect, useRef, useState } from "react";
import { combineStreetAndNumber, splitStreetAndNumber } from "lib/geocode.js";

const MapaCoordenadas = dynamic(
  () => import("components/admin/MapaCoordenadas.js"),
  {
    ssr: false,
    loading: () => (
      <div
        className="adm-map-box"
        style={{
          display: "flex",
          alignItems: "center",
          justifyContent: "center",
        }}
      >
        <span className="adm-muted">Carregando mapa...</span>
      </div>
    ),
  },
);

const INITIAL_EMPTY = {
  name: "",
  category: "",
  street: "",
  number: "",
  neighborhood: "",
  locality: "",
  region: "",
  postcode: "",
  latitude: "-23.550520",
  longitude: "-46.633308",
};

const ADDRESS_DEBOUNCE_MS = 750;

function extractCepDigits(raw) {
  return String(raw ?? "").replace(/\D/g, "");
}

function toFormState(initialValues) {
  if (!initialValues) return { ...INITIAL_EMPTY };
  const parsed = splitStreetAndNumber(initialValues.street ?? "");
  return {
    name: initialValues.name ?? "",
    category: initialValues.category ?? "",
    street: parsed.street,
    number: initialValues.number ?? parsed.number,
    neighborhood: initialValues.neighborhood ?? "",
    locality: initialValues.locality ?? "",
    region: initialValues.region ?? "",
    postcode: initialValues.postcode ?? "",
    latitude:
      initialValues.latitude !== undefined && initialValues.latitude !== null
        ? String(initialValues.latitude)
        : "",
    longitude:
      initialValues.longitude !== undefined && initialValues.longitude !== null
        ? String(initialValues.longitude)
        : "",
  };
}

export default function PlaceForm({
  initialValues = null,
  referencia = null,
  autoGeocodeOnMount = false,
  submitLabel = "Salvar estabelecimento",
  salvando = false,
  onSubmit,
  extraActions = null,
}) {
  const [form, setForm] = useState(() => toFormState(initialValues));
  const [erroLocal, setErroLocal] = useState(null);
  const [focusSeq, setFocusSeq] = useState(0);
  const [mapZoom, setMapZoom] = useState(17);
  const [geocodificando, setGeocodificando] = useState(false);
  const [geoFeedback, setGeoFeedback] = useState(null);

  const formRef = useRef(form);
  formRef.current = form;
  const manualPinRef = useRef(false);
  const lastCepRef = useRef(extractCepDigits(initialValues?.postcode));
  const debounceTimerRef = useRef(null);
  const abortGeoRef = useRef(null);
  const geoRequestIdRef = useRef(0);

  useEffect(() => {
    if (autoGeocodeOnMount) {
      const cepDigits = extractCepDigits(formRef.current.postcode);
      executarGeocode({
        mode: cepDigits.length === 8 ? "cep" : "address",
        snapshot: formRef.current,
        force: true,
      });
    }

    return () => {
      if (debounceTimerRef.current) clearTimeout(debounceTimerRef.current);
      abortGeoRef.current?.abort();
    };
    // Executado apenas na montagem deste formulário (reiniciado via `key` quando muda a solicitação).
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  function setField(key, value) {
    setForm((prev) => ({ ...prev, [key]: value }));
  }

  function cancelarDebounce() {
    if (debounceTimerRef.current) {
      clearTimeout(debounceTimerRef.current);
      debounceTimerRef.current = null;
    }
  }

  async function executarGeocode({
    mode = "address",
    snapshot = null,
    force = false,
  } = {}) {
    const target = snapshot || formRef.current;
    if (!force && mode === "address" && manualPinRef.current) {
      return;
    }

    const cepDigits = extractCepDigits(target.postcode);
    const hasSearchableData =
      cepDigits.length === 8 ||
      target.street.trim().length > 0 ||
      target.neighborhood.trim().length > 0 ||
      target.locality.trim().length > 0;

    if (!hasSearchableData) {
      if (force) {
        setGeoFeedback({
          tone: "warn",
          text: "Informe ao menos o CEP, a rua ou a cidade para localizar no mapa.",
        });
      }
      return;
    }

    abortGeoRef.current?.abort();
    const controller = new AbortController();
    abortGeoRef.current = controller;
    const requestId = ++geoRequestIdRef.current;

    setGeocodificando(true);
    setGeoFeedback(null);

    try {
      const response = await fetch("/api/v1/admin/geocode", {
        method: "POST",
        credentials: "same-origin",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          mode,
          postcode: target.postcode,
          street: target.street,
          number: target.number,
          neighborhood: target.neighborhood,
          locality: target.locality,
          region: target.region,
        }),
        signal: controller.signal,
      });

      const data = await response.json().catch(() => null);
      if (requestId !== geoRequestIdRef.current) return;

      if (!response.ok) {
        if (force) {
          setGeoFeedback({
            tone: "error",
            text:
              data?.message ||
              "Não foi possível consultar este endereço agora.",
          });
        }
        return;
      }

      setForm((prev) => {
        const next = { ...prev };
        const addr = data?.address;

        if (addr) {
          if (mode === "cep") {
            if (addr.postcode) next.postcode = addr.postcode;
            if (addr.street) next.street = addr.street;
            if (addr.neighborhood) next.neighborhood = addr.neighborhood;
            if (addr.locality) next.locality = addr.locality;
            if (addr.region) next.region = addr.region;
          } else {
            if (!prev.postcode.trim() && addr.postcode) {
              next.postcode = addr.postcode;
            }
            if (!prev.street.trim() && addr.street) {
              next.street = addr.street;
            }
            if (!prev.neighborhood.trim() && addr.neighborhood) {
              next.neighborhood = addr.neighborhood;
            }
            if (!prev.locality.trim() && addr.locality) {
              next.locality = addr.locality;
            }
            if (!prev.region.trim() && addr.region) {
              next.region = addr.region;
            }
          }
        }

        if (data?.coordinates) {
          next.latitude = String(data.coordinates.latitude);
          next.longitude = String(data.coordinates.longitude);
        }

        return next;
      });

      if (data?.coordinates) {
        if (force) {
          manualPinRef.current = false;
        }
        const nextZoom =
          data.precision === "number"
            ? 17
            : data.precision === "street"
              ? 16
              : 15;
        setMapZoom(nextZoom);
        setFocusSeq((seq) => seq + 1);

        const hasTypedNumber = Boolean(
          target.number.trim() || splitStreetAndNumber(target.street).number,
        );

        if (data.precision === "number") {
          setGeoFeedback({
            tone: "info",
            text: "Mapa atualizado pelo endereço e número. Arraste o pino se precisar de ajuste fino.",
          });
        } else if (data.precision === "street") {
          setGeoFeedback({
            tone: hasTypedNumber ? "warn" : "info",
            text:
              mode === "cep"
                ? hasTypedNumber
                  ? "Endereço atualizado pelo CEP, mas o número não foi localizado na base do mapa. Posição aproximada pela via; arraste o pino para o ponto exato."
                  : "Endereço e mapa atualizados pelo CEP. Informe o número ou arraste o pino para ajuste fino."
                : hasTypedNumber
                  ? "Número não localizado na base do mapa; posição aproximada pela via. Arraste o pino para o ponto exato."
                  : "Mapa atualizado pela rua. Informe o número ou arraste o pino para o ponto exato.",
          });
        } else if (data.precision === "postcode") {
          setGeoFeedback({
            tone: "info",
            text: "Posição aproximada pelo CEP. Complete rua e número ou arraste o pino no mapa.",
          });
        } else {
          setGeoFeedback({
            tone: "warn",
            text: "Localização aproximada pela região. Arraste o pino no mapa para o ponto exato.",
          });
        }
      } else if (data?.address) {
        setGeoFeedback({
          tone: "warn",
          text: "Endereço preenchido pelo CEP, mas não foi possível posicionar no mapa automaticamente. Ajuste o pino manualmente.",
        });
      } else if (force) {
        setGeoFeedback({
          tone: "warn",
          text: "Endereço não localizado automaticamente. Ajuste o pino manualmente no mapa.",
        });
      }
    } catch (error) {
      if (error?.name === "AbortError") return;
      if (force && requestId === geoRequestIdRef.current) {
        setGeoFeedback({
          tone: "error",
          text: "Falha ao consultar o endereço. Ajuste o pino manualmente no mapa.",
        });
      }
    } finally {
      if (requestId === geoRequestIdRef.current) {
        setGeocodificando(false);
      }
    }
  }

  function handlePostcodeChange(value) {
    const nextForm = { ...formRef.current, postcode: value };
    setForm(nextForm);
    const digits = extractCepDigits(value);

    if (digits.length === 8 && digits !== lastCepRef.current) {
      lastCepRef.current = digits;
      manualPinRef.current = false;
      cancelarDebounce();
      executarGeocode({ mode: "cep", snapshot: nextForm, force: true });
    } else if (digits.length < 8) {
      lastCepRef.current = "";
    }
  }

  function handleAddressFieldChange(key, value) {
    const nextForm = { ...formRef.current, [key]: value };
    setForm(nextForm);
    cancelarDebounce();

    if (manualPinRef.current) return;
    const hasEnoughText =
      nextForm.street.trim().length >= 3 ||
      nextForm.locality.trim().length >= 3;
    if (!hasEnoughText) return;

    debounceTimerRef.current = setTimeout(() => {
      executarGeocode({
        mode: "address",
        snapshot: formRef.current,
        force: false,
      });
    }, ADDRESS_DEBOUNCE_MS);
  }

  function handleCoordinateInputChange(key, value) {
    manualPinRef.current = true;
    cancelarDebounce();
    setField(key, value);
  }

  function aplicarReferencia() {
    if (!referencia) return;
    manualPinRef.current = true;
    cancelarDebounce();
    setForm((prev) => ({
      ...prev,
      latitude: String(referencia.latitude),
      longitude: String(referencia.longitude),
    }));
    setMapZoom(17);
    setFocusSeq((seq) => seq + 1);
    setGeoFeedback({
      tone: "info",
      text: "Coordenada GPS capturada aplicada ao pino azul.",
    });
  }

  async function handleSubmit(event) {
    event.preventDefault();
    setErroLocal(null);

    const lat = Number(String(form.latitude).replace(",", "."));
    const lon = Number(String(form.longitude).replace(",", "."));
    if (!Number.isFinite(lat) || !Number.isFinite(lon)) {
      setErroLocal("Informe latitude e longitude numéricas válidas.");
      return;
    }

    const fullStreet = combineStreetAndNumber(form.street, form.number);

    await onSubmit({
      name: form.name,
      category: form.category || null,
      street: fullStreet ? fullStreet.slice(0, 200) : null,
      neighborhood: form.neighborhood || null,
      locality: form.locality || null,
      region: form.region || null,
      postcode: form.postcode || null,
      latitude: lat,
      longitude: lon,
    });
  }

  return (
    <form onSubmit={handleSubmit}>
      {erroLocal ? (
        <div className="adm-alert adm-alert-error" role="alert">
          {erroLocal}
        </div>
      ) : null}

      <div className="adm-split">
        <div>
          <div className="adm-field">
            <label htmlFor="place-name" className="adm-field-label">
              Nome do estabelecimento *
            </label>
            <input
              id="place-name"
              type="text"
              required
              maxLength={200}
              className="adm-input"
              value={form.name}
              onChange={(event) => setField("name", event.target.value)}
            />
          </div>

          <div className="adm-form-grid">
            <div className="adm-field">
              <label htmlFor="place-category" className="adm-field-label">
                Categoria
              </label>
              <input
                id="place-category"
                type="text"
                maxLength={200}
                placeholder="ex.: restaurant, cafe, bar"
                className="adm-input"
                value={form.category}
                onChange={(event) => setField("category", event.target.value)}
              />
            </div>

            <div className="adm-field">
              <label htmlFor="place-postcode" className="adm-field-label">
                CEP
              </label>
              <input
                id="place-postcode"
                type="text"
                maxLength={200}
                placeholder="00000-000"
                className="adm-input"
                value={form.postcode}
                onChange={(event) => handlePostcodeChange(event.target.value)}
              />
            </div>
          </div>

          <div className="adm-street-row">
            <div className="adm-field">
              <label htmlFor="place-street" className="adm-field-label">
                Rua / Logradouro
              </label>
              <input
                id="place-street"
                type="text"
                maxLength={160}
                placeholder="ex.: Avenida Paulista"
                className="adm-input"
                value={form.street}
                onChange={(event) =>
                  handleAddressFieldChange("street", event.target.value)
                }
              />
            </div>

            <div className="adm-field">
              <label htmlFor="place-number" className="adm-field-label">
                Número
              </label>
              <input
                id="place-number"
                type="text"
                maxLength={32}
                placeholder="ex.: 1500"
                className="adm-input"
                value={form.number}
                onChange={(event) =>
                  handleAddressFieldChange("number", event.target.value)
                }
              />
            </div>
          </div>

          <div className="adm-form-grid">
            <div className="adm-field">
              <label htmlFor="place-neighborhood" className="adm-field-label">
                Bairro
              </label>
              <input
                id="place-neighborhood"
                type="text"
                maxLength={200}
                className="adm-input"
                value={form.neighborhood}
                onChange={(event) =>
                  handleAddressFieldChange("neighborhood", event.target.value)
                }
              />
            </div>

            <div className="adm-field">
              <label htmlFor="place-locality" className="adm-field-label">
                Cidade
              </label>
              <input
                id="place-locality"
                type="text"
                maxLength={200}
                className="adm-input"
                value={form.locality}
                onChange={(event) =>
                  handleAddressFieldChange("locality", event.target.value)
                }
              />
            </div>

            <div className="adm-field">
              <label htmlFor="place-region" className="adm-field-label">
                Estado (UF)
              </label>
              <input
                id="place-region"
                type="text"
                maxLength={200}
                className="adm-input"
                value={form.region}
                onChange={(event) =>
                  handleAddressFieldChange("region", event.target.value)
                }
              />
            </div>
          </div>

          <div className="adm-row-between" style={{ marginBottom: 10 }}>
            <span className="adm-muted">
              {geocodificando
                ? "Atualizando posição no mapa pelo endereço…"
                : "O mapa acompanha automaticamente o CEP, rua e número digitados."}
            </span>
            <button
              type="button"
              disabled={geocodificando}
              onClick={() => {
                cancelarDebounce();
                executarGeocode({
                  mode: "address",
                  snapshot: formRef.current,
                  force: true,
                });
              }}
              className="adm-btn adm-btn-secondary adm-btn-xs"
            >
              {geocodificando ? "Localizando…" : "Atualizar pino pelo endereço"}
            </button>
          </div>

          {geoFeedback ? (
            <div
              className={`adm-alert adm-alert-${geoFeedback.tone}`}
              role="status"
            >
              {geoFeedback.text}
            </div>
          ) : null}

          <div className="adm-form-grid">
            <div className="adm-field">
              <label htmlFor="place-lat" className="adm-field-label">
                Latitude *
              </label>
              <input
                id="place-lat"
                type="text"
                required
                className="adm-input adm-mono"
                value={form.latitude}
                onChange={(event) =>
                  handleCoordinateInputChange("latitude", event.target.value)
                }
              />
            </div>

            <div className="adm-field">
              <label htmlFor="place-lon" className="adm-field-label">
                Longitude *
              </label>
              <input
                id="place-lon"
                type="text"
                required
                className="adm-input adm-mono"
                value={form.longitude}
                onChange={(event) =>
                  handleCoordinateInputChange("longitude", event.target.value)
                }
              />
            </div>
          </div>

          <div className="adm-row" style={{ marginTop: 4 }}>
            <button
              type="submit"
              disabled={salvando}
              className="adm-btn adm-btn-primary adm-btn-sm"
            >
              {salvando ? "Salvando..." : submitLabel}
            </button>
            {extraActions}
          </div>
        </div>

        <div>
          <p className="adm-field-label" style={{ margin: "0 0 4px" }}>
            Posição no mapa
          </p>
          <MapaCoordenadas
            latitude={form.latitude}
            longitude={form.longitude}
            referencia={referencia}
            currentPlaceId={initialValues?.id || null}
            focusSeq={focusSeq}
            targetZoom={mapZoom}
            onChange={({ latitude, longitude }) => {
              manualPinRef.current = true;
              cancelarDebounce();
              setField("latitude", String(latitude));
              setField("longitude", String(longitude));
            }}
          />

          {referencia ? (
            <div className="adm-alert adm-alert-warn" style={{ marginTop: 12 }}>
              <div style={{ fontWeight: 600, marginBottom: 4 }}>
                Localização GPS capturada do aparelho (pino âmbar)
              </div>
              <p style={{ margin: "0 0 8px", fontSize: "0.8125rem" }}>
                Pode divergir do endereço real se o usuário não estava no local
                ao enviar:{" "}
                <span className="adm-mono">
                  {Number(referencia.latitude).toFixed(5)},{" "}
                  {Number(referencia.longitude).toFixed(5)}
                </span>
              </p>
              <button
                type="button"
                onClick={aplicarReferencia}
                className="adm-btn adm-btn-secondary adm-btn-xs"
              >
                Usar coordenada GPS
              </button>
            </div>
          ) : null}
        </div>
      </div>
    </form>
  );
}
