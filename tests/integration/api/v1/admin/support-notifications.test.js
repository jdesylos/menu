import orchestrator from "tests/orchestrator.js";
import webserver from "infra/webserver.js";
import database from "infra/database.js";
import authorization from "models/authorization.js";

beforeAll(async () => {
  await orchestrator.waitForAllServices();
  await orchestrator.clearDatabase();
  await orchestrator.runPendingMigrations();
});

describe("GET & PUT /api/v1/admin/support-notifications", () => {
  test("Enforces manage:support permission and applies recipient, delivery mode, category, and pause rules to incoming requests", async () => {
    const regularUser = await orchestrator.activateUser(
      await orchestrator.createUser({ username: "comum_notif" }),
    );
    const regularSess = await orchestrator.createSession(regularUser);

    const adminPlaceOnly = await orchestrator.addFeaturesToUser(
      await orchestrator.activateUser(
        await orchestrator.createUser({
          username: "admin_apenas_mapa",
          email: "admin.so.mapa@menuspoiler.com.br",
        }),
      ),
      ["admin", "manage:place"],
    );
    const adminPlaceSess = await orchestrator.createSession(adminPlaceOnly);

    const adminSupportA = await orchestrator.addFeaturesToUser(
      await orchestrator.activateUser(
        await orchestrator.createUser({
          username: "admin_sup_a",
          email: "admin.a@menuspoiler.com.br",
        }),
      ),
      authorization.ADMIN_PANEL_FEATURES,
    );
    const adminSupportASess = await orchestrator.createSession(adminSupportA);

    const adminSupportB = await orchestrator.addFeaturesToUser(
      await orchestrator.activateUser(
        await orchestrator.createUser({
          username: "admin_sup_b",
          email: "admin.b@menuspoiler.com.br",
        }),
      ),
      authorization.ADMIN_PANEL_FEATURES,
    );
    expect(adminSupportB.id).toBeDefined();

    // Usuário comum e admin sem manage:support recebem 403.
    const forbiddenRegular = await fetch(
      `${webserver.origin}/api/v1/admin/support-notifications`,
      { headers: { Cookie: `session_id=${regularSess.token}` } },
    );
    expect(forbiddenRegular.status).toBe(403);

    const forbiddenPlaceAdmin = await fetch(
      `${webserver.origin}/api/v1/admin/support-notifications`,
      { headers: { Cookie: `session_id=${adminPlaceSess.token}` } },
    );
    expect(forbiddenPlaceAdmin.status).toBe(403);

    // GET inicial traz defaults (support_admins + individual).
    const initialRes = await fetch(
      `${webserver.origin}/api/v1/admin/support-notifications`,
      { headers: { Cookie: `session_id=${adminSupportASess.token}` } },
    );
    expect(initialRes.status).toBe(200);
    const initialBody = await initialRes.json();
    expect(initialBody.settings.enabled).toBe(true);
    expect(initialBody.settings.recipient_mode).toBe("support_admins");
    expect(initialBody.settings.delivery_mode).toBe("individual");
    expect(initialBody.admin_accounts).toHaveLength(3);
    expect(initialBody.resolved_recipients.sort()).toEqual([
      "admin.a@menuspoiler.com.br",
      "admin.b@menuspoiler.com.br",
    ]);

    // PUT selecionando apenas adminSupportA + 1 e-mail adicional, em BCC, somente general_help.
    const updateRes = await fetch(
      `${webserver.origin}/api/v1/admin/support-notifications`,
      {
        method: "PUT",
        headers: {
          "Content-Type": "application/json",
          Cookie: `session_id=${adminSupportASess.token}`,
        },
        body: JSON.stringify({
          enabled: true,
          recipient_mode: "selected_admins",
          selected_user_ids: [adminSupportA.id],
          extra_emails: "equipe.caixa@menuspoiler.com.br",
          delivery_mode: "bcc",
          categories: ["general_help"],
          notify_direct_requests: true,
          notify_recovery_escalation: false,
        }),
      },
    );
    expect(updateRes.status).toBe(200);
    const updatedBody = await updateRes.json();
    expect(updatedBody.settings.updated_by_username).toBe("admin_sup_a");
    expect(updatedBody.resolved_recipients).toEqual([
      "admin.a@menuspoiler.com.br",
      "equipe.caixa@menuspoiler.com.br",
    ]);

    await orchestrator.deleteAllEmails();

    // Solicitação missing_place não está entre as categorias marcadas -> 0 e-mails.
    const filteredReq = await fetch(
      `${webserver.origin}/api/v1/support/requests`,
      {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Cookie: `session_id=${regularSess.token}`,
        },
        body: JSON.stringify({
          category: "missing_place",
          place_name: "Lanchonete Silenciosa",
          approximate_address: "Rua A, 10",
        }),
      },
    );
    expect(filteredReq.status).toBe(201);
    expect(await orchestrator.getEmails()).toHaveLength(0);

    // Solicitação general_help dispara 1 único disparo SMTP (BCC) para os 2 destinatários configurados.
    const matchingReq = await fetch(
      `${webserver.origin}/api/v1/support/requests`,
      {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          category: "general_help",
          contact_email: "visitante@menuspoiler.com.br",
          subject: "Ajuda filtrada em BCC",
          message: "Testando roteamento configurável.",
        }),
      },
    );
    expect(matchingReq.status).toBe(201);

    const bccEmails = await orchestrator.getEmails();
    expect(bccEmails).toHaveLength(1);
    expect(bccEmails[0].recipients.sort()).toEqual([
      "<admin.a@menuspoiler.com.br>",
      "<equipe.caixa@menuspoiler.com.br>",
    ]);

    // Pausar avisos (enabled: false) impede novos envios.
    const pauseRes = await fetch(
      `${webserver.origin}/api/v1/admin/support-notifications`,
      {
        method: "PUT",
        headers: {
          "Content-Type": "application/json",
          Cookie: `session_id=${adminSupportASess.token}`,
        },
        body: JSON.stringify({ enabled: false }),
      },
    );
    expect(pauseRes.status).toBe(200);

    await orchestrator.deleteAllEmails();

    const pausedReq = await fetch(
      `${webserver.origin}/api/v1/support/requests`,
      {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          category: "general_help",
          contact_email: "visitante2@menuspoiler.com.br",
          subject: "Chamado durante pausa",
          message: "Não deve disparar e-mail.",
        }),
      },
    );
    expect(pausedReq.status).toBe(201);
    expect(await orchestrator.getEmails()).toHaveLength(0);

    const auditRes = await database.query({
      text: "SELECT action, metadata FROM audit_logs WHERE action = 'admin.support_notifications.updated' AND actor_user_id = $1 ORDER BY created_at ASC;",
      values: [adminSupportA.id],
    });
    expect(auditRes.rowCount).toBe(2);
    expect(auditRes.rows[0].metadata).toMatchObject({
      enabled: true,
      recipient_mode: "selected_admins",
      delivery_mode: "bcc",
      recipients_count: 2,
    });
    expect(auditRes.rows[1].metadata.enabled).toBe(false);
  });
});
