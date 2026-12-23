import { ValidationError } from "infra/errors.js";

const BRAZIL = { west: -75, south: -35, east: -32, north: 6 };
const USER_AGENT = "MenuSpoilerAdmin/1.0 (+https://menuspoiler.com.br)";
const TIMEOUT_MS = 6000;

const UF_TO_STATE = {
  ac: "acre",
  al: "alagoas",
  ap: "amapa",
  am: "amazonas",
  ba: "bahia",
  ce: "ceara",
  df: "distrito federal",
  es: "espirito santo",
  go: "goias",
  ma: "maranhao",
  mt: "mato grosso",
  ms: "mato grosso do sul",
  mg: "minas gerais",
  pa: "para",
  pb: "paraiba",
  pr: "parana",
  pe: "pernambuco",
  pi: "piaui",
  rj: "rio de janeiro",
  rn: "rio grande do norte",
  rs: "rio grande do sul",
  ro: "rondonia",
  rr: "roraima",
  sc: "santa catarina",
  sp: "sao paulo",
  se: "sergipe",
  to: "tocantins",
};

const STREET_STOPWORDS = new Set([
  "rua",
  "r",
  "avenida",
  "av",
  "alameda",
  "al",
  "travessa",
  "tv",
  "praca",
  "pca",
  "estrada",
  "est",
  "rodovia",
  "rod",
  "viela",
  "largo",
  "beco",
  "servidao",
  "de",
  "da",
  "do",
  "dos",
  "das",
  "e",
]);

export function normalizeCep(raw) {
  if (typeof raw !== "string" && typeof raw !== "number") return null;
  const digits = String(raw).replace(/\D/g, "");
  return digits.length === 8 ? digits : null;
}

export function formatCep(digits) {
  if (!digits || digits.length !== 8) return digits || null;
  return `${digits.slice(0, 5)}-${digits.slice(5)}`;
}

export function splitStreetAndNumber(rawStreet) {
  if (typeof rawStreet !== "string") return { street: "", number: "" };
  const trimmed = rawStreet.trim();
  if (!trimmed) return { street: "", number: "" };

  const match = trimmed.match(
    /^(.+?),\s*(?:n[º°.]?\s*)?(\d+[a-zA-Z]?(?:\s*[-/]\s*\d+[a-zA-Z]?)?|s\/n)$/i,
  );
  if (!match) {
    return { street: trimmed, number: "" };
  }
  return {
    street: match[1].trim(),
    number: match[2].trim(),
  };
}

export function combineStreetAndNumber(street, number) {
  const cleanStreet = typeof street === "string" ? street.trim() : "";
  const cleanNumber = typeof number === "string" ? number.trim() : "";

  if (!cleanStreet && !cleanNumber) return null;
  if (!cleanNumber) return cleanStreet;
  if (!cleanStreet) return cleanNumber;

  const escapedNumber = cleanNumber.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  if (new RegExp(`(?:,|\\s)${escapedNumber}$`, "i").test(cleanStreet)) {
    return cleanStreet;
  }

  return `${cleanStreet}, ${cleanNumber}`;
}

const LANDMARK_PATTERN =
  /\b(perto\s+d[aeo]s?|pr[oó]xim[oa]\s+[aà]o?s?|pr[oó]xim[oa]\s+d[aeo]s?|em\s+frente\s+[aà]?o?|ao\s+lado\s+d[aeo]s?|na\s+esquina|esquina\s+com|altura\s+d[eo]|ref\.?:|refer[eê]ncia:?)\b/i;
const COMPLEMENT_PATTERN =
  /^(?:loja|lj|sala|sl|apto|apt|ap|bloco|bl|andar|fundos|sobreloja|box|quiosque|conj(?:unto)?)\b/i;
const HOUSE_NUMBER_ONLY_PATTERN =
  /^(?:n[º°.]?\s*)?(\d+[a-zA-Z]?(?:\s*[-/]\s*\d+[a-zA-Z]?)?|s\/n)$/i;
const TRAILING_NUMBER_PATTERN = /^(.+?)\s+(?:n[º°.]?\s*)?(\d+[a-zA-Z]?|s\/n)$/i;

