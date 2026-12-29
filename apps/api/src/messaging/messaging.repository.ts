import {
  Inject,
  Injectable,
  NotFoundException,
  ForbiddenException,
  BadRequestException,
} from '@nestjs/common';
import { messagingMentionUsernames } from '@nora/contracts';
import type { Prisma } from '@nora/database';

import { DatabaseService } from '../database/database.service';
import { NotificationsService } from '../notifications/notifications.service';

const messageHref = (conversationId: string, messageId: string) =>
  `/workbench?tab=messages&conversation=${encodeURIComponent(conversationId)}&message=${messageId}`;
const visible = (userId: string) => ({
  deletedAt: null,
  hiddenFor: { none: { userId } },
});
const messageSelection = (userId: string) =>
  ({
    id: true,
    conversationId: true,
    senderUserId: true,
    body: true,
    createdAt: true,
    replyTo: {
      select: {
        id: true,
        body: true,
        senderUserId: true,
        deletedAt: true,
        hiddenFor: { where: { userId }, select: { userId: true } },
      },
    },
    reactions: {
      select: { emoji: true, userId: true },
      orderBy: { userId: 'asc' },
    },
    forwardedFrom: { select: { id: true, senderUserId: true } },
    attachments: {
      select: { documentId: true, title: true },
      orderBy: { createdAt: 'asc' },
    },
  }) satisfies Prisma.MessagingMessageSelect;

const conversationInclusion = (userId: string) =>
  ({
    members: {
      select: { userId: true, role: true, lastReadAt: true },
      orderBy: { joinedAt: 'asc' },
    },
    messages: {
      where: visible(userId),
      select: messageSelection(userId),
      orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
      take: 1,
    },
  }) satisfies Prisma.MessagingConversationInclude;

@Injectable()
export class MessagingRepository {
  constructor(
    @Inject(DatabaseService) private readonly database: DatabaseService,
    @Inject(NotificationsService)
    private readonly notifications: NotificationsService,
  ) {}

  async unreadReport(userId: string, branchIds: string[]) {
    // Use the member's read cursor, never the time of the last message in a thread.
    // Aggregate identifiers only; no message text or attachment enters the report.
    const [result] = await this.database.client.$queryRaw<
      {
        total: number;
        firstIds: string[];
        branches: { id: string; count: number }[];
        unassigned: number;
      }[]
    >`
      WITH unread AS (
        SELECT m.id, c."branchId" AS branch
        FROM messaging_messages m
        JOIN messaging_conversations c ON c.id = m."conversationId"
        JOIN messaging_members member ON member."conversationId" = c.id
        WHERE member."userId" = ${userId}::uuid
          AND c."branchId" = ANY(${branchIds}::uuid[])
          AND m."senderUserId" <> member."userId"
          AND m.deleted_at IS NULL AND NOT EXISTS (SELECT 1 FROM messaging_message_hidden h WHERE h."messageId"=m.id AND h."userId"=member."userId")
        AND (member.last_read_at IS NULL OR m."createdAt" > member.last_read_at)
        AND NOT EXISTS (SELECT 1 FROM messaging_read_receipts r
          WHERE r."conversationId" = m."conversationId" AND r."userId" = member."userId" AND r."messageId" = m.id)
      )
      SELECT count(*)::int AS total,
        ARRAY(SELECT id::text FROM unread ORDER BY id LIMIT 10) AS "firstIds",
        COALESCE((SELECT jsonb_agg(jsonb_build_object('id', branch, 'count', n) ORDER BY branch)
          FROM (SELECT branch, count(*)::int AS n FROM unread GROUP BY branch) AS g), '[]'::jsonb) AS branches,
        0 AS unassigned FROM unread
    `;
    return result;
  }

  listConversations(userId: string, branchIds: string[]) {
    return this.database.client.messagingConversation.findMany({
      where: { branchId: { in: branchIds }, members: { some: { userId } } },
      include: conversationInclusion(userId),
      orderBy: [{ updatedAt: 'desc' }, { id: 'desc' }],
      take: 100,
    });
  }

  conversation(id: string, userId: string, branchIds: string[]) {
    return this.database.client.messagingConversation.findFirst({
      where: { id, branchId: { in: branchIds }, members: { some: { userId } } },
      include: conversationInclusion(userId),
    });
  }

