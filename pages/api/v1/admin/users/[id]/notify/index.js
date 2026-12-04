import { createRouter } from "next-connect";
import controller from "infra/controller.js";
import email from "infra/email.js";
import { ValidationError } from "infra/errors.js";
import { renderBrandedEmailHtml } from "lib/emailLayout.js";
import { CONTATO_SUPORTE } from "lib/identidade.js";
import auditLog from "models/auditLog.js";
import authorization from "models/authorization.js";
import supportRequest from "models/supportRequest.js";
import user from "models/user.js";

export default createRouter()
  .use(controller.shareDatabaseConnection)
  .use(controller.injectAnonymousOrUser)
  .post(
    controller.canRequest("admin"),
    controller.canRequest("update:user:others"),
    postHandler,
  )
  .handler(controller.errorHandlers);

function validateRequiredText(raw, { maxLength, label }) {
  if (typeof raw !== "string" || raw.trim().length === 0) {
    throw new ValidationError({
      message: `Informe ${label} antes de enviar.`,
      action: `Preencha ${label} e tente novamente.`,
    });
  }
  const trimmed = raw.trim();
  if (trimmed.length > maxLength) {
    throw new ValidationError({
      message: `O campo "${label}" passa de ${maxLength} caracteres.`,
      action: "Encurte o texto e tente novamente.",
    });
  }
  return trimmed;
}

async function postHandler(request, response) {
  const actor = request.context.user;
  const targetId = request.query.id;
  const body =
    request.body &&
    typeof request.body === "object" &&
    !Array.isArray(request.body)
      ? request.body
      : {};

  if (!user.UUID_PATTERN.test(String(targetId))) {
    await user.findAdminDetailById(targetId);
  }
  const targetUser = await user.findOneById(targetId);

  if (targetUser.deleted_at || !targetUser.email) {
    throw new ValidationError({
      message: "Esta conta não possui e-mail ativo para envio de notificação.",
      action: "Selecione uma conta ativa com e-mail cadastrado.",
    });
  }

  const subject = validateRequiredText(body.subject, {
    maxLength: 200,
    label: "o assunto do e-mail",
  });
  const text = validateRequiredText(body.body, {
    maxLength: 5000,
    label: "a mensagem do e-mail",
  });

  const supportEmail =
    process.env.SUPPORT_CONTACT_EMAIL?.trim() || CONTATO_SUPORTE;
  const badge =
    typeof body.badge === "string" && body.badge.trim()
      ? body.badge.trim().slice(0, 60)
      : "Atendimento de conta";

  await email.send({
    from: `Menu Spoiler <${CONTATO_SUPORTE}>`,
    to: targetUser.email,
    subject,
    text,
    html: renderBrandedEmailHtml({
      badge,
      badgeTone: "blue",
      title: subject,
      text,
      supportEmail,
    }),
  });

  let resolvedRequestId = null;
  if (
    typeof body.support_request_id === "string" &&
    user.UUID_PATTERN.test(body.support_request_id) &&
    authorization.can(actor, "manage:support")
  ) {
    try {
      const { updated } = await supportRequest.updateByAdmin(
        actor,
        body.support_request_id,
        {
          status: "resolved",
          resolution_note: text.slice(0, 2000),
        },
      );
      resolvedRequestId = updated.id;
    } catch {
      // O e-mail já foi enviado; ignora se o chamado já não existir.
    }
  }

  await auditLog.record({
    action: "admin.user_notified",
    actorUserId: actor.id,
    targetUserId: targetUser.id,
    ip: controller.getClientIp(request),
    metadata: {
      subject,
      support_request_id: resolvedRequestId,
    },
  });

  response.setHeader("Cache-Control", "no-store");
  return response.status(200).json({
    email_notified: true,
    support_request_resolved: resolvedRequestId,
  });
}
