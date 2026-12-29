import {
  canViewScreen,
  messagingReactionEmojisV1,
  type MessagingMessageReactionV1,
} from '@nora/contracts';
import {
  BadRequestException,
  ForbiddenException,
  Inject,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import type {
  AuthenticatedActor,
  MessagingContactV1,
  MessagingConversationV1,
  MessagingMessageV1,
  MessagingParticipantV1,
} from '@nora/contracts';

import { IamService } from '../iam/iam.service';
import { DocumentsService } from '../documents/documents.service';
import type {
  DocumentRequestMetadata,
  UploadedDocumentFile,
} from '../documents/documents.service';
import { MessagingRepository } from './messaging.repository';
import * as validate from './messaging.validation';

type ParticipantDescription = Pick<
  MessagingContactV1,
  'id' | 'displayName' | 'username' | 'hasProfilePhoto'
>;

@Injectable()
export class MessagingService {
  constructor(
    @Inject(MessagingRepository)
    private readonly repository: MessagingRepository,
    @Inject(IamService) private readonly iam: IamService,
    @Inject(DocumentsService) private readonly documents: DocumentsService,
  ) {}

  async contacts(actor: AuthenticatedActor, query: Record<string, unknown>) {
    const requestedLimit = validate.limit(query.limit);
    const result = await this.iam.listMessagingContacts(
      actor,
      validate.search(query.search),
      requestedLimit,
    );
    return {
      data: result.contacts,
      meta: { hasMore: result.hasMore, limit: requestedLimit },
    };
  }

  unreadReport(actor: AuthenticatedActor) {
    if (!canViewScreen(actor.permissions, 'workbench.tab.messages'))
      throw new ForbiddenException('MESSAGES_SCREEN_RESTRICTED');
    return this.repository.unreadReport(actor.userId, actor.branchIds);
  }

  async conversations(actor: AuthenticatedActor) {
    const rows = await this.repository.listConversations(
      actor.userId,
      actor.branchIds,
    );
    return { data: await this.mapConversations(rows, actor.userId) };
  }

  async createDirect(body: unknown, actor: AuthenticatedActor) {
    const input = validate.direct(body);
    const { branchId } = await this.iam.validateMessagingRecipients(actor, [
      input.recipientId,
    ]);
    const users = [actor.userId, input.recipientId].sort();
    const row = await this.repository.createDirect({
      actorUserId: actor.userId,
      recipientId: input.recipientId,
      branchId,
      directPairKey: `${branchId}:${users.join(':')}`,
      clientRequestId: input.clientRequestId,
    });
    return { data: await this.mapConversation(row, actor.userId) };
  }

  async createGroup(body: unknown, actor: AuthenticatedActor) {
    const input = validate.group(body);
    const { branchId } = await this.iam.validateMessagingRecipients(
      actor,
      input.memberIds,
    );
    const row = await this.repository.createGroup({
      actorUserId: actor.userId,
      memberIds: input.memberIds,
      branchId,
      title: input.title,
      clientRequestId: input.clientRequestId,
    });
    return { data: await this.mapConversation(row, actor.userId) };
  }

  async remove(id: string, actor: AuthenticatedActor) {
    const conversationId = validate.uuid(id, 'گفت‌وگو');
    await this.repository.removeMembership(
      conversationId,
      actor.userId,
      actor.branchIds,
    );
    return { data: { id: conversationId } };
  }

  async manageGroupMember(
    id: string,
    memberId: string,
    action: 'REMOVE' | 'PROMOTE',
    actor: AuthenticatedActor,
  ) {
    const conversationId = validate.uuid(id, 'گفت‌وگو');
    const targetId = validate.uuid(memberId, 'عضو');
    const conversation = await this.assertConversation(conversationId, actor);
    if (
      conversation.type !== 'GROUP' ||
      !conversation.members.some(
        (member) => member.userId === actor.userId && member.role === 'OWNER',
      )
    )
      throw new ForbiddenException('ویرایش گروه فقط برای مدیر گروه مجاز است.');
    const row = await this.repository.manageGroupMember(
      conversationId,
      actor.userId,
      actor.branchIds,
      targetId,
      action,
    );
    return { data: await this.mapConversation(row, actor.userId) };
  }

  async updateGroup(id: string, body: unknown, actor: AuthenticatedActor) {
    const conversationId = validate.uuid(id, 'گفت‌وگو');
    const conversation = await this.assertConversation(conversationId, actor);
    if (
      conversation.type !== 'GROUP' ||
      !conversation.members.some(
        (m) => m.userId === actor.userId && m.role === 'OWNER',
      )
    )
      throw new ForbiddenException('ویرایش گروه فقط برای مدیر گروه مجاز است.');
    const input = validate.groupUpdate(body);
    const addedIds = input.memberIds.filter(
      (id) => !conversation.members.some((m) => m.userId === id),
    );
    if (addedIds.length)
      await this.iam.validateMessagingRecipients(
        { ...actor, branchIds: [conversation.branchId] },
        addedIds,
      );
    const row = await this.repository.updateGroup(
      conversationId,
      actor.userId,
      actor.branchIds,
      input.title,
      addedIds,
    );
    return { data: await this.mapConversation(row, actor.userId) };
  }

  async messages(
    id: string,
    query: Record<string, unknown>,
    actor: AuthenticatedActor,
  ) {
    const conversationId = validate.uuid(id, 'گفت‌وگو');
    await this.assertConversation(conversationId, actor);
    const requestedLimit = validate.limit(query.limit);
    const cursor =
      query.cursor === undefined
        ? undefined
        : validate.uuid(query.cursor, 'نشانگر');
    const search = validate.search(query.search);
    const rows = await this.repository.messages(
      conversationId,
      cursor,
      requestedLimit + 1,
      search,
      actor.userId,
    );

    const hasMore = rows.length > requestedLimit;
    const page = rows.slice(0, requestedLimit);
    return {
      data: await this.mapMessages([...page].reverse()),
      meta: { nextCursor: hasMore ? (page.at(-1)?.id ?? null) : null },
    };
  }

  async read(id: string, body: unknown, actor: AuthenticatedActor) {
    const conversationId = validate.uuid(id, 'گفت‌وگو');
    await this.assertConversation(conversationId, actor);
    const ids = (body as { messageIds?: unknown } | null)?.messageIds;
    if (!Array.isArray(ids) || !ids.length || ids.length > 50)
      throw new BadRequestException('شناسه پیام‌ها معتبر نیست.');
    await this.repository.markRead(
      conversationId,
      actor.userId,
      ids.map((value) => validate.uuid(value, 'پیام')),
    );
    const counts = await this.repository.unreadCounts(
      [{ conversationId, lastReadAt: null }],
      actor.userId,
    );
    return { unreadCount: counts.get(conversationId) ?? 0 };
  }

  async send(id: string, body: unknown, actor: AuthenticatedActor) {
    const conversationId = validate.uuid(id, 'گفت‌وگو');
    const conversation = await this.assertConversation(conversationId, actor);
    const input = validate.message(body);
    if (
      input.replyToMessageId &&
      !(await this.repository.replyTarget(
        conversationId,
        input.replyToMessageId,
        actor.userId,
      ))
    )
      throw new NotFoundException('پیام پاسخ در این گفت‌وگو پیدا نشد.');
    const attachments = await this.documents.assertWorkbenchOwnedAttachments(
      input.attachmentDocumentIds ?? [],
      'MessagingMessage',
      input.clientRequestId,
      conversation.branchId,
      actor,
    );
    const row = await this.repository.createMessage({
      conversationId,
      senderUserId: actor.userId,
      // The database requires a non-empty body, including attachment-only messages.
      body: input.body || 'فایل پیوست',
      ...(input.replyToMessageId
        ? { replyToMessageId: input.replyToMessageId }
        : {}),
      clientRequestId: input.clientRequestId,
      attachments: attachments.map(({ id, title }) => ({
        documentId: id,
        title,
      })),
      recipientUserIds: conversation.members
        .map((member) => member.userId)
        .filter((userId) => userId !== actor.userId),
    });
    return { data: await this.mapMessage(row) };
  }

  async deleteMessages(id: string, body: unknown, actor: AuthenticatedActor) {
    const conversationId = validate.uuid(id, 'گفت‌وگو');
    const { ids, scope } = (body ?? {}) as { ids?: unknown; scope?: unknown };
    if (
      !Array.isArray(ids) ||
      !ids.length ||
      ids.length > 100 ||
      (scope !== 'ME' && scope !== 'EVERYONE' && scope !== 'RECIPIENT')
    )
      throw new BadRequestException('انتخاب پیام معتبر نیست.');
    const keys = ids.map((value) => validate.uuid(value, 'پیام').toLowerCase());
    if (new Set(keys).size !== keys.length)
      throw new BadRequestException('انتخاب پیام معتبر نیست.');
    return this.repository.deleteMessages(
      conversationId,
      actor.userId,
      actor.branchIds,
      keys,
      scope,
    );
  }

  async setReaction(
    id: string,
    messageId: string,
    body: unknown,
    actor: AuthenticatedActor,
  ) {
    const conversationId = validate.uuid(id, 'گفت‌وگو');
    const targetId = validate.uuid(messageId, 'پیام');
    await this.assertConversation(conversationId, actor);
    const input = validate.reaction(body);
    const row = await this.repository.setReaction(
      conversationId,
      targetId,
      actor.userId,
      input.emoji,
    );
    return { data: await this.mapMessage(row) };
  }

  async uploadAttachment(
    id: string,
    body: unknown,
    file: UploadedDocumentFile | undefined,
    actor: AuthenticatedActor,
    metadata: DocumentRequestMetadata,
  ) {
    const conversationId = validate.uuid(id, 'گفت‌وگو');
    const conversation = await this.assertConversation(conversationId, actor);
    const input = validate.attachment(body);
    return {
      data: await this.documents.uploadOwnMessagingAttachment(
        {
          branchId: conversation.branchId,
          clientRequestId: input.clientRequestId,
          conversationTitle:
            conversation.type === 'GROUP'
              ? (conversation.title ?? 'گفت‌وگوی گروهی')
              : 'گفت‌وگوی داخلی',
        },
        file,
        actor,
        metadata,
      ),
    };
  }

  async downloadAttachment(
    id: string,
    documentId: string,
    actor: AuthenticatedActor,
    metadata: DocumentRequestMetadata,
  ) {
    const conversationId = validate.uuid(id, 'گفت‌وگو');
    const attachmentId = validate.uuid(documentId, 'پیوست پیام');
    const conversation = await this.assertConversation(conversationId, actor);
    const reference = await this.repository.attachmentReference(
      conversationId,
      attachmentId,
      actor.userId,
    );
    if (!reference) throw new NotFoundException('پیوست پیام پیدا نشد.');
    return this.documents.downloadMessagingAttachment(
      attachmentId,
      conversation.branchId,
      actor,
      metadata,
    );
  }

  async forward(id: string, body: unknown, actor: AuthenticatedActor) {
    const conversationId = validate.uuid(id, 'گفت‌وگوی مقصد');
    const conversation = await this.assertConversation(conversationId, actor);
    const input = validate.forward(body);
    const source = await this.repository.sourceMessage(
      input.sourceMessageId,
      actor.userId,
      actor.branchIds,
    );
    if (!source) throw new NotFoundException('پیام مبدأ در دسترس نیست.');
    const row = await this.repository.createMessage({
      conversationId,
      senderUserId: actor.userId,
      body: source.body,
      forwardedFromMessageId: source.forwardedFrom?.id ?? source.id,
      clientRequestId: input.clientRequestId,
      attachments: source.attachments,
      recipientUserIds: conversation.members
        .map((member) => member.userId)
        .filter((userId) => userId !== actor.userId),
    });
    return { data: await this.mapMessage(row) };
  }

  async avatar(
    id: string,
    userId: string,
    actor: AuthenticatedActor,
    metadata: DocumentRequestMetadata,
  ) {
    const conversation = await this.assertConversation(
      validate.uuid(id, 'گفت‌وگو'),
      actor,
    );
    const memberId = validate.uuid(userId, 'کاربر');
    if (!conversation.members.some((member) => member.userId === memberId))
      throw new NotFoundException('عکس پروفایل ثبت نشده است.');
    const identity = await this.iam.personalProfile(memberId);
    const documentId = identity.profile?.photoDocumentId;
    if (!documentId) throw new NotFoundException('عکس پروفایل ثبت نشده است.');
    return this.documents.previewMessagingProfilePhoto(
      documentId,
      memberId,
      actor,
      metadata,
    );
  }

  private async assertConversation(id: string, actor: AuthenticatedActor) {
    const row = await this.repository.conversation(
      id,
      actor.userId,
      actor.branchIds,
    );
    if (!row)
      throw new ForbiddenException('گفت‌وگو در محدوده دسترسی شما نیست.');
    return row;
  }

  private async descriptions(
    ids: string[],
  ): Promise<Map<string, ParticipantDescription>> {
    const users = await this.iam.describeMessagingParticipants(ids);
    return new Map(users.map((user) => [user.id, user]));
  }

  private fallback(id: string): ParticipantDescription {
    return { id, displayName: 'کاربر پیشین', username: 'inactive' };
  }

  private async mapMessages(
    rows: Array<{
      id: string;
      conversationId: string;
      senderUserId: string;
      body: string;
      createdAt: Date;
      forwardedFrom: { id: string; senderUserId: string } | null;
      attachments: Array<{ documentId: string; title: string }>;
      replyTo?: {
        deletedAt?: Date | null;
        hiddenFor?: unknown[];
        id: string;
        body: string;
        senderUserId: string;
      } | null;
      reactions?: Array<{ emoji: string; userId: string }>;
    }>,
    suppliedNames?: Map<string, ParticipantDescription>,
  ): Promise<MessagingMessageV1[]> {
    const names =
      suppliedNames ??
      (await this.descriptions(
        rows.flatMap((row) => [
          row.senderUserId,
          ...(row.forwardedFrom ? [row.forwardedFrom.senderUserId] : []),
          ...(row.replyTo ? [row.replyTo.senderUserId] : []),
          ...(row.reactions ?? []).map((reaction) => reaction.userId),
        ]),
      ));
    return rows.map((row) => {
      const sender =
        names.get(row.senderUserId) ?? this.fallback(row.senderUserId);
      const originalSender = row.forwardedFrom
        ? (names.get(row.forwardedFrom.senderUserId) ??
          this.fallback(row.forwardedFrom.senderUserId))
        : null;
      return {
        id: row.id,
        conversationId: row.conversationId,
        sender,
        body: row.body,
        forwardedFrom:
          row.forwardedFrom && originalSender
            ? {
                id: row.forwardedFrom.id,
                senderDisplayName: originalSender.displayName,
              }
            : null,
        createdAt: row.createdAt.toISOString(),
        attachments: row.attachments,
        replyTo:
          row.replyTo &&
          !row.replyTo.deletedAt &&
          !row.replyTo.hiddenFor?.length
            ? {
                id: row.replyTo.id,
                body: row.replyTo.body.slice(0, 240),
                sender:
                  names.get(row.replyTo.senderUserId) ??
                  this.fallback(row.replyTo.senderUserId),
              }
            : null,
        reactions: messagingReactionEmojisV1.flatMap(
          (emoji): MessagingMessageReactionV1[] => {
            const userIds = (row.reactions ?? [])
              .filter((reaction) => reaction.emoji === emoji)
              .map(({ userId }) => userId);
            return userIds.length
              ? [
                  {
                    emoji,
                    count: userIds.length,
                    userIds,
                    users: userIds.map((id) => ({
                      id,
                      displayName: (names.get(id) ?? this.fallback(id))
                        .displayName,
                    })),
                  },
                ]
              : [];
          },
        ),
      };
    });
  }

  private async mapMessage(
    row: Parameters<MessagingService['mapMessages']>[0][number],
  ) {
    return (await this.mapMessages([row]))[0]!;
  }

  private async mapConversations(
    rows: Array<{
      id: string;
      type: 'DIRECT' | 'GROUP';
      directPairKey?: string | null;
      title: string | null;
      branchId: string;
      createdAt: Date;
      updatedAt: Date;
      members: Array<{
        userId: string;
        role: 'OWNER' | 'MEMBER';
        lastReadAt: Date | null;
      }>;
      messages: Parameters<MessagingService['mapMessages']>[0];
    }>,
    actorUserId: string,
  ): Promise<MessagingConversationV1[]> {
    if (!rows.length) return [];
    const ids = rows.flatMap((row) => [
      ...row.members.map((member) => member.userId),
      ...(row.type === 'DIRECT' && row.directPairKey
        ? row.directPairKey.split(':').slice(-2)
        : []),
      ...row.messages.flatMap((message) => [
        message.senderUserId,
        ...(message.forwardedFrom ? [message.forwardedFrom.senderUserId] : []),
        ...(message.replyTo ? [message.replyTo.senderUserId] : []),
        ...(message.reactions ?? []).map((reaction) => reaction.userId),
      ]),
    ]);
    const [names, counts] = await Promise.all([
      this.descriptions([...new Set(ids)]),
      this.repository.unreadCounts(
        rows.map((row) => ({
          conversationId: row.id,
          lastReadAt:
            row.members.find((member) => member.userId === actorUserId)
              ?.lastReadAt ?? null,
        })),
        actorUserId,
      ),
    ]);
    return Promise.all(
      rows.map((row) =>
        this.mapConversation(row, actorUserId, { names, counts }),
      ),
    );
  }

  private async mapConversation(
    row: Parameters<MessagingService['mapConversations']>[0][number],
    actorUserId: string,
    batch?: {
      names: Map<string, ParticipantDescription>;
      counts: Map<string, number>;
    },
  ): Promise<MessagingConversationV1> {
    if (!batch) return (await this.mapConversations([row], actorUserId))[0]!;
    const members = [...row.members];
    if (row.type === 'DIRECT' && row.directPairKey) {
      for (const userId of row.directPairKey.split(':').slice(-2)) {
        if (!members.some((m) => m.userId === userId))
          members.push({ userId, role: 'MEMBER', lastReadAt: null });
      }
    }
    const names = batch.names;
    const participants: MessagingParticipantV1[] = members.map((member) => ({
      ...(names.get(member.userId) ?? this.fallback(member.userId)),
      role: member.role,
      lastReadAt: member.lastReadAt?.toISOString() ?? null,
    }));
    const other = participants.find(
      (participant) => participant.id !== actorUserId,
    );
    const unreadCount = batch.counts.get(row.id) ?? 0;
    return {
      id: row.id,
      type: row.type,
      title:
        row.type === 'GROUP'
          ? (row.title ?? 'گروه بدون عنوان')
          : (other?.displayName ?? 'گفت‌وگوی مستقیم'),
      branchId: row.branchId,
      participants,
      lastMessage: (await this.mapMessages(row.messages, names))[0] ?? null,
      unreadCount,
      createdAt: row.createdAt.toISOString(),
      updatedAt: row.updatedAt.toISOString(),
    };
  }
}
