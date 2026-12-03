import { ForbiddenError, UnauthorizedError } from '@spodown/shared';
import { verifySupabaseJwt } from './jwt.js';
import { ROLES, hasMinimumRole } from './roles.js';

export function extractBearerToken(req) {
  const authHeader = req.headers.authorization;
  if (typeof authHeader !== 'string') return null;
  const match = authHeader.match(/^Bearer\s+(.+)$/i);
  return match ? match[1].trim() : null;
}

/**
 * Create authentication & authorization middleware bound to optional DB profile lookup.
 */
export function createAuthMiddleware({
  resolveProfile = null,
  jwtConfig = () => ({}),
} = {}) {
  async function authenticateToken(req) {
    const token = extractBearerToken(req);
    if (!token) return null;

    const verified = await verifySupabaseJwt(token, jwtConfig());
    let profile = null;
    if (resolveProfile) {
      profile = await resolveProfile({
        id: verified.userId,
        email: verified.email,
      });
    }

    // Never trust role claims sent from frontend headers/body; use DB profile role or 'user'.
    const role = profile?.role || ROLES.USER;
    return {
      id: verified.userId,
      email: profile?.email || verified.email,
      displayName: profile?.display_name || 'User',
      role,
    };
  }

  async function requireAuth(req, _res, next) {
    try {
      const user = await authenticateToken(req);
      if (!user) {
        return next(new UnauthorizedError('Vui lòng đăng nhập để sử dụng chức năng này.'));
      }
      req.user = user;
      next();
    } catch (err) {
      next(err);
    }
  }

  async function attachOptionalUser(req, _res, next) {
    try {
      const token = extractBearerToken(req);
      if (!token) {
        req.user = null;
        return next();
      }
      req.user = await authenticateToken(req);
      next();
    } catch (err) {
      next(err);
    }
  }

  function requireRole(minRole) {
    return (req, _res, next) => {
      if (!req.user) {
        return next(new UnauthorizedError('Yêu cầu đăng nhập.'));
      }
      if (!hasMinimumRole(req.user.role, minRole)) {
        return next(new ForbiddenError('Bạn không đủ quyền truy cập tài nguyên này.'));
      }
      next();
    };
  }

  return {
    requireAuth,
    attachOptionalUser,
    requireRole,
  };
}