export function parseApproximateAddress(rawAddress) {
  const empty = {
    street: "",
    number: "",
    neighborhood: "",
    locality: "",
    region: "",
    postcode: "",
  };
  if (typeof rawAddress !== "string") return empty;

  let text = rawAddress.trim().normalize("NFC");
  if (!text) return empty;

  let postcode = "";
  const cepMatch = text.match(/\b(\d{5})-?(\d{3})\b/);
  if (cepMatch) {
    postcode = `${cepMatch[1]}-${cepMatch[2]}`;
    text = text.replace(cepMatch[0], " ");
  }

  const rawSegments = text
    .split(/,+|\s+-\s+/)
    .flatMap((part) => {
      const trimmed = part.trim();
      const slashUf = trimmed.match(/^(.+?)\s*\/\s*([A-Za-z]{2})$/);
      if (slashUf && UF_TO_STATE[slashUf[2].toLowerCase()]) {
        return [slashUf[1].trim(), slashUf[2].trim()];
      }
      return [trimmed];
    })
    .map((part) => part.replace(/^[-–—/\s]+|[-–—/\s]+$/g, "").trim())
    .filter(Boolean);

  if (rawSegments.length === 0) {
    return { ...empty, postcode };
  }

  let seg0 = rawSegments[0];
  const inlineLandmark = seg0.match(LANDMARK_PATTERN);
  if (inlineLandmark && inlineLandmark.index >= 4) {
    seg0 = seg0
      .slice(0, inlineLandmark.index)
      .replace(/[,;\s-]+$/, "")
      .trim();
  }

  let street = "";
  let number = "";
  let nextIdx = 1;

  const commaSplit = splitStreetAndNumber(seg0);
  if (commaSplit.number) {
    street = commaSplit.street;
    number = commaSplit.number;
  } else {
    const trailingMatch = seg0.match(TRAILING_NUMBER_PATTERN);
    if (
      trailingMatch &&
      !/\b(?:de|da|do|dos|das)$/i.test(trailingMatch[1].trim())
    ) {
      street = trailingMatch[1].trim();
      number = trailingMatch[2].trim();
    } else {
      street = seg0;
    }
  }

  if (!number && rawSegments[nextIdx]) {
    const numMatch = rawSegments[nextIdx].match(HOUSE_NUMBER_ONLY_PATTERN);
    if (numMatch) {
      number = numMatch[1].trim();
      nextIdx += 1;
    }
  }

  const rest = rawSegments
    .slice(nextIdx)
    .filter(
      (seg) => !LANDMARK_PATTERN.test(seg) && !COMPLEMENT_PATTERN.test(seg),
    );

  let region = "";
  if (rest.length > 0) {
    const last = rest[rest.length - 1];
    if (/^[A-Za-z]{2}$/.test(last) && UF_TO_STATE[last.toLowerCase()]) {
      region = last.toUpperCase();
      rest.pop();
    }
  }

  let neighborhood = "";
  let locality = "";
  if (rest.length === 1) {
    neighborhood = rest[0];
  } else if (rest.length >= 2) {
    neighborhood = rest[0];
    locality = rest[rest.length - 1];
  }

  return {
    street: (street || rawAddress.trim()).slice(0, 160),
    number: number.slice(0, 32),
    neighborhood: neighborhood.slice(0, 200),
    locality: locality.slice(0, 200),
    region: region.slice(0, 40),
    postcode,
  };
}

function cleanField(raw, maxLength = 200) {
  if (typeof raw !== "string") return "";
  return raw.trim().slice(0, maxLength);
}

