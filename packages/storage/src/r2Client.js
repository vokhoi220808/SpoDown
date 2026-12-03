import crypto from 'node:crypto';
import fs from 'node:fs';
import fsp from 'node:fs/promises';
import { pipeline } from 'node:stream/promises';
import {
  S3Client,
  PutObjectCommand,
  GetObjectCommand,
  HeadObjectCommand,
  DeleteObjectCommand,
  HeadBucketCommand,
  ListObjectsV2Command,
} from '@aws-sdk/client-s3';
import { getSignedUrl } from '@aws-sdk/s3-request-presigner';

function sha256Buffer(buf) {
  return crypto.createHash('sha256').update(buf).digest('hex');
}

async function sha256File(filePath) {
  const hash = crypto.createHash('sha256');
  await new Promise((resolve, reject) => {
    const stream = fs.createReadStream(filePath);
    stream.on('data', (chunk) => hash.update(chunk));
    stream.on('end', resolve);
    stream.on('error', reject);
  });
  return hash.digest('hex');
}

export function resolveR2Config(env = process.env) {
  const accountId = env.R2_ACCOUNT_ID || '';
  const accessKeyId = env.R2_ACCESS_KEY_ID || '';
  const secretAccessKey = env.R2_SECRET_ACCESS_KEY || '';
  const bucket = env.R2_BUCKET || env.R2_BUCKET_NAME || '';
  const endpoint =
    env.R2_ENDPOINT ||
    (accountId ? `https://${accountId}.r2.cloudflarestorage.com` : '');

  const configured = Boolean(endpoint && accessKeyId && secretAccessKey && bucket);
  return { configured, accountId, accessKeyId, secretAccessKey, bucket, endpoint };
}

export function createR2StorageClient(configOverrides = {}) {
  const cfg = { ...resolveR2Config(), ...configOverrides };
  if (!cfg.configured) return null;

  const s3 = new S3Client({
    region: 'auto',
    endpoint: cfg.endpoint,
    forcePathStyle: true,
    credentials: {
      accessKeyId: cfg.accessKeyId,
      secretAccessKey: cfg.secretAccessKey,
    },
  });

  const defaultBucket = cfg.bucket;

  return {
    driver: 'r2',
    bucket: defaultBucket,

    async ping() {
      try {
        await s3.send(new HeadBucketCommand({ Bucket: defaultBucket }));
        return { configured: true, ok: true, bucket: defaultBucket };
      } catch (err) {
        return { configured: true, ok: false, error: err.message };
      }
    },

    async uploadBuffer({
      key,
      buffer,
      contentType = 'application/octet-stream',
      bucket = defaultBucket,
      metadata = {},
    }) {
      const checksumSha256 = sha256Buffer(buffer);
      await s3.send(
        new PutObjectCommand({
          Bucket: bucket,
          Key: key,
          Body: buffer,
          ContentType: contentType,
          ContentLength: buffer.length,
          Metadata: { ...metadata, sha256: checksumSha256 },
        })
      );
      const head = await this.headObject({ key, bucket });
      return {
        bucket,
        key,
        sizeBytes: head.sizeBytes,
        checksumSha256,
        etag: head.etag,
      };
    },

    async uploadFile({
      key,
      filePath,
      contentType = 'application/octet-stream',
      bucket = defaultBucket,
      metadata = {},
    }) {
      const stat = await fsp.stat(filePath);
      const checksumSha256 = await sha256File(filePath);
      const stream = fs.createReadStream(filePath);
      await s3.send(
        new PutObjectCommand({
          Bucket: bucket,
          Key: key,
          Body: stream,
          ContentType: contentType,
          ContentLength: stat.size,
          Metadata: { ...metadata, sha256: checksumSha256 },
        })
      );
      const head = await this.headObject({ key, bucket });
      return {
        bucket,
        key,
        sizeBytes: head.sizeBytes,
        checksumSha256,
        etag: head.etag,
      };
    },

    async downloadToFile({ key, filePath, bucket = defaultBucket }) {
      const res = await s3.send(new GetObjectCommand({ Bucket: bucket, Key: key }));
      await pipeline(res.Body, fs.createWriteStream(filePath));
      const stat = await fsp.stat(filePath);
      return { filePath, sizeBytes: stat.size };
    },

    async headObject({ key, bucket = defaultBucket }) {
      const res = await s3.send(new HeadObjectCommand({ Bucket: bucket, Key: key }));
      return {
        exists: true,
        bucket,
        key,
        sizeBytes: Number(res.ContentLength || 0),
        contentType: res.ContentType || 'application/octet-stream',
        etag: res.ETag || null,
        metadata: res.Metadata || {},
      };
    },

    async deleteObject({ key, bucket = defaultBucket }) {
      await s3.send(new DeleteObjectCommand({ Bucket: bucket, Key: key }));
      return { deleted: true, key };
    },

    async listPrefix({ prefix, bucket = defaultBucket, maxKeys = 100 }) {
      const res = await s3.send(
        new ListObjectsV2Command({
          Bucket: bucket,
          Prefix: prefix,
          MaxKeys: maxKeys,
        })
      );
      return (res.Contents || []).map((obj) => ({
        key: obj.Key,
        sizeBytes: Number(obj.Size || 0),
        lastModified: obj.LastModified || null,
      }));
    },

    async getPresignedDownloadUrl({
      key,
      bucket = defaultBucket,
      expiresInSeconds = 300,
      contentDisposition = undefined,
      contentType = undefined,
    }) {
      const cmd = new GetObjectCommand({
        Bucket: bucket,
        Key: key,
        ResponseContentDisposition: contentDisposition,
        ResponseContentType: contentType,
      });
      const url = await getSignedUrl(s3, cmd, {
        expiresIn: Math.min(3600, Math.max(30, Number(expiresInSeconds) || 300)),
      });
      return {
        url,
        expiresAt: new Date(
          Date.now() + Math.min(3600, Math.max(30, Number(expiresInSeconds) || 300)) * 1000
        ).toISOString(),
      };
    },

    async getPresignedUploadUrl({
      key,
      bucket = defaultBucket,
      contentType = 'application/octet-stream',
      expiresInSeconds = 300,
    }) {
      const cmd = new PutObjectCommand({
        Bucket: bucket,
        Key: key,
        ContentType: contentType,
      });
      const url = await getSignedUrl(s3, cmd, {
        expiresIn: Math.min(3600, Math.max(30, Number(expiresInSeconds) || 300)),
      });
      return { url };
    },

    async close() {
      s3.destroy();
    },
  };
}

