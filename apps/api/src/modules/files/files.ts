import { createHash, randomUUID } from 'node:crypto';
import { DeleteObjectCommand, GetObjectCommand, PutObjectCommand, S3Client } from '@aws-sdk/client-s3';
import { Global, Inject, Injectable, Logger, Module } from '@nestjs/common';
import type { StoredFilePurpose } from '@crm/db';
import type { Response } from 'express';
import { notFound, unprocessable } from '../../common/errors';
import type { AuthContext } from '../../common/request-context';
import { ENV, type Env } from '../../config/env';
import type { Tx } from '../../prisma/tenant-db.service';

/** What multer hands over for a single uploaded file (memory storage). */
export interface UploadedFileData {
  originalname: string;
  mimetype: string;
  size: number;
  buffer: Buffer;
}

const MB = 1024 * 1024;

/** Upload size limit for every route (multer); each purpose has its own, smaller limit below. */
export const MAX_UPLOAD_BYTES = 15 * MB;

const RULES: Record<StoredFilePurpose, { types: string[]; maxBytes: number; label: string }> = {
  product_image: {
    types: ['image/jpeg', 'image/png', 'image/webp'],
    maxBytes: 5 * MB,
    label: 'JPEG, PNG or WebP image',
  },
  product_document: { types: ['application/pdf'], maxBytes: 15 * MB, label: 'PDF document' },
  company_logo: { types: ['image/jpeg', 'image/png'], maxBytes: 1 * MB, label: 'PNG or JPEG image' },
};

const EXTENSIONS: Record<string, string> = {
  'image/jpeg': 'jpg',
  'image/png': 'png',
  'image/webp': 'webp',
  'application/pdf': 'pdf',
};

/**
 * The real type of a file from its first bytes. The browser's Content-Type and the file name are
 * never trusted, so an HTML or SVG file renamed to .png is rejected.
 */
export function detectContentType(data: Buffer): string | null {
  if (
    data.length >= 8 &&
    data.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))
  ) {
    return 'image/png';
  }
  if (data.length >= 3 && data[0] === 0xff && data[1] === 0xd8 && data[2] === 0xff) {
    return 'image/jpeg';
  }
  if (
    data.length >= 12 &&
    data.toString('latin1', 0, 4) === 'RIFF' &&
    data.toString('latin1', 8, 12) === 'WEBP'
  ) {
    return 'image/webp';
  }
  if (data.length >= 5 && data.toString('latin1', 0, 5) === '%PDF-') {
    return 'application/pdf';
  }
  return null;
}

/** A file name that is safe in headers and on every operating system, with the detected extension. */
export function safeFileName(original: string, contentType: string): string {
  const extension = EXTENSIONS[contentType] ?? 'bin';
  // Only the last path segment counts ("../../etc/passwd" → "passwd").
  const name = original.split(/[\\/]/).pop() ?? '';
  const base =
    name
      .replace(/\.[^.]*$/, '')
      .normalize('NFKD')
      .replace(/[^\w\s.-]/g, '')
      .replace(/\s+/g, '-')
      .replace(/^[-.]+|[-.]+$/g, '')
      .slice(0, 120) || 'file';
  return `${base}.${extension}`;
}

/** Sends a stored file with headers that stop browsers from running anything inside it. */
export function sendFile(
  res: Response,
  file: { fileName: string; contentType: string; content: Uint8Array },
  disposition: 'inline' | 'attachment' = 'inline',
): void {
  res
    .status(200)
    .type(file.contentType)
    .setHeader('Content-Length', String(file.content.byteLength))
    .setHeader(
      'Content-Disposition',
      `${disposition}; filename="${file.fileName.replace(/[^\w.-]/g, '_')}"; filename*=UTF-8''${encodeURIComponent(file.fileName)}`,
    )
    .setHeader('Cache-Control', 'private, max-age=300')
    .setHeader('X-Content-Type-Options', 'nosniff');
  if (file.contentType.startsWith('image/')) {
    // Images opened directly can never run anything. (Not for PDFs: browsers' built-in PDF viewers
    // refuse to load inside a sandboxed document.)
    res.setHeader('Content-Security-Policy', "default-src 'none'; img-src 'self' data:; sandbox");
  }
  res.send(Buffer.from(file.content));
}

export const fileMetaSelect = {
  id: true,
  fileName: true,
  contentType: true,
  byteSize: true,
  createdAt: true,
} as const;

/**
 * Stores uploaded files in PostgreSQL. Files are tenant rows like everything else, so row-level
 * security, backups and transactions cover them. Callers check permissions; this class checks the
 * file itself.
 */
@Injectable()
/**
 * Where file contents live. In AWS: a private S3 bucket (FILES_BUCKET), encrypted at rest, reached
 * only by the API's task role. Without a bucket (local development, tests) contents stay in
 * PostgreSQL, so the application works the same everywhere.
 */
export abstract class ObjectStorage {
  abstract readonly enabled: boolean;
  abstract put(key: string, body: Buffer, contentType: string): Promise<void>;
  abstract get(key: string): Promise<Buffer>;
  abstract remove(key: string): Promise<void>;
}

