export class AppError extends Error {
  constructor(message, { statusCode = 500, code = 'INTERNAL_ERROR', details = null } = {}) {
    super(message);
    this.name = this.constructor.name;
    this.statusCode = statusCode;
    this.code = code;
    this.details = details;
  }
}

export class ValidationError extends AppError {
  constructor(message, details = null) {
    super(message, { statusCode: 400, code: 'VALIDATION_ERROR', details });
  }
}

export class UnauthorizedError extends AppError {
  constructor(message = 'Yêu cầu xác thực để tiếp tục.') {
    super(message, { statusCode: 401, code: 'UNAUTHORIZED' });
  }
}

export class ForbiddenError extends AppError {
  constructor(message = 'Bạn không có quyền thực hiện thao tác này.') {
    super(message, { statusCode: 403, code: 'FORBIDDEN' });
  }
}

export class NotFoundError extends AppError {
  constructor(message = 'Không tìm thấy tài nguyên yêu cầu.') {
    super(message, { statusCode: 404, code: 'NOT_FOUND' });
  }
}

export class ConflictError extends AppError {
  constructor(message = 'Xung đột trạng thái tài nguyên.') {
    super(message, { statusCode: 409, code: 'CONFLICT' });
  }
}

export class RateLimitError extends AppError {
  constructor(message = 'Quá nhiều yêu cầu. Vui lòng thử lại sau.') {
    super(message, { statusCode: 429, code: 'RATE_LIMITED' });
  }
}

export function formatApiError(err, requestId, isProd = false) {
  const statusCode = err instanceof AppError ? err.statusCode : 500;
  const code = err instanceof AppError ? err.code : 'INTERNAL_ERROR';
  const message =
    statusCode >= 500 && isProd
      ? 'Lỗi hệ thống máy chủ. Vui lòng thử lại sau.'
      : err?.message || 'Lỗi không xác định.';

  const payload = {
    error: {
      code,
      message,
      requestId: requestId || null,
    },
  };

  if (!isProd && err instanceof AppError && err.details) {
    payload.error.details = err.details;
  }
  return { statusCode, payload };
}
