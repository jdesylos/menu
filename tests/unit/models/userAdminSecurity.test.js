import database from "infra/database.js";
import user from "models/user.js";

jest.mock("infra/database.js", () => ({
  __esModule: true,
  default: {
    query: jest.fn(),
  },
}));

describe("models/user.js .findAdminDetailById() data minimization", () => {
  beforeEach(() => {
    jest.clearAllMocks();
  });

  test("never selects password or email-change bearer token id for frontend serialization", async () => {
    const userId = "66b9ca10-2787-4101-87ea-820acb6d11f9";

    database.query
      .mockResolvedValueOnce({
        rowCount: 1,
        rows: [
          {
            id: userId,
            username: "maria_cliente",
            email: "maria@menuspoiler.local",
            features: ["create:session"],
            created_at: "2026-12-04T09:00:00.000Z",
            updated_at: "2026-12-04T09:00:00.000Z",
            deleted_at: null,
          },
        ],
      })
      .mockResolvedValueOnce({ rows: [] })
      .mockResolvedValueOnce({ rows: [] })
      .mockResolvedValueOnce({
        rows: [
          {
            id: "audit-1",
            action: "admin.user_email_change_requested",
            metadata: {
              mode: "verify",
              token_id: "99999999-9999-4999-8999-999999999999",
              new_email: "novo@menuspoiler.local",
            },
          },
        ],
      })
      .mockResolvedValueOnce({
        rows: [
          {
            new_email: "novo@menuspoiler.local",
            expires_at: "2026-12-05T09:00:00.000Z",
            created_at: "2026-12-04T09:00:00.000Z",
          },
        ],
      });

    const detail = await user.findAdminDetailById(userId);

    const userSelectSql = database.query.mock.calls[0][0].text;
    const pendingEmailSql = database.query.mock.calls[4][0].text;

    expect(userSelectSql).not.toMatch(/\bpassword\b/i);
    expect(pendingEmailSql).toContain(
      "FROM\n            user_email_change_tokens",
    );
    expect(pendingEmailSql).not.toMatch(/SELECT[\s\S]*\bid\b[\s\S]*FROM/i);

    expect(detail.password).toBeUndefined();
    expect(detail.pending_email_change).toEqual({
      new_email: "novo@menuspoiler.local",
      expires_at: "2026-12-05T09:00:00.000Z",
      created_at: "2026-12-04T09:00:00.000Z",
    });
    expect(detail.pending_email_change.id).toBeUndefined();
    expect(detail.audit_logs[0].metadata.token_id).toBeUndefined();
  });
});