  async removeMembership(id: string, userId: string, branchIds: string[]) {
    await this.database.client.$transaction(async (tx) => {
      // Serialize membership changes and sends on the conversation row.
      const locked = await tx.messagingConversation.updateMany({
        where: {
          id,
          branchId: { in: branchIds },
          members: { some: { userId } },
        },
        data: { updatedAt: new Date() },
      });
      if (!locked.count) throw new NotFoundException('گفت‌وگو پیدا نشد.');
      const member = await tx.messagingMember.findUnique({
        where: { conversationId_userId: { conversationId: id, userId } },
      });
      if (!member) return;
      await tx.messagingMember.delete({
        where: { conversationId_userId: { conversationId: id, userId } },
      });
      if (member.role === 'OWNER') {
        const next = await tx.messagingMember.findFirst({
          where: { conversationId: id },
          orderBy: [{ joinedAt: 'asc' }, { userId: 'asc' }],
        });
        if (next)
          await tx.messagingMember.update({
            where: {
              conversationId_userId: {
                conversationId: id,
                userId: next.userId,
              },
            },
            data: { role: 'OWNER' },
          });
      }
    });
  }

  async manageGroupMember(
    id: string,
    actorId: string,
    branchIds: string[],
    memberId: string,
    action: 'REMOVE' | 'PROMOTE',
  ) {
    return this.database.client.$transaction(async (tx) => {
      const locked = await tx.messagingConversation.updateMany({
        where: { id, type: 'GROUP', branchId: { in: branchIds } },
        data: { updatedAt: new Date() },
      });
      if (!locked.count) throw new NotFoundException('گفت‌وگو پیدا نشد.');
      const members = await tx.messagingMember.findMany({
        where: { conversationId: id },
      });
      if (
        !members.some(
          (member) => member.userId === actorId && member.role === 'OWNER',
        )
      )
        throw new ForbiddenException(
          'ویرایش گروه فقط برای مدیر گروه مجاز است.',
        );
      if (action === 'REMOVE' && memberId === actorId)
        throw new BadRequestException(
          'برای خروج خودتان از گروه، از گزینه خروج از گروه استفاده کنید.',
        );
      if (!members.some((member) => member.userId === memberId))
        throw new NotFoundException('عضو گروه پیدا نشد.');
      const where = {
        conversationId_userId: { conversationId: id, userId: memberId },
      };
      if (action === 'REMOVE') await tx.messagingMember.delete({ where });
      else await tx.messagingMember.update({ where, data: { role: 'OWNER' } });
      return tx.messagingConversation.findUniqueOrThrow({
        where: { id },
        include: conversationInclusion(actorId),
      });
    });
  }

  async updateGroup(
    id: string,
    userId: string,
    branchIds: string[],
    title: string,
    memberIds: string[],
  ) {
    return this.database.client.$transaction(async (tx) => {
      const locked = await tx.messagingConversation.updateMany({
        where: { id, type: 'GROUP', branchId: { in: branchIds } },
        data: { updatedAt: new Date() },
      });
      if (!locked.count) throw new NotFoundException('گفت‌وگو پیدا نشد.');
      const members = await tx.messagingMember.findMany({
        where: { conversationId: id },
      });
      if (!members.some((m) => m.userId === userId && m.role === 'OWNER'))
        throw new ForbiddenException(
          'ویرایش گروه فقط برای مدیر گروه مجاز است.',
        );
      if (new Set([...members.map((m) => m.userId), ...memberIds]).size > 51)
        throw new BadRequestException(
          'گروه باید بین ۱ تا ۵۰ عضو انتخابی داشته باشد.',
        );
      return tx.messagingConversation.update({
        where: { id },
        data: {
          title,
          members: {
            createMany: {
              data: memberIds.map((userId) => ({
                userId,
                role: 'MEMBER' as const,
              })),
              skipDuplicates: true,
            },
          },
        },
        include: conversationInclusion(userId),
      });
    });
  }

  async createDirect(input: {
    actorUserId: string;
    recipientId: string;
    branchId: string;
    directPairKey: string;
    clientRequestId: string;
  }) {
    return this.database.client.messagingConversation.upsert({
      where: { directPairKey: input.directPairKey },
      update: {
        members: {
          createMany: {
            data: [
              { userId: input.actorUserId, role: 'MEMBER' },
              { userId: input.recipientId, role: 'MEMBER' },
            ],
            skipDuplicates: true,
          },
        },
      },
      create: {
        type: 'DIRECT',
        branchId: input.branchId,
        creatorUserId: input.actorUserId,
        directPairKey: input.directPairKey,
        createRequestId: input.clientRequestId,
        members: {
          create: [
            { userId: input.actorUserId, role: 'OWNER' },
            { userId: input.recipientId, role: 'MEMBER' },
          ],
        },
      },
      include: conversationInclusion(input.actorUserId),
    });
  }

