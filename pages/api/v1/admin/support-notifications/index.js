import { createRouter } from "next-connect";
import controller from "infra/controller.js";
import auditLog from "models/auditLog.js";
import supportNotification from "models/supportNotification.js";

const NO_STORE = "no-store, no-cache, max-age=0, must-revalidate";

export default createRouter()
  .use(controller.shareDatabaseConnection)
  .use(controller.injectAnonymousOrUser)
  .get(
    controller.canRequest("admin"),
    controller.canRequest("manage:support"),
    getHandler,
  )
  .put(
    controller.canRequest("admin"),
    controller.canRequest("manage:support"),
    putHandler,
  )
  .handler(controller.errorHandlers);

async function getHandler(request, response) {
  const result = await supportNotification.getForAdminPanel();

  response.setHeader("Cache-Control", NO_STORE);
  return response.status(200).json(result);
}

async function putHandler(request, response) {
  const actor = request.context.user;
  const result = await supportNotification.updateSettings(
    actor,
    request.body ?? {},
  );

  await auditLog.record({
    action: "admin.support_notifications.updated",
    actorUserId: actor.id,
    ip: controller.getClientIp(request),
    metadata: {
      enabled: result.settings.enabled,
      recipient_mode: result.settings.recipient_mode,
      delivery_mode: result.settings.delivery_mode,
      recipients_count: result.resolved_recipients.length,
      categories_count: result.settings.categories.length,
    },
  });

  response.setHeader("Cache-Control", NO_STORE);
  return response.status(200).json(result);
}
