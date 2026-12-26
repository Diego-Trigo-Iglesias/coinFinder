/**
 * Clase base de error de aplicación
 */
export class AppError extends Error {
  constructor(
    public message: string,
    public statusCode: number = 500,
    public code?: string,
    public details?: unknown,
  ) {
    super(message);
    this.name = this.constructor.name;
    Error.captureStackTrace(this, this.constructor);
  }
}

/**
 * Error por validación de entrada inválida
 */
export class ValidationError extends AppError {
  constructor(message: string, details?: unknown) {
    super(message, 400, "VALIDATION_ERROR", details);
  }
}

/**
 * Error para recurso no encontrado
 */
export class NotFoundError extends AppError {
  constructor(resource: string, id?: string | number) {
    super( `${resource}${id ? ` with id ${id}` : ""} not found`, 404, "NOT_FOUND" );
  }
}

/**
 * Error por conflicto con un recurso existente
 */
export class ConflictError extends AppError {
  constructor(message: string, details?: unknown) {
    super(message, 409, "CONFLICT", details);
  }
}

/**
 * Error por contenido demasiado grande
 */
export class PayloadTooLargeError extends AppError {
  constructor(message: string, details?: unknown) {
    super(message, 413, "PAYLOAD_TOO_LARGE", details);
  }
}

/**
 * Error por exceso de peticiones
 */
export class TooManyRequestsError extends AppError {
  constructor(message: string, details?: unknown) {
    super(message, 429, "TOO_MANY_REQUESTS", details);
  }
}

/**
 * Error para operaciones de base de datos
 */
export class DatabaseError extends AppError {
  constructor(message: string, details?: unknown) {
    super(message, 500, "DATABASE_ERROR", details);
  }
}

/**
 * Error para operaciones de procesamiento de imágenes
 */
export class ProcessingError extends AppError {
  constructor(message: string, details?: unknown) {
    super(message, 500, "PROCESSING_ERROR", details);
  }
}
