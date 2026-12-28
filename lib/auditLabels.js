// Tradução legível e visual dos registros de `audit_logs` para o painel
// administrativo (cockpit principal e ficha individual de usuário).

const HIDDEN_REASON_LABELS = {
  admin_removed: "excluído pela equipe",
  reported_closed: "estabelecimento fechou",
  reported_duplicate: "duplicata de outro local",
  closed: "fechado na fonte",
  duplicate: "duplicata na fonte",
  missing_from_source: "ausente na fonte",
};

const SUPPORT_STATUS_LABELS = {
  open: "em aberto",
  in_progress: "em análise",
  resolved: "resolvida",
  archived: "arquivada",
};

const SUPPORT_CATEGORY_LABELS = {
  missing_place: "adicionar local",
  nonexistent_place: "local inexistente",
  account_help: "ajuda de conta",
  general_help: "ajuda geral",
};

const FIELD_LABELS = {
  name: "nome",
  category: "categoria",
  street: "rua",
  neighborhood: "bairro",
  locality: "cidade",
  region: "UF",
  postcode: "CEP",
  latitude: "latitude",
  longitude: "longitude",
};

const ACTION_CATALOG = {
  "admin.place.created": {
    title: "Local adicionado",
    badge: "Novo local",
    pill: "adm-pill-green",
    rail: "is-green",
  },
  "admin.place.updated": {
    title: "Local editado",
    badge: "Edição",
    pill: "adm-pill-blue",
    rail: "is-blue",
  },
  "admin.place.hidden": {
    title: "Local ocultado do mapa",
    badge: "Ocultado",
    pill: "adm-pill-amber",
    rail: "is-amber",
  },
  "admin.place.restored": {
    title: "Local restaurado no mapa",
    badge: "Restaurado",
    pill: "adm-pill-green",
    rail: "is-green",
  },
  "admin.place.deleted": {
    title: "Local apagado permanentemente",
    badge: "Exclusão",
    pill: "adm-pill-red",
    rail: "is-red",
  },
  "admin.menu.saved": {
    title: "Cardápio salvo",
    badge: "Cardápio",
    pill: "adm-pill-blue",
    rail: "is-blue",
  },
  "admin.support_request.updated": {
    title: "Solicitação atualizada",
    badge: "Atendimento",
    pill: "adm-pill-blue",
    rail: "is-blue",
  },
  "admin.support_notifications.updated": {
    title: "Avisos por e-mail ajustados",
    badge: "Notificações",
    pill: "adm-pill-blue",
    rail: "is-blue",
  },
  "support.request.created": {
    title: "Nova solicitação recebida",
    badge: "Solicitação",
    pill: "adm-pill-amber",
    rail: "is-amber",
  },
  "admin.user_promoted": {
    title: "Privilégio de admin concedido",
    badge: "Admin +",
    pill: "adm-pill-green",
    rail: "is-green",
  },
  "admin.user_demoted": {
    title: "Privilégio de admin removido",
    badge: "Admin −",
    pill: "adm-pill-amber",
    rail: "is-amber",
  },
  "admin.user_features_updated": {
    title: "Permissões de conta ajustadas",
    badge: "Permissões",
    pill: "adm-pill-blue",
    rail: "is-blue",
  },
  "admin.user_username_changed": {
    title: "Nome de usuário alterado",
    badge: "Conta",
    pill: "adm-pill-blue",
    rail: "is-blue",
  },
  "admin.user_email_changed": {
    title: "E-mail alterado diretamente",
    badge: "E-mail",
    pill: "adm-pill-blue",
    rail: "is-blue",
  },
  "admin.user_email_change_requested": {
    title: "Troca de e-mail solicitada",
    badge: "E-mail",
    pill: "adm-pill-amber",
    rail: "is-amber",
  },
  "admin.user_erased": {
    title: "Conta excluída pela equipe",
    badge: "Exclusão",
    pill: "adm-pill-red",
    rail: "is-red",
  },
  "admin.user_notified": {
    title: "Aviso enviado ao usuário",
    badge: "E-mail",
    pill: "adm-pill-blue",
    rail: "is-blue",
  },
  "admin.session.created": {
    title: "Entrada no painel",
    badge: "Acesso",
    pill: "adm-pill-green",
    rail: "is-green",
  },
  "admin.session.deleted": {
    title: "Saída do painel",
    badge: "Saída",
    pill: "adm-pill-neutral",
    rail: "",
  },
  "admin.session.failed": {
    title: "Tentativa de login negada",
    badge: "Alerta",
    pill: "adm-pill-red",
    rail: "is-red",
  },
  "admin.session.forbidden": {
    title: "Acesso sem permissão bloqueado",
    badge: "Bloqueio",
    pill: "adm-pill-red",
    rail: "is-red",
  },
  "admin.recovery.requested": {
    title: "Recuperação de senha do painel",
    badge: "Senha",
    pill: "adm-pill-amber",
    rail: "is-amber",
  },
  "admin.recovery.completed": {
    title: "Senha do painel redefinida",
    badge: "Senha",
    pill: "adm-pill-green",
    rail: "is-green",
  },
  "admin.dev_session.created": {
    title: "Sessão local iniciada",
    badge: "Dev",
    pill: "adm-pill-neutral",
    rail: "",
  },
  "account_recovery.auto_approved": {
    title: "Recuperação aprovada automaticamente",
    badge: "Recuperação",
    pill: "adm-pill-green",
    rail: "is-green",
  },
  "account_recovery.escalated": {
    title: "Recuperação enviada para análise",
    badge: "Triagem",
    pill: "adm-pill-amber",
    rail: "is-amber",
  },
  "account_recovery.rate_limited": {
    title: "Recuperação bloqueada por excesso",
    badge: "Limite",
    pill: "adm-pill-red",
    rail: "is-red",
  },
  "menu.replace": {
    title: "Cardápio substituído no app",
    badge: "Cardápio",
    pill: "adm-pill-blue",
    rail: "is-blue",
  },
  "vision.read": {
    title: "Leitura de cardápio por foto",
    badge: "Scanner",
    pill: "adm-pill-blue",
    rail: "is-blue",
  },
  "session.created": {
    title: "Login no aplicativo",
    badge: "App",
    pill: "adm-pill-green",
    rail: "is-green",
  },
  "session.deleted": {
    title: "Saída do aplicativo",
    badge: "App",
    pill: "adm-pill-neutral",
    rail: "",
  },
  "session.failed": {
    title: "Falha de login no app",
    badge: "Alerta",
    pill: "adm-pill-red",
    rail: "is-red",
  },
  "session.forbidden": {
    title: "Login bloqueado no app",
    badge: "Bloqueio",
    pill: "adm-pill-red",
    rail: "is-red",
  },
  "user.created": {
    title: "Nova conta cadastrada",
    badge: "Cadastro",
    pill: "adm-pill-green",
    rail: "is-green",
  },
  "user.signup_duplicate_email": {
    title: "Tentativa com e-mail já cadastrado",
    badge: "Aviso",
    pill: "adm-pill-amber",
    rail: "is-amber",
  },
  "user.username_changed": {
    title: "Usuário trocou o nome",
    badge: "Conta",
    pill: "adm-pill-blue",
    rail: "is-blue",
  },
  "user.email_changed": {
    title: "E-mail da conta confirmado",
    badge: "E-mail",
    pill: "adm-pill-green",
    rail: "is-green",
  },
  "user.password_changed": {
    title: "Senha alterada pelo usuário",
    badge: "Senha",
    pill: "adm-pill-blue",
    rail: "is-blue",
  },
  "user.password_change_failed": {
    title: "Falha ao alterar senha",
    badge: "Alerta",
    pill: "adm-pill-red",
    rail: "is-red",
  },
  "recovery.requested": {
    title: "Link de recuperação enviado",
    badge: "Senha",
    pill: "adm-pill-amber",
    rail: "is-amber",
  },
  "recovery.used": {
    title: "Senha recuperada por link",
    badge: "Senha",
    pill: "adm-pill-green",
    rail: "is-green",
  },
};

