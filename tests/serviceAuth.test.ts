import assert from "node:assert/strict";
import { parseServiceHeaders, verifyServiceToken } from "../src/lib/serviceToken";

assert.equal(verifyServiceToken("secret-token-123", "secret-token-123"), true);
assert.equal(verifyServiceToken("secret-token-123", "  secret-token-123  "), true);
assert.equal(verifyServiceToken("wrong", "secret-token-123"), false);
assert.equal(verifyServiceToken("", "secret-token-123"), false);
assert.equal(verifyServiceToken("secret-token-123", undefined), false);
assert.equal(verifyServiceToken("secret-token-123", ""), false);

assert.equal(parseServiceHeaders(new Headers()), null);
assert.equal(parseServiceHeaders(new Headers({ authorization: "Bearer abc" })), "invalid");
assert.equal(parseServiceHeaders(new Headers({ "x-actor-email": "ta@career141.com" })), "invalid");
assert.equal(
  parseServiceHeaders(new Headers({ authorization: "Bearer abc", "x-actor-email": "ta@career141.com", "x-actor-role": "director" })),
  "invalid",
);
assert.deepEqual(
  parseServiceHeaders(new Headers({ authorization: "Bearer abc", "x-actor-email": " TA@Career141.com ", "x-actor-role": "admin" })),
  { token: "abc", email: "ta@career141.com", role: "admin" },
);
assert.deepEqual(
  parseServiceHeaders(new Headers({ authorization: "Bearer abc", "x-actor-email": "ta@career141.com", "x-actor-role": "user" })),
  { token: "abc", email: "ta@career141.com", role: "user" },
);

console.log("Service auth: token comparison and header validation passed.");
