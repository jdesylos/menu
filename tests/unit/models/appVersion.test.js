import appVersion from "models/appVersion.js";

describe("models/appVersion.js", () => {
  const ENV_KEYS = [
    "APP_ANDROID_LATEST_VERSION",
    "APP_ANDROID_MIN_VERSION",
    "APP_ANDROID_STORE_URL",
    "APP_IOS_LATEST_VERSION",
    "APP_IOS_MIN_VERSION",
    "APP_IOS_STORE_URL",
  ];

  beforeEach(() => {
    for (const key of ENV_KEYS) {
      delete process.env[key];
    }
  });

  test("returns default store URLs and fallback semantic versions", () => {
    expect(appVersion.getAppVersionInfo()).toEqual({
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

  test("applies valid env overrides and normalizes optional v prefix", () => {
    process.env.APP_ANDROID_LATEST_VERSION = "v0.2.0";
    process.env.APP_ANDROID_MIN_VERSION = "0.1.5";
    process.env.APP_ANDROID_STORE_URL =
      "market://details?id=com.menuspoiler.app";
    process.env.APP_IOS_LATEST_VERSION = "0.3.1";
    process.env.APP_IOS_MIN_VERSION = "0.2.0";
    process.env.APP_IOS_STORE_URL =
      "itms-apps://apps.apple.com/app/id6825827914";

    expect(appVersion.getAppVersionInfo()).toEqual({
      android: {
        latest_version: "0.2.0",
        min_version: "0.1.5",
        store_url: "market://details?id=com.menuspoiler.app",
      },
      ios: {
        latest_version: "0.3.1",
        min_version: "0.2.0",
        store_url: "itms-apps://apps.apple.com/app/id6825827914",
      },
    });
  });

  test("ignores invalid version or store URL and clamps latest to min when needed", () => {
    process.env.APP_ANDROID_LATEST_VERSION = "invalid";
    process.env.APP_ANDROID_MIN_VERSION = "0.4.0";
    process.env.APP_ANDROID_STORE_URL = "javascript:alert(1)";

    const info = appVersion.getAppVersionInfo();
    expect(info.android).toEqual({
      latest_version: "0.4.0",
      min_version: "0.4.0",
      store_url:
        "https://play.google.com/store/apps/details?id=com.menuspoiler.app",
    });
  });
});