  async createGroup(input: {
    actorUserId: string;
    memberIds: string[];
    branchId: string;
    title: string;
    clientRequestId: string;
  }) {
    const existing =
      await this.database.client.messagingConversation.findUnique({
        where: {
          creatorUserId_createRequestId: {
            creatorUserId: input.actorUserId,
            createRequestId: input.clientRequestId,
          },
        },
        include: conversationInclusion(input.actorUserId),
      });
    if (existing) return existing;
    return this.database.client.messagingConversation.create({
      data: {
        type: 'GROUP',
        branchId: input.branchId,
        creatorUserId: input.actorUserId,
        title: input.title,
        createRequestId: input.clientRequestId,
        members: {
          create: [
            { userId: input.actorUserId, role: 'OWNER' },
            ...input.memberIds.map((userId) => ({
              userId,
              role: 'MEMBER' as const,
            })),
          ],
        },
      },
      include: conversationInclusion(input.actorUserId),
    });
  }

  async messages(
    conversationId: string,
    cursor: string | undefined,
    take: number,
    search: string,
    userId: string,
  ) {
    return this.database.client.messagingMessage.findMany({
      where: {
        conversationId,
        ...visible(userId),
        ...(search
          ? { body: { contains: search, mode: 'insensitive' as const } }
          : {}),
      },
      select: messageSelection(userId),
      orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
      ...(cursor ? { cursor: { id: cursor }, skip: 1 } : {}),
      take,
    });
  }

  async deleteMessages(
    conversationId: string,
    userId: string,
    branchIds: string[],
    ids: string[],
    scope: 'ME' | 'EVERYONE' | 'RECIPIENT',
  ) {
    return this.database.client.$transaction(async (tx) => {
      await tx.$queryRaw`SELECT id FROM messaging_conversations WHERE id=${conversationId}::uuid FOR UPDATE`;
      const conversation = await tx.messagingConversation.findFirst({
        where: {
          id: conversationId,
          branchId: { in: branchIds },
          members: { some: { userId } },
        },
        select: { type: true, directPairKey: true },
      });
      if (!conversation)
        throw new ForbiddenException('گفت‌وگو در محدوده دسترسی شما نیست.');
      const rows = await tx.messagingMessage.findMany({
        where: { conversationId, id: { in: ids }, ...visible(userId) },
        select: { senderUserId: true },
      });
      if (rows.length !== ids.length)
        throw new NotFoundException('پیام پیدا نشد.');
      if (scope !== 'ME' && rows.some((row) => row.senderUserId !== userId))
        throw new ForbiddenException(
          'فقط پیام‌های خودتان را می‌توانید برای دیگران حذف کنید.',
        );
      const hrefs = ids.map((id) => messageHref(conversationId, id));
      if (scope === 'EVERYONE') {
        await this.notifications.redactMessageWithinTransaction(
          tx,
          conversationId,
          hrefs,
        );
        await tx.messagingMessage.updateMany({
          where: { conversationId, id: { in: ids } },
          data: { deletedAt: new Date() },
        });
      } else {
        const target =
          scope === 'ME'
            ? userId
            : conversation.type === 'DIRECT'
              ? conversation.directPairKey
                  ?.split(':')
                  .slice(-2)
                  .find((id) => id !== userId)
              : null;
        if (!target) throw new BadRequestException('گفت‌وگو پیدا نشد.');
        await this.notifications.redactMessageWithinTransaction(
          tx,
          conversationId,
          hrefs,
          target,
        );
        await tx.messagingMessageHidden.createMany({
          data: ids.map((messageId) => ({ messageId, userId: target })),
          skipDuplicates: true,
        });
      }
      return { count: ids.length };
    });
  }

  async markRead(conversationId: string, userId: string, ids: string[]) {
    await this.database.client.$executeRaw`
      INSERT INTO messaging_read_receipts ("conversationId", "userId", "messageId")
      SELECT m."conversationId", member."userId", m.id
      FROM messaging_messages m
      JOIN messaging_members member ON member."conversationId" = m."conversationId"
      WHERE member."userId" = ${userId}::uuid AND m."conversationId" = ${conversationId}::uuid
        AND m.id = ANY(${ids}::uuid[]) AND m."senderUserId" <> member."userId"
        AND m.deleted_at IS NULL AND NOT EXISTS (SELECT 1 FROM messaging_message_hidden h WHERE h."messageId"=m.id AND h."userId"=member."userId")
        AND (member.last_read_at IS NULL OR m."createdAt" > member.last_read_at)
        AND NOT EXISTS (SELECT 1 FROM messaging_read_receipts r
          WHERE r."conversationId" = m."conversationId" AND r."userId" = member."userId" AND r."messageId" = m.id)
      ON CONFLICT DO NOTHING
    `;
  }

