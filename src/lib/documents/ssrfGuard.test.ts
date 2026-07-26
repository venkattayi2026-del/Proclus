import { describe, it, expect } from "vitest";
import { assertSafeToFetch } from "./ssrfGuard";

describe("assertSafeToFetch", () => {
  it("allows a normal public https URL", () => {
    expect(() => assertSafeToFetch("https://example.com/article")).not.toThrow();
  });

  it("rejects a non-http(s) protocol", () => {
    expect(() => assertSafeToFetch("file:///etc/passwd")).toThrow();
    expect(() => assertSafeToFetch("ftp://example.com/x")).toThrow();
  });

  it("rejects an invalid URL", () => {
    expect(() => assertSafeToFetch("not a url")).toThrow();
  });

  it("rejects localhost", () => {
    expect(() => assertSafeToFetch("http://localhost:3000/admin")).toThrow();
  });

  it("rejects loopback IP literals", () => {
    expect(() => assertSafeToFetch("http://127.0.0.1/secret")).toThrow();
    expect(() => assertSafeToFetch("http://127.0.0.1:8080/")).toThrow();
  });

  it("rejects the cloud metadata address", () => {
    expect(() => assertSafeToFetch("http://169.254.169.254/latest/meta-data/")).toThrow();
  });

  it("rejects RFC1918 private ranges", () => {
    expect(() => assertSafeToFetch("http://10.0.0.5/")).toThrow();
    expect(() => assertSafeToFetch("http://172.16.0.1/")).toThrow();
    expect(() => assertSafeToFetch("http://192.168.1.1/")).toThrow();
  });

  it("allows a public IP that merely looks similar to a private range", () => {
    // 172.32.x.x is outside the 172.16-31 private block.
    expect(() => assertSafeToFetch("http://172.32.0.1/")).not.toThrow();
  });

  it("rejects .internal and .local hostnames", () => {
    expect(() => assertSafeToFetch("http://service.internal/")).toThrow();
    expect(() => assertSafeToFetch("http://printer.local/")).toThrow();
  });

  it("rejects IPv6 loopback", () => {
    expect(() => assertSafeToFetch("http://[::1]/")).toThrow();
  });
});
