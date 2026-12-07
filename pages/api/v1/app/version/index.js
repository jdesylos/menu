import { createRouter } from "next-connect";
import controller from "infra/controller.js";
import appVersion from "models/appVersion.js";

// Metadados públicos de versão publicada e mínima exigida por plataforma para
// aviso de atualização dentro do aplicativo nativo.
export default createRouter().get(getHandler).handler(controller.errorHandlers);

function getHandler(request, response) {
  response.setHeader("Cache-Control", "public, max-age=300, s-maxage=3600");
  return response.status(200).json(appVersion.getAppVersionInfo());
}
