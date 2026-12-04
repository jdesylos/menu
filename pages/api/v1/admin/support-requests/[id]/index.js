import { createRouter } from "next-connect";
import controller from "infra/controller.js";
import { ValidationError } from "infra/errors.js";
import auditLog from "models/auditLog.js";
import authorization from "models/authorization.js";
import supportRequest from "models/supportRequest.js";

export default createRouter()
  .use(controller.shareDatabaseConnection)
  .use(controller.injectAnonymousOrUser)
  .patch(
    controller.canRequest("admin"),
    controller.canRequest("manage:support"),
    patchHandler,
  )
  .handler(controller.errorHandlers);

function validateOptionalEmailField(raw, { maxLength, label }) {
  if (raw === undefined || raw === null) return undefined;
  if (typeof raw !== "string") {
    throw new ValidationError({
      message: `O campo "${label}" precisa ser um texto.`,
      action: "Revise o texto do e-mail e tente novamente.",
    });
  }
  const trimmed = raw.trim();
  if (trimmed.length === 0) return undefined;
  if (trimmed.length > maxLength) {
    throw new ValidationError({
      message: `O campo "${label}" passa de ${maxLength} caracteres.`,
      action: "Encurte o texto do e-mail e tente novamente.",
    });
  }
  return trimmed;
}

async function patchHandler(request, response) {
  const actor = request.context.user;
  const rawBody =
    request.body &&
    typeof request.body === "object" &&
    !Array.isArray(request.body)
      ? request.body
      : {};

  const {
    notify_user: notifyUser,
    email_subject: rawEmailSubject,
    email_body: rawEmailBody,
    ...updateFields
  } = rawBody;

  if (notifyUser !== undefined && typeof notifyUser !== "boolean") {
    throw new ValidationError({
      message: 'O campo "notify_user" precisa ser verdadeiro ou falso.',
      action: "Envie true ou false para controlar o envio de e-mail.",
    });
  }

  const emailSubject = validateOptionalEmailField(rawEmailSubject, {
    maxLength: 200,
    label: "assunto do e-mail",
  });
  const emailBody = validateOptionalEmailField(rawEmailBody, {
    maxLength: 5000,
    label: "mensagem do e-mail",
  });

  const { previous, updated } = await supportRequest.updateByAdmin(
    actor,
    request.query.id,
    updateFields,
  );

  const shouldNotify =
    Boolean(updated.contact_email) &&
    (notifyUser === true ||
      (notifyUser !== false &&
        previous.status !== "resolved" &&
        updated.status === "resolved"));

  let emailNotified = false;
  let emailError = false;

  if (shouldNotify) {
    try {
      emailNotified = await supportRequest.sendResolutionEmail(updated, {
        subject: emailSubject,
        text: emailBody,
      });
    } catch (error) {
      emailError = true;
      console.error({
        name: "SupportResolutionEmailError",
        requestId: updated.id,
        underlyingErrorName: error?.name,
      });
    }
  }

  await auditLog.record({
    action: "admin.support_request.updated",
    actorUserId: actor.id,
    targetUserId: updated.user_id || null,
    ip: controller.getClientIp(request),
    metadata: {
      request_id: updated.id,
      category: updated.category,
      place_name:
        updated.resolved_place_name ||
        updated.reported_place_name ||
        updated.place_name ||
        null,
      from_status: previous.status,
      to_status: updated.status,
      resolved_place_id: updated.resolved_place_id,
      email_notified: emailNotified,
    },
  });

  response.setHeader("Cache-Control", "no-store");
  return response.status(200).json({
    ...authorization.filterOutput(actor, "read:support_request", updated),
    email_notified: emailNotified,
    email_error: emailError,
  });
}
