import { createRemoteJWKSet, jwtVerify } from 'jose';
import { UnauthorizedError } from '@spodown/shared';

const jwksCache = new Map();

function getRemoteJwks(supabaseUrl) {
  const base = String(supabaseUrl || '').trim().replace(/\/+$/, '');
  if (!base) return null;
  if (!jwksCache.has(base)) {
    const jwksUrl = new URL(`${base}/auth/v1/.well-known/jwks.json`);
    jwksCache.set(base, createRemoteJWKSet(jwksUrl));
  }
  return jwksCache.get(base);
}

/**
 * Verify a Supabase JWT checking issuer, audience, signature, and expiration.
 */
export async function verifySupabaseJwt(
  token,
  {
    supabaseUrl = process.env.SUPABASE_URL,
    jwtSecret = process.env.SUPABASE_JWT_SECRET,
    audience = 'authenticated',
  } = {}
) {
  if (!token || typeof token !== 'string') {
    throw new UnauthorizedError('Thiếu access token.');
  }

  const baseUrl = String(supabaseUrl || '').trim().replace(/\/+$/, '');
  const expectedIssuer = baseUrl ? `${baseUrl}/auth/v1` : undefined;

  const verifyOptions = {
    audience,
    ...(expectedIssuer ? { issuer: expectedIssuer } : {}),
  };

  try {
    let result;
    if (jwtSecret) {
      const secretKey = new TextEncoder().encode(jwtSecret);
      result = await jwtVerify(token, secretKey, verifyOptions);
    } else if (baseUrl) {
      const jwks = getRemoteJwks(baseUrl);
      result = await jwtVerify(token, jwks, verifyOptions);
    } else {
      throw new UnauthorizedError('Hệ thống xác thực chưa được cấu hình.');
    }

    const { payload } = result;
    if (!payload?.sub) {
      throw new UnauthorizedError('Token không chứa định danh người dùng.');
    }

    return {
      userId: String(payload.sub),
      email: payload.email ? String(payload.email) : null,
      claims: payload,
    };
  } catch (err) {
    if (err instanceof UnauthorizedError) throw err;
    throw new UnauthorizedError('Phiên đăng nhập không hợp lệ hoặc đã hết hạn.');
  }
}
