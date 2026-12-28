import database from "infra/database.js";
import email from "infra/email.js";
import supportNotification from "models/supportNotification.js";

jest.mock("infra/database.js", () => ({
  query: jest.fn(),
}));

jest.mock("infra/email.js", () => ({
  send: jest.fn(),
}));

const ADMIN_A = {
  id: "11111111-1111-4111-8111-111111111111",
  username: "admin_suporte",
  email: "AdminSuporte@menuspoiler.com.br",
  has_manage_support: true,
};

const ADMIN_B = {
  id: "22222222-2222-4222-8222-222222222222",
  username: "admin_mapa",
  email: "admin.mapa@menuspoiler.com.br",
  has_manage_support: false,
};

describe("models/supportNotification.js", () => {
  beforeEach(() => {
    jest.clearAllMocks();
  });

  test("resolveRecipientEmails handles all recipient modes and deduplicates case-insensitively", () => {
    const accounts = [ADMIN_A, ADMIN_B];

    expect(
      supportNotification.resolveRecipientEmails(
        {
          recipient_mode: "support_admins",
          extra_emails: ["adminsuporte@menuspoiler.com.br", "extra@menu.com"],
        },
        accounts,
      ),
    ).toEqual(["AdminSuporte@menuspoiler.com.br", "extra@menu.com"]);

    expect(
      supportNotification.resolveRecipientEmails(
        { recipient_mode: "all_admins", extra_emails: [] },
        accounts,
      ),
    ).toEqual([
      "AdminSuporte@menuspoiler.com.br",
      "admin.mapa@menuspoiler.com.br",
    ]);

    expect(
      supportNotification.resolveRecipientEmails(
        {
          recipient_mode: "selected_admins",
          selected_user_ids: [ADMIN_B.id],
          extra_emails: ["plantao@menuspoiler.com.br"],
        },
        accounts,
      ),
    ).toEqual(["admin.mapa@menuspoiler.com.br", "plantao@menuspoiler.com.br"]);

    expect(
      supportNotification.resolveRecipientEmails(
        {
          recipient_mode: "custom_only",
          selected_user_ids: [ADMIN_A.id],
          extra_emails: ["caixa@menuspoiler.com.br"],
        },
        accounts,
      ),
    ).toEqual(["caixa@menuspoiler.com.br"]);
  });

  test("getSettings falls back to defaults if migration table does not exist yet (42P01) and rethrows other DB errors", async () => {
    const missingTableErr = new Error("Erro na conexão com Banco ou na Query.");
    missingTableErr.cause = { code: "42P01" };
    database.query.mockRejectedValueOnce(missingTableErr);

    const fallback = await supportNotification.getSettings();
    expect(fallback).toMatchObject({
      enabled: true,
      recipient_mode: "support_admins",
      delivery_mode: "individual",
    });

    const otherErr = new Error("Connection refused");
    otherErr.cause = { code: "ECONNREFUSED" };
    database.query.mockRejectedValueOnce(otherErr);

    await expect(supportNotification.getSettings()).rejects.toThrow(
      "Connection refused",
    );
  });

  test("updateSettings validates fields, rejects empty active recipient rules, and persists settings", async () => {
    // getSettings inicial sem linha no banco -> usa defaults.
    database.query.mockResolvedValue({ rows: [] });

    await expect(
      supportNotification.updateSettings(
        { id: ADMIN_A.id },
        { unknown_field: true },
      ),
    ).rejects.toMatchObject({ statusCode: 400 });

    await expect(
      supportNotification.updateSettings(
        { id: ADMIN_A.id },
        {
          enabled: true,
          recipient_mode: "selected_admins",
          selected_user_ids: [],
        },
      ),
    ).rejects.toMatchObject({ statusCode: 400 });

    await expect(
      supportNotification.updateSettings(
        { id: ADMIN_A.id },
        { enabled: true, recipient_mode: "custom_only", extra_emails: "" },
      ),
    ).rejects.toMatchObject({ statusCode: 400 });

    await expect(
      supportNotification.updateSettings(
        { id: ADMIN_A.id },
        { extra_emails: "email-invalido" },
      ),
    ).rejects.toMatchObject({ statusCode: 400 });

    database.query.mockReset();
    database.query
      // 1) getSettings atual
      .mockResolvedValueOnce({ rows: [] })
      // 2) INSERT ... ON CONFLICT
      .mockResolvedValueOnce({ rows: [] })
      // 3) getForAdminPanel -> getSettings
      .mockResolvedValueOnce({
        rows: [
          {
            enabled: true,
            recipient_mode: "selected_admins",
            selected_user_ids: [ADMIN_B.id],
            extra_emails: ["atendimento@menuspoiler.com.br"],
            delivery_mode: "bcc",
            categories: ["missing_place", "general_help"],
            notify_direct_requests: true,
            notify_recovery_escalation: false,
            updated_by: ADMIN_A.id,
            updated_by_username: ADMIN_A.username,
          },
        ],
      })
      // 4) getForAdminPanel -> listEligibleAdminAccounts
      .mockResolvedValueOnce({ rows: [ADMIN_A, ADMIN_B] });

    const saved = await supportNotification.updateSettings(
      { id: ADMIN_A.id },
      {
        enabled: true,
        recipient_mode: "selected_admins",
        selected_user_ids: [ADMIN_B.id],
        extra_emails:
          "atendimento@menuspoiler.com.br, ATENDIMENTO@menuspoiler.com.br",
        delivery_mode: "bcc",
        categories: ["missing_place", "general_help"],
        notify_direct_requests: true,
        notify_recovery_escalation: false,
      },
    );

    expect(saved.settings.delivery_mode).toBe("bcc");
    expect(saved.settings.extra_emails).toEqual([
      "atendimento@menuspoiler.com.br",
    ]);
    expect(saved.resolved_recipients).toEqual([
      "admin.mapa@menuspoiler.com.br",
      "atendimento@menuspoiler.com.br",
    ]);
  });

  test("notifyNewRequest respects enabled/category/source filters and supports individual, bcc, and to_list modes", async () => {
    const sampleRequest = {
      id: "req-1",
      category: "missing_place",
      place_name: "Café Aurora",
      approximate_address: "Rua Central, 10",
    };

    // 1) Desativado -> não envia.
    database.query.mockResolvedValueOnce({
      rows: [{ enabled: false }],
    });
    expect(await supportNotification.notifyNewRequest(sampleRequest)).toEqual({
      sent: 0,
      failed: 0,
    });
    expect(email.send).not.toHaveBeenCalled();

    // 2) Categoria não selecionada -> não envia.
    database.query.mockResolvedValueOnce({
      rows: [{ enabled: true, categories: ["account_help"] }],
    });
    expect(await supportNotification.notifyNewRequest(sampleRequest)).toEqual({
      sent: 0,
      failed: 0,
    });
    expect(email.send).not.toHaveBeenCalled();

    // 3) Origem recovery_escalation desmarcada -> não envia.
    database.query.mockResolvedValueOnce({
      rows: [
        {
          enabled: true,
          categories: ["account_help"],
          notify_recovery_escalation: false,
        },
      ],
    });
    expect(
      await supportNotification.notifyNewRequest(
        { id: "req-2", category: "account_help" },
        { source: "recovery_escalation" },
      ),
    ).toEqual({ sent: 0, failed: 0 });
    expect(email.send).not.toHaveBeenCalled();

    // 4) Modo individual com falha parcial isolada.
    const consoleSpy = jest
      .spyOn(console, "error")
      .mockImplementation(() => {});

    database.query
      .mockResolvedValueOnce({
        rows: [
          {
            enabled: true,
            recipient_mode: "all_admins",
            delivery_mode: "individual",
            categories: ["missing_place"],
          },
        ],
      })
      .mockResolvedValueOnce({ rows: [ADMIN_A, ADMIN_B] });

    email.send
      .mockResolvedValueOnce(undefined)
      .mockRejectedValueOnce(new Error("SMTP error"));

    const individualOutcome =
      await supportNotification.notifyNewRequest(sampleRequest);
    expect(individualOutcome).toEqual({ sent: 1, failed: 1 });
    expect(email.send).toHaveBeenCalledTimes(2);
    expect(email.send.mock.calls[0][0].to).toBe(ADMIN_A.email);
    expect(email.send.mock.calls[1][0].to).toBe(ADMIN_B.email);

    // 5) Modo BCC (disparo único oculto).
    email.send.mockReset();
    email.send.mockResolvedValueOnce(undefined);
    database.query
      .mockResolvedValueOnce({
        rows: [
          {
            enabled: true,
            recipient_mode: "all_admins",
            delivery_mode: "bcc",
            categories: ["missing_place"],
          },
        ],
      })
      .mockResolvedValueOnce({ rows: [ADMIN_A, ADMIN_B] });

    const bccOutcome =
      await supportNotification.notifyNewRequest(sampleRequest);
    expect(bccOutcome).toEqual({ sent: 2, failed: 0 });
    expect(email.send).toHaveBeenCalledTimes(1);
    expect(email.send.mock.calls[0][0].bcc).toEqual([
      ADMIN_A.email,
      ADMIN_B.email,
    ]);
    expect(email.send.mock.calls[0][0].to).toBeUndefined();

    // 6) Modo to_list (disparo único visível em grupo).
    email.send.mockReset();
    email.send.mockResolvedValueOnce(undefined);
    database.query.mockResolvedValueOnce({
      rows: [
        {
          enabled: true,
          recipient_mode: "custom_only",
          extra_emails: ["a@menuspoiler.com.br", "b@menuspoiler.com.br"],
          delivery_mode: "to_list",
          categories: ["missing_place"],
        },
      ],
    });

    const listOutcome =
      await supportNotification.notifyNewRequest(sampleRequest);
    expect(listOutcome).toEqual({ sent: 2, failed: 0 });
    expect(email.send).toHaveBeenCalledTimes(1);
    expect(email.send.mock.calls[0][0].to).toEqual([
      "a@menuspoiler.com.br",
      "b@menuspoiler.com.br",
    ]);

    consoleSpy.mockRestore();
  });
});