function buildSummary(action, meta) {
  const m = meta && typeof meta === "object" ? meta : {};
  const parts = [];

  if (action === "admin.place.hidden") {
    if (m.name) parts.push(m.name);
    if (m.reason) {
      parts.push(HIDDEN_REASON_LABELS[m.reason] || m.reason);
    }
    return parts.join(" • ");
  }

  if (
    action === "admin.place.created" ||
    action === "admin.place.restored" ||
    action === "admin.place.deleted"
  ) {
    return m.name ? String(m.name) : "";
  }

  if (action === "admin.place.updated") {
    if (m.name) parts.push(m.name);
    if (Array.isArray(m.changed_fields) && m.changed_fields.length > 0) {
      const translated = m.changed_fields
        .slice(0, 4)
        .map((field) => FIELD_LABELS[field] || field);
      parts.push(`campos: ${translated.join(", ")}`);
    }
    return parts.join(" • ");
  }

  if (action === "admin.support_request.updated") {
    if (m.place_name) parts.push(m.place_name);
    else if (m.category) {
      parts.push(SUPPORT_CATEGORY_LABELS[m.category] || m.category);
    }
    if (m.to_status) {
      parts.push(
        `status: ${SUPPORT_STATUS_LABELS[m.to_status] || m.to_status}`,
      );
    }
    if (m.email_notified) {
      parts.push("e-mail enviado");
    }
    return parts.join(" • ");
  }

  if (action === "support.request.created") {
    if (m.category) {
      parts.push(SUPPORT_CATEGORY_LABELS[m.category] || m.category);
    }
    return parts.join(" • ");
  }

  if (action === "admin.support_notifications.updated") {
    const modeLabels = {
      support_admins: "admins de suporte",
      all_admins: "todos os admins",
      selected_admins: "admins selecionados",
      custom_only: "e-mails personalizados",
    };
    const deliveryLabels = {
      individual: "individual",
      bcc: "cópia oculta",
      to_list: "grupo visível",
    };
    parts.push(m.enabled === false ? "pausados" : "ativos");
    if (m.recipient_mode) {
      parts.push(modeLabels[m.recipient_mode] || m.recipient_mode);
    }
    if (m.delivery_mode) {
      parts.push(`envio ${deliveryLabels[m.delivery_mode] || m.delivery_mode}`);
    }
    if (Number.isFinite(m.recipients_count)) {
      parts.push(`${m.recipients_count} dest.`);
    }
    return parts.join(" • ");
  }

  if (action === "admin.user_username_changed") {
    if (m.from && m.to) return `${m.from} → ${m.to}`;
  }

  if (action === "admin.user_email_change_requested") {
    return "aguardando confirmação por link";
  }

  return "";
}

