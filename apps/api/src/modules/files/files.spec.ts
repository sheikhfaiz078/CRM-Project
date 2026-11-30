import type { AuthContext } from '../../common/request-context';
import type { Tx } from '../../prisma/tenant-db.service';
import { detectContentType, FileStore, ObjectStorage, safeFileName } from './files';

/** Keeps objects in memory, like a bucket; can be switched off to mimic "no bucket configured". */
class MemoryStorage extends ObjectStorage {
  readonly objects = new Map<string, { body: Buffer; contentType: string }>();
  failRemove = false;
  constructor(readonly enabled = true) {
    super();
  }
  async put(key: string, body: Buffer, contentType: string) {
    this.objects.set(key, { body, contentType });
  }
  async get(key: string) {
    const object = this.objects.get(key);
    if (!object) throw new Error('NoSuchKey');
    return object.body;
  }
  async remove(key: string) {
    if (this.failRemove) throw new Error('AccessDenied');
    this.objects.delete(key);
  }
}

const PNG = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 0]);
const JPEG = Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0, 0]);
const WEBP = Buffer.concat([Buffer.from('RIFF'), Buffer.from([0, 0, 0, 0]), Buffer.from('WEBPVP8 ')]);
const PDF = Buffer.from('%PDF-1.7\n');

describe('uploaded files', () => {
  it('detects the type from the content, not the name', () => {
    expect(detectContentType(PNG)).toBe('image/png');
    expect(detectContentType(JPEG)).toBe('image/jpeg');
    expect(detectContentType(WEBP)).toBe('image/webp');
    expect(detectContentType(PDF)).toBe('application/pdf');
    expect(detectContentType(Buffer.from('<svg xmlns="http://www.w3.org/2000/svg"/>'))).toBeNull();
    expect(detectContentType(Buffer.from('<html></html>'))).toBeNull();
    expect(detectContentType(Buffer.alloc(0))).toBeNull();
  });

  it('makes safe file names with the detected extension', () => {
    expect(safeFileName('../../etc/passwd', 'application/pdf')).toBe('passwd.pdf');
    expect(safeFileName('Brochure 2026 (final).PDF', 'application/pdf')).toBe('Brochure-2026-final.pdf');
    expect(safeFileName('photo.php.png', 'image/png')).toBe('photo.php.png');
    expect(safeFileName('<script>.png', 'image/jpeg')).toBe('script.jpg');
    expect(safeFileName('', 'image/png')).toBe('file.png');
  });

  it('enforces type and size per purpose', () => {
    const store = new FileStore(new MemoryStorage(false));
    const upload = (buffer: Buffer, size = buffer.length) => ({
      originalname: 'x',
      mimetype: 'image/png',
      size,
      buffer,
    });
    expect(store.validate('product_image', upload(PNG))).toBe('image/png');
    expect(() => store.validate('product_document', upload(PNG))).toThrow(/Upload a PDF document/);
    expect(() => store.validate('company_logo', upload(WEBP))).toThrow(/PNG or JPEG/);
    expect(() => store.validate('product_image', upload(PNG, 6 * 1024 * 1024))).toThrow(/limit is 5 MB/);
    expect(() => store.validate('product_image', undefined)).toThrow(/Choose a file/);
  });

  describe('storage location', () => {
    const ctx = { organizationId: 'org-1', userId: 'user-1' } as AuthContext;
    const upload = { originalname: 'Logo.PNG', mimetype: 'image/png', size: PNG.length, buffer: PNG };
    const fakeTx = () => {
      const rows: Record<string, unknown>[] = [];
      const tx = {
        storedFile: {
          create: async ({ data }: { data: Record<string, unknown> }) => (rows.push(data), data),
        },
      };
      return { tx: tx as unknown as Tx, rows };
    };

    it('puts the file in the bucket and keeps only its key in the database', async () => {
      const storage = new MemoryStorage();
      const store = new FileStore(storage);
      const { tx, rows } = fakeTx();
      await store.save(tx, ctx, 'company_logo', upload);
      expect(rows[0]).toMatchObject({ content: null, contentType: 'image/png', fileName: 'Logo.png' });
      expect(rows[0].storageKey).toMatch(/^org-1\/company_logo\/[0-9a-f-]{36}$/);
      expect(storage.objects.get(rows[0].storageKey as string)).toEqual({
        body: PNG,
        contentType: 'image/png',
      });
      expect(await store.contentOf({ content: null, storageKey: rows[0].storageKey as string })).toEqual(PNG);
    });

    it('keeps the bytes in PostgreSQL when no bucket is configured', async () => {
      const store = new FileStore(new MemoryStorage(false));
      const { tx, rows } = fakeTx();
      await store.save(tx, ctx, 'company_logo', upload);
      expect(rows[0]).toMatchObject({ storageKey: null });
      expect(Buffer.from(rows[0].content as Uint8Array)).toEqual(PNG);
      expect(await store.contentOf({ content: new Uint8Array(PNG), storageKey: null })).toEqual(PNG);
    });

    it('deletes objects after the database change, and tolerates failures', async () => {
      const storage = new MemoryStorage();
      const store = new FileStore(storage);
      await storage.put('org-1/x', PNG, 'image/png');
      await store.discard(['org-1/x', null, undefined]);
      expect(storage.objects.size).toBe(0);
      storage.failRemove = true;
      await storage.put('org-1/y', PNG, 'image/png');
      await expect(store.discard(['org-1/y'])).resolves.toBeUndefined();
    });
  });
});
