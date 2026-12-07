import orchestrator from "tests/orchestrator.js";
import webserver from "infra/webserver.js";

beforeAll(async () => {
  await orchestrator.waitForAllServices();
});

describe("GET /api/v1/app/version", () => {
  test("exposes published and minimum app versions per platform", async () => {
    const response = await fetch(`${webserver.origin}/api/v1/app/version`);
    expect(response.status).toBe(200);

    const body = await response.json();
    expect(body.android).toEqual({
      latest_version: expect.stringMatching(/^\d+\.\d+\.\d+$/),
      min_version: expect.stringMatching(/^\d+\.\d+\.\d+$/),
      store_url:
        "https://play.google.com/store/apps/details?id=com.menuspoiler.app",
    });
    expect(body.ios).toEqual({
      latest_version: expect.stringMatching(/^\d+\.\d+\.\d+$/),
      min_version: expect.stringMatching(/^\d+\.\d+\.\d+$/),
      store_url: "https://apps.apple.com/br/app/menu-spoiler/id6825827914",
    });
  });
});