@Injectable()
export class S3ObjectStorage extends ObjectStorage {
  private readonly client?: S3Client;
  private readonly bucket?: string;

  constructor(@Inject(ENV) env: Env) {
    super();
    if (env.FILES_BUCKET) {
      // Credentials come from the ECS task role; never from files or environment variables.
      this.client = new S3Client({ region: env.AWS_REGION });
      this.bucket = env.FILES_BUCKET;
    }
  }

  get enabled(): boolean {
    return Boolean(this.client);
  }

  async put(key: string, body: Buffer, contentType: string): Promise<void> {
    await this.s3().send(
      new PutObjectCommand({
        Bucket: this.bucket,
        Key: key,
        Body: body,
        ContentType: contentType,
        ServerSideEncryption: 'AES256',
      }),
    );
  }

  async get(key: string): Promise<Buffer> {
    const result = await this.s3().send(new GetObjectCommand({ Bucket: this.bucket, Key: key }));
    if (!result.Body) throw notFound('File');
    return Buffer.from(await result.Body.transformToByteArray());
  }

  async remove(key: string): Promise<void> {
    await this.s3().send(new DeleteObjectCommand({ Bucket: this.bucket, Key: key }));
  }

  private s3(): S3Client {
    if (!this.client) throw new Error('FILES_BUCKET is not configured');
    return this.client;
  }
}

/** A stored file's location: bytes in PostgreSQL or an S3 key. */
export interface StoredContent {
  content: Uint8Array | null;
  storageKey: string | null;
}

@Injectable()
export class FileStore {
  private readonly logger = new Logger(FileStore.name);

  constructor(private readonly storage: ObjectStorage) {}

  validate(purpose: StoredFilePurpose, upload: UploadedFileData | undefined) {
    if (!upload || upload.size === 0) {
      throw unprocessable('FILE_REQUIRED', 'Choose a file to upload', [
        { path: 'file', message: 'is required' },
      ]);
    }
    const rule = RULES[purpose];
    if (upload.size > rule.maxBytes) {
      throw unprocessable(
        'FILE_TOO_LARGE',
        `The file is ${(upload.size / MB).toFixed(1)} MB; the limit is ${rule.maxBytes / MB} MB`,
        [{ path: 'file', message: `must be at most ${rule.maxBytes / MB} MB` }],
      );
    }
    const contentType = detectContentType(upload.buffer);
    if (!contentType || !rule.types.includes(contentType)) {
      throw unprocessable('UNSUPPORTED_FILE_TYPE', `Upload a ${rule.label}`, [
        { path: 'file', message: `must be a ${rule.label}` },
      ]);
    }
    return contentType;
  }

  async save(tx: Tx, ctx: AuthContext, purpose: StoredFilePurpose, upload: UploadedFileData | undefined) {
    const contentType = this.validate(purpose, upload);
    const data = upload!.buffer;
    // The object is written first; if the database insert then fails, an unreferenced object is
    // left behind (harmless, never served).
    const storageKey = this.storage.enabled ? `${ctx.organizationId}/${purpose}/${randomUUID()}` : null;
    if (storageKey) {
      await this.storage.put(storageKey, data, contentType);
    }
    return tx.storedFile.create({
      data: {
        organizationId: ctx.organizationId,
        purpose,
        fileName: safeFileName(upload!.originalname, contentType),
        contentType,
        byteSize: data.length,
        sha256: createHash('sha256').update(data).digest('hex'),
        content: storageKey ? null : new Uint8Array(data),
        storageKey,
        createdById: ctx.userId,
      },
      select: fileMetaSelect,
    });
  }

  async read(tx: Tx, organizationId: string, id: string) {
    const file = await tx.storedFile.findFirst({
      where: { id, organizationId },
      select: { fileName: true, contentType: true, content: true, storageKey: true },
    });
    if (!file) {
      throw notFound('File');
    }
    return { fileName: file.fileName, contentType: file.contentType, content: await this.contentOf(file) };
  }

  /** The bytes of a stored file, wherever they are kept. */
  async contentOf(file: StoredContent): Promise<Buffer> {
    if (file.storageKey) {
      return this.storage.get(file.storageKey);
    }
    if (!file.content) {
      throw notFound('File');
    }
    return Buffer.from(file.content);
  }

  /**
   * Deletes S3 objects of files whose database rows were deleted. Call after the transaction has
   * committed; a failure only leaves an unreferenced object (logged).
   */
  async discard(keys: (string | null | undefined)[]): Promise<void> {
    for (const key of keys) {
      if (!key) continue;
      try {
        await this.storage.remove(key);
      } catch (error) {
        this.logger.warn({ err: error, key }, 'Could not delete a stored file object');
      }
    }
  }
}

/** File storage for every module (S3 in AWS, PostgreSQL otherwise). */
@Global()
@Module({
  providers: [FileStore, { provide: ObjectStorage, useClass: S3ObjectStorage }],
  exports: [FileStore, ObjectStorage],
})
export class FilesModule {}
