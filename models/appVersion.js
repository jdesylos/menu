import { LOJAS } from "lib/identidade.js";

const SEMVER_PATTERN = /^(\d+)\.(\d+)\.(\d+)$/;
const ALLOWED_SCHEMES = ["https://", "http://", "market://", "itms-apps://"];

function defaultStoreUrl(storeId) {
  return LOJAS.find((store) => store.id === storeId)?.url || "";
}

const DEFAULTS = {
  android: {
    latestVersion: "0.1.5",
    minVersion: "0.1.0",
    storeUrl: defaultStoreUrl("google"),
  },
  ios: {
    latestVersion: "0.1.5",
    minVersion: "0.1.0",
    storeUrl: defaultStoreUrl("apple"),
  },
};

function parseSemver(raw) {
  if (typeof raw !== "string") return null;
  const cleaned = raw.trim().replace(/^v/i, "");
  const match = SEMVER_PATTERN.exec(cleaned);
  if (!match) return null;
  return match.slice(1, 4).map((part) => Number(part));
}

function compareSemver(a, b) {
  for (let i = 0; i < 3; i += 1) {
    if (a[i] !== b[i]) {
      return a[i] - b[i];
    }
  }
  return 0;
}

function resolveVersion(raw, fallback) {
  const parsed = parseSemver(raw);
  if (!parsed) return fallback;
  return parsed.join(".");
}

function resolveStoreUrl(raw, fallback) {
  if (typeof raw !== "string") return fallback;
  const trimmed = raw.trim();
  if (!trimmed) return fallback;
  const lower = trimmed.toLowerCase();
  if (!ALLOWED_SCHEMES.some((scheme) => lower.startsWith(scheme))) {
    return fallback;
  }
  return trimmed;
}

function resolvePlatformVersion({ latestEnv, minEnv, storeUrlEnv }, defaults) {
  const minVersion = resolveVersion(minEnv, defaults.minVersion);
  let latestVersion = resolveVersion(latestEnv, defaults.latestVersion);

  const parsedMin = parseSemver(minVersion);
  const parsedLatest = parseSemver(latestVersion);
  if (parsedMin && parsedLatest && compareSemver(parsedLatest, parsedMin) < 0) {
    latestVersion = minVersion;
  }

  return {
    latest_version: latestVersion,
    min_version: minVersion,
    store_url: resolveStoreUrl(storeUrlEnv, defaults.storeUrl),
  };
}

// Versões publicadas nas lojas para verificação opcional e mínima obrigatória
// no aplicativo nativo sem depender de consulta direta às APIs das lojas.
function getAppVersionInfo() {
  return {
    android: resolvePlatformVersion(
      {
        latestEnv: process.env.APP_ANDROID_LATEST_VERSION,
        minEnv: process.env.APP_ANDROID_MIN_VERSION,
        storeUrlEnv: process.env.APP_ANDROID_STORE_URL,
      },
      DEFAULTS.android,
    ),
    ios: resolvePlatformVersion(
      {
        latestEnv: process.env.APP_IOS_LATEST_VERSION,
        minEnv: process.env.APP_IOS_MIN_VERSION,
        storeUrlEnv: process.env.APP_IOS_STORE_URL,
      },
      DEFAULTS.ios,
    ),
  };
}

const appVersion = {
  DEFAULTS,
  getAppVersionInfo,
};

export default appVersion;