function normalizeText(text) {
  return String(text || "")
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/[-_.,/]+/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

function normalizeSpellingToken(token) {
  return token.replace(/y/g, "i").replace(/ph/g, "f").replace(/ei/g, "e");
}

function extractStreetTokens(street) {
  return normalizeText(street)
    .split(" ")
    .filter((token) => token.length > 1 && !STREET_STOPWORDS.has(token))
    .map(normalizeSpellingToken);
}

function stripPrepositions(street) {
  return String(street || "")
    .replace(/\b(de|da|do|dos|das)\b/gi, " ")
    .replace(/\s+/g, " ")
    .trim();
}

const STREET_PREFIX_EXPANSIONS = [
  [/^(?:av\.?)\s+/i, "Avenida "],
  [/^(?:r\.?)\s+/i, "Rua "],
  [/^(?:al\.?)\s+/i, "Alameda "],
  [/^(?:tv\.?)\s+/i, "Travessa "],
  [/^(?:rod\.?)\s+/i, "Rodovia "],
  [/^(?:est\.?)\s+/i, "Estrada "],
  [/^(?:p[cç]a\.?)\s+/i, "Praça "],
];

function expandStreetPrefix(street) {
  const clean = String(street || "").trim();
  if (!clean) return "";
  for (const [pattern, replacement] of STREET_PREFIX_EXPANSIONS) {
    if (pattern.test(clean)) {
      return clean.replace(pattern, replacement);
    }
  }
  return clean;
}

function extractLeadingInteger(rawNumber) {
  const norm = normalizeText(rawNumber);
  if (!norm) return null;
  const match = norm.match(/^(\d+)/);
  if (!match) return null;
  const value = Number.parseInt(match[1], 10);
  return Number.isFinite(value) ? value : null;
}

const PRECISION_RANK = {
  number: 4,
  street: 3,
  postcode: 2,
  area: 1,
};

function isWithinBrazil(latitude, longitude) {
  return (
    Number.isFinite(latitude) &&
    Number.isFinite(longitude) &&
    latitude >= BRAZIL.south &&
    latitude <= BRAZIL.north &&
    longitude >= BRAZIL.west &&
    longitude <= BRAZIL.east
  );
}

function resolveUfKey(regionRaw) {
  const norm = normalizeText(regionRaw).replace(/^br\s+/, "");
  if (!norm) return "";
  if (UF_TO_STATE[norm]) return norm;
  for (const [uf, stateName] of Object.entries(UF_TO_STATE)) {
    if (stateName === norm) return uf;
  }
  return norm;
}

function matchesRegion(candidateRegion, expectedRegion) {
  const exp = resolveUfKey(expectedRegion);
  const cand = resolveUfKey(candidateRegion);
  if (!exp || !cand) return true;
  return exp === cand;
}

function matchesCity(candidateCity, expectedLocality) {
  const exp = normalizeText(expectedLocality);
  if (!exp) return true;
  const cand = normalizeText(candidateCity);
  if (!cand) return false;
  return cand === exp;
}

function matchesNeighborhood(candidateText, expectedNeighborhood) {
  const exp = normalizeText(expectedNeighborhood);
  if (!exp) return false;
  const cand = normalizeText(candidateText);
  if (!cand) return false;
  return cand.includes(exp) || exp.includes(cand);
}

function scoreStreetMatch(candidateStreet, expectedStreet) {
  const expTokens = extractStreetTokens(expectedStreet);
  if (expTokens.length === 0) return { valid: true, score: 0 };

  const candTokens = extractStreetTokens(candidateStreet);
  if (candTokens.length === 0) return { valid: false, score: 0 };

  let matched = 0;
  for (const exp of expTokens) {
    if (
      candTokens.some(
        (cand) =>
          cand === exp ||
          (exp.length >= 4 && cand.length >= 4 && cand.startsWith(exp)) ||
          (exp.length >= 4 && cand.length >= 4 && exp.startsWith(cand)),
      )
    ) {
      matched += 1;
    }
  }

  const ratio = matched / expTokens.length;
  if (matched === 0 || (expTokens.length >= 2 && ratio < 0.5)) {
    return { valid: false, score: 0 };
  }

  const extraTokens = Math.max(0, candTokens.length - matched);
  const score = Math.round(ratio * 35) - extraTokens * 6;
  return { valid: true, score };
}

function evaluateCandidate(candidate, context, requestedPrecision) {
  if (!isWithinBrazil(candidate.latitude, candidate.longitude)) {
    return null;
  }

  if (
    candidate.countryCode &&
    String(candidate.countryCode).toUpperCase() !== "BR"
  ) {
    return null;
  }

  if (!matchesRegion(candidate.state, context.region)) {
    return null;
  }

  if (context.locality && !matchesCity(candidate.city, context.locality)) {
    return null;
  }

  let score = 0;
  const candCepDigits = normalizeCep(candidate.postcode) || "";
  const expCepDigits = context.cepDigits || "";

  const neighText = [candidate.neighborhood, candidate.displayName]
    .filter(Boolean)
    .join(" ");
  const hasNeighborhoodMatch = matchesNeighborhood(
    neighText,
    context.neighborhood,
  );

  if (hasNeighborhoodMatch) {
    score += 30;
  }

  if (expCepDigits && candCepDigits) {
    if (candCepDigits[0] !== expCepDigits[0]) {
      return null;
    }
    if (candCepDigits === expCepDigits) {
      score += 45;
    } else if (candCepDigits.slice(0, 5) === expCepDigits.slice(0, 5)) {
      score += 35;
    } else if (candCepDigits.slice(0, 3) === expCepDigits.slice(0, 3)) {
      score += 18;
    } else if (
      (requestedPrecision === "number" || requestedPrecision === "street") &&
      !hasNeighborhoodMatch
    ) {
      // Rua homônima em outro setor postal sem bater com o bairro informado.
      return null;
    }
  }

  let effectivePrecision = requestedPrecision;

  if (requestedPrecision === "number" || requestedPrecision === "street") {
    const streetCheck = scoreStreetMatch(
      candidate.street || candidate.name,
      context.street,
    );
    if (!streetCheck.valid) {
      return null;
    }
    score += streetCheck.score;

    const expNum = normalizeText(context.number);
    const candNum = normalizeText(candidate.houseNumber);

    if (requestedPrecision === "number") {
      if (expNum && candNum && candNum === expNum) {
        score += 100;
        effectivePrecision = "number";
      } else if (expNum && candNum) {
        // Rejeita ponto de outro número (ex.: POI em outra quadra da via)
        // para não vencer segmentos da rua nem interromper o fluxo de busca.
        return null;
      } else {
        effectivePrecision = "street";
        if (candidate.isStreetFeature) {
          score += 25;
        }
      }
    } else if (expNum && candNum && candNum === expNum) {
      score += 100;
      effectivePrecision = "number";
    } else if (candidate.isStreetFeature) {
      score += 25;
    } else if (candNum) {
      const expInt = extractLeadingInteger(expNum);
      const candInt = extractLeadingInteger(candNum);
      if (expInt !== null && candInt !== null) {
        const diff = Math.abs(candInt - expInt);
        score -= diff <= 60 ? 10 : 50;
      } else {
        score -= 25;
      }
    }
  }

  const candPostcode = candCepDigits ? formatCep(candCepDigits) : null;
  const candUfKey = resolveUfKey(candidate.state);
  const candRegion =
    candUfKey && UF_TO_STATE[candUfKey] ? candUfKey.toUpperCase() : null;

  return {
    score,
    precision: effectivePrecision,
    isStreetFeature: Boolean(candidate.isStreetFeature),
    resolvedAddress: {
      postcode: candPostcode,
      street: cleanField(candidate.street) || null,
      neighborhood: cleanField(candidate.neighborhoodLabel) || null,
      locality: cleanField(candidate.city) || null,
      region: candRegion,
    },
    coordinates: {
      latitude: Number(candidate.latitude.toFixed(6)),
      longitude: Number(candidate.longitude.toFixed(6)),
      display_name: candidate.displayName || null,
    },
  };
}

function pickBestCandidate(candidates, context, requestedPrecision) {
  let best = null;
  for (const candidate of candidates) {
    const evaluated = evaluateCandidate(candidate, context, requestedPrecision);
    if (!evaluated) continue;
    if (!best || evaluated.score > best.score) {
      best = evaluated;
    }
  }
  return best;
}

async function fetchJsonWithTimeout(url, options, fetchImpl) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), TIMEOUT_MS);
  try {
    const response = await fetchImpl(url, {
      ...options,
      signal: controller.signal,
    });
    if (!response.ok) return null;
    return await response.json();
  } catch {
    return null;
  } finally {
    clearTimeout(timer);
  }
}

