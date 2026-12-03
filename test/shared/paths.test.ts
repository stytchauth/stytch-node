import { request } from "../../lib/shared";
import { validatePath } from "../../lib/shared/paths";
import { Users } from "../../lib/b2c/users";
import { Organizations } from "../../lib/b2b/organizations";
import { Client } from "../../lib/b2c/client";
import { B2BClient } from "../../lib/b2b/client";
import { MOCK_FETCH_CONFIG } from "../helpers";

const fetchMock = jest.fn();

global.fetch = fetchMock;

beforeEach(() => {
  jest.resetAllMocks();
  fetchMock.mockResolvedValue({ json: async () => ({}), status: 200 });
});

const rejected = [
  "../x",
  "..",
  ".",
  "a/../b",
  "a/./b",
  "%2e%2e/x",
  "%2E%2E",
  ".%2e",
  "%2e",
  "a%2Fb",
  "a%5Cb",
  "a%3Fb",
  "a%23b",
  "a?b=1",
  "a#b",
  "a\\b",
  "%252e%252e/x",
  "%25252e%25252e/x",
  "%25%32%65%25%32%65/x",
  "a%252Fb",
  "%2525252525252e",
];

const allowed = [
  "user-test-123",
  "organization-test-00000000-0000-4000-8000-000000000000",
  "a.b",
  "...",
  "a%20b",
  "a%2Bb",
  "a%40b",
  "100%25",
  "100%",
  "",
];

describe("validatePath", () => {
  test.each(rejected)("rejects malformed path segment %p", (segment) => {
    expect(() =>
      validatePath(`/v1/b2b/organizations/org-x/members/${segment}`)
    ).toThrow(TypeError);
  });

  test.each(allowed)("allows path segment %p", (segment) => {
    expect(() =>
      validatePath(`/v1/b2b/organizations/org-x/members/${segment}`)
    ).not.toThrow();
  });
});

describe("request", () => {
  test("rejects malformed paths without sending", async () => {
    await expect(
      request(MOCK_FETCH_CONFIG, {
        url: "/v1/b2b/organizations/org-x/members/..",
        method: "DELETE",
      })
    ).rejects.toThrow(TypeError);
    expect(fetchMock).not.toHaveBeenCalled();
  });

  test("allows query params that would be rejected in the path", async () => {
    await request(MOCK_FETCH_CONFIG, {
      url: "/v1/users/user-test-123",
      method: "GET",
      params: { a: "../b?c#d" },
    });
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });
});

describe("generated endpoints", () => {
  const users = new Users(MOCK_FETCH_CONFIG);
  const organizations = new Organizations(MOCK_FETCH_CONFIG);

  test.each(["..", ".", "%2e%2e", "../x"])(
    "users.get and users.delete reject %p without sending",
    async (user_id) => {
      await expect(users.get({ user_id })).rejects.toThrow(TypeError);
      await expect(users.delete({ user_id })).rejects.toThrow(TypeError);
      expect(fetchMock).not.toHaveBeenCalled();
    }
  );

  test("organizations.members.delete rejects '..' without sending", async () => {
    await expect(
      organizations.members.delete({
        organization_id: "organization-test-1",
        member_id: "..",
      })
    ).rejects.toThrow(TypeError);
    expect(fetchMock).not.toHaveBeenCalled();
  });

  test("users.get sends normal IDs", async () => {
    await users.get({ user_id: "user-test-a.b" });
    expect(fetchMock).toHaveBeenCalledWith(
      "https://example.net/v1/users/user-test-a.b",
      expect.objectContaining({ method: "GET" })
    );
  });
});

describe("clients", () => {
  test.each([
    ["Client", Client],
    ["B2BClient", B2BClient],
  ])("%s rejects a malformed project_id", (_, ClientClass) => {
    expect(
      () => new ClientClass({ project_id: "../x", secret: "secret" })
    ).toThrow(TypeError);
  });
});
