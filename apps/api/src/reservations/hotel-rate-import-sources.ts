import {
  BadRequestException,
  ForbiddenException,
  NotFoundException,
  StreamableFile,
} from '@nestjs/common';
import { createHash, randomUUID } from 'node:crypto';
import type { AuthenticatedActor } from '@nora/contracts';
import type { DatabaseService } from '../database/database.service';

type Source = {
  id: string;
  branchId: string;
  cityId: string;
  fileName: string;
  createdAt: Date;
  content?: Buffer;
};
const uuid = (id: string) =>
  /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(
    id ?? '',
  );
export class HotelRateImportSources {
  constructor(private readonly db: DatabaseService) {}
  private access(actor: AuthenticatedActor, branchId: string, write = false) {
    if (
      !uuid(branchId) ||
      !actor.branchIds.includes(branchId) ||
      !actor.permissions.includes(
        write ? 'reservations.hotel_purchase.write' : 'reservations.read',
      )
    )
      throw new ForbiddenException();
  }
  async latest(actor: AuthenticatedActor, branchId: string, cityId: string) {
    this.access(actor, branchId);
    if (!uuid(cityId)) throw new BadRequestException('شهر معتبر نیست.');
    const rows = await this.db.client.$queryRaw<
      Source[]
    >`SELECT id, "branchId", "cityId", "fileName", "createdAt" FROM reservation_hotel_rate_import_files WHERE "branchId"=${branchId}::uuid AND "cityId"=${cityId}::uuid ORDER BY "createdAt" DESC, id LIMIT 1`;
    return rows[0] ?? null;
  }
  async history(
    actor: AuthenticatedActor,
    branchId: string,
    cityId: string,
    page: number,
  ) {
    this.access(actor, branchId);
    if (
      !uuid(cityId) ||
      !Number.isSafeInteger(page) ||
      page < 1 ||
      page > 1000000
    )
      throw new BadRequestException('شهر یا صفحه معتبر نیست.');
    const limit = 5;
    const rows = await this.db.client.$queryRaw<
      Pick<Source, 'id' | 'fileName' | 'createdAt'>[]
    >`
      SELECT id, "fileName", "createdAt"
      FROM reservation_hotel_rate_import_files
      WHERE "branchId"=${branchId}::uuid AND "cityId"=${cityId}::uuid
      ORDER BY "createdAt" DESC, id
      LIMIT ${limit + 1} OFFSET ${(page - 1) * limit}
    `;
    return { items: rows.slice(0, limit), hasMore: rows.length > limit };
  }
  async save(
    actor: AuthenticatedActor,
    branchId: string,
    cityId: string,
    file?: { buffer: Buffer; originalname: string },
  ) {
    this.access(actor, branchId, true);
    if (
      !uuid(cityId) ||
      !file?.buffer?.length ||
      file.buffer.length > 15728640 ||
      !/\.xlsx$/i.test(file.originalname) ||
      file.buffer[0] !== 80 ||
      file.buffer[1] !== 75
    )
      throw new BadRequestException('فایل اکسل معتبر نیست.');
    const id = randomUUID(),
      hash = createHash('sha256').update(file.buffer).digest('hex');
    const decoded = [...file.originalname].every(
      (character) => character.codePointAt(0)! <= 255,
    )
      ? Buffer.from(file.originalname, 'latin1').toString('utf8')
      : file.originalname;
    const originalName = decoded.includes('�') ? file.originalname : decoded;
    const name = [...originalName]
      .map((character) => {
        const code = character.codePointAt(0)!;
        return code < 32 ||
          code === 127 ||
          character === '/' ||
          character === '\\'
          ? '_'
          : character;
      })
      .join('')
      .slice(0, 255);
    await this.db.client
      .$executeRaw`INSERT INTO reservation_hotel_rate_import_files (id, "branchId", "cityId", "actorId", "fileName", sha256, content) VALUES (${id}::uuid,${branchId}::uuid,${cityId}::uuid,${actor.userId}::uuid,${name},${hash},${file.buffer})`;
    return { id };
  }
  async download(actor: AuthenticatedActor, id: string) {
    if (!uuid(id)) throw new BadRequestException('شناسه معتبر نیست.');
    const rows = await this.db.client.$queryRaw<
      Source[]
    >`SELECT id, "branchId", "cityId", "fileName", "createdAt", content FROM reservation_hotel_rate_import_files WHERE id=${id}::uuid`;
    const source = rows[0];
    if (!source) throw new NotFoundException();
    this.access(actor, source.branchId);
    return new StreamableFile(source.content!, {
      type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
      disposition:
        "attachment; filename*=UTF-8''" + encodeURIComponent(source.fileName),
    });
  }
}