export async function lookupCep(cepDigits, fetchImpl = fetch) {
  if (!cepDigits) return null;
  const data = await fetchJsonWithTimeout(
    `https://viacep.com.br/ws/${cepDigits}/json/`,
    {
      headers: {
        Accept: "application/json",
        "User-Agent": USER_AGENT,
      },
    },
    fetchImpl,
  );
  if (!data || data.erro) return null;

  return {
    postcode: formatCep(cepDigits),
    street: cleanField(data.logradouro) || null,
    neighborhood: cleanField(data.bairro) || null,
    locality: cleanField(data.localidade) || null,
    region: cleanField(data.uf, 10) || null,
  };
}

async function searchNominatim(paramsObj, context, precision, fetchImpl) {
  const params = new URLSearchParams({
    ...paramsObj,
    format: "jsonv2",
    addressdetails: "1",
    countrycodes: "br",
    limit: "5",
  });

  const data = await fetchJsonWithTimeout(
    `https://nominatim.openstreetmap.org/search?${params.toString()}`,
    {
      headers: {
        Accept: "application/json",
        "Accept-Language": "pt-BR,pt;q=0.9",
        "User-Agent": USER_AGENT,
      },
    },
    fetchImpl,
  );

  if (!Array.isArray(data) || data.length === 0) return null;

  const normalized = data.map((hit) => {
    const addr = hit?.address || {};
    const city =
      addr.city ||
      addr.town ||
      addr.village ||
      addr.municipality ||
      (hit?.addresstype === "municipality" || hit?.addresstype === "city"
        ? hit?.name
        : "");
    const neighborhood = [
      addr.suburb,
      addr.quarter,
      addr.neighbourhood,
      addr.city_district,
    ]
      .filter(Boolean)
      .join(" ");

    const neighborhoodLabel =
      addr.suburb ||
      addr.quarter ||
      addr.neighbourhood ||
      addr.city_district ||
      "";

    return {
      latitude: Number(hit?.lat),
      longitude: Number(hit?.lon),
      name: hit?.name || "",
      street: addr.road || addr.pedestrian || hit?.name || "",
      houseNumber: addr.house_number || "",
      isStreetFeature:
        !addr.house_number &&
        (hit?.category === "highway" || hit?.addresstype === "road"),
      neighborhood,
      neighborhoodLabel,
      city,
      state: addr["ISO3166-2-lvl4"] || addr.state || "",
      postcode: addr.postcode || "",
      countryCode: addr.country_code || "br",
      displayName:
        typeof hit?.display_name === "string" ? hit.display_name : null,
    };
  });

  return pickBestCandidate(normalized, context, precision);
}

