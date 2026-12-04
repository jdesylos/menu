import { createRouter } from "next-connect";
import controller from "infra/controller.js";
import { geocodeAddress } from "lib/geocode.js";

export default createRouter()
  .use(controller.shareDatabaseConnection)
  .use(controller.injectAnonymousOrUser)
  .post(
    controller.canRequest("admin"),
    controller.canRequest("manage:place"),
    controller.rateLimit({
      key: "admin-geocode",
      limit: 60,
      windowMs: 60 * 1000,
    }),
    postHandler,
  )
  .handler(controller.errorHandlers);

async function postHandler(request, response) {
  const result = await geocodeAddress(request.body);
  response.setHeader("Cache-Control", "no-store");
  return response.status(200).json(result);
}
