import {
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  Param,
  Patch,
  Post,
  Res,
  UploadedFile,
  UseInterceptors,
} from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import { ApiBody, ApiConsumes, ApiOperation, ApiProduces, ApiTags } from '@nestjs/swagger';
import type { Response } from 'express';
import { z } from 'zod';
import { GST_RATES, GST_STATES, UQC_UNITS } from '../../common/gst-reference';
import type { AuthContext } from '../../common/request-context';
import { idParam } from '../../common/schemas';
import { Ctx, Member, RequirePermission } from '../access/access.decorators';
import { MAX_UPLOAD_BYTES, sendFile, type UploadedFileData } from '../files/files';
import { attributeBody, ProductAttributesService, updateAttributeBody } from './product-attributes.service';
import { ProductFilesService, updateFileBody, uploadFields } from './product-files.service';

const fileParams = z.object({ id: z.uuid(), fileId: z.uuid() });
type IdParam = z.infer<typeof idParam>;
type FileParams = z.infer<typeof fileParams>;

export const uploadInterceptor = FileInterceptor('file', {
  limits: { fileSize: MAX_UPLOAD_BYTES, files: 1 },
});

@ApiTags('Products')
@Controller('product-attributes')
export class ProductAttributesController {
  constructor(private readonly attributes: ProductAttributesService) {}

  @Get()
  @RequirePermission('product.read')
  @ApiOperation({ summary: 'Custom product attributes defined by the organisation' })
  list(@Ctx() ctx: AuthContext) {
    return this.attributes.list(ctx);
  }

  @Post()
  @RequirePermission('product.manage')
  @ApiOperation({ summary: 'Define a custom product attribute (text, number, select or yes/no)' })
  create(@Ctx() ctx: AuthContext, @Body({ schema: attributeBody }) body: z.infer<typeof attributeBody>) {
    return this.attributes.create(ctx, body);
  }

  @Patch(':id')
  @RequirePermission('product.manage')
  @ApiOperation({ summary: 'Rename an attribute or change its options (the key and type are fixed)' })
  update(
    @Ctx() ctx: AuthContext,
    @Param({ schema: idParam }) params: IdParam,
    @Body({ schema: updateAttributeBody }) body: z.infer<typeof updateAttributeBody>,
  ) {
    return this.attributes.update(ctx, params.id, body);
  }

  @Delete(':id')
  @RequirePermission('product.manage')
  @HttpCode(204)
  @ApiOperation({ summary: 'Delete an attribute and its values on every product' })
  async remove(@Ctx() ctx: AuthContext, @Param({ schema: idParam }) params: IdParam): Promise<void> {
    await this.attributes.remove(ctx, params.id);
  }
}

@ApiTags('Products')
@Controller('products/:id/files')
export class ProductFilesController {
  constructor(private readonly files: ProductFilesService) {}

  @Post()
  @RequirePermission('product.manage')
  @UseInterceptors(uploadInterceptor)
  @ApiConsumes('multipart/form-data')
  @ApiBody({
    schema: {
      type: 'object',
      required: ['file', 'kind'],
      properties: {
        file: { type: 'string', format: 'binary' },
        kind: { type: 'string', enum: ['image', 'document'] },
        title: { type: 'string' },
      },
    },
  })
  @ApiOperation({
    summary: 'Upload a product image (JPEG, PNG, WebP up to 5 MB) or PDF document (up to 15 MB)',
    description: 'The file type is detected from its content; the first image is the main image.',
  })
  upload(
    @Ctx() ctx: AuthContext,
    @Param({ schema: idParam }) params: IdParam,
    @Body({ schema: uploadFields }) fields: z.infer<typeof uploadFields>,
    @UploadedFile() file: UploadedFileData | undefined,
  ) {
    return this.files.upload(ctx, params.id, fields, file);
  }

  @Get(':fileId/content')
  @RequirePermission('product.read')
  @ApiProduces('image/jpeg', 'image/png', 'image/webp', 'application/pdf')
  @ApiOperation({ summary: 'Download a product image or document' })
  async content(
    @Ctx() ctx: AuthContext,
    @Param({ schema: fileParams }) params: FileParams,
    @Res() res: Response,
  ): Promise<void> {
    sendFile(res, await this.files.content(ctx, params.id, params.fileId));
  }

  @Patch(':fileId')
  @RequirePermission('product.manage')
  @ApiOperation({ summary: 'Rename a file or move it (sortOrder 0 makes an image the main image)' })
  update(
    @Ctx() ctx: AuthContext,
    @Param({ schema: fileParams }) params: FileParams,
    @Body({ schema: updateFileBody }) body: z.infer<typeof updateFileBody>,
  ) {
    return this.files.update(ctx, params.id, params.fileId, body);
  }

  @Delete(':fileId')
  @RequirePermission('product.manage')
  @HttpCode(204)
  @ApiOperation({ summary: 'Delete a product image or document' })
  async remove(@Ctx() ctx: AuthContext, @Param({ schema: fileParams }) params: FileParams): Promise<void> {
    await this.files.remove(ctx, params.id, params.fileId);
  }
}

@ApiTags('Reference data')
@Controller('reference')
export class ReferenceController {
  @Get('gst')
  @Member()
  @ApiOperation({ summary: 'GST state codes, unit codes (UQC) and GST rates used by the forms' })
  gst() {
    return {
      // Sorted explicitly: integer-like keys such as '10' would otherwise come before '01'.
      states: Object.entries(GST_STATES)
        .sort(([a], [b]) => a.localeCompare(b))
        .map(([code, name]) => ({ code, name })),
      units: Object.entries(UQC_UNITS).map(([code, name]) => ({ code, name })),
      gstRates: GST_RATES,
    };
  }
}