async function searchPhoton(query, context, precision, fetchImpl) {
  const params = new URLSearchParams({
    q: query,
    limit: "10",
  });

  const data = await fetchJsonWithTimeout(
    `https://photon.komoot.io/api/?${params.toString()}`,
    {
      headers: {
        Accept: "application/json",
        "User-Agent": USER_AGENT,
      },
    },
    fetchImpl,
  );

  const features = Array.isArray(data?.features) ? data.features : [];
  if (features.length === 0) return null;

  const normalized = features
    .filter(
      (f) =>
        Array.isArray(f?.geometry?.coordinates) &&
        f.geometry.coordinates.length >= 2,
    )
    .map((f) => {
      const [lon, lat] = f.geometry.coordinates;
      const props = f.properties || {};
      const city =
        props.city ||
        props.county ||
        (props.type === "city" || props.type === "locality" ? props.name : "");
      const neighborhood = [props.locality, props.district, props.suburb]
        .filter(Boolean)
        .join(" ");
      const label = [
        props.street
          ? combineStreetAndNumber(props.street, props.housenumber || "")
          : props.name,
        props.locality || props.district,
        props.city,
        props.state,
      ]
        .filter(Boolean)
        .join(", ");

      const neighborhoodLabel =
        props.district || props.locality || props.suburb || "";

      return {
        latitude: Number(lat),
        longitude: Number(lon),
        name: props.name || "",
        street: props.street || props.name || "",
        houseNumber: props.housenumber || "",
        isStreetFeature:
          !props.housenumber &&
          (props.type === "street" || props.osm_key === "highway"),
        neighborhood,
        neighborhoodLabel,
        city,
        state: props.state || "",
        postcode: props.postcode || "",
        countryCode: props.countrycode || "",
        displayName: label || null,
      };
    });

  return pickBestCandidate(normalized, context, precision);
}

