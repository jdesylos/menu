import database from "infra/database.js";
import auditLog from "models/auditLog.js";

jest.mock("infra/database.js", () => ({
  __esModule: true,
  default: {
    query: jest.fn(),
  },
}));

describe("models/auditLog.js", () => {
  beforeEach(() => {
    jest.clearAllMocks();
  });

  test("record strips secret keys from metadata before persisting", async () => {
    database.query.mockResolvedValueOnce({ rowCount: 1 });

    await auditLog.record({
      action: "admin.user_email_change_requested",
      actorUserId: "11111111-1111-4111-8111-111111111111",
      targetUserId: "22222222-2222-4222-8222-222222222222",
      ip: "127.0.0.1",
      metadata: {
        mode: "verify",
        new_email: "novo@menuspoiler.com.br",
        token_id: "secret-uuid-token",
        token: "raw-session-token",
        password: "secret-password",
        ip_hash: "deadbeef",
      },
    });

    const persistedJson = JSON.parse(database.query.mock.calls[0][0].values[4]);
    expect(persistedJson).toEqual({
      mode: "verify",
      new_email: "novo@menuspoiler.com.br",
    });
  });

  test("findByUserId strips legacy token_id from stored metadata", async () => {
    const userId = "11111111-1111-4111-8111-111111111111";
    database.query.mockResolvedValueOnce({
      rows: [
        {
          id: "log-1",
          action: "admin.user_email_change_requested",
          metadata: {
            mode: "verify",
            token_id: "33333333-3333-4333-8333-333333333333",
            new_email: "novo@menuspoiler.com.br",
          },
        },
      ],
    });

    const logs = await auditLog.findByUserId(userId);
    expect(logs[0].metadata).toEqual({
      mode: "verify",
      new_email: "novo@menuspoiler.com.br",
    });
  });

  test("findRecentForAdmin restricts account events when admin lacks read:user:admin", async () => {
    const moderator = {
      id: "44444444-4444-4444-8444-444444444444",
      features: ["admin", "manage:place", "manage:support"],
    };

    database.query.mockResolvedValueOnce({
      rows: [
        {
          id: "log-2",
          action: "admin.place.created",
          metadata: { name: "Padaria Sul", token_id: "legacy-secret" },
          actor_username: "moderador",
        },
      ],
    });

    const recent = await auditLog.findRecentForAdmin(moderator, { limit: 8 });
    const sql = database.query.mock.calls[0][0].text;

    expect(sql).toContain("a.action LIKE 'admin.place.%'");
    expect(sql).toContain("a.action LIKE 'admin.support_request.%'");
    expect(sql).toContain("a.action LIKE 'admin.support_notifications.%'");
    expect(sql).not.toContain("a.action LIKE 'admin.user_%'");
    expect(sql).not.toContain("a.action LIKE 'user.%'");
    expect(recent[0].metadata).toEqual({ name: "Padaria Sul" });
  });

  test("findRecentForAdmin includes user audit actions when read:user:admin is granted", async () => {
    const superAdmin = {
      id: "55555555-5555-4555-8555-555555555555",
      features: ["admin", "manage:place", "read:user:admin"],
    };

    database.query.mockResolvedValueOnce({ rows: [] });

    await auditLog.findRecentForAdmin(superAdmin, { limit: 8 });
    const sql = database.query.mock.calls[0][0].text;

    expect(sql).toContain("a.action LIKE 'admin.user_%'");
    expect(sql).toContain("a.action LIKE 'user.%'");
  });
});
