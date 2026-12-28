import { CONTATO_SUPORTE } from "lib/identidade.js";

// Monta assunto e texto padrão do e-mail de retorno quando uma solicitação é
// concluída no painel. Não inclui username na saudação para manter o mesmo
// cuidado dos e-mails transacionais de conta.
export function buildResolutionEmailContent(
  requestItem,
  { supportEmail = CONTATO_SUPORTE } = {},
) {
  const note =
    typeof requestItem?.resolution_note === "string" &&
    requestItem.resolution_note.trim().length > 0
      ? requestItem.resolution_note.trim()
      : null;

  const placeLabel =
    requestItem?.resolved_place_name ||
    requestItem?.reported_place_name ||
    requestItem?.place_name ||
    null;

  let subject = "Sua solicitação no Menu Spoiler foi atendida";
  let intro =
    "Olá! Nossa equipe analisou e concluiu a solicitação enviada pelo Menu Spoiler.";

  if (requestItem?.category === "missing_place") {
    subject = "Sua solicitação de adicionar local no Menu Spoiler foi atendida";
    intro = placeLabel
      ? `Olá! Sua solicitação para adicionar "${placeLabel}" ao mapa do Menu Spoiler foi analisada e atendida pela nossa equipe.`
      : "Olá! Sua solicitação para adicionar um estabelecimento ao mapa do Menu Spoiler foi analisada e atendida pela nossa equipe.";
  } else if (requestItem?.category === "nonexistent_place") {
    subject = "Seu aviso sobre estabelecimento no Menu Spoiler foi analisado";
    intro = placeLabel
      ? `Olá! Agradecemos por avisar sobre "${placeLabel}". Nossa equipe analisou o relato e concluiu o atendimento.`
      : "Olá! Agradecemos por avisar sobre o estabelecimento no mapa. Nossa equipe analisou o relato e concluiu o atendimento.";
  } else if (requestItem?.category === "account_help") {
    subject =
      "Sua solicitação de ajuda com a conta no Menu Spoiler foi atendida";
    intro =
      "Olá! Nossa equipe analisou e concluiu o seu pedido de ajuda com a conta no Menu Spoiler.";
  } else if (requestItem?.category === "general_help") {
    subject = "Sua solicitação de ajuda no Menu Spoiler foi atendida";
    intro =
      "Olá! Nossa equipe analisou e concluiu a sua solicitação de ajuda no Menu Spoiler.";
  }

  const paragraphs = [intro];
  if (
    requestItem?.category === "missing_place" &&
    requestItem?.resolved_place_id
  ) {
    paragraphs.push(
      "O estabelecimento já foi vinculado e está disponível no mapa do aplicativo.",
    );
  }
  if (note) {
    paragraphs.push(`Retorno da equipe:\n${note}`);
  }
  paragraphs.push(
    `Se precisar complementar alguma informação, escreva para ${supportEmail}.`,
  );
  paragraphs.push("Atenciosamente,\nEquipe Menu Spoiler");

  return {
    subject,
    text: paragraphs.join("\n\n"),
  };
}

const RESOLUTION_BADGE_META = {
  missing_place: { badge: "Local adicionado", tone: "green" },
  nonexistent_place: { badge: "Relato analisado", tone: "green" },
  account_help: { badge: "Ajuda de conta", tone: "blue" },
  general_help: { badge: "Atendimento concluído", tone: "green" },
};

export function buildResolutionEmailRenderData(
  requestItem,
  customContent = {},
  {
    origin = "https://menuspoiler.com.br",
    supportEmail = CONTATO_SUPORTE,
  } = {},
) {
  const cleanOrigin = String(origin || "https://menuspoiler.com.br").replace(
    /\/+$/,
    "",
  );
  const fallback = buildResolutionEmailContent(requestItem, { supportEmail });
  const customSubject =
    typeof customContent?.subject === "string" &&
    customContent.subject.trim().length > 0
      ? customContent.subject.trim()
      : null;
  const customText =
    typeof customContent?.text === "string" &&
    customContent.text.trim().length > 0
      ? customContent.text.trim()
      : null;

  const subject = customSubject || fallback.subject;
  const text = customText || fallback.text;
  const badgeMeta = RESOLUTION_BADGE_META[requestItem?.category] || {
    badge: "Solicitação atendida",
    tone: "green",
  };

  const highlight =
    requestItem?.category === "missing_place" && requestItem?.resolved_place_id
      ? {
          label: "Estabelecimento no mapa",
          name:
            requestItem.resolved_place_name ||
            requestItem.place_name ||
            "Estabelecimento",
          description:
            "Já disponível no mapa do aplicativo para consulta e envio de cardápios.",
          url: `${cleanOrigin}/cardapio/${requestItem.resolved_place_id}`,
          linkLabel: "Abrir no Menu Spoiler →",
        }
      : null;

  return {
    badge: badgeMeta.badge,
    badgeTone: badgeMeta.tone,
    title: subject,
    subject,
    text,
    highlight,
    supportEmail,
  };
}

