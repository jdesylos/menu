import webserver from "infra/webserver.js";
import { CONTATO_SUPORTE, CORES } from "lib/identidade.js";

const BADGE_STYLES = {
  green: { bg: "#EAF8F1", color: "#166534", border: "#B7E7CD" },
  blue: { bg: "#E8F7FD", color: "#0B5D78", border: "#BDEAF9" },
  amber: { bg: "#FEF5E7", color: "#A8620E", border: "#F4D5A1" },
  neutral: { bg: "#EFF4F7", color: "#465763", border: "#D8E1E8" },
};

function escapeHtml(value) {
  return String(value ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

function safeHttpUrl(url) {
  if (typeof url !== "string") return null;
  const trimmed = url.trim();
  if (/^https?:\/\/[^\s"'<>]+$/i.test(trimmed)) {
    return trimmed;
  }
  return null;
}

function formatParagraphHtml(paragraph) {
  const escaped = escapeHtml(paragraph.trim()).replace(/\r?\n/g, "<br />");
  if (/^Retorno da equipe:<br \/>/i.test(escaped)) {
    const content = escaped.replace(/^Retorno da equipe:<br \/>/i, "");
    return `<div style="margin:0 0 16px;padding:12px 14px;background-color:#F8FBFC;border-left:3px solid ${CORES.azul};border-radius:8px;">
      <div style="font-size:11px;font-weight:700;text-transform:uppercase;letter-spacing:0.05em;color:${CORES.apoio};margin-bottom:4px;">Retorno da equipe</div>
      <div style="font-size:15px;line-height:1.6;color:${CORES.tinta};">${content}</div>
    </div>`;
  }
  return `<p style="margin:0 0 14px;font-size:15px;line-height:1.6;color:${CORES.tinta};">${escaped}</p>`;
}

export function renderBrandedEmailHtml({
  badge = null,
  badgeTone = "blue",
  title,
  text = "",
  paragraphs = null,
  cta = null,
  highlight = null,
  supportEmail = CONTATO_SUPORTE,
} = {}) {
  const origin = webserver.origin;
  const logoUrl = `${origin}/logo-menu-spoiler.png`;
  const badgeStyle = BADGE_STYLES[badgeTone] || BADGE_STYLES.blue;

  const blockList = Array.isArray(paragraphs)
    ? paragraphs
    : String(text || "")
        .split(/\r?\n\s*\r?\n/)
        .map((part) => part.trim())
        .filter(Boolean);

  const bodyBlocksHtml = blockList.map(formatParagraphHtml).join("");

  const highlightUrl = safeHttpUrl(highlight?.url);
  const highlightHtml = highlight?.name
    ? `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="margin:18px 0;background-color:#F1FAFE;border:1px solid #BDEAF9;border-radius:10px;">
        <tr>
          <td style="padding:14px 16px;">
            ${
              highlight.label
                ? `<div style="font-size:11px;font-weight:700;text-transform:uppercase;letter-spacing:0.05em;color:#0B5D78;margin-bottom:4px;">${escapeHtml(highlight.label)}</div>`
                : ""
            }
            <div style="font-size:16px;font-weight:700;color:${CORES.tinta};">${escapeHtml(highlight.name)}</div>
            ${
              highlight.description
                ? `<div style="margin-top:4px;font-size:13px;line-height:1.45;color:${CORES.apoio};">${escapeHtml(highlight.description)}</div>`
                : ""
            }
            ${
              highlightUrl && highlight.linkLabel
                ? `<div style="margin-top:10px;"><a href="${escapeHtml(highlightUrl)}" target="_blank" rel="noopener noreferrer" style="font-size:13px;font-weight:700;color:#0B5D78;text-decoration:underline;">${escapeHtml(highlight.linkLabel)}</a></div>`
                : ""
            }
          </td>
        </tr>
      </table>`
    : "";

  const ctaUrl = safeHttpUrl(cta?.url);
  const ctaHtml =
    ctaUrl && cta?.label
      ? `<table role="presentation" cellpadding="0" cellspacing="0" style="margin:22px 0 14px;">
          <tr>
            <td align="center" bgcolor="${CORES.azul}" style="border-radius:10px;">
              <a href="${escapeHtml(ctaUrl)}" target="_blank" rel="noopener noreferrer" style="display:inline-block;padding:12px 22px;font-size:15px;font-weight:700;color:${CORES.tinta};text-decoration:none;border-radius:10px;background-color:${CORES.azul};">${escapeHtml(cta.label)}</a>
            </td>
          </tr>
        </table>
        <p style="margin:0 0 16px;font-size:12px;line-height:1.5;color:${CORES.apoio};word-break:break-all;">
          Se o botão não abrir, copie e cole este link no navegador:<br />
          <a href="${escapeHtml(ctaUrl)}" target="_blank" rel="noopener noreferrer" style="color:#0B5D78;text-decoration:underline;">${escapeHtml(ctaUrl)}</a>
        </p>`
      : "";

  const cleanSupportEmail = String(supportEmail || CONTATO_SUPORTE).trim();

  return `<!DOCTYPE html>
<html lang="pt-BR">
  <head>
    <meta charset="utf-8" />
    <meta name="viewport" content="width=device-width, initial-scale=1.0" />
    <title>${escapeHtml(title || "Menu Spoiler")}</title>
  </head>
  <body style="margin:0;padding:0;background-color:#EFF4F7;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,Helvetica,Arial,sans-serif;color:${CORES.tinta};-webkit-font-smoothing:antialiased;">
    <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background-color:#EFF4F7;padding:28px 12px;">
      <tr>
        <td align="center">
          <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:580px;background-color:${CORES.papel};border:1px solid #D8E1E8;border-radius:16px;overflow:hidden;">
            <tr>
              <td align="center" style="background-color:${CORES.azul};padding:22px 24px 18px;border-bottom:1px solid #1FB2E8;">
                <div style="display:inline-block;background-color:${CORES.papel};padding:8px 16px;border-radius:14px;">
                  <img src="${escapeHtml(logoUrl)}" alt="Menu Spoiler" width="136" style="display:block;width:136px;max-width:100%;height:auto;border:0;outline:none;text-decoration:none;font-size:18px;font-weight:700;color:${CORES.tinta};" />
                </div>
                <div style="margin-top:10px;font-size:13px;font-weight:600;color:${CORES.tinta};">
                  O cardápio antes de você chegar.
                </div>
              </td>
            </tr>
            <tr>
              <td style="padding:26px 28px 22px;">
                ${
                  badge
                    ? `<div style="margin-bottom:12px;"><span style="display:inline-block;padding:4px 10px;border-radius:999px;font-size:12px;font-weight:700;background-color:${badgeStyle.bg};color:${badgeStyle.color};border:1px solid ${badgeStyle.border};">${escapeHtml(badge)}</span></div>`
                    : ""
                }
                ${
                  title
                    ? `<h1 style="margin:0 0 16px;font-size:20px;line-height:1.3;font-weight:700;color:${CORES.tinta};">${escapeHtml(title)}</h1>`
                    : ""
                }
                ${bodyBlocksHtml}
                ${highlightHtml}
                ${ctaHtml}
              </td>
            </tr>
            <tr>
              <td style="padding:16px 28px 20px;background-color:#F8FBFC;border-top:1px solid #E3E9ED;font-size:12px;line-height:1.5;color:${CORES.apoio};">
                <div style="font-weight:600;color:${CORES.tinta};">Menu Spoiler • JBS Design e Marketing Ltda</div>
                <div style="margin-top:4px;">
                  Canal oficial de suporte:
                  <a href="mailto:${escapeHtml(cleanSupportEmail)}" style="color:#0B5D78;font-weight:600;text-decoration:underline;">${escapeHtml(cleanSupportEmail)}</a>
                </div>
              </td>
            </tr>
          </table>
        </td>
      </tr>
    </table>
  </body>
</html>`;
}
