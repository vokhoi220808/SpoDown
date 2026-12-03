import assert from 'node:assert/strict';
import test from 'node:test';
import {
  ValidationError,
  formatApiError,
  isPrivateOrReservedIp,
  sanitizeFileName,
  validateExternalSourceUrl,
  validateMediaOptions,
} from '@spodown/shared';

test('isPrivateOrReservedIp blocks loopback, RFC1918, metadata, and IPv6 ULA', () => {
  for (const ip of [
    '127.0.0.1',
    '127.255.255.1',
    '10.0.0.1',
    '172.16.5.4',
    '192.168.1.1',
    '169.254.169.254',
    '0.0.0.0',
    '100.64.0.1',
    '::1',
    '::',
    'fe80::1',
    'fc00::1',
    'fd12:3456::1',
    '::ffff:127.0.0.1',
    '::ffff:169.254.169.254',
  ]) {
    assert.equal(isPrivateOrReservedIp(ip), true, `Expected ${ip} to be blocked`);
  }

  for (const pubIp of ['8.8.8.8', '1.1.1.1', '142.250.190.78', '2606:4700:4700::1111']) {
    assert.equal(isPrivateOrReservedIp(pubIp), false, `Expected ${pubIp} to be allowed`);
  }
});

test('validateExternalSourceUrl accepts Spotify and YouTube URLs and Spotify URIs', () => {
  const sp = validateExternalSourceUrl('https://open.spotify.com/playlist/37i9dQZF1DXcBWIGoYBM5M?si=abc');
  assert.equal(sp.kind, 'http-url');

  const yt = validateExternalSourceUrl('https://music.youtube.com/playlist?list=PL123');
  assert.equal(yt.kind, 'http-url');

  const uri = validateExternalSourceUrl('spotify:playlist:37i9dQZF1DXcBWIGoYBM5M');
  assert.equal(uri.kind, 'spotify-uri');
});

test('validateExternalSourceUrl rejects SSRF, unsupported hosts, ports, and bad schemes', () => {
  const badInputs = [
    '',
    'file:///etc/passwd',
    'javascript:alert(1)',
    'http://127.0.0.1:3000/api/health',
    'http://169.254.169.254/latest/meta-data/',
    'https://evil.example.com/playlist/123',
    'https://open.spotify.com:8443/playlist/123',
    'https://user:pass@open.spotify.com/playlist/123',
    `https://open.spotify.com/playlist/${'a'.repeat(2100)}`,
  ];

  for (const bad of badInputs) {
    assert.throws(() => validateExternalSourceUrl(bad), ValidationError, `Should reject: ${bad}`);
  }
});

test('sanitizeFileName strips OS-unsafe chars while keeping Unicode', () => {
  assert.equal(
    sanitizeFileName('01 - Sơn Tùng M-TP: Có Chắc Yêu? <Live>'),
    '01 - Sơn Tùng M-TP Có Chắc Yêu Live'
  );
  assert.equal(sanitizeFileName('   ...   '), 'untitled');
});

test('validateMediaOptions validates format, bitrate, template, and folder structure', () => {
  const ok = validateMediaOptions({
    audioFormat: 'flac',
    bitrate: '320',
    fileTemplate: '{artist} - {title}',
    folderStructure: 'artist',
    normalizeAudio: true,
    embedLyrics: false,
  });
  assert.equal(ok.audioFormat, 'flac');
  assert.equal(ok.normalizeAudio, true);
  assert.equal(ok.embedLyrics, false);

  assert.throws(() => validateMediaOptions({ audioFormat: 'ogg' }), ValidationError);
  assert.throws(() => validateMediaOptions({ bitrate: '999' }), ValidationError);
  assert.throws(() => validateMediaOptions({ fileTemplate: '{evil}' }), ValidationError);
  assert.throws(() => validateMediaOptions({ folderStructure: '../root' }), ValidationError);
});

test('formatApiError hides internal error messages in production mode', () => {
  const internal = new Error('DB password leaked in stack');
  const prod = formatApiError(internal, 'req-123', true);
  assert.equal(prod.statusCode, 500);
  assert.equal(prod.payload.error.code, 'INTERNAL_ERROR');
  assert.equal(prod.payload.error.requestId, 'req-123');
  assert.equal(prod.payload.error.message.includes('password'), false);

  const val = new ValidationError('Bad input');
  const clientErr = formatApiError(val, 'req-456', true);
  assert.equal(clientErr.statusCode, 400);
  assert.equal(clientErr.payload.error.code, 'VALIDATION_ERROR');
  assert.equal(clientErr.payload.error.message, 'Bad input');
});