export function formatAuditEntry(log) {
  const action = typeof log?.action === "string" ? log.action : "";
  const meta =
    log?.metadata && typeof log.metadata === "object" ? log.metadata : {};

  let base = ACTION_CATALOG[action] || {
    title: action ? action.replace(/[._]/g, " ") : "Evento registrado",
    badge: action.startsWith("admin.") ? "Painel" : "Sistema",
    pill: action.startsWith("admin.") ? "adm-pill-blue" : "adm-pill-neutral",
    rail: action.startsWith("admin.") ? "is-blue" : "",
  };

  if (action === "admin.support_request.updated") {
    if (meta.to_status === "resolved") {
      base = {
        title: "Solicitação resolvida",
        badge: "Resolvida",
        pill: "adm-pill-green",
        rail: "is-green",
      };
    } else if (meta.to_status === "in_progress") {
      base = {
        title: "Solicitação em análise",
        badge: "Em análise",
        pill: "adm-pill-blue",
        rail: "is-blue",
      };
    } else if (meta.to_status === "archived") {
      base = {
        title: "Solicitação arquivada",
        badge: "Arquivada",
        pill: "adm-pill-neutral",
        rail: "",
      };
    }
  }

  const summary = buildSummary(action, meta);
  const actor = log?.actor_username ? `@${log.actor_username}` : "sistema";

  return {
    title: base.title,
    badge: base.badge,
    pill: base.pill,
    rail: base.rail,
    summary,
    actor,
    rawAction: action,
  };
}
