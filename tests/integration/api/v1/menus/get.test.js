import orchestrator from "tests/orchestrator.js";
import webserver from "infra/webserver.js";
import database from "infra/database.js";

beforeAll(async () => {
  await orchestrator.waitForAllServices();
  await orchestrator.clearDatabase();
  await orchestrator.runPendingMigrations();
});

async function createPlace(name) {
  const result = await database.query({
    text: `
      INSERT INTO places (source, source_id, name, latitude, longitude)
      VALUES ('overture', $1, $1, -23.5505, -46.6333)
      RETURNING id
    ;`,
    values: [name],
  });
  return result.rows[0].id;
}

async function sessionForActivatedUser() {
  const created = await orchestrator.createUser();
  const activated = await orchestrator.activateUser(created);
  return await orchestrator.createSession(activated);
}

async function send(placeId, itemName, sessionObject) {
  const response = await fetch(`${webserver.origin}/api/v1/menus`, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Cookie: `session_id=${sessionObject.token}`,
    },
    body: JSON.stringify({
      place_id: placeId,
      currency: "BRL",
      sections: [
        { title: "Pratos", items: [{ name: itemName, price_cents: 3500 }] },
      ],
    }),
  });
  expect(response.status).toBe(201);
  return await response.json();
}

async function read(placeId, sessionObject) {
  const response = await fetch(
    `${webserver.origin}/api/v1/menus?place_id=${encodeURIComponent(placeId)}`,
    sessionObject
      ? { headers: { Cookie: `session_id=${sessionObject.token}` } }
      : undefined,
  );
  return {
    status: response.status,
    cacheControl: response.headers.get("cache-control"),
    vercelCdnCacheControl: response.headers.get("vercel-cdn-cache-control"),
    vercelCacheTag: response.headers.get("vercel-cache-tag"),
    vary: response.headers.get("vary"),
    body: await response.json(),
  };
}

describe("GET /api/v1/menus", () => {
  describe("Anonymous user", () => {
    test("With a place that has a menu", async () => {
      const placeId = await createPlace("Bar com Cardápio");
      const sessionObject = await sessionForActivatedUser();
      const sent = await send(placeId, "Parmegiana", sessionObject);

      const {
        status,
        body,
        cacheControl,
        vercelCdnCacheControl,
        vercelCacheTag,
        vary,
      } = await read(placeId);

      expect(status).toBe(200);
      expect(body).toEqual({
        id: sent.id,
        place_id: placeId,
        place_name: "Bar com Cardápio",
        currency: "BRL",
        created_at: sent.created_at,
        sections: [
          {
            title: "Pratos",
            items: [
              {
                id: sent.sections[0].items[0].id,
                name: "Parmegiana",
                ingredients: null,
                price_cents: 3500,
              },
            ],
          },
        ],
        can_edit: false,
        place_location: { latitude: -23.5505, longitude: -46.6333 },
      });
      // Quem acabou de mandar espera ver o que mandou no aparelho; anônimos
      // recebem cache na borda da Vercel por etiqueta.
      expect(cacheControl).toContain("no-store");
      expect(vary.split(",").map((header) => header.trim())).toContain(
        "Cookie",
      );
      expect(vercelCdnCacheControl).toContain("s-maxage");
      expect(vercelCacheTag).toBe(`menu-${placeId}`);
    });

    // Cada envio é um cardápio novo, e o que vale é o mais recente. O mais
    // velho entra direto no banco, com a data no passado; a troca pela rota
    // é do post.test.js.
    test("With a place that received two menus", async () => {
      const placeId = await createPlace("Bar que Mudou o Cardápio");
      const sessionObject = await sessionForActivatedUser();
      const newest = await send(placeId, "Prato novo", sessionObject);
      await orchestrator.insertMenu({
        placeId,
        userId: sessionObject.user_id,
        itemNames: ["Prato antigo"],
        createdAt: new Date(Date.now() - 24 * 60 * 60 * 1000),
      });

      const { status, body } = await read(placeId);

      expect(status).toBe(200);
      expect(body.id).toBe(newest.id);
      expect(body.sections[0].items[0].name).toBe("Prato novo");

      // O anterior continua guardado: é o registro de quem mandou o quê.
      const stored = await database.query({
        text: "SELECT count(*)::int AS total FROM menus WHERE place_id = $1;",
        values: [placeId],
      });
      expect(stored.rows[0].total).toBe(2);
    });

    test("With a place that has no menu", async () => {
      const placeId = await createPlace("Bar sem Cardápio");

      const { status, body } = await read(placeId);

      expect(status).toBe(404);
      expect(body.message).toBe("Este lugar ainda não tem cardápio.");
    });

    test("With a place that does not exist", async () => {
      const { status, body } = await read(
        "7c9a0e52-6f0f-4b3e-9d57-3f6d1a2b4c5d",
      );

      expect(status).toBe(404);
      expect(body.message).toBe("O lugar informado não foi encontrado.");
    });

    test("Without a place", async () => {
      const response = await fetch(`${webserver.origin}/api/v1/menus`);

      expect(response.status).toBe(404);
    });
  });

  // Quem mandou pode mudar o texto de onde estiver; quem não mandou, não —
  // ver `menu.canEditText`. É o que o aplicativo pergunta para mostrar o
  // botão de editar.
  describe("Default user", () => {
    test("Who sent the menu", async () => {
      const placeId = await createPlace("Bar de Quem Mandou");
      const sessionObject = await sessionForActivatedUser();
      await send(placeId, "Bife a cavalo", sessionObject);

      const { status, body, vercelCdnCacheControl } = await read(
        placeId,
        sessionObject,
      );

      expect(status).toBe(200);
      expect(body.can_edit).toBe(true);
      expect(vercelCdnCacheControl).toBeNull();
    });

    test("Who did not send the menu", async () => {
      const placeId = await createPlace("Bar de Outra Conta");
      await send(placeId, "Picadinho", await sessionForActivatedUser());

      const { status, body } = await read(
        placeId,
        await sessionForActivatedUser(),
      );

      expect(status).toBe(200);
      expect(body.can_edit).toBe(false);
    });

    // O mais recente é o que vale, e é dele que se pergunta: quem mandou um
    // cardápio antigo do lugar não edita o de outra pessoa.
    test("Who sent an older menu of the place", async () => {
      const placeId = await createPlace("Bar do Cardápio Antigo");
      const older = await sessionForActivatedUser();
      await send(placeId, "Prato novo", await sessionForActivatedUser());
      await orchestrator.insertMenu({
        placeId,
        userId: older.user_id,
        itemNames: ["Prato antigo"],
        createdAt: new Date(Date.now() - 24 * 60 * 60 * 1000),
      });

      const { body } = await read(placeId, older);

      expect(body.can_edit).toBe(false);
    });

    test("Admin reading another user's menu", async () => {
      const placeId = await createPlace("Bar Editado por Admin");
      await send(placeId, "Virado", await sessionForActivatedUser());

      const created = await orchestrator.createUser();
      const activated = await orchestrator.activateUser(created);
      const admin = await orchestrator.addFeaturesToUser(activated, [
        "manage:menu",
      ]);
      const adminSession = await orchestrator.createSession(admin);

      const { status, body } = await read(placeId, adminSession);

      expect(status).toBe(200);
      expect(body.can_edit).toBe(true);
    });
  });
});