function buildSteps({
  street,
  number,
  neighborhood,
  locality,
  region,
  postcode,
}) {
  const steps = [];
  const seen = new Set();

  function addNominatimFree(parts, precision) {
    const cleaned = parts.map((p) => (p || "").trim()).filter(Boolean);
    if (cleaned.length === 0) return;
    const q = [...cleaned, "Brasil"].join(", ");
    const key = `nom-q:${q.toLowerCase()}`;
    if (seen.has(key)) return;
    seen.add(key);
    steps.push({ provider: "nominatim", params: { q }, precision });
  }

  function addNominatimStructured(params, precision) {
    const cleanParams = {};
    for (const [k, v] of Object.entries(params)) {
      if (v && String(v).trim()) cleanParams[k] = String(v).trim();
    }
    if (Object.keys(cleanParams).length === 0) return;
    cleanParams.country = "Brasil";
    const key = `nom-s:${JSON.stringify(cleanParams).toLowerCase()}`;
    if (seen.has(key)) return;
    seen.add(key);
    steps.push({ provider: "nominatim", params: cleanParams, precision });
  }

  function addPhoton(parts, precision) {
    const cleaned = parts.map((p) => (p || "").trim()).filter(Boolean);
    if (cleaned.length === 0) return;
    const q = [...cleaned, "Brasil"].join(", ");
    const key = `photon:${q.toLowerCase()}`;
    if (seen.has(key)) return;
    seen.add(key);
    steps.push({ provider: "photon", query: q, precision });
  }

  const hasNumericHouse = Boolean(number) && !/^s\/n$/i.test(number.trim());
  const altStreet = stripPrepositions(street);

  if (street && hasNumericHouse) {
    addPhoton(
      [`${street} ${number}`, neighborhood, locality, region, postcode],
      "number",
    );
    if (locality) {
      addNominatimStructured(
        { street: `${number} ${street}`, city: locality, state: region },
        "number",
      );
    } else {
      addNominatimFree([`${street}, ${number}`, postcode], "number");
    }
  }

  if (street) {
    addPhoton([street, neighborhood, locality, region, postcode], "street");
    if (locality) {
      addNominatimStructured(
        { street, city: locality, state: region },
        "street",
      );
      addNominatimFree([street, neighborhood, locality, region], "street");
      if (altStreet && altStreet.toLowerCase() !== street.toLowerCase()) {
        addNominatimFree([altStreet, neighborhood, locality, region], "street");
      }
    } else if (postcode) {
      addNominatimFree([street, postcode], "street");
    }
  }

  if (postcode) {
    addNominatimFree([postcode, locality, region], "postcode");
  }

  if (neighborhood && locality) {
    addPhoton([neighborhood, locality, region, postcode], "area");
    addNominatimFree([neighborhood, locality, region], "area");
  }

  if (locality) {
    addNominatimFree([locality, region], "area");
    addPhoton([locality, region], "area");
  }

  return steps;
}