const ADMIN_REQUEST_CATEGORY_META = {
  missing_place: {
    label: "Adicionar local",
    badge: "Nova solicitação • Adicionar local",
    tone: "blue",
  },
  nonexistent_place: {
    label: "Local inexistente",
    badge: "Nova solicitação • Local inexistente",
    tone: "amber",
  },
  account_help: {
    label: "Ajuda de conta",
    badge: "Nova solicitação • Ajuda de conta",
    tone: "amber",
  },
  general_help: {
    label: "Ajuda geral",
    badge: "Nova solicitação • Ajuda geral",
    tone: "blue",
  },
};

function sanitizeSubjectFragment(value, maxLength = 80) {
  if (typeof value !== "string") return null;
  const singleLine = value
    .replace(/[\r\n]+/g, " ")
    .replace(/\s+/g, " ")
    .trim();
  if (!singleLine) return null;
  return singleLine.length > maxLength
    ? `${singleLine.slice(0, maxLength - 1).trimEnd()}…`
    : singleLine;
}

export function buildAdminNewRequestEmailContent(
  requestItem = {},
  {
    origin = "https://menuspoiler.com.br",
    supportEmail = CONTATO_SUPORTE,
  } = {},
) {
  const cleanOrigin = String(origin || "https://menuspoiler.com.br").replace(
    /\/+$/,
    "",
  );
  const panelUrl = `${cleanOrigin}/admin#solicitacoes`;
  const meta = ADMIN_REQUEST_CATEGORY_META[requestItem?.category] || {
    label: "Solicitação",
    badge: "Nova solicitação",
    tone: "amber",
  };

  const placeLabel =
    requestItem?.reported_place_name ||
    requestItem?.place_name ||
    requestItem?.resolved_place_name ||
    null;
  const rawTarget =
    requestItem?.category === "missing_place" ||
    requestItem?.category === "nonexistent_place"
      ? placeLabel
      : requestItem?.subject;
  const targetSummary = sanitizeSubjectFragment(rawTarget);

  const subject = targetSummary
    ? `Nova solicitação (${meta.label}): ${targetSummary} — Painel Menu Spoiler`
    : `Nova solicitação (${meta.label}) — Painel Menu Spoiler`;
  const title = targetSummary
    ? `${meta.label}: ${targetSummary}`
    : `Nova solicitação de ${meta.label.toLowerCase()}`;

  const contactParts = [
    requestItem?.contact_name,
    requestItem?.contact_email ? `<${requestItem.contact_email}>` : null,
  ].filter(Boolean);
  const requesterLabel =
    contactParts.length > 0 ? contactParts.join(" ") : "Não informado";

  const detailLines = [
    `Categoria: ${meta.label}`,
    `Solicitante: ${requesterLabel}`,
  ];
  if (placeLabel) {
    detailLines.push(`Estabelecimento: ${placeLabel}`);
  }
  if (requestItem?.approximate_address) {
    detailLines.push(`Endereço: ${requestItem.approximate_address}`);
  }
  if (
    requestItem?.latitude !== null &&
    requestItem?.latitude !== undefined &&
    requestItem?.longitude !== null &&
    requestItem?.longitude !== undefined
  ) {
    detailLines.push(
      `Coordenadas GPS: ${Number(requestItem.latitude).toFixed(5)}, ${Number(requestItem.longitude).toFixed(5)}`,
    );
  }
  if (requestItem?.subject) {
    detailLines.push(`Assunto: ${requestItem.subject}`);
  }
  if (requestItem?.account_identifier) {
    detailLines.push(`Conta informada: ${requestItem.account_identifier}`);
  }
  if (requestItem?.metadata?.source === "recovery_without_email") {
    detailLines.push("Origem: Triagem automática de recuperação sem e-mail");
  }
  if (requestItem?.id) {
    detailLines.push(`Protocolo: ${requestItem.id}`);
  }

  const paragraphs = [
    "Olá! Uma nova solicitação chegou na fila de atendimento do painel administrativo do Menu Spoiler.",
    detailLines.join("\n"),
  ];

  if (
    typeof requestItem?.message === "string" &&
    requestItem.message.trim().length > 0
  ) {
    paragraphs.push(`Mensagem enviada:\n${requestItem.message.trim()}`);
  }

  const highlight =
    requestItem?.category === "nonexistent_place" &&
    requestItem?.place_id &&
    placeLabel
      ? {
          label: "Estabelecimento relatado",
          name: placeLabel,
          description: requestItem?.approximate_address || undefined,
          url: `${cleanOrigin}/admin/estabelecimentos/${requestItem.place_id}`,
          linkLabel: "Abrir local no painel →",
        }
      : requestItem?.category === "missing_place" && placeLabel
        ? {
            label: "Local solicitado",
            name: placeLabel,
            description: requestItem?.approximate_address || undefined,
          }
        : null;

  const cta = {
    label: "Abrir solicitações no painel",
    url: panelUrl,
  };

  const text = [
    ...paragraphs,
    `Para analisar e atender no painel administrativo, acesse:\n${panelUrl}`,
  ].join("\n\n");

  return {
    badge: meta.badge,
    badgeTone: meta.tone,
    subject,
    title,
    paragraphs,
    highlight,
    cta,
    supportEmail,
    text,
  };
}