  async unreadCounts(
    memberships: Array<{ conversationId: string; lastReadAt: Date | null }>,
    userId: string,
  ): Promise<Map<string, number>> {
    if (!memberships.length) return new Map();
    const ids = memberships.map((item) => item.conversationId);
    const rows = await this.database.client.$queryRaw<
      { id: string; total: number }[]
    >`
      SELECT m."conversationId" AS id, count(*)::int AS total
      FROM messaging_messages m
      JOIN messaging_members member ON member."conversationId" = m."conversationId"
      WHERE member."userId" = ${userId}::uuid AND m."conversationId" = ANY(${ids}::uuid[])
        AND m."senderUserId" <> member."userId"
        AND m.deleted_at IS NULL AND NOT EXISTS (SELECT 1 FROM messaging_message_hidden h WHERE h."messageId"=m.id AND h."userId"=member."userId")
        AND (member.last_read_at IS NULL OR m."createdAt" > member.last_read_at)
        AND NOT EXISTS (SELECT 1 FROM messaging_read_receipts r
          WHERE r."conversationId" = m."conversationId" AND r."userId" = member."userId" AND r."messageId" = m.id)
      GROUP BY m."conversationId"
    `;
    return new Map(rows.map((row) => [row.id, row.total]));
  }

  async createMessage(input: {
    conversationId: string;
    senderUserId: string;
    body: string;
    clientRequestId: string;
    forwardedFromMessageId?: string;
    replyToMessageId?: string;
    attachments?: Array<{ documentId: string; title: string }>;
    recipientUserIds: string[];
  }) {
    return this.database.client.$transaction(async (transaction) => {
      const locked = await transaction.messagingConversation.update({
        where: { id: input.conversationId },
        data: { updatedAt: new Date() },
        include: { members: true },
      });
      if (!locked.members.some((m) => m.userId === input.senderUserId))
        throw new ForbiddenException('عضویت در گفت‌وگو الزامی است.');
      const recipients =
        locked.type === 'DIRECT' && locked.directPairKey
          ? locked.directPairKey
              .split(':')
              .slice(-2)
              .filter((id) => id !== input.senderUserId)
          : locked.members
              .map((m) => m.userId)
              .filter((id) => id !== input.senderUserId);
      const existing = await transaction.messagingMessage.findUnique({
        where: {
          conversationId_senderUserId_clientRequestId: {
            conversationId: input.conversationId,
            senderUserId: input.senderUserId,
            clientRequestId: input.clientRequestId,
          },
        },
        select: {
          ...messageSelection(input.senderUserId),
          deletedAt: true,
          hiddenFor: {
            where: { userId: input.senderUserId },
            select: { userId: true },
          },
        },
      });
      if (existing?.deletedAt || existing?.hiddenFor.length)
        throw new NotFoundException('پیام پیدا نشد.');
      if (existing) return existing;
      for (const id of [input.replyToMessageId, input.forwardedFromMessageId]) {
        if (
          id &&
          !(await transaction.messagingMessage.findFirst({
            where: {
              id,
              ...visible(input.senderUserId),
              ...(id === input.replyToMessageId
                ? { conversationId: input.conversationId }
                : {}),
              conversation: {
                members: { some: { userId: input.senderUserId } },
              },
            },
            select: { id: true },
          }))
        )
          throw new NotFoundException('پیام پیدا نشد.');
      }
      if (locked.type === 'DIRECT')
        await transaction.messagingMember.createMany({
          data: recipients.map((userId) => ({
            conversationId: input.conversationId,
            userId,
            role: 'MEMBER' as const,
          })),
          skipDuplicates: true,
        });

      const message = await transaction.messagingMessage.upsert({
        where: {
          conversationId_senderUserId_clientRequestId: {
            conversationId: input.conversationId,
            senderUserId: input.senderUserId,
            clientRequestId: input.clientRequestId,
          },
        },
        update: {},
        create: {
          conversationId: input.conversationId,
          senderUserId: input.senderUserId,
          body: input.body,
          clientRequestId: input.clientRequestId,
          ...(input.replyToMessageId
            ? { replyToMessageId: input.replyToMessageId }
            : {}),
          ...(input.forwardedFromMessageId
            ? { forwardedFromMessageId: input.forwardedFromMessageId }
            : {}),
        },
        select: messageSelection(input.senderUserId),
      });
      if (input.attachments?.length) {
        await transaction.messagingMessageAttachment.createMany({
          data: input.attachments.map((attachment) => ({
            messageId: message.id,
            documentId: attachment.documentId,
            title: attachment.title,
          })),
          skipDuplicates: true,
        });
      }
      await transaction.messagingConversation.update({
        where: { id: input.conversationId },
        data: { updatedAt: message.createdAt },
      });
      const names =
        locked.type === 'GROUP' && !input.forwardedFromMessageId
          ? messagingMentionUsernames(input.body)
          : [];
      const mentioned = names.length
        ? await transaction.user.findMany({
            where: {
              id: { in: recipients },
              status: 'ACTIVE',
              username: {
                in: [
                  ...new Set(
                    names.flatMap((name) => [name, name.replace(/\.+$/, '')]),
                  ),
                ],
              },
            },
            select: { id: true, username: true },
          })
        : [];
      const membersByUsername = new Map(
        mentioned.map(({ id, username }) => [username, id]),
      );
      const mentionedIds = new Set(
        names.flatMap((name) => {
          const id =
            membersByUsername.get(name) ??
            membersByUsername.get(name.replace(/\.+$/, ''));
          return id ? [id] : [];
        }),
      );
      const href = messageHref(input.conversationId, message.id);
      await this.notifications.createWithinTransaction(transaction, {
        recipientUserIds: recipients.filter((id) => !mentionedIds.has(id)),
        actorUserId: input.senderUserId,
        sourceModule: 'messaging',
        eventType: 'message.received',
        title: 'پیام داخلی جدید',
        message: input.body || 'یک فایل برای شما ارسال شد.',
        entityType: 'messaging-conversation',
        entityId: input.conversationId,
        href,
      });
      if (mentionedIds.size)
        await this.notifications.createWithinTransaction(transaction, {
          recipientUserIds: [...mentionedIds],
          actorUserId: input.senderUserId,
          sourceModule: 'messaging',
          eventType: 'message.mentioned',
          title: 'در گروه به شما اشاره شد',
          message: `${locked.title ?? ''} · ${input.body}`,
          entityType: 'messaging-conversation',
          entityId: input.conversationId,
          href,
        });
      return transaction.messagingMessage.findUniqueOrThrow({
        where: { id: message.id },
        select: messageSelection(input.senderUserId),
      });
    });
  }

