import { describe, expect, it } from "vitest";
import { isPublicPath } from "../src/utils/publicRoutes";
import { escapeHtml } from "../src/utils/escapeHtml";

describe("isPublicPath", () => {
  it.each([
    "/auth",
    "/auth/",
    "/auth/sso-callback",
    "/sign-in/factor-one",
    "/sign-up/verify-email-address",
    "/favicon.svg",
    "/manifest.json",
    "/assets/page.js",
  ])("%s es pública", (path) => expect(isPublicPath(path)).toBe(true));

  it.each([
    "/",
    "/upload",
    "/collection",
    "/history",
    "/coin-detail/1",
    "/api/upload",
    "/api/save-coin",
    "/api/coins/1",
    "/api/coin-image/1",
    "/api/coins-paginated",
    "/authors",
    "/sign-in-admin",
    "/api/auth",
    "//auth",
  ])("%s exige sesión", (path) => expect(isPublicPath(path)).toBe(false));
});

it("escapeHtml neutraliza etiquetas y atributos", () => {
  expect(escapeHtml(`<img src=x onerror="a('b')">`)).toBe(
    "&lt;img src=x onerror=&quot;a(&#039;b&#039;)&quot;&gt;",
  );
  expect(escapeHtml(undefined)).toBe("");
});
