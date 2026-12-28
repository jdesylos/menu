import database from "infra/database.js";
import email from "infra/email.js";
import place from "models/place.js";
import supportNotification from "models/supportNotification.js";
import supportRequest from "models/supportRequest.js";

jest.mock("infra/database.js", () => ({
  query: jest.fn(),
  withTransaction: jest.fn(),
}));

jest.mock("infra/email.js", () => ({
  send: jest.fn(),
}));

jest.mock("models/place.js", () => ({
  UUID_PATTERN:
    /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i,
  findOneById: jest.fn(),
}));

jest.mock("models/supportNotification.js", () => ({
  notifyNewRequest: jest.fn(),
}));

describe("models/supportRequest.js", () => {
  beforeEach(() => {
    jest.clearAllMocks();
    delete process.env.SUPPORT_CONTACT_EMAIL;
    delete process.env.SUPPORT_CONTACT_URL;
  });

  test("getSupportInfo returns default contact and guidance and respects env overrides", () => {
    const defaultInfo = supportRequest.getSupportInfo();
    expect(defaultInfo.contact.email).toBe("contato@menuspoiler.com.br");
    expect(defaultInfo.contact.secondary_url).toBeNull();
    expect(defaultInfo.categories.map((c) => c.id)).toEqual([
      "missing_place",
      "nonexistent_place",
      "account_help",
      "general_help",
    ]);
    expect(defaultInfo.categories[0].title).toBe("Adicionar local");
    expect(defaultInfo.guidance.length).toBeGreaterThanOrEqual(3);
    expect(
      defaultInfo.guidance
        .find((g) => g.id === "missing_place")
        .steps.join(" "),
    ).toContain("Adicionar local");

    process.env.SUPPORT_CONTACT_EMAIL = "ajuda@menuspoiler.com.br";
    process.env.SUPPORT_CONTACT_URL = "https://wa.me/5511999999999";

    const customInfo = supportRequest.getSupportInfo();
    expect(customInfo.contact).toEqual({
      email: "ajuda@menuspoiler.com.br",
      secondary_url: "https://wa.me/5511999999999",
    });
  });

  test("create requires login for missing_place and auto-populates user details", async () => {
    await expect(
      supportRequest.create(
        { features: ["create:session"] },
        {
          category: "missing_place",
          place_name: "Boteco Central",
          approximate_address: "Perto da praça da Sé",
        },
      ),
    ).rejects.toMatchObject({ statusCode: 401 });

    database.query.mockResolvedValue({
      rows: [
        {
          id: "req-1",
          category: "missing_place",
          status: "open",
          place_name: "Boteco Central",
          approximate_address: "Perto da praça da Sé",
          latitude: null,
          longitude: null,
        },
      ],
    });

    const created = await supportRequest.create(
      {
        id: "user-1",
        username: "maria",
        email: "maria@menuspoiler.com.br",
        features: ["read:session"],
      },
      {
        category: "missing_place",
        place_name: "Boteco Central",
        approximate_address: "Perto da praça da Sé",
      },
    );

    expect(created.id).toBe("req-1");
    expect(database.query).toHaveBeenCalledTimes(1);
    const values = database.query.mock.calls[0][0].values;
    expect(values[0]).toBe("missing_place");
    expect(values[1]).toBe("user-1");
    expect(values[2]).toBe("maria");
    expect(values[3]).toBe("maria@menuspoiler.com.br");
    expect(values[7]).toBeNull();
    expect(values[8]).toBe("Boteco Central");
    expect(values[9]).toBe("Perto da praça da Sé");
    expect(values[10]).toBeNull();
    expect(values[11]).toBeNull();
  });

  test("create supports nonexistent_place linked to an existing place", async () => {
    const placeId = "33333333-3333-4333-8333-333333333333";

    await expect(
      supportRequest.create(
        { features: ["create:session"] },
        { category: "nonexistent_place", place_id: placeId },
      ),
    ).rejects.toMatchObject({ statusCode: 401 });

    await expect(
      supportRequest.create(
        { id: "user-1", username: "maria", email: "maria@menuspoiler.com.br" },
        { category: "nonexistent_place", place_id: "nao-e-uuid" },
      ),
    ).rejects.toMatchObject({ statusCode: 400 });

    place.findOneById.mockResolvedValue({
      id: placeId,
      name: "Senhor Empanadas",
      street: "Rua Augusta, 120",
      neighborhood: "Consolação",
      locality: "São Paulo",
      region: "SP",
      latitude: -23.5531,
      longitude: -46.6589,
    });

    database.query.mockResolvedValueOnce({
      rows: [
        {
          id: "req-nonexistent-1",
          category: "nonexistent_place",
          status: "open",
          place_id: placeId,
          place_name: "Senhor Empanadas",
        },
      ],
    });

    const created = await supportRequest.create(
      { id: "user-1", username: "maria", email: "maria@menuspoiler.com.br" },
      {
        category: "nonexistent_place",
        place_id: placeId,
        message: "O ponto virou uma farmácia.",
      },
    );

    expect(place.findOneById).toHaveBeenCalledWith(placeId);
    expect(created.id).toBe("req-nonexistent-1");
    const values = database.query.mock.calls[0][0].values;
    expect(values[0]).toBe("nonexistent_place");
    expect(values[7]).toBe(placeId);
    expect(values[8]).toBe("Senhor Empanadas");
    expect(values[9]).toBe("Rua Augusta, 120, Consolação, São Paulo, SP");
    expect(values[10]).toBe(-23.5531);
    expect(values[11]).toBe(-46.6589);
  });

  test("sendResolutionEmail sends tailored notice when contact_email exists", async () => {
    expect(await supportRequest.sendResolutionEmail({ id: "1" })).toBe(false);
    expect(email.send).not.toHaveBeenCalled();

    const sent = await supportRequest.sendResolutionEmail({
      id: "req-1",
      category: "missing_place",
      contact_email: "cliente@menuspoiler.com.br",
      resolved_place_id: "22222222-2222-4222-8222-222222222222",
      resolved_place_name: "Casa da Dona Rosa",
      resolution_note: "Estabelecimento conferido e publicado.",
    });

    expect(sent).toBe(true);
    expect(email.send).toHaveBeenCalledTimes(1);
    const mail = email.send.mock.calls[0][0];
    expect(mail.to).toBe("cliente@menuspoiler.com.br");
    expect(mail.subject).toContain("adicionar local");
    expect(mail.text).toContain("Casa da Dona Rosa");
    expect(mail.text).toContain("Estabelecimento conferido e publicado.");
    expect(mail.html).toContain("#27C4F4");
    expect(mail.html).toContain("Casa da Dona Rosa");
    expect(mail.html).toContain(
      "/cardapio/22222222-2222-4222-8222-222222222222",
    );

    const customSent = await supportRequest.sendResolutionEmail(
      {
        id: "req-2",
        category: "missing_place",
        contact_email: "cliente@menuspoiler.com.br",
        resolved_place_name: "Casa da Dona Rosa",
      },
      {
        subject: "Seu restaurante já está no mapa!",
        text: "Olá! Já cadastramos o restaurante com o cardápio atualizado.",
      },
    );
    expect(customSent).toBe(true);
    const customMail = email.send.mock.calls[1][0];
    expect(customMail.subject).toBe("Seu restaurante já está no mapa!");
    expect(customMail.text).toBe(
      "Olá! Já cadastramos o restaurante com o cardápio atualizado.",
    );
    expect(customMail.html).toContain(
      "Olá! Já cadastramos o restaurante com o cardápio atualizado.",
    );
  });

  test("create validates coordinate pairs and rejects unknown sensitive fields like password", async () => {
    const authUser = {
      id: "user-1",
      username: "maria",
      email: "maria@menuspoiler.com.br",
    };
    await expect(
      supportRequest.create(authUser, {
        category: "missing_place",
        place_name: "Café",
        approximate_address: "Rua X",
        latitude: -23.55,
      }),
    ).rejects.toMatchObject({ statusCode: 400 });

    await expect(
      supportRequest.create(authUser, {
        category: "missing_place",
        place_name: "Café",
        approximate_address: "Rua X",
        latitude: 40.71,
        longitude: -74.0,
      }),
    ).rejects.toMatchObject({ statusCode: 400 });

    await expect(
      supportRequest.create(null, {
        category: "account_help",
        contact_email: "pessoa@exemplo.com",
        message: "Não consigo entrar",
        password: "nao deveria existir",
      }),
    ).rejects.toMatchObject({ statusCode: 400 });

    expect(database.query).not.toHaveBeenCalled();
  });

  test("create requires contact_email for anonymous help requests", async () => {
    await expect(
      supportRequest.create(
        { features: [] },
        {
          category: "account_help",
          account_identifier: "joao",
          subject: "Perdi meu acesso",
          message: "Esqueci meu e-mail",
        },
      ),
    ).rejects.toMatchObject({ statusCode: 400 });

    await expect(
      supportRequest.create(
        { features: [] },
        {
          category: "general_help",
          contact_email: "pessoa@exemplo.com",
          message: "Dúvida sem assunto",
        },
      ),
    ).rejects.toMatchObject({ statusCode: 400 });

    expect(database.query).not.toHaveBeenCalled();
  });

  test("create stores structured missing_place fields in metadata and composes approximate_address", async () => {
    database.query.mockResolvedValue({
      rows: [
        {
          id: "req-structured-1",
          category: "missing_place",
          status: "open",
          place_name: "Cantina da Praça",
          approximate_address:
            "Avenida Paulista, 1500 - Bela Vista - São Paulo/SP - 01310-200",
        },
      ],
    });

    const created = await supportRequest.create(
      {
        id: "user-1",
        username: "maria",
        email: "maria@menuspoiler.com.br",
        features: ["read:session"],
      },
      {
        category: "missing_place",
        place_name: "Cantina da Praça",
        place_category: "italian_restaurant",
        street: "Avenida Paulista",
        number: "1500",
        neighborhood: "Bela Vista",
        locality: "São Paulo",
        region: "SP",
        postcode: "01310-200",
      },
    );

    expect(created.id).toBe("req-structured-1");
    const values = database.query.mock.calls[0][0].values;
    expect(values[9]).toBe(
      "Avenida Paulista, 1500 - Bela Vista - São Paulo/SP - 01310-200",
    );
    expect(JSON.parse(values[12])).toEqual({
      place_details: {
        category: "italian_restaurant",
        street: "Avenida Paulista",
        number: "1500",
        neighborhood: "Bela Vista",
        locality: "São Paulo",
        region: "SP",
        postcode: "01310-200",
      },
    });
  });

  test("updateByAdmin checks place existence before resolving and records resolution", async () => {
    const reqId = "11111111-1111-4111-8111-111111111111";
    const placeId = "22222222-2222-4222-8222-222222222222";
    place.findOneById.mockResolvedValue({ id: placeId, name: "Padaria Sul" });

    database.withTransaction.mockImplementation(async (callback) => {
      const client = {
        query: jest
          .fn()
          .mockResolvedValueOnce({
            rowCount: 1,
            rows: [{ id: reqId, status: "open", resolution_note: null }],
          })
          .mockResolvedValueOnce({
            rowCount: 1,
            rows: [
              {
                id: reqId,
                status: "resolved",
                resolved_place_id: placeId,
              },
            ],
          }),
      };
      return await callback(client);
    });

    database.query.mockResolvedValueOnce({
      rows: [
        {
          id: reqId,
          status: "resolved",
          resolved_place_id: placeId,
          resolved_place_name: "Padaria Sul",
        },
      ],
    });

    const result = await supportRequest.updateByAdmin(
      { id: "admin-1" },
      reqId,
      {
        status: "resolved",
        resolved_place_id: placeId,
        resolution_note: "Local cadastrado.",
      },
    );

    expect(place.findOneById).toHaveBeenCalledWith(placeId);
    expect(result.previous.status).toBe("open");
    expect(result.updated.status).toBe("resolved");
    expect(result.updated.resolved_place_name).toBe("Padaria Sul");
  });

  test("listForAdmin filters pending queue by open and in_progress without excluding active analysis", async () => {
    const counts = { open: 1, in_progress: 1, resolved: 3, archived: 1 };
    const items = [
      { id: "req-1", status: "open" },
      { id: "req-2", status: "in_progress" },
    ];

    database.query
      .mockResolvedValueOnce({ rows: [counts] })
      .mockResolvedValueOnce({ rows: [{ total: 2 }] })
      .mockResolvedValueOnce({ rows: items });

    const result = await supportRequest.listForAdmin({
      status: "pending",
      page: 1,
      limit: 12,
    });

    expect(result).toEqual({
      items,
      total: 2,
      counts,
      page: 1,
      limit: 12,
    });

    const totalCall = database.query.mock.calls[1][0];
    const rowsCall = database.query.mock.calls[2][0];
    expect(totalCall.text).toContain("sr.status IN ('open', 'in_progress')");
    expect(totalCall.values).toEqual([]);
    expect(rowsCall.text).toContain("sr.status IN ('open', 'in_progress')");
    expect(rowsCall.values).toEqual([12, 0]);
  });

  test("listForAdmin keeps explicit status filter and falls back unknown status to all", async () => {
    const counts = { open: 0, in_progress: 0, resolved: 1, archived: 0 };

    database.query
      .mockResolvedValueOnce({ rows: [counts] })
      .mockResolvedValueOnce({ rows: [{ total: 1 }] })
      .mockResolvedValueOnce({ rows: [{ id: "req-3", status: "resolved" }] });

    await supportRequest.listForAdmin({ status: "resolved" });

    expect(database.query.mock.calls[1][0].text).toContain("sr.status = $1");
    expect(database.query.mock.calls[1][0].values).toEqual(["resolved"]);

    database.query.mockClear();
    database.query
      .mockResolvedValueOnce({ rows: [counts] })
      .mockResolvedValueOnce({ rows: [{ total: 1 }] })
      .mockResolvedValueOnce({ rows: [{ id: "req-3", status: "resolved" }] });

    await supportRequest.listForAdmin({ status: "invalid_status" });

    expect(database.query.mock.calls[1][0].text).not.toContain("sr.status =");
    expect(database.query.mock.calls[1][0].values).toEqual([]);
  });

  test("createRecoveryEscalation delegates admin notification only on new non-abuse requests", async () => {
    supportNotification.notifyNewRequest.mockResolvedValue({
      sent: 1,
      failed: 0,
    });

    // 1) Novo chamado escalonado -> notifica admins com source recovery_escalation.
    database.withTransaction.mockImplementationOnce(async (callback) => {
      const client = {
        query: jest
          .fn()
          .mockResolvedValueOnce({ rowCount: 0, rows: [] })
          .mockResolvedValueOnce({
            rows: [
              {
                id: "esc-1",
                category: "account_help",
                contact_email: "novo@menuspoiler.com.br",
                account_identifier: "joao",
                subject: "Recuperação sem acesso ao e-mail",
                metadata: {
                  source: "recovery_without_email",
                  attempt_count: 1,
                },
              },
            ],
          }),
      };
      return await callback(client);
    });

    await supportRequest.createRecoveryEscalation({
      contactEmail: "novo@menuspoiler.com.br",
      accountIdentifier: "joao",
      subject: "Recuperação sem acesso ao e-mail",
      message: "Sem acesso ao e-mail antigo.",
      metadata: {
        source: "recovery_without_email",
        reason: "inconclusive_answers",
      },
    });
    expect(supportNotification.notifyNewRequest).toHaveBeenCalledTimes(1);
    expect(supportNotification.notifyNewRequest).toHaveBeenCalledWith(
      expect.objectContaining({ id: "esc-1" }),
      { source: "recovery_escalation" },
    );

    // 2) Repetição deduplicada nas 24h -> atualiza sem reenviar e-mail aos admins.
    supportNotification.notifyNewRequest.mockClear();
    database.withTransaction.mockImplementationOnce(async (callback) => {
      const client = {
        query: jest
          .fn()
          .mockResolvedValueOnce({
            rowCount: 1,
            rows: [{ id: "esc-1", metadata: { attempt_count: 1 } }],
          })
          .mockResolvedValueOnce({
            rows: [{ id: "esc-1", category: "account_help" }],
          }),
      };
      return await callback(client);
    });

    await supportRequest.createRecoveryEscalation({
      contactEmail: "novo@menuspoiler.com.br",
      accountIdentifier: "joao",
      subject: "Recuperação sem acesso ao e-mail",
      message: "Nova tentativa.",
      metadata: {
        source: "recovery_without_email",
        reason: "inconclusive_answers",
      },
    });
    expect(supportNotification.notifyNewRequest).not.toHaveBeenCalled();

    // 3) Chamado aberto por abuse_rate_limit -> não notifica por e-mail.
    database.withTransaction.mockImplementationOnce(async (callback) => {
      const client = {
        query: jest
          .fn()
          .mockResolvedValueOnce({ rowCount: 0, rows: [] })
          .mockResolvedValueOnce({
            rows: [{ id: "esc-abuse", category: "account_help" }],
          }),
      };
      return await callback(client);
    });

    await supportRequest.createRecoveryEscalation({
      contactEmail: "tentativa@menuspoiler.com.br",
      accountIdentifier: "joao",
      subject: "Recuperação sem acesso ao e-mail (limite atingido)",
      message: "Bloqueado por limite.",
      metadata: {
        source: "recovery_without_email",
        reason: "abuse_rate_limit",
      },
    });
    expect(supportNotification.notifyNewRequest).not.toHaveBeenCalled();
  });
});
