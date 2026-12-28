import { formatAuditEntry } from "lib/auditLabels.js";

describe("lib/auditLabels.js", () => {
  test("formats admin.place.hidden with place name and human-readable reason", () => {
    const entry = formatAuditEntry({
      action: "admin.place.hidden",
      actor_username: "joao",
      metadata: {
        place_id: "11111111-1111-4111-8111-111111111111",
        name: "Senhor Empanadas",
        reason: "admin_removed",
      },
    });

    expect(entry.title).toBe("Local ocultado do mapa");
    expect(entry.badge).toBe("Ocultado");
    expect(entry.pill).toBe("adm-pill-amber");
    expect(entry.rail).toBe("is-amber");
    expect(entry.summary).toBe("Senhor Empanadas • excluído pela equipe");
    expect(entry.actor).toBe("@joao");
    expect(entry.rawAction).toBe("admin.place.hidden");
  });

  test("formats resolved support request including email notification indicator", () => {
    const entry = formatAuditEntry({
      action: "admin.support_request.updated",
      actor_username: "admin",
      metadata: {
        category: "missing_place",
        place_name: "Casa da Dona Rosa",
        to_status: "resolved",
        email_notified: true,
      },
    });

    expect(entry.title).toBe("Solicitação resolvida");
    expect(entry.badge).toBe("Resolvida");
    expect(entry.pill).toBe("adm-pill-green");
    expect(entry.summary).toBe(
      "Casa da Dona Rosa • status: resolvida • e-mail enviado",
    );
  });

  test("translates edited place fields and handles unknown actions safely", () => {
    const edited = formatAuditEntry({
      action: "admin.place.updated",
      actor_username: "equipe",
      metadata: {
        name: "Café Central",
        changed_fields: ["street", "postcode", "latitude"],
      },
    });
    expect(edited.summary).toBe("Café Central • campos: rua, CEP, latitude");

    const fallback = formatAuditEntry({
      action: "custom.event_happened",
      actor_username: null,
      metadata: null,
    });
    expect(fallback.title).toBe("custom event happened");
    expect(fallback.actor).toBe("sistema");
  });

  test("formats admin.support_notifications.updated clearly", () => {
    const entry = formatAuditEntry({
      action: "admin.support_notifications.updated",
      actor_username: "admin",
      metadata: {
        enabled: true,
        recipient_mode: "selected_admins",
        delivery_mode: "bcc",
        recipients_count: 3,
      },
    });

    expect(entry.title).toBe("Avisos por e-mail ajustados");
    expect(entry.badge).toBe("Notificações");
    expect(entry.summary).toBe(
      "ativos • admins selecionados • envio cópia oculta • 3 dest.",
    );
  });
});
