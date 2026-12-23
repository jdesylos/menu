import {
  combineStreetAndNumber,
  formatCep,
  geocodeAddress,
  normalizeCep,
  parseApproximateAddress,
  splitStreetAndNumber,
} from "lib/geocode.js";

describe("lib/geocode.js", () => {
  test("normalizes and formats Brazilian CEPs", () => {
    expect(normalizeCep("01310-100")).toBe("01310100");
    expect(normalizeCep("01310100")).toBe("01310100");
    expect(normalizeCep("1234")).toBeNull();
    expect(formatCep("01310100")).toBe("01310-100");
  });

  test("splits and combines street and house number cleanly", () => {
    expect(splitStreetAndNumber("Avenida Paulista, 1578")).toEqual({
      street: "Avenida Paulista",
      number: "1578",
    });
    expect(splitStreetAndNumber("Rua Augusta, 120A")).toEqual({
      street: "Rua Augusta",
      number: "120A",
    });
    expect(splitStreetAndNumber("Rua Treze de Maio, S/N")).toEqual({
      street: "Rua Treze de Maio",
      number: "S/N",
    });
    expect(
      splitStreetAndNumber("Rua 13 de Maio 540 - Bela Vista / Bixiga"),
    ).toEqual({
      street: "Rua 13 de Maio 540 - Bela Vista / Bixiga",
      number: "",
    });

    expect(combineStreetAndNumber("Avenida Paulista", "1578")).toBe(
      "Avenida Paulista, 1578",
    );
    expect(combineStreetAndNumber("Avenida Paulista, 1578", "1578")).toBe(
      "Avenida Paulista, 1578",
    );
    expect(combineStreetAndNumber("Avenida Paulista", "")).toBe(
      "Avenida Paulista",
    );
    expect(combineStreetAndNumber("", "")).toBeNull();
  });

  test("parses approximate user addresses into structured form fields", () => {
    expect(
      parseApproximateAddress("Av. Brigadeiro Faria Lima, 2100 - Itaim Bibi"),
    ).toEqual({
      street: "Av. Brigadeiro Faria Lima",
      number: "2100",
      neighborhood: "Itaim Bibi",
      locality: "",
      region: "",
      postcode: "",
    });

    expect(
      parseApproximateAddress(
        "Rua Fradique Coutinho, 850, perto do metrô Fradique, Pinheiros",
      ),
    ).toEqual({
      street: "Rua Fradique Coutinho",
      number: "850",
      neighborhood: "Pinheiros",
      locality: "",
      region: "",
      postcode: "",
    });

    expect(
      parseApproximateAddress(
        "Av. Paulista, 1578, Bela Vista, São Paulo - SP, 01310-200",
      ),
    ).toEqual({
      street: "Av. Paulista",
      number: "1578",
      neighborhood: "Bela Vista",
      locality: "São Paulo",
      region: "SP",
      postcode: "01310-200",
    });

    expect(parseApproximateAddress("Rua dos Pinheiros perto da Praça")).toEqual(
      {
        street: "Rua dos Pinheiros",
        number: "",
        neighborhood: "",
        locality: "",
        region: "",
        postcode: "",
      },
    );
  });

  test("rejects empty address payload with 400", async () => {
    await expect(geocodeAddress({})).rejects.toMatchObject({ statusCode: 400 });
    await expect(geocodeAddress(null)).rejects.toMatchObject({
      statusCode: 400,
    });
  });

  test("resolves CEP via ViaCEP and matches validated street in the same city and neighborhood", async () => {
    const fetchMock = jest.fn(async (url) => {
      if (url.includes("viacep.com.br/ws/01310100/json/")) {
        return {
          ok: true,
          json: async () => ({
            logradouro: "Avenida Paulista",
            bairro: "Bela Vista",
            localidade: "São Paulo",
            uf: "SP",
          }),
        };
      }
      if (url.includes("photon.komoot.io/api/")) {
        return { ok: true, json: async () => ({ features: [] }) };
      }
      if (url.includes("nominatim.openstreetmap.org/search")) {
        return {
          ok: true,
          json: async () => [
            {
              lat: "-23.5614141",
              lon: "-46.6558819",
              name: "Avenida Paulista",
              display_name:
                "Avenida Paulista, Bela Vista, São Paulo, SP, 01404-100, Brasil",
              address: {
                road: "Avenida Paulista",
                suburb: "Bela Vista",
                city: "São Paulo",
                state: "São Paulo",
                "ISO3166-2-lvl4": "BR-SP",
                postcode: "01404-100",
                country_code: "br",
              },
            },
          ],
        };
      }
      return { ok: false };
    });

    const result = await geocodeAddress(
      { mode: "cep", postcode: "01310-100" },
      { fetchImpl: fetchMock },
    );

    expect(result.found).toBe(true);
    expect(result.precision).toBe("street");
    expect(result.address).toEqual({
      postcode: "01310-100",
      street: "Avenida Paulista",
      neighborhood: "Bela Vista",
      locality: "São Paulo",
      region: "SP",
    });
    expect(result.coordinates.latitude).toBe(-23.561414);
    expect(result.coordinates.longitude).toBe(-46.655882);
  });

  test("rejects homonyms in Jandira/other postal zones and matches Rua Correia Godoi in CEP 08225-290", async () => {
    const fetchMock = jest.fn(async (url) => {
      if (url.includes("viacep.com.br/ws/08225290/json/")) {
        return {
          ok: true,
          json: async () => ({
            logradouro: "Rua Correia de Godói",
            bairro: "Cidade Antônio Estevão de Carvalho",
            localidade: "São Paulo",
            uf: "SP",
          }),
        };
      }
      if (url.includes("photon.komoot.io/api/")) {
        return {
          ok: true,
          json: async () => ({
            features: [
              {
                geometry: { coordinates: [-46.9211958, -23.5235505] },
                properties: {
                  countrycode: "BR",
                  name: "Rua Aparício Corrêa de Godóy",
                  locality: "Vila Analândia",
                  city: "Jandira",
                  state: "São Paulo",
                  postcode: "06612-070",
                },
              },
              {
                geometry: { coordinates: [-46.7012, -23.6211] },
                properties: {
                  countrycode: "BR",
                  name: "Rua Correia de Godói",
                  locality: "Santo Amaro",
                  city: "São Paulo",
                  state: "São Paulo",
                  postcode: "04750-000",
                },
              },
              {
                geometry: { coordinates: [-46.465358, -23.5353691] },
                properties: {
                  countrycode: "BR",
                  name: "Rua Correia Godoi",
                  locality: "Cidade Antônio Estêvão de Carvalho",
                  district: "Itaquera",
                  city: "São Paulo",
                  state: "São Paulo",
                  postcode: "08225-271",
                },
              },
            ],
          }),
        };
      }
      if (url.includes("nominatim.openstreetmap.org/search")) {
        return {
          ok: true,
          json: async () => [
            {
              lat: "-23.5235505",
              lon: "-46.9211958",
              name: "Rua Aparício Corrêa de Godóy",
              display_name: "Rua Aparício Corrêa de Godóy, Jandira, SP",
              address: {
                road: "Rua Aparício Corrêa de Godóy",
                city: "Jandira",
                state: "São Paulo",
                postcode: "06612-070",
                country_code: "br",
              },
            },
          ],
        };
      }
      return { ok: false };
    });

    const result = await geocodeAddress(
      { mode: "cep", postcode: "08225-290", number: "120" },
      { fetchImpl: fetchMock },
    );

    expect(result.found).toBe(true);
    expect(result.precision).toBe("street");
    expect(result.coordinates.latitude).toBe(-23.535369);
    expect(result.coordinates.longitude).toBe(-46.465358);
  });

  test("returns precision 'number' when house number is confirmed by provider", async () => {
    const fetchMock = jest.fn(async (url) => {
      if (url.includes("photon.komoot.io/api/")) {
        return {
          ok: true,
          json: async () => ({
            features: [
              {
                geometry: { coordinates: [-46.6559642, -23.5614984] },
                properties: {
                  countrycode: "BR",
                  street: "Avenida Paulista",
                  housenumber: "1578",
                  locality: "Bela Vista",
                  city: "São Paulo",
                  state: "SP",
                  postcode: "01310-200",
                },
              },
            ],
          }),
        };
      }
      return { ok: true, json: async () => [] };
    });

    const result = await geocodeAddress(
      {
        mode: "address",
        street: "Avenida Paulista",
        number: "1578",
        neighborhood: "Bela Vista",
        locality: "São Paulo",
        region: "SP",
        postcode: "01310-200",
      },
      { fetchImpl: fetchMock },
    );

    expect(result.found).toBe(true);
    expect(result.precision).toBe("number");
    expect(result.address).toEqual({
      postcode: "01310-200",
      street: "Avenida Paulista",
      neighborhood: "Bela Vista",
      locality: "São Paulo",
      region: "SP",
    });
    expect(result.coordinates.latitude).toBe(-23.561498);
    expect(result.coordinates.longitude).toBe(-46.655964);
  });

  test("ignores coordinates outside Brazil and returns found: false", async () => {
    const fetchMock = jest.fn(async (url) => {
      if (url.includes("photon.komoot.io/api/")) {
        return {
          ok: true,
          json: async () => ({
            features: [
              {
                geometry: { coordinates: [-74.006, 40.7128] },
                properties: { countrycode: "US", city: "New York" },
              },
            ],
          }),
        };
      }
      return {
        ok: true,
        json: async () => [
          {
            lat: "40.7128",
            lon: "-74.0060",
            display_name: "New York, USA",
            address: { country_code: "us" },
          },
        ],
      };
    });

    const result = await geocodeAddress(
      { mode: "address", locality: "Cidade Teste" },
      { fetchImpl: fetchMock },
    );

    expect(result.found).toBe(false);
    expect(result.coordinates).toBeNull();
  });

  test("rejects mismatched house numbers and prefers street segment over distant POIs like Instituto Butantan", async () => {
    const fetchMock = jest.fn(async (url) => {
      if (url.includes("viacep.com.br/ws/05503001/json/")) {
        return {
          ok: true,
          json: async () => ({
            logradouro: "Avenida Vital Brasil",
            bairro: "Butantã",
            localidade: "São Paulo",
            uf: "SP",
          }),
        };
      }
      if (url.includes("photon.komoot.io/api/")) {
        return {
          ok: true,
          json: async () => ({
            features: [
              {
                geometry: { coordinates: [-46.7199949, -23.5666397] },
                properties: {
                  countrycode: "BR",
                  type: "house",
                  osm_key: "amenity",
                  name: "Instituto Butantan",
                  street: "Avenida Vital Brasil",
                  housenumber: "1500",
                  locality: "Caxingui",
                  district: "Butantã",
                  city: "São Paulo",
                  state: "São Paulo",
                  postcode: "05503-001",
                },
              },
              {
                geometry: { coordinates: [-46.7081685, -23.5719127] },
                properties: {
                  countrycode: "BR",
                  type: "house",
                  osm_key: "building",
                  name: "Estação Butantã",
                  street: "Avenida Vital Brasil",
                  housenumber: "427",
                  locality: "Caxingui",
                  district: "Butantã",
                  city: "São Paulo",
                  state: "São Paulo",
                  postcode: "05503-001",
                },
              },
              {
                geometry: { coordinates: [-46.7092727, -23.5710774] },
                properties: {
                  countrycode: "BR",
                  type: "street",
                  osm_key: "highway",
                  name: "Avenida Vital Brasil",
                  locality: "Caxingui",
                  district: "Butantã",
                  city: "São Paulo",
                  state: "São Paulo",
                  postcode: "05503-001",
                },
              },
            ],
          }),
        };
      }
      if (url.includes("nominatim.openstreetmap.org/search")) {
        return {
          ok: true,
          json: async () => [
            {
              lat: "-23.5719124",
              lon: "-46.7066403",
              name: "Avenida Vital Brasil",
              category: "highway",
              addresstype: "primary",
              display_name:
                "Avenida Vital Brasil, Caxingui, Butantã, São Paulo, SP, 05503-001, Brasil",
              address: {
                road: "Avenida Vital Brasil",
                suburb: "Caxingui",
                city_district: "Butantã",
                city: "São Paulo",
                state: "São Paulo",
                "ISO3166-2-lvl4": "BR-SP",
                postcode: "05503-001",
                country_code: "br",
              },
            },
          ],
        };
      }
      return { ok: false };
    });

    const result = await geocodeAddress(
      {
        mode: "address",
        postcode: "05503-001",
        street: "Av. Vital Brasil",
        number: "397",
        neighborhood: "Butantã",
        locality: "São Paulo",
        region: "SP",
      },
      { fetchImpl: fetchMock },
    );

    expect(result.found).toBe(true);
    expect(result.precision).toBe("street");
    expect(result.coordinates.latitude).toBe(-23.571077);
    expect(result.coordinates.longitude).toBe(-46.709273);
  });

  test("continues to Nominatim for exact number match even when Photon returns a street fallback", async () => {
    const fetchMock = jest.fn(async (url) => {
      if (url.includes("photon.komoot.io/api/")) {
        return {
          ok: true,
          json: async () => ({
            features: [
              {
                geometry: { coordinates: [-46.7092727, -23.5710774] },
                properties: {
                  countrycode: "BR",
                  type: "street",
                  osm_key: "highway",
                  name: "Avenida Vital Brasil",
                  district: "Butantã",
                  city: "São Paulo",
                  state: "SP",
                  postcode: "05503-001",
                },
              },
            ],
          }),
        };
      }
      if (url.includes("nominatim.openstreetmap.org/search")) {
        return {
          ok: true,
          json: async () => [
            {
              lat: "-23.570853",
              lon: "-46.710913",
              name: "Lanchonete Vital",
              category: "place",
              addresstype: "house",
              display_name:
                "397, Avenida Vital Brasil, Butantã, São Paulo, SP, 05503-001, Brasil",
              address: {
                house_number: "397",
                road: "Avenida Vital Brasil",
                suburb: "Butantã",
                city: "São Paulo",
                state: "São Paulo",
                "ISO3166-2-lvl4": "BR-SP",
                postcode: "05503-001",
                country_code: "br",
              },
            },
          ],
        };
      }
      return { ok: false };
    });

    const result = await geocodeAddress(
      {
        mode: "address",
        postcode: "05503-001",
        street: "Avenida Vital Brasil",
        number: "397",
        neighborhood: "Butantã",
        locality: "São Paulo",
        region: "SP",
      },
      { fetchImpl: fetchMock },
    );

    expect(result.found).toBe(true);
    expect(result.precision).toBe("number");
    expect(result.coordinates.latitude).toBe(-23.570853);
    expect(result.coordinates.longitude).toBe(-46.710913);
  });

  test("prefers street feature over numbered POIs when searching by CEP without house number", async () => {
    const fetchMock = jest.fn(async (url) => {
      if (url.includes("viacep.com.br/ws/05503001/json/")) {
        return {
          ok: true,
          json: async () => ({
            logradouro: "Avenida Vital Brasil",
            bairro: "Butantã",
            localidade: "São Paulo",
            uf: "SP",
          }),
        };
      }
      if (url.includes("photon.komoot.io/api/")) {
        return {
          ok: true,
          json: async () => ({
            features: [
              {
                geometry: { coordinates: [-46.7199949, -23.5666397] },
                properties: {
                  countrycode: "BR",
                  type: "house",
                  name: "Instituto Butantan",
                  street: "Avenida Vital Brasil",
                  housenumber: "1500",
                  district: "Butantã",
                  city: "São Paulo",
                  state: "São Paulo",
                  postcode: "05503-001",
                },
              },
              {
                geometry: { coordinates: [-46.7092727, -23.5710774] },
                properties: {
                  countrycode: "BR",
                  type: "street",
                  osm_key: "highway",
                  name: "Avenida Vital Brasil",
                  district: "Butantã",
                  city: "São Paulo",
                  state: "São Paulo",
                  postcode: "05503-001",
                },
              },
            ],
          }),
        };
      }
      return { ok: true, json: async () => [] };
    });

    const result = await geocodeAddress(
      { mode: "cep", postcode: "05503-001" },
      { fetchImpl: fetchMock },
    );

    expect(result.found).toBe(true);
    expect(result.precision).toBe("street");
    expect(result.coordinates.latitude).toBe(-23.571077);
    expect(result.coordinates.longitude).toBe(-46.709273);
  });
});
