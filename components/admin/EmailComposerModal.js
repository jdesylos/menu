import { useCallback, useEffect, useRef } from "react";

export default function EmailComposerModal({
  aberto,
  badge = "Notificação por e-mail",
  badgeTone = "blue",
  titulo,
  subtitulo = null,
  summaryTitle = null,
  summaryMeta = null,
  subject,
  body,
  erro = null,
  enviando = false,
  confirmLabel = "Enviar e-mail",
  sendingLabel = "Enviando…",
  skipLabel = null,
  closeLabel = "Fechar",
  onChangeSubject,
  onChangeBody,
  onConfirm,
  onSkip = null,
  onClose,
}) {
  const textareaRef = useRef(null);

  const handleClose = useCallback(() => {
    if (enviando) return;
    onClose?.();
  }, [enviando, onClose]);

  useEffect(() => {
    if (!aberto) return;
    function onKeyDown(event) {
      if (event.key === "Escape") {
        handleClose();
      }
    }
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [aberto, handleClose]);

  useEffect(() => {
    const el = textareaRef.current;
    if (!aberto || !el) return;
    const modalEl = el.closest(".adm-modal");
    const prevScrollTop = modalEl ? modalEl.scrollTop : null;
    el.style.height = "auto";
    el.style.height = `${Math.max(180, el.scrollHeight + 2)}px`;
    if (modalEl && prevScrollTop !== null) {
      modalEl.scrollTop = prevScrollTop;
      const atEnd =
        document.activeElement === el &&
        el.selectionStart === el.value.length &&
        el.selectionEnd === el.value.length;
      if (atEnd) {
        const overflowBottom =
          el.getBoundingClientRect().bottom -
          (modalEl.getBoundingClientRect().bottom - 24);
        if (overflowBottom > 0) {
          modalEl.scrollTop += overflowBottom;
        }
      }
    }
  }, [aberto, body]);

  if (!aberto) return null;

  const pillClass =
    badgeTone === "green"
      ? "adm-pill-green"
      : badgeTone === "amber"
        ? "adm-pill-amber"
        : badgeTone === "red"
          ? "adm-pill-red"
          : "adm-pill-blue";

  return (
    <div
      className="adm-modal-backdrop"
      role="dialog"
      aria-modal="true"
      aria-labelledby="adm-email-composer-title"
      onMouseDown={(event) => {
        if (event.target === event.currentTarget) {
          handleClose();
        }
      }}
    >
      <div className="adm-modal adm-modal-wide">
        <div className="adm-modal-header">
          <div>
            {badge ? (
              <div className="adm-row" style={{ marginBottom: 6 }}>
                <span className={`adm-pill ${pillClass}`}>{badge}</span>
              </div>
            ) : null}
            <h2
              id="adm-email-composer-title"
              className="adm-card-title"
              style={{ marginBottom: 2 }}
            >
              {titulo}
            </h2>
            {subtitulo ? (
              <p className="adm-subtitle" style={{ margin: 0 }}>
                {subtitulo}
              </p>
            ) : null}
          </div>
          <button
            type="button"
            aria-label="Fechar popup"
            title={closeLabel}
            disabled={enviando}
            onClick={handleClose}
            className="adm-btn adm-btn-secondary adm-btn-icon"
          >
            ×
          </button>
        </div>

        {summaryTitle || summaryMeta ? (
          <div className="adm-modal-summary">
            {summaryTitle ? (
              <div>
                <strong>{summaryTitle}</strong>
              </div>
            ) : null}
            {summaryMeta ? (
              <div className="adm-muted">{summaryMeta}</div>
            ) : null}
          </div>
        ) : null}

        {erro ? (
          <div className="adm-alert adm-alert-error" role="alert">
            {erro}
          </div>
        ) : null}

        <form
          onSubmit={(event) => {
            event.preventDefault();
            onConfirm?.();
          }}
        >
          <div className="adm-field">
            <label htmlFor="adm-email-subject" className="adm-field-label">
              Assunto *
            </label>
            <input
              id="adm-email-subject"
              type="text"
              required
              maxLength={200}
              className="adm-input"
              value={subject}
              onChange={(event) => onChangeSubject?.(event.target.value)}
            />
          </div>

          <div className="adm-field">
            <label htmlFor="adm-email-body" className="adm-field-label">
              Mensagem do e-mail *
            </label>
            <textarea
              ref={textareaRef}
              id="adm-email-body"
              rows={8}
              required
              maxLength={5000}
              className="adm-textarea adm-textarea-adaptive"
              value={body}
              onChange={(event) => onChangeBody?.(event.target.value)}
            />
          </div>

          <div className="adm-row-between" style={{ marginTop: 12 }}>
            <button
              type="button"
              onClick={handleClose}
              disabled={enviando}
              className="adm-btn adm-btn-secondary adm-btn-sm"
            >
              {closeLabel}
            </button>

            <div className="adm-row">
              {skipLabel && onSkip ? (
                <button
                  type="button"
                  onClick={onSkip}
                  disabled={enviando}
                  className="adm-btn adm-btn-secondary adm-btn-sm"
                >
                  {skipLabel}
                </button>
              ) : null}
              <button
                type="submit"
                disabled={enviando}
                className="adm-btn adm-btn-primary adm-btn-sm"
              >
                {enviando ? sendingLabel : confirmLabel}
              </button>
            </div>
          </div>
        </form>
      </div>
    </div>
  );
}
