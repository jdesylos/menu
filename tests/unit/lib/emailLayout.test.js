import { renderBrandedEmailHtml } from "lib/emailLayout.js";

describe("lib/emailLayout.js", () => {
  test("renders branded HTML with Menu Spoiler colors, logo, badge, CTA, and highlight", () => {
    const html = renderBrandedEmailHtml({
      badge: "Local adicionado",
      badgeTone: "green",
      title: "Sua solicitação foi atendida",
      text: "Olá! Já cadastramos o restaurante.\n\nRetorno da equipe:\nConfira no mapa.",
      highlight: {
        label: "Estabelecimento no mapa",
        name: "Pizzaria Forno da Vila",
        description: "Já disponível no aplicativo.",
        url: "http://localhost:3000/cardapio/123",
        linkLabel: "Abrir no Menu Spoiler",
      },
      cta: {
        label: "Confirmar ação",
        url: "http://localhost:3000/cadastro/ativar/abc",
      },
    });

    expect(html).toContain("#27C4F4");
    expect(html).toContain("/logo-menu-spoiler.png");
    expect(html).toContain("Local adicionado");
    expect(html).toContain("Pizzaria Forno da Vila");
    expect(html).toContain("Confirmar ação");
    expect(html).toContain("Retorno da equipe");
    expect(html).toContain("Confira no mapa.");
    expect(html).toContain("contato@menuspoiler.com.br");
  });

  test("escapes HTML in user/admin text and rejects non-http URLs", () => {
    const html = renderBrandedEmailHtml({
      badge: "<script>alert(1)</script>",
      title: 'Teste "XSS" & segurança',
      text: "Mensagem com <img src=x onerror=alert(1)> dentro.",
      cta: {
        label: "Clique",
        url: "javascript:alert(1)",
      },
      highlight: {
        name: "<b>Local</b>",
        url: "javascript:evil()",
        linkLabel: "Abrir",
      },
    });

    expect(html).not.toContain("<script>");
    expect(html).not.toContain("<img src=x");
    expect(html).not.toContain("javascript:");
    expect(html).toContain("&lt;script&gt;alert(1)&lt;/script&gt;");
    expect(html).toContain("Teste &quot;XSS&quot; &amp; segurança");
    expect(html).toContain("&lt;b&gt;Local&lt;/b&gt;");
  });
});
