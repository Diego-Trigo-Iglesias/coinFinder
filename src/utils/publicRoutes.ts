// Clerk usa subrutas propias (/auth/sso-callback, /sign-in/factor-one...).
const AUTH_ROUTES = /^\/(auth|sign-in|sign-up)(\/|$)/;
const STATIC_FILES = new Set(["/manifest.json", "/robots.txt"]);

/** Rutas accesibles sin sesión. Todo lo que no esté aquí queda protegido. */
export function isPublicPath(pathname: string): boolean {
  return (
    AUTH_ROUTES.test(pathname) ||
    STATIC_FILES.has(pathname) ||
    pathname.startsWith("/favicon") ||
    pathname.startsWith("/assets/")
  );
}
