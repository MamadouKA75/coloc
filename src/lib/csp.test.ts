import { describe, expect, it } from "vitest";
import { buildCsp } from "./csp";

describe("CSP", () => {
  it("production : nonce, Supabase seulement, pas d'eval", () => {
    const c = buildCsp("abc", { supabaseUrl: "https://xyz.supabase.co" });
    expect(c).toContain("script-src 'self' 'nonce-abc' 'strict-dynamic'");
    expect(c).not.toContain("unsafe-eval");
    expect(c).toContain("connect-src 'self' https://xyz.supabase.co wss://xyz.supabase.co");
    expect(c).toContain("img-src 'self' blob: data: https://xyz.supabase.co");
    expect(c).toContain("frame-ancestors 'none'");
    expect(c).toContain("upgrade-insecure-requests");
  });
  it("dev : eval et websocket de rechargement autorisés", () => {
    const c = buildCsp("abc", { dev: true });
    expect(c).toContain("'unsafe-eval'");
    expect(c).toContain("connect-src 'self' ws:");
  });
  it("URL Supabase invalide : rien de plus n'est autorisé", () => {
    expect(buildCsp("n", { supabaseUrl: "pas une url" })).toContain("connect-src 'self';");
  });
});