  replyTarget(conversationId: string, messageId: string, userId: string) {
    return this.database.client.messagingMessage.findFirst({
      where: { id: messageId, conversationId, ...visible(userId) },
      select: { id: true },
    });
  }

  setReaction(
    conversationId: string,
    messageId: string,
    userId: string,
    emoji: string | null,
  ) {
    return this.database.client.$transaction(async (tx) => {
      const message = await tx.messagingMessage.findFirst({
        where: {
          id: messageId,
          ...visible(userId),
          conversationId,
          conversation: { members: { some: { userId } } },
        },
        select: { id: true },
      });
      if (!message) throw new NotFoundException('پیام پیدا نشد.');
      if (emoji === null) {
        await tx.messagingMessageReaction.deleteMany({
          where: { messageId, userId },
        });
      } else {
        await tx.messagingMessageReaction.upsert({
          where: { messageId_userId: { messageId, userId } },
          create: { messageId, userId, emoji },
          update: { emoji },
        });
      }
      return tx.messagingMessage.findUniqueOrThrow({
        where: { id: messageId, ...visible(userId) },
        select: messageSelection(userId),
      });
    });
  }

  sourceMessage(id: string, userId: string, branchIds: string[]) {
    return this.database.client.messagingMessage.findFirst({
      where: {
        id,
        ...visible(userId),
        conversation: {
          branchId: { in: branchIds },
          members: { some: { userId } },
        },
      },
      select: messageSelection(userId),
    });
  }

  attachmentReference(
    conversationId: string,
    documentId: string,
    userId: string,
  ) {
    return this.database.client.messagingMessageAttachment.findFirst({
      where: { documentId, message: { conversationId, ...visible(userId) } },
      select: { messageId: true },
    });
  }
}
