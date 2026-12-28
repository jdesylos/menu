import orchestrator from "tests/orchestrator.js";
import webserver from "infra/webserver.js";
import database from "infra/database.js";
import authorization from "models/authorization.js";
import user from "models/user.js";

beforeAll(async () => {
  await orchestrator.waitForAllServices();
  await orchestrator.clearDatabase();
  await orchestrator.runPendingMigrations();
});

async function submitRequest(body, sessionObject = null) {
  const headers = { "Content-Type": "application/json" };
  if (sessionObject) {
    headers.Cookie = `session_id=${sessionObject.token}`;
  }
  const response = await fetch(`${webserver.origin}/api/v1/support/requests`, {
    method: "POST",
    headers,
    body: JSON.stringify(body),
  });
  return { status: response.status, body: await response.json() };
}

describe("Support info & public/user requests (Cláusula 1.2)", () => {
  test("GET /api/v1/support/info exposes contact and help guidance publicly", async () => {
    const response = await fetch(`${webserver.origin}/api/v1/support/info`);
    expect(response.status).toBe(200);
    const body = await response.json();

    expect(body.contact.email).toBe("contato@menuspoiler.com.br");
    expect(body.categories.map((c) => c.id)).toEqual([
      "missing_place",
      "nonexistent_place",
      "account_help",
      "general_help",
    ]);
    expect(body.categories[0].title).toBe("Adicionar local");
    expect(body.guidance.length).toBeGreaterThanOrEqual(3);
  });

  test("Requires login for missing_place (auto-collecting user) while allowing anonymous help with email", async () => {
    const anonMissingPlace = await submitRequest({
      category: "missing_place",
      place_name: "Lanchonete Esquina Feliz",
      approximate_address: "Perto da estação Pinheiros",
    });
    expect(anonMissingPlace.status).toBe(401);

    const reporter = await orchestrator.activateUser(
      await orchestrator.createUser({ username: "sugeridor_mapa" }),
    );
    const reporterSess = await orchestrator.createSession(reporter);

    const missingPlace = await submitRequest(
      {
        category: "missing_place",
        place_name: "Lanchonete Esquina Feliz",
        approximate_address: "Perto da estação Pinheiros",
      },
      reporterSess,
    );
    expect(missingPlace.status).toBe(201);
    expect(missingPlace.body.request.category).toBe("missing_place");
    expect(missingPlace.body.request.status).toBe("open");

    const savedRow = await database.query({
      text: "SELECT user_id, contact_name, contact_email FROM support_requests WHERE id = $1;",
      values: [missingPlace.body.request.id],
    });
    expect(savedRow.rows[0]).toEqual({
      user_id: reporter.id,
      contact_name: reporter.username,
      contact_email: reporter.email,
    });

    // Não pode publicar automaticamente em places.
    const placesRes = await fetch(
      `${webserver.origin}/api/v1/places?q=${encodeURIComponent("Esquina Feliz")}`,
    );
    const placesBody = await placesRes.json();
    expect(placesBody.places).toEqual([]);

    const missingPlaceWithGps = await submitRequest(
      {
        category: "missing_place",
        place_name: "Cantina Boa Massa",
        approximate_address: "Rua dos Pinheiros altura do 400",
        latitude: -23.5665,
        longitude: -46.6842,
        message: "Fica ao lado da farmácia",
      },
      reporterSess,
    );
    expect(missingPlaceWithGps.status).toBe(201);

    const anonAccountHelp = await submitRequest({
      category: "account_help",
      contact_name: "Carlos",
      contact_email: "carlos.novo@menuspoiler.com.br",
      account_identifier: "carlos_antigo",
      subject: "Troquei de celular e perdi acesso",
      message: "Não recebo o código no meu e-mail antigo.",
    });
    expect(anonAccountHelp.status).toBe(201);
    expect(anonAccountHelp.body.request.category).toBe("account_help");

    // Ajuda anônima sem e-mail ou sem assunto falha com 400.
    const anonWithoutEmail = await submitRequest({
      category: "general_help",
      subject: "Dúvida",
      message: "Dúvida sem contato",
    });
    expect(anonWithoutEmail.status).toBe(400);

    const helpWithoutSubject = await submitRequest(
      {
        category: "general_help",
        message: "Dúvida sem assunto",
      },
      reporterSess,
    );
    expect(helpWithoutSubject.status).toBe(400);

    // Envio estruturado de Adicionar local preserva os detalhes no metadata.
    const structuredPlace = await submitRequest(
      {
        category: "missing_place",
        place_name: "Bistrô Estruturado",
        place_category: "restaurant",
        street: "Rua Augusta",
        number: "900",
        neighborhood: "Consolação",
        locality: "São Paulo",
        region: "SP",
        postcode: "01304-001",
      },
      reporterSess,
    );
    expect(structuredPlace.status).toBe(201);

    const structuredRow = await database.query({
      text: "SELECT approximate_address, metadata FROM support_requests WHERE id = $1;",
      values: [structuredPlace.body.request.id],
    });
    expect(structuredRow.rows[0].approximate_address).toBe(
      "Rua Augusta, 900 - Consolação - São Paulo/SP - 01304-001",
    );
    expect(structuredRow.rows[0].metadata).toEqual({
      place_details: {
        category: "restaurant",
        street: "Rua Augusta",
        number: "900",
        neighborhood: "Consolação",
        locality: "São Paulo",
        region: "SP",
        postcode: "01304-001",
      },
    });

    // Anônimo não pode listar solicitações.
    const listAnon = await fetch(`${webserver.origin}/api/v1/support/requests`);
    expect(listAnon.status).toBe(403);
  });

  test("Authenticated user can submit and list only their own requests, and account deletion anonymizes PII", async () => {
    const u1 = await orchestrator.activateUser(
      await orchestrator.createUser({ username: "suporte_u1" }),
    );
    const s1 = await orchestrator.createSession(u1);

    const u2 = await orchestrator.activateUser(
      await orchestrator.createUser({ username: "suporte_u2" }),
    );
    const s2 = await orchestrator.createSession(u2);

    const created1 = await submitRequest(
      {
        category: "general_help",
        contact_email: "u1.contato@menuspoiler.com.br",
        subject: "Dúvida sobre cardápio",
        message: "Como atualizo fotos?",
      },
      s1,
    );
    expect(created1.status).toBe(201);

    await submitRequest(
      {
        category: "missing_place",
        place_name: "Restaurante Privado U2",
        approximate_address: "Rua B",
      },
      s2,
    );

    const list1 = await fetch(`${webserver.origin}/api/v1/support/requests`, {
      headers: { Cookie: `session_id=${s1.token}` },
    });
    expect(list1.status).toBe(200);
    const list1Body = await list1.json();
    expect(list1Body.requests).toHaveLength(1);
    expect(list1Body.requests[0].id).toBe(created1.body.request.id);
    expect(list1Body.requests[0]).not.toHaveProperty("handled_by");

    // Apagar a conta própria funciona e anonimiza PII na solicitação.
    const delRes = await fetch(`${webserver.origin}/api/v1/user`, {
      method: "DELETE",
      headers: { Cookie: `session_id=${s1.token}` },
    });
    expect(delRes.status).toBe(200);

    const row = await database.query({
      text: "SELECT contact_email, contact_name, account_identifier FROM support_requests WHERE id = $1;",
      values: [created1.body.request.id],
    });
    expect(row.rows[0].contact_email).toBeNull();
  });

  test("Notifies only active admins with manage:support by email when a new request arrives", async () => {
    const admin1 = await orchestrator.addFeaturesToUser(
      await orchestrator.activateUser(
        await orchestrator.createUser({
          username: "admin_suporte_1",
          email: "admin.suporte1@menuspoiler.com.br",
        }),
      ),
      authorization.ADMIN_PANEL_FEATURES,
    );

    const admin2 = await orchestrator.addFeaturesToUser(
      await orchestrator.activateUser(
        await orchestrator.createUser({
          username: "admin_suporte_2",
          email: "admin.suporte2@menuspoiler.com.br",
        }),
      ),
      authorization.ADMIN_PANEL_FEATURES,
    );
    expect(admin1.id).not.toBe(admin2.id);

    // Admin sem manage:support não deve receber aviso da fila de suporte.
    await orchestrator.addFeaturesToUser(
      await orchestrator.activateUser(
        await orchestrator.createUser({
          username: "admin_so_mapa",
          email: "admin.mapa@menuspoiler.com.br",
        }),
      ),
      ["admin", "manage:place"],
    );

    // Admin excluído também não deve receber.
    const erasedAdmin = await orchestrator.addFeaturesToUser(
      await orchestrator.activateUser(
        await orchestrator.createUser({
          username: "admin_apagado",
          email: "admin.apagado@menuspoiler.com.br",
        }),
      ),
      authorization.ADMIN_PANEL_FEATURES,
    );
    await user.erase(erasedAdmin.id);

    await orchestrator.deleteAllEmails();

    const created = await submitRequest({
      category: "general_help",
      contact_name: "Fernanda",
      contact_email: "fernanda.cliente@menuspoiler.com.br",
      subject: "Dúvida sobre funcionamento",
      message: "Como funciona a sugestão de estabelecimentos?",
    });
    expect(created.status).toBe(201);

    const emails = await orchestrator.getEmails();
    expect(emails).toHaveLength(2);

    const recipientsFlat = emails.flatMap((item) => item.recipients);
    expect(recipientsFlat.sort()).toEqual([
      "<admin.suporte1@menuspoiler.com.br>",
      "<admin.suporte2@menuspoiler.com.br>",
    ]);

    for (const mail of emails) {
      expect(mail.sender).toBe("<contato@menuspoiler.com.br>");
      expect(mail.recipients).toHaveLength(1);
      expect(mail.subject).toContain("Dúvida sobre funcionamento");
      expect(mail.text).toContain("fernanda.cliente@menuspoiler.com.br");
      expect(mail.text).toContain(
        "Como funciona a sugestão de estabelecimentos?",
      );
      expect(mail.text).toContain("/admin#solicitacoes");
    }

    const auditRes = await database.query({
      text: "SELECT metadata FROM audit_logs WHERE action = 'support.request.created' AND metadata->>'request_id' = $1;",
      values: [created.body.request.id],
    });
    expect(auditRes.rowCount).toBe(1);
    expect(auditRes.rows[0].metadata.admin_emails_sent).toBe(2);
  });
});
