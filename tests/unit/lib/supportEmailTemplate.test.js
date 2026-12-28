import {
  buildAdminNewRequestEmailContent,
  buildPlaceActionEmail,
  buildResolutionEmailContent,
  buildResolutionNoteSuggestion,
  buildUserActionEmail,
} from "lib/supportEmailTemplate.js";

describe("lib/supportEmailTemplate.js", () => {
  test("builds note suggestions per category", () => {
    expect(
      buildResolutionNoteSuggestion({ category: "nonexistent_place" }),
    ).toContain("ocultado do mapa");
    expect(
      buildResolutionNoteSuggestion({ category: "account_help" }),
    ).toContain("conta");
    expect(
      buildResolutionNoteSuggestion({ category: "missing_place" }),
    ).toContain("adicionado ao mapa");
  });

  test("builds place action emails cleanly", () => {
    const hiddenMail = buildPlaceActionEmail({
      action: "hide",
      placeName: "Lanchonete Ponto Antigo",
    });
    expect(hiddenMail.subject).toContain("Lanchonete Ponto Antigo");
    expect(hiddenMail.text).toContain("removeu o estabelecimento do mapa");

    const restoredMail = buildPlaceActionEmail({
      action: "restore",
      placeName: "Bistrô da Praça",
    });
    expect(restoredMail.subject).toContain("voltou ao mapa");
  });

  test("builds user account action emails without leaking usernames in greetings", () => {
    const emailNotice = buildUserActionEmail({
      action: "change_email",
      details: { mode: "immediate" },
    });
    expect(emailNotice.subject).toContain("e-mail");
    expect(emailNotice.text).toContain("Olá!");

    const eraseNotice = buildUserActionEmail({ action: "erase" });
    expect(eraseNotice.subject).toContain("excluída");
    expect(eraseNotice.text).toContain("encerramento das sessões");

    const resNotice = buildResolutionEmailContent({
      category: "account_help",
      resolution_note: "E-mail atualizado conforme pedido.",
    });
    expect(resNotice.text).toContain("Retorno da equipe:");
    expect(resNotice.text).toContain("E-mail atualizado conforme pedido.");
  });

  test("builds admin notification emails for all request categories and sanitizes subject newlines", () => {
    const missing = buildAdminNewRequestEmailContent(
      {
        id: "11111111-1111-4111-8111-111111111111",
        category: "missing_place",
        place_name: "Padaria Estrela\r\nInjetada",
        approximate_address: "Rua das Flores, 120 - Centro",
        latitude: -23.55052,
        longitude: -46.63331,
        contact_name: "ana",
        contact_email: "ana@menuspoiler.com.br",
        message: "Funciona todos os dias.",
      },
      { origin: "http://localhost:3000/" },
    );

    expect(missing.subject).toBe(
      "Nova solicitação (Adicionar local): Padaria Estrela Injetada — Painel Menu Spoiler",
    );
    expect(missing.subject).not.toMatch(/[\r\n]/);
    expect(missing.badge).toBe("Nova solicitação • Adicionar local");
    expect(missing.cta).toEqual({
      label: "Abrir solicitações no painel",
      url: "http://localhost:3000/admin#solicitacoes",
    });
    expect(missing.highlight).toMatchObject({
      label: "Local solicitado",
      name: "Padaria Estrela\r\nInjetada",
    });
    expect(missing.text).toContain("ana <ana@menuspoiler.com.br>");
    expect(missing.text).toContain("Rua das Flores, 120 - Centro");
    expect(missing.text).toContain("-23.55052, -46.63331");
    expect(missing.text).toContain("Funciona todos os dias.");
    expect(missing.text).toContain("http://localhost:3000/admin#solicitacoes");

    const nonexistent = buildAdminNewRequestEmailContent(
      {
        id: "22222222-2222-4222-8222-222222222222",
        category: "nonexistent_place",
        place_id: "33333333-3333-4333-8333-333333333333",
        place_name: "Bar Antigo",
      },
      { origin: "https://menuspoiler.com.br" },
    );
    expect(nonexistent.highlight).toMatchObject({
      url: "https://menuspoiler.com.br/admin/estabelecimentos/33333333-3333-4333-8333-333333333333",
    });

    const escalated = buildAdminNewRequestEmailContent({
      category: "account_help",
      account_identifier: "usuario_sem_email",
      contact_email: "novo@menuspoiler.com.br",
      subject: "Recuperação sem acesso ao e-mail",
      metadata: { source: "recovery_without_email" },
    });
    expect(escalated.subject).toContain("Ajuda de conta");
    expect(escalated.text).toContain("usuario_sem_email");
    expect(escalated.text).toContain(
      "Triagem automática de recuperação sem e-mail",
    );
  });
});
