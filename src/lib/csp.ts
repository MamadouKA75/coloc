/**
 * Content-Security-Policy stricte : scripts uniquement avec le nonce de la requête,
 * réseau limité à l'app et au projet Supabase configuré (.env), aucune intégration en iframe.
 * Les styles inline restent permis (attributs style de Framer Motion, couleurs des avatars).
 */
export function buildCsp(nonce: string, opts: { supabaseUrl?: string; dev?: boolean } = {}): string {
  let supabase = "";
  let supabaseWs = "";
  try {
    if (opts.supabaseUrl) {
      const u = new URL(opts.supabaseUrl);
      supabase = u.origin;
      supabaseWs = `${u.protocol === "https:" ? "wss:" : "ws:"}//${u.host}`;
    }
  } catch {
    /* URL invalide : on n'autorise rien de plus */
  }
  const list = (...xs: string[]) => xs.filter(Boolean).join(" ");
  return [
    "default-src 'self'",
    `script-src ${list("'self'", `'nonce-${nonce}'`, "'strict-dynamic'", opts.dev ? "'unsafe-eval'" : "")}`,
    "style-src 'self' 'unsafe-inline'",
    `img-src ${list("'self'", "blob:", "data:", supabase)}`,
    "font-src 'self'",
    `connect-src ${list("'self'", supabase, supabaseWs, opts.dev ? "ws:" : "")}`,
    "worker-src 'self'",
    "manifest-src 'self'",
    "object-src 'none'",
    "base-uri 'self'",
    "form-action 'self'",
    "frame-ancestors 'none'",
    opts.dev ? "" : "upgrade-insecure-requests",
  ]
    .filter(Boolean)
    .join("; ");
}
