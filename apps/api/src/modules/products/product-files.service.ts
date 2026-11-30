import { Injectable } from '@nestjs/common';
import { z } from 'zod';
import { notFound, unprocessable } from '../../common/errors';
import type { AuthContext } from '../../common/request-context';
import { optionalText } from '../../common/schemas';
import { TenantDb, type Tx } from '../../prisma/tenant-db.service';
import { AuditService } from '../core/audit.service';
import { FileStore, fileMetaSelect, type UploadedFileData } from '../files/files';

/** Images and documents per product (keeps the catalogue page and PDFs light). */
const MAX_FILES = { image: 12, document: 20 } as const;

export const uploadFields = z.object({
  kind: z
    .enum(['image', 'document'])
    .describe('image (JPEG, PNG, WebP; max 5 MB) or document (PDF; max 15 MB)'),
  title: optionalText(200).describe('Shown instead of the file name, e.g. "Brochure 2026"'),
});
export const updateFileBody = z.object({
  title: optionalText(200),
  sortOrder: z.number().int().min(0).max(1000).optional().describe('Images: 0 is the main image'),
});

export const productFileSelect = {
  id: true,
  kind: true,
  title: true,
  sortOrder: true,
  createdAt: true,
  file: { select: fileMetaSelect },
} as const;

@Injectable()
export class ProductFilesService {
  constructor(
    private readonly db: TenantDb,
    private readonly files: FileStore,
    private readonly audit: AuditService,
  ) {}

  upload(
    ctx: AuthContext,
    productId: string,
    fields: z.infer<typeof uploadFields>,
    upload?: UploadedFileData,
  ) {
    // Check the file before opening a transaction (no work for oversized or wrong files).
    this.files.validate(fields.kind === 'image' ? 'product_image' : 'product_document', upload);
    return this.db.run(ctx.organizationId, async (tx) => {
      await this.findProduct(tx, ctx, productId);
      const count = await tx.productFile.count({ where: { productId, kind: fields.kind } });
      if (count >= MAX_FILES[fields.kind]) {
        throw unprocessable(
          'TOO_MANY_FILES',
          `A product can have at most ${MAX_FILES[fields.kind]} ${fields.kind === 'image' ? 'images' : 'documents'}`,
        );
      }
      const stored = await this.files.save(
        tx,
        ctx,
        fields.kind === 'image' ? 'product_image' : 'product_document',
        upload,
      );
      const created = await tx.productFile.create({
        data: {
          organizationId: ctx.organizationId,
          productId,
          fileId: stored.id,
          kind: fields.kind,
          title: fields.title ?? null,
          sortOrder: count,
        },
        select: productFileSelect,
      });
      await this.audit.record(tx, ctx, {
        action: 'product.file_added',
        entityType: 'product',
        entityId: productId,
        after: created,
      });
      return created;
    });
  }

  update(ctx: AuthContext, productId: string, id: string, body: z.infer<typeof updateFileBody>) {
    return this.db.run(ctx.organizationId, async (tx) => {
      const before = await this.find(tx, ctx, productId, id);
      if (body.sortOrder !== undefined && body.sortOrder !== before.sortOrder) {
        // Move the file to the requested position and renumber its siblings 0..n-1.
        const siblings = await tx.productFile.findMany({
          where: { productId, kind: before.kind, id: { not: id } },
          orderBy: [{ sortOrder: 'asc' }, { createdAt: 'asc' }],
          select: { id: true },
        });
        const position = Math.min(body.sortOrder, siblings.length);
        const ordered = [...siblings.slice(0, position), { id }, ...siblings.slice(position)];
        for (const [index, sibling] of ordered.entries()) {
          await tx.productFile.update({ where: { id: sibling.id }, data: { sortOrder: index } });
        }
      }
      const after = await tx.productFile.update({
        where: { id },
        data: { title: body.title },
        select: productFileSelect,
      });
      await this.audit.record(tx, ctx, {
        action: 'product.file_updated',
        entityType: 'product',
        entityId: productId,
        before,
        after,
      });
      return after;
    });
  }

  async remove(ctx: AuthContext, productId: string, id: string) {
    const storageKey = await this.db.run(ctx.organizationId, async (tx) => {
      const before = await this.find(tx, ctx, productId, id);
      // Deleting the stored file removes the product link too (cascade).
      const deleted = await tx.storedFile.delete({
        where: { id: before.file.id },
        select: { storageKey: true },
      });
      const rest = await tx.productFile.findMany({
        where: { productId, kind: before.kind },
        orderBy: { sortOrder: 'asc' },
        select: { id: true },
      });
      for (const [index, file] of rest.entries()) {
        await tx.productFile.update({ where: { id: file.id }, data: { sortOrder: index } });
      }
      await this.audit.record(tx, ctx, {
        action: 'product.file_removed',
        entityType: 'product',
        entityId: productId,
        before,
      });
      return deleted.storageKey;
    });
    await this.files.discard([storageKey]);
  }

  content(ctx: AuthContext, productId: string, id: string) {
    return this.db.run(ctx.organizationId, async (tx) => {
      const link = await this.find(tx, ctx, productId, id);
      return this.files.read(tx, ctx.organizationId, link.file.id);
    });
  }

  /** The product's main image (for PDFs), or null. */
  async mainImage(tx: Tx, organizationId: string, productId: string) {
    const link = await tx.productFile.findFirst({
      where: { organizationId, productId, kind: 'image' },
      orderBy: { sortOrder: 'asc' },
      select: { file: { select: { contentType: true, content: true, storageKey: true } } },
    });
    return link
      ? { contentType: link.file.contentType, content: await this.files.contentOf(link.file) }
      : null;
  }

  private async findProduct(tx: Tx, ctx: AuthContext, productId: string) {
    const product = await tx.product.findFirst({
      where: { id: productId, organizationId: ctx.organizationId, deletedAt: null },
      select: { id: true },
    });
    if (!product) {
      throw notFound('Product');
    }
  }

  private async find(tx: Tx, ctx: AuthContext, productId: string, id: string) {
    await this.findProduct(tx, ctx, productId);
    const link = await tx.productFile.findFirst({
      where: { id, productId, organizationId: ctx.organizationId },
      select: productFileSelect,
    });
    if (!link) {
      throw notFound('Product file');
    }
    return link;
  }
}
