import { AppError, validateExternalSourceUrl } from '@spodown/shared';

/**
 * Enforce source acquisition policy before invoking any media download tool.
 * Explicitly blocks DRM bypass attempts, anti-bot evasion, or unsafe SSRF URLs.
 */
export function assertAuthorizedAcquisitionPolicy({
  url = null,
  drmProtected = false,
  antiBotBlocked = false,
  requiresAuthSession = false,
  regionBlocked = false,
} = {}) {
  if (url) {
    validateExternalSourceUrl(url);
  }
  if (drmProtected) {
    throw new AppError(
      'Nguồn phát được bảo vệ DRM nên hệ thống từ chối trích xuất.',
      { statusCode: 422, code: 'DRM_PROTECTED_SOURCE' }
    );
  }
  if (antiBotBlocked) {
    throw new AppError(
      'Nguồn đích yêu cầu xác minh chống bot / CAPTCHA; không thể tự động tải.',
      { statusCode: 422, code: 'ANTI_BOT_CHALLENGE' }
    );
  }
  if (requiresAuthSession || regionBlocked) {
    throw new AppError(
      'Nguồn âm thanh yêu cầu quyền truy cập hợp lệ hoặc bị giới hạn khu vực.',
      { statusCode: 422, code: 'SOURCE_AUTHORIZATION_REQUIRED' }
    );
  }
  return true;
}
