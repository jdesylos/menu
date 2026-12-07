import route from "pages/api/v1/app/version/index.js";

function createResponse() {
  const res = {
    statusCode: null,
    body: null,
    headers: {},
    status(code) {
      res.statusCode = code;
      return res;
    },
    json(payload) {
      res.body = payload;
      return res;
    },
    setHeader(name, value) {
      res.headers[name] = value;
    },
    end() {
      return res;
    },
  };
  return res;
}

describe("GET /api/v1/app/version", () => {
  test("returns version metadata with public cache headers", async () => {
    const req = {
      method: "GET",
      url: "/api/v1/app/version",
      headers: {},
    };
    const res = createResponse();

    await route(req, res);

    expect(res.statusCode).toBe(200);
    expect(res.headers["Cache-Control"]).toBe(
      "public, max-age=300, s-maxage=3600",
    );
    expect(res.body).toEqual({
      android: {
        latest_version: "0.1.5",
        min_version: "0.1.0",
        store_url:
          "https://play.google.com/store/apps/details?id=com.menuspoiler.app",
      },
      ios: {
        latest_version: "0.1.5",
        min_version: "0.1.0",
        store_url: "https://apps.apple.com/br/app/menu-spoiler/id6825827914",
      },
    });
  });

  test("rejects unsupported methods with 405", async () => {
    const req = {
      method: "POST",
      url: "/api/v1/app/version",
      headers: {},
    };
    const res = createResponse();

    await route(req, res);

    expect(res.statusCode).toBe(405);
    expect(res.body.name).toBe("MethodNotAllowedError");
  });
});
