import {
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
});
