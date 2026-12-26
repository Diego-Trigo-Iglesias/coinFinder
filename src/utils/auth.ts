import { AppError } from "./errors/AppError";

/**
 * Usuario de la sesión. Falla si no hay, aunque el middleware ya lo exija.
 */
export function requireUserId(locals: App.Locals): string {
  const { userId } = locals.auth();
  if (!userId) {
    throw new AppError("Debes iniciar sesión", 401, "UNAUTHORIZED");
  }
  return userId;
}