export async function geocodeAddress(rawInput, { fetchImpl = fetch } = {}) {
  if (!rawInput || typeof rawInput !== "object" || Array.isArray(rawInput)) {
    throw new ValidationError({
      message: "Informe ao menos o CEP ou o endereço para localizar no mapa.",
      action: "Preencha CEP, rua ou cidade e tente novamente.",
    });
  }

  const rawPostcode = cleanField(rawInput.postcode, 40);
  const cepDigits = normalizeCep(rawPostcode);
  const rawStreet = cleanField(rawInput.street);
  const rawNumber = cleanField(rawInput.number, 40);
  const parsedStreet = rawNumber
    ? { street: rawStreet, number: rawNumber }
    : splitStreetAndNumber(rawStreet);
  const typedStreet = parsedStreet.street;
  const typedNumber = parsedStreet.number;
  const typedNeighborhood = cleanField(rawInput.neighborhood);
  const typedLocality = cleanField(rawInput.locality);
  const typedRegion = cleanField(rawInput.region, 40);
  const mode = rawInput.mode === "cep" ? "cep" : "address";

  if (!cepDigits && !typedStreet && !typedNeighborhood && !typedLocality) {
    throw new ValidationError({
      message: "Informe ao menos um CEP válido, rua ou cidade para buscar.",
      action: "Preencha um campo de endereço antes de atualizar o mapa.",
    });
  }

  const cepAddress = cepDigits ? await lookupCep(cepDigits, fetchImpl) : null;

  const hasMatchingCepStreet =
    Boolean(cepAddress?.street) &&
    (!typedStreet || scoreStreetMatch(cepAddress.street, typedStreet).valid);

  const streetForSearch =
    mode === "cep" && cepAddress?.street
      ? cepAddress.street
      : hasMatchingCepStreet
        ? cepAddress.street
        : expandStreetPrefix(typedStreet) || cepAddress?.street || "";
  const neighborhoodForSearch =
    mode === "cep" && cepAddress?.neighborhood
      ? cepAddress.neighborhood
      : typedNeighborhood || cepAddress?.neighborhood || "";
  const localityForSearch =
    mode === "cep" && cepAddress?.locality
      ? cepAddress.locality
      : typedLocality || cepAddress?.locality || "";
  const regionForSearch =
    mode === "cep" && cepAddress?.region
      ? cepAddress.region
      : typedRegion || cepAddress?.region || "";
  const postcodeForSearch = cepAddress?.postcode || formatCep(cepDigits) || "";

  const context = {
    street: streetForSearch,
    number: typedNumber,
    neighborhood: neighborhoodForSearch,
    locality: localityForSearch,
    region: regionForSearch,
    cepDigits: cepDigits || normalizeCep(postcodeForSearch) || "",
  };

  const steps = buildSteps({
    street: streetForSearch,
    number: typedNumber,
    neighborhood: neighborhoodForSearch,
    locality: localityForSearch,
    region: regionForSearch,
    postcode: postcodeForSearch,
  });

  let bestMatch = null;

  for (const step of steps) {
    if (bestMatch) {
      const bestRank = PRECISION_RANK[bestMatch.precision] || 0;
      const stepRank = PRECISION_RANK[step.precision] || 0;
      if (stepRank < bestRank) {
        break;
      }
      if (bestRank === stepRank && bestMatch.isStreetFeature) {
        break;
      }
    }

    const match =
      step.provider === "photon"
        ? await searchPhoton(step.query, context, step.precision, fetchImpl)
        : await searchNominatim(
            step.params,
            context,
            step.precision,
            fetchImpl,
          );

    if (!match) continue;

    if (!bestMatch || match.score > bestMatch.score) {
      bestMatch = match;
    }

    if (bestMatch.precision === "number") {
      break;
    }
    if (
      step.precision === "street" &&
      bestMatch.precision === "street" &&
      bestMatch.isStreetFeature
    ) {
      break;
    }
    if (step.precision === "postcode" || step.precision === "area") {
      break;
    }
  }

  const matchedAddress = bestMatch?.resolvedAddress || null;
  const mergedAddress =
    cepAddress || matchedAddress
      ? {
          postcode: cepAddress?.postcode || matchedAddress?.postcode || null,
          street: cepAddress?.street || matchedAddress?.street || null,
          neighborhood:
            cepAddress?.neighborhood || matchedAddress?.neighborhood || null,
          locality: cepAddress?.locality || matchedAddress?.locality || null,
          region: cepAddress?.region || matchedAddress?.region || null,
        }
      : null;

  return {
    found: Boolean(bestMatch),
    precision: bestMatch?.precision || null,
    address: mergedAddress,
    coordinates: bestMatch?.coordinates || null,
  };
}