/**
 * Deterministic in-memory storage driver implementing the same contract as R2 for tests/local dev.
 */
export function createMemoryStorageDriver({
  bucket = 'spodown-memory',
  baseUrl = 'https://r2-simulated.local',
} = {}) {
  const objects = new Map();

  const makeKey = (b, k) => `${b || bucket}::${k}`;

  return {
    driver: 'memory-simulated',
    bucket,
    objects,

    async ping() {
      return { configured: true, ok: true, bucket, simulated: true };
    },

    async uploadBuffer({
      key,
      buffer,
      contentType = 'application/octet-stream',
      bucket: targetBucket = bucket,
      metadata = {},
    }) {
      const buf = Buffer.isBuffer(buffer) ? Buffer.from(buffer) : Buffer.from(buffer);
      const checksumSha256 = sha256Buffer(buf);
      const etag = `"${checksumSha256.slice(0, 32)}"`;
      objects.set(makeKey(targetBucket, key), {
        bucket: targetBucket,
        key,
        buffer: buf,
        sizeBytes: buf.length,
        contentType,
        checksumSha256,
        etag,
        metadata: { ...metadata, sha256: checksumSha256 },
        lastModified: new Date(),
      });
      return {
        bucket: targetBucket,
        key,
        sizeBytes: buf.length,
        checksumSha256,
        etag,
      };
    },

    async uploadFile({
      key,
      filePath,
      contentType = 'application/octet-stream',
      bucket: targetBucket = bucket,
      metadata = {},
    }) {
      const buffer = await fsp.readFile(filePath);
      return this.uploadBuffer({ key, buffer, contentType, bucket: targetBucket, metadata });
    },

    async downloadToFile({ key, filePath, bucket: targetBucket = bucket }) {
      const entry = objects.get(makeKey(targetBucket, key));
      if (!entry) {
        const err = new Error(`NoSuchKey: ${key}`);
        err.name = 'NoSuchKey';
        throw err;
      }
      await fsp.writeFile(filePath, entry.buffer);
      return { filePath, sizeBytes: entry.sizeBytes };
    },

    async headObject({ key, bucket: targetBucket = bucket }) {
      const entry = objects.get(makeKey(targetBucket, key));
      if (!entry) {
        const err = new Error(`NotFound: ${key}`);
        err.name = 'NotFound';
        throw err;
      }
      return {
        exists: true,
        bucket: entry.bucket,
        key: entry.key,
        sizeBytes: entry.sizeBytes,
        contentType: entry.contentType,
        etag: entry.etag,
        metadata: entry.metadata,
      };
    },

    async deleteObject({ key, bucket: targetBucket = bucket }) {
      objects.delete(makeKey(targetBucket, key));
      return { deleted: true, key };
    },

    async listPrefix({ prefix, bucket: targetBucket = bucket, maxKeys = 100 }) {
      const out = [];
      for (const entry of objects.values()) {
        if (entry.bucket === targetBucket && entry.key.startsWith(prefix)) {
          out.push({
            key: entry.key,
            sizeBytes: entry.sizeBytes,
            lastModified: entry.lastModified,
          });
          if (out.length >= maxKeys) break;
        }
      }
      return out;
    },

    async getPresignedDownloadUrl({
      key,
      bucket: targetBucket = bucket,
      expiresInSeconds = 300,
      contentDisposition = undefined,
    }) {
      const ttl = Math.min(3600, Math.max(30, Number(expiresInSeconds) || 300));
      const expiresAt = new Date(Date.now() + ttl * 1000).toISOString();
      const sig = crypto
        .createHmac('sha256', 'simulated-signing-secret')
        .update(`${targetBucket}/${key}:${expiresAt}`)
        .digest('hex')
        .slice(0, 24);
      const disp = contentDisposition ? `&disp=${encodeURIComponent(contentDisposition)}` : '';
      return {
        url: `${baseUrl}/${targetBucket}/${key}?X-Amz-Signature=${sig}&expires=${encodeURIComponent(expiresAt)}${disp}`,
        expiresAt,
      };
    },

    async getPresignedUploadUrl({
      key,
      bucket: targetBucket = bucket,
      expiresInSeconds = 300,
    }) {
      const ttl = Math.min(3600, Math.max(30, Number(expiresInSeconds) || 300));
      const expiresAt = new Date(Date.now() + ttl * 1000).toISOString();
      return {
        url: `${baseUrl}/upload/${targetBucket}/${key}?expires=${encodeURIComponent(expiresAt)}`,
      };
    },

    async close() {},
  };
}