export function buildResolutionNoteSuggestion(requestItem) {
  if (requestItem?.category === "nonexistent_place") {
    return "Estabelecimento ocultado do mapa após verificação do relato.";
  }
  if (requestItem?.category === "missing_place") {
    return "Estabelecimento conferido e adicionado ao mapa.";
  }
  if (requestItem?.category === "account_help") {
    return "Ajuste realizado na sua conta conforme solicitado. Caso precise, tente acessar novamente pelo aplicativo.";
  }
  return "Solicitação analisada e concluída pela equipe Menu Spoiler.";
}

export function buildPlaceActionEmail({
  action,
  placeName,
  supportEmail = CONTATO_SUPORTE,
} = {}) {
  const safeName = placeName || "o estabelecimento";
  let subject = `Atualização sobre "${safeName}" no Menu Spoiler`;
  let intro = `Olá! Nossa equipe concluiu a análise da sua solicitação sobre "${safeName}" no Menu Spoiler.`;

  if (action === "hide" || action === "delete") {
    subject = `Seu aviso sobre "${safeName}" no Menu Spoiler foi atendido`;
    intro = `Olá! Agradecemos pelo aviso sobre "${safeName}". Nossa equipe conferiu a solicitação e removeu o estabelecimento do mapa do Menu Spoiler.`;
  } else if (action === "restore") {
    subject = `"${safeName}" voltou ao mapa do Menu Spoiler`;
    intro = `Olá! Analisamos a sua solicitação e restauramos "${safeName}" no mapa do Menu Spoiler.`;
  } else if (action === "update") {
    subject = `Dados de "${safeName}" atualizados no Menu Spoiler`;
    intro = `Olá! Analisamos a sua solicitação e atualizamos as informações de "${safeName}" no mapa do Menu Spoiler.`;
  }

  return {
    subject,
    text: [
      intro,
      `Se precisar complementar alguma informação, escreva para ${supportEmail}.`,
      "Atenciosamente,\nEquipe Menu Spoiler",
    ].join("\n\n"),
  };
}

export function buildUserActionEmail({
  action,
  details = {},
  supportEmail = CONTATO_SUPORTE,
} = {}) {
  let subject = "Atualização na sua conta Menu Spoiler";
  let intro =
    "Olá! Nossa equipe realizou um atendimento na sua conta do Menu Spoiler.";
  let extra = null;

  if (action === "change_username") {
    subject = "Seu nome de usuário no Menu Spoiler foi atualizado";
    intro = details.username
      ? `Olá! Conforme atendimento administrativo, o nome de usuário da sua conta no Menu Spoiler foi atualizado para "${details.username}".`
      : "Olá! Conforme atendimento administrativo, o nome de usuário da sua conta no Menu Spoiler foi atualizado.";
  } else if (action === "change_email") {
    subject = "Solicitação de alteração de e-mail atendida — Menu Spoiler";
    intro =
      details.mode === "immediate"
        ? "Olá! Concluímos a atualização do endereço de e-mail da sua conta no Menu Spoiler pela administração."
        : "Olá! Iniciamos a troca do endereço de e-mail da sua conta no Menu Spoiler e enviamos o link de confirmação para o novo endereço informado.";
    extra =
      details.mode === "verify"
        ? "Confira também a caixa de spam do novo e-mail caso o link demore alguns minutos."
        : null;
  } else if (action === "grant_admin") {
    subject = "Permissões administrativas habilitadas no Menu Spoiler";
    intro =
      "Olá! A sua conta recebeu privilégios de administração no painel do Menu Spoiler.";
  } else if (action === "revoke_admin") {
    subject = "Permissões administrativas atualizadas no Menu Spoiler";
    intro =
      "Olá! Os privilégios administrativos da sua conta no Menu Spoiler foram ajustados pela equipe.";
  } else if (action === "erase") {
    subject = "Sua conta no Menu Spoiler foi excluída";
    intro =
      "Olá! Confirmamos que a sua conta no Menu Spoiler foi excluída conforme solicitado, com remoção dos seus dados pessoais e encerramento das sessões.";
  }

  const paragraphs = [intro];
  if (extra) paragraphs.push(extra);
  paragraphs.push(
    `Se você tiver alguma dúvida ou não reconhecer esta alteração, responda ou escreva para ${supportEmail}.`,
  );
  paragraphs.push("Atenciosamente,\nEquipe Menu Spoiler");

  return {
    subject,
    text: paragraphs.join("\n\n"),
  };
}
