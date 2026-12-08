import { describe, expect, it } from "vitest";
import { buildGuestLink, isLoopbackHost, resolveGuestBaseUrl, sameInstant } from "./guestLink";

describe("resolveGuestBaseUrl", () => {
  it("prefers the configured phone-accessible URL and strips trailing slashes", () => {
    expect(resolveGuestBaseUrl("http://192.168.0.10:5173/", "http://localhost:5173")).toEqual({
      ok: true,
      baseUrl: "http://192.168.0.10:5173",
    });
    expect(resolveGuestBaseUrl("https://wms.example.com/app/", "http://localhost:5173")).toEqual({
      ok: true,
      baseUrl: "https://wms.example.com/app",
    });
  });

  it("falls back to the current origin when it is not a loopback host", () => {
    expect(resolveGuestBaseUrl("", "http://10.0.0.5:5173")).toEqual({
      ok: true,
      baseUrl: "http://10.0.0.5:5173",
    });
  });

  it.each(["http://localhost:5173", "http://127.0.0.1:5173", "http://[::1]:5173", "http://0.0.0.0:5173", "http://app.localhost"])(
    "never produces links for loopback %s",
    (url) => {
      const configured = resolveGuestBaseUrl(url, "http://10.0.0.5");
      expect(configured.ok).toBe(false);
      expect(resolveGuestBaseUrl("", url).ok).toBe(false);
      if (!configured.ok) expect(configured.reason).toContain("VITE_GUEST_APP_BASE_URL");
    }
  );

  it("rejects invalid, non-http and query/fragment base URLs", () => {
    expect(resolveGuestBaseUrl("not a url", "http://10.0.0.5").ok).toBe(false);
    expect(resolveGuestBaseUrl("ftp://10.0.0.5", "http://10.0.0.5").ok).toBe(false);
    expect(resolveGuestBaseUrl("http://10.0.0.5/?x=1", "http://10.0.0.5").ok).toBe(false);
  });

  it("detects loopback hosts", () => {
    expect(isLoopbackHost("LOCALHOST")).toBe(true);
    expect(isLoopbackHost("127.1.2.3")).toBe(true);
    expect(isLoopbackHost("192.168.1.2")).toBe(false);
  });
});

describe("buildGuestLink", () => {
  it("keeps the token in the URL fragment", () => {
    const link = buildGuestLink("http://192.168.0.10:5173", "/guest/spot-tasks/ST-1#token=abc_-1", "abc_-1");
    expect(link).toBe("http://192.168.0.10:5173/guest/spot-tasks/ST-1#token=abc_-1");
    expect(new URL(link).search).toBe("");
  });

  it("refuses paths that would leak the token into a query or do not match it", () => {
    expect(() => buildGuestLink("http://h", "/guest/spot-tasks/ST-1?token=abc", "abc")).toThrow();
    expect(() => buildGuestLink("http://h", "/guest/spot-tasks/ST-1#token=other", "abc")).toThrow();
    expect(() => buildGuestLink("http://h", "guest/spot-tasks/ST-1#token=abc", "abc")).toThrow();
  });
});

describe("sameInstant", () => {
  it("compares ISO instants independent of precision", () => {
    expect(sameInstant("2026-12-04T10:00:00Z", "2026-12-04T10:00:00.000Z")).toBe(true);
    expect(sameInstant("2026-12-04T10:00:00Z", "2026-12-04T10:00:01Z")).toBe(false);
    expect(sameInstant(null, null)).toBe(true);
  });
});


