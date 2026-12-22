import { request } from "../../lib/shared";
import { RequestError } from "../../lib/shared/errors";
import { MOCK_FETCH_CONFIG } from "../helpers";

const fetchMock = jest.fn();

global.fetch = fetchMock;

beforeEach(() => {
  jest.resetAllMocks();
});

const mockResponse = (data: unknown, statusCode: number) => {
  fetchMock.mockResolvedValueOnce({
    text: async () => JSON.stringify(data),
    status: statusCode,
  });
};

const mockTextResponse = (body: string, statusCode: number) => {
  fetchMock.mockResolvedValueOnce({
    text: async () => body,
    status: statusCode,
  });
};

describe("request", () => {
  test("successful response returns data", () => {
    mockResponse({ key: "value" }, 200);
    expect(
      request(MOCK_FETCH_CONFIG, {
        url: "http://localhost:8000/hello",
        method: "GET",
      })
    ).resolves.toEqual({ key: "value" });

    expect(fetchMock).toHaveBeenCalledWith("http://localhost:8000/hello", {
      method: "GET",
      cache: "no-store",
      ...MOCK_FETCH_CONFIG,
    });
  });

  test("Appends key-value pairs to the URL search params", async () => {
    mockResponse({ key: "value" }, 200);
    await request(MOCK_FETCH_CONFIG, {
      url: "http://localhost:8000/hello",
      method: "GET",
      cache: "no-store",
      params: {
        string: "here",
        number: 1234,
      },
    });

    const expectedURL = "http://localhost:8000/hello?string=here&number=1234";

    expect(fetchMock).toHaveBeenCalledWith(expectedURL, {
      method: "GET",
      cache: "no-store",
      ...MOCK_FETCH_CONFIG,
    });
  });

  test("Stringifies the request JSON body", async () => {
    mockResponse({ key: "value" }, 200);
    await request(MOCK_FETCH_CONFIG, {
      url: "http://localhost:8000/hello",
      method: "GET",
      data: {
        string: "here",
        number: 1234,
        deep: {
          array: [123],
        },
      },
    });

    expect(fetchMock).toHaveBeenCalledWith("http://localhost:8000/hello", {
      method: "GET",
      cache: "no-store",
      body: `{"string":"here","number":1234,"deep":{"array":[123]}}`,
      ...MOCK_FETCH_CONFIG,
    });
  });

  test("Merges headers passed through as options", async () => {
    mockResponse({ key: "value" }, 200);
    await request(MOCK_FETCH_CONFIG, {
      url: "http://localhost:8000/hello",
      method: "POST",
      headers: { "app-header": "passed through" },
    });

    expect(fetchMock).toHaveBeenCalledWith("http://localhost:8000/hello", {
      method: "POST",
      cache: "no-store",
      ...MOCK_FETCH_CONFIG,
      headers: {
        ...MOCK_FETCH_CONFIG.headers,
        "app-header": "passed through",
      },
    });
  });

  test("error response throws inspectable error", async () => {
    expect.assertions(2);

    mockResponse(
      {
        status_code: 400,
        error_type: "bad_request",
        error_message: "Whoops!",
        error_url: "https://stytch.com/docs/api/errors/400",
      },
      400
    );

    await request(MOCK_FETCH_CONFIG, {
      url: "http://localhost:8000/whoops",
      method: "POST",
    }).catch((err) => {
      expect(err).toMatchObject({
        status_code: 400,
        error_type: "bad_request",
        error_message: "Whoops!",
        error_url: "https://stytch.com/docs/api/errors/400",
      });
    });

    expect(fetchMock).toHaveBeenCalledWith(
      "http://localhost:8000/whoops",
      expect.objectContaining({
        method: "POST",
        ...MOCK_FETCH_CONFIG,
      })
    );
  });

  test("no response rethrows original error", () => {
    expect.assertions(3);

    fetchMock.mockRejectedValue(new Error("connect ECONNREFUSED 127.0.0.1:80"));

    return request(MOCK_FETCH_CONFIG, { url: "nowhere", method: "GET" }).catch(
      (err) => {
        expect(err.toString()).toEqual(
          "Error: connect ECONNREFUSED 127.0.0.1:80"
        );
        expect(err.message).toEqual("connect ECONNREFUSED 127.0.0.1:80");
        expect(err.request).toMatchObject({
          url: "nowhere",
        });
      }
    );
  });

  test("JSON parse error ", () => {
    expect.assertions(3);

    fetchMock.mockRejectedValue(new Error("connect ECONNREFUSED 127.0.0.1:80"));

    return request(MOCK_FETCH_CONFIG, { url: "nowhere", method: "GET" }).catch(
      (err) => {
        expect(err.toString()).toEqual(
          "Error: connect ECONNREFUSED 127.0.0.1:80"
        );
        expect(err.message).toEqual("connect ECONNREFUSED 127.0.0.1:80");
        expect(err.request).toMatchObject({
          url: "nowhere",
        });
      }
    );
  });

  test("unsendable request rethrows original error", () => {
    // Using assertions instead of .rejects so we can check both .toString() and unpacked values
    // in the same matcher.
    expect.assertions(3);

    // BigInts don't serialize, which is weird, but that's useful to us here!
    return request(MOCK_FETCH_CONFIG, {
      url: "bigint",
      method: "GET",
      data: { bigint: BigInt(10) },
    }).catch((err) => {
      expect(err.toString()).toEqual(
        "Error: Do not know how to serialize a BigInt"
      );
      expect(err.message).toEqual("Do not know how to serialize a BigInt");
      expect(err.request).toMatchObject({
        url: "bigint",
      });
    });
  });

  test("non-JSON response throws RequestError with status and body", async () => {
    const html = "<html><body><h1>403 Forbidden</h1></body></html>";
    mockTextResponse(html, 403);

    const err = await request(MOCK_FETCH_CONFIG, {
      url: "http://localhost:8000/hello",
      method: "GET",
    }).catch((e) => e);

    expect(err).toBeInstanceOf(RequestError);
    expect(err.status_code).toBe(403);
    expect(err.response_body).toBe(html);
    expect(err.message).toContain("HTTP 403");
    expect(err.message).not.toContain(html);
  });

  test("non-JSON response body is truncated on the error", async () => {
    mockTextResponse("x".repeat(10_000), 502);

    const err = await request(MOCK_FETCH_CONFIG, {
      url: "http://localhost:8000/hello",
      method: "GET",
    }).catch((e) => e);

    expect(err.status_code).toBe(502);
    expect(err.response_body).toHaveLength(4096);
  });

  test("failure while reading the body throws RequestError with status", async () => {
    fetchMock.mockResolvedValueOnce({
      text: async () => {
        throw new TypeError("terminated");
      },
      status: 502,
    });

    const err = await request(MOCK_FETCH_CONFIG, {
      url: "http://localhost:8000/hello",
      method: "GET",
    }).catch((e) => e);

    expect(err).toBeInstanceOf(RequestError);
    expect(err.status_code).toBe(502);
    expect(err.response_body).toBeUndefined();
    expect(err.message).toContain("HTTP 502");
    expect(err.message).toContain("terminated");
  });

  test("network failure leaves status_code undefined", async () => {
    fetchMock.mockRejectedValueOnce(new Error("connect ECONNREFUSED"));

    const err = await request(MOCK_FETCH_CONFIG, {
      url: "http://localhost:8000/hello",
      method: "GET",
    }).catch((e) => e);

    expect(err).toBeInstanceOf(RequestError);
    expect(err.status_code).toBeUndefined();
    expect(err.response_body).toBeUndefined();
  });
});
