import type { AuthenticatedActor } from '@nora/contracts';
import { ForbiddenException, NotFoundException } from '@nestjs/common';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import type { IamService } from '../iam/iam.service';
import type { MessagingRepository } from './messaging.repository';
import { MessagingService } from './messaging.service';

const actor: AuthenticatedActor = {
  userId: '11111111-1111-4111-8111-111111111111',
  sessionId: '22222222-2222-4222-8222-222222222222',
  permissions: [],
  branchIds: ['33333333-3333-4333-8333-333333333333'],
};
const recipientId = '44444444-4444-4444-8444-444444444444';
const conversationId = '55555555-5555-4555-8555-555555555555';
const messageId = '66666666-6666-4666-8666-666666666666';
const now = new Date('2026-09-12T15:00:00.000Z');

const conversation = {
  id: conversationId,
  type: 'DIRECT' as const,
  title: null,
  branchId: actor.branchIds[0]!,
  creatorUserId: actor.userId,
  directPairKey: `${actor.branchIds[0]}:${actor.userId}:${recipientId}`,
  createRequestId: 'direct:request-0001',
  createdAt: now,
  updatedAt: now,
  members: [
    { userId: actor.userId, role: 'OWNER' as const, lastReadAt: null },
    { userId: recipientId, role: 'MEMBER' as const, lastReadAt: null },
  ],
  messages: [],
};

describe('MessagingService', () => {
  let repository: Record<string, ReturnType<typeof vi.fn>>;
  let iam: Record<string, ReturnType<typeof vi.fn>>;
  let documents: Record<string, ReturnType<typeof vi.fn>>;
  let service: MessagingService;

  beforeEach(() => {
    repository = {
      listConversations: vi.fn(),
      conversation: vi.fn().mockResolvedValue(conversation),
      createDirect: vi.fn().mockResolvedValue(conversation),
      createGroup: vi.fn(),
      updateGroup: vi.fn(),
      manageGroupMember: vi.fn(),
      removeMembership: vi.fn(),
      messages: vi.fn(),
      createMessage: vi.fn(),
      replyTarget: vi.fn(),
      setReaction: vi.fn(),
      sourceMessage: vi.fn(),
      attachmentReference: vi.fn(),
      unreadCount: vi.fn().mockResolvedValue(0),
      unreadCounts: vi.fn().mockResolvedValue(new Map()),
      markRead: vi.fn(),
    };
    iam = {
      validateMessagingRecipients: vi.fn().mockResolvedValue({
        branchId: actor.branchIds[0],
        contacts: [],
      }),
      describeMessagingParticipants: vi.fn().mockResolvedValue([
        { id: actor.userId, displayName: 'فرستنده', username: 'sender' },
        { id: recipientId, displayName: 'گیرنده', username: 'recipient' },
      ]),
    };
    documents = {
      assertWorkbenchOwnedAttachments: vi.fn().mockResolvedValue([]),
      uploadOwnMessagingAttachment: vi.fn().mockResolvedValue({
        id: '88888888-8888-4888-8888-888888888888',
        scanStatus: 'PENDING_SCAN',
      }),
      downloadMessagingAttachment: vi.fn(),
    };
    service = new MessagingService(
      repository as unknown as MessagingRepository,
      iam as unknown as IamService,
      documents as never,
    );
  });

  it.each(['REMOVE', 'PROMOTE'] as const)(
    'restricts %s to group owners and forwards the scoped action',
    async (action) => {
      await expect(
        service.manageGroupMember(conversationId, recipientId, action, actor),
      ).rejects.toBeInstanceOf(ForbiddenException);
      repository.conversation!.mockResolvedValue({
        ...conversation,
        type: 'GROUP',
        members: [{ userId: actor.userId, role: 'MEMBER' }],
      });
      await expect(
        service.manageGroupMember(conversationId, recipientId, action, actor),
      ).rejects.toBeInstanceOf(ForbiddenException);
      expect(repository.manageGroupMember).not.toHaveBeenCalled();
      repository.conversation!.mockResolvedValue({
        ...conversation,
        type: 'GROUP',
      });
      repository.manageGroupMember!.mockResolvedValue({
        ...conversation,
        type: 'GROUP',
      });
      await service.manageGroupMember(
        conversationId,
        recipientId,
        action,
        actor,
      );
      expect(repository.manageGroupMember).toHaveBeenCalledWith(
        conversationId,
        actor.userId,
        actor.branchIds,
        recipientId,
        action,
      );
    },
  );

  it('removes only the authenticated membership in its allowed branches', async () => {
    await service.remove(conversationId, actor);
    expect(repository.removeMembership).toHaveBeenCalledWith(
      conversationId,
      actor.userId,
      actor.branchIds,
    );
  });
  it('rejects group editing by ordinary members and rejects direct conversation editing', async () => {
    const input = { title: 'Updated group', memberIds: [] };
    await expect(
      service.updateGroup(conversationId, input, actor),
    ).rejects.toBeInstanceOf(ForbiddenException);
    repository.conversation!.mockResolvedValue({
      ...conversation,
      type: 'GROUP',
      members: [{ userId: actor.userId, role: 'MEMBER' }],
    });
    await expect(
      service.updateGroup(conversationId, input, actor),
    ).rejects.toBeInstanceOf(ForbiddenException);
    expect(repository.updateGroup).not.toHaveBeenCalled();
  });
  it('validates new group members against the existing group branch, not any other shared branch', async () => {
    const group = { ...conversation, type: 'GROUP', title: 'Updated group' };
    repository.conversation!.mockResolvedValue(group);
    repository.updateGroup!.mockResolvedValue(group);
    const added = '77777777-7777-4777-8777-777777777777';
    await service.updateGroup(
      conversationId,
      { title: 'Updated group', memberIds: [recipientId, added] },
      { ...actor, branchIds: [...actor.branchIds, 'other'] },
    );
    expect(iam.validateMessagingRecipients).toHaveBeenCalledWith(
      { ...actor, branchIds: [conversation.branchId] },
      [added],
    );
    expect(repository.updateGroup).toHaveBeenCalledWith(
      conversationId,
      actor.userId,
      [...actor.branchIds, 'other'],
      'Updated group',
      [added],
    );
  });
  it('preserves the direct recipient name after they remove their membership', async () => {
    repository.listConversations!.mockResolvedValue([
      {
        ...conversation,
        directPairKey: `${conversation.branchId}:${actor.userId}:${recipientId}`,
        members: [conversation.members[0]],
      },
    ]);
    expect((await service.conversations(actor)).data[0]?.title).toBe('گیرنده');
  });

  it('creates a branch-scoped direct conversation with a canonical pair key', async () => {
    const response = await service.createDirect(
      { recipientId, clientRequestId: 'direct:request-0001' },
      actor,
    );

    expect(iam.validateMessagingRecipients).toHaveBeenCalledWith(actor, [
      recipientId,
    ]);
    expect(repository.createDirect).toHaveBeenCalledWith(
      expect.objectContaining({
        actorUserId: actor.userId,
        recipientId,
        branchId: actor.branchIds[0],
        directPairKey: expect.stringContaining(actor.branchIds[0]!),
      }),
    );
    expect(response.data.title).toBe('گیرنده');
  });

  it('does not query an empty participant id for ordinary messages', async () => {
    repository.listConversations!.mockResolvedValue([
      {
        ...conversation,
        messages: [
          {
            id: messageId,
            conversationId,
            senderUserId: recipientId,
            body: 'سلام',
            createdAt: now,
            forwardedFrom: null,
            attachments: [],
          },
        ],
      },
    ]);

    await service.conversations(actor);

    expect(iam.describeMessagingParticipants).toHaveBeenCalledWith([
      actor.userId,
      recipientId,
    ]);
  });

  it('maps a full conversation page with one identity read and one unread aggregate', async () => {
    repository.listConversations!.mockResolvedValue(
      Array.from({ length: 100 }, (_, i) => ({
        ...conversation,
        id: `conversation-${i}`,
      })),
    );
    repository.unreadCounts!.mockResolvedValue(
      new Map([['conversation-99', 7]]),
    );
    const result = await service.conversations(actor);
    expect(result.data).toHaveLength(100);
    expect(result.data[99]?.unreadCount).toBe(7);
    expect(iam.describeMessagingParticipants).toHaveBeenCalledTimes(1);
    expect(repository.unreadCounts).toHaveBeenCalledTimes(1);
    expect(repository.unreadCount).not.toHaveBeenCalled();
  });

  it('rejects message delivery when the actor is not a destination member', async () => {
    repository.conversation!.mockResolvedValue(null);

    await expect(
      service.send(
        conversationId,
        { body: 'سلام', clientRequestId: 'message:request-0001' },
        actor,
      ),
    ).rejects.toBeInstanceOf(ForbiddenException);
    expect(repository.createMessage).not.toHaveBeenCalled();
  });

  it('validates message files through Documents and notifies other members', async () => {
    const documentId = '88888888-8888-4888-8888-888888888888';
    documents.assertWorkbenchOwnedAttachments!.mockResolvedValue([
      { id: documentId, title: 'فیش واریزی' },
    ]);
    repository.createMessage!.mockResolvedValue({
      id: messageId,
      conversationId,
      senderUserId: actor.userId,
      body: 'پیوست ارسال شد.',
      createdAt: now,
      forwardedFrom: null,
      attachments: [{ documentId, title: 'فیش واریزی' }],
    });
    await service.send(
      conversationId,
      {
        body: 'پیوست ارسال شد.',
        clientRequestId: 'message:request-0002',
        attachmentDocumentIds: [documentId],
      },
      actor,
    );
    expect(documents.assertWorkbenchOwnedAttachments).toHaveBeenCalledWith(
      [documentId],
      'MessagingMessage',
      'message:request-0002',
      actor.branchIds[0],
      actor,
    );
    expect(repository.createMessage).toHaveBeenCalledWith(
      expect.objectContaining({
        attachments: [{ documentId, title: 'فیش واریزی' }],
        recipientUserIds: [recipientId],
      }),
    );
  });

  it.each(['', '   '])(
    'stores a non-empty attachment caption for a file-only message',
    async (body) => {
      const documentId = '88888888-8888-4888-8888-888888888888';
      documents.assertWorkbenchOwnedAttachments!.mockResolvedValue([
        { id: documentId, title: 'receipt.png' },
      ]);
      repository.createMessage!.mockResolvedValue({
        id: messageId,
        conversationId,
        senderUserId: actor.userId,
        body: 'فایل پیوست',
        createdAt: now,
        forwardedFrom: null,
        attachments: [{ documentId, title: 'receipt.png' }],
      });
      await service.send(
        conversationId,
        {
          body,
          clientRequestId: 'message:file-only-0001',
          attachmentDocumentIds: [documentId],
        },
        actor,
      );
      expect(repository.createMessage).toHaveBeenCalledWith(
        expect.objectContaining({
          body: 'فایل پیوست',
          attachments: [{ documentId, title: 'receipt.png' }],
        }),
      );
    },
  );

  it('still rejects a message without either text or attachments', async () => {
    await expect(
      service.send(
        conversationId,
        { body: '  ', clientRequestId: 'message:empty-0001' },
        actor,
      ),
    ).rejects.toThrow('متن یا پیوست پیام الزامی است.');
    expect(repository.createMessage).not.toHaveBeenCalled();
  });

  it('uploads an attachment only after confirming conversation membership', async () => {
    const file = {
      buffer: Buffer.from([137, 80, 78, 71]),
      mimetype: 'image/png',
      originalname: 'receipt.png',
      size: 4,
    };

    const response = await service.uploadAttachment(
      conversationId,
      { clientRequestId: 'message:request-0003' },
      file,
      actor,
      { ipAddress: '127.0.0.1' },
    );

    expect(documents.uploadOwnMessagingAttachment).toHaveBeenCalledWith(
      {
        branchId: actor.branchIds[0],
        clientRequestId: 'message:request-0003',
        conversationTitle: 'گفت‌وگوی داخلی',
      },
      file,
      actor,
      { ipAddress: '127.0.0.1' },
    );
    expect(response.data.id).toBe('88888888-8888-4888-8888-888888888888');
  });

  it('delivers a linked file to a conversation member', async () => {
    const documentId = '88888888-8888-4888-8888-888888888888';
    repository.attachmentReference!.mockResolvedValue({ messageId });
    documents.downloadMessagingAttachment!.mockResolvedValue({
      fileName: 'receipt.png',
    });

    const result = await service.downloadAttachment(
      conversationId,
      documentId,
      { ...actor, userId: recipientId },
      { ipAddress: '127.0.0.1' },
    );

    expect(result.fileName).toBe('receipt.png');
    expect(documents.downloadMessagingAttachment).toHaveBeenCalledWith(
      documentId,
      actor.branchIds[0],
      expect.objectContaining({ userId: recipientId }),
      { ipAddress: '127.0.0.1' },
    );
  });

  it('searches only an authorized conversation without acknowledging unrelated unread messages', async () => {
    repository.messages!.mockResolvedValue([]);
    await service.messages(
      conversationId,
      { search: '  قرارداد  ', limit: 2 },
      actor,
    );
    expect(repository.messages).toHaveBeenCalledWith(
      conversationId,
      undefined,
      3,
      'قرارداد',
      actor.userId,
    );
    expect(repository.markRead).not.toHaveBeenCalled();
    await expect(
      service.messages(conversationId, { search: 'x'.repeat(101) }, actor),
    ).rejects.toThrow();
    repository.conversation!.mockResolvedValue(null);
    await expect(
      service.messages(conversationId, { search: 'قرارداد' }, actor),
    ).rejects.toBeInstanceOf(ForbiddenException);
  });

  it('returns the same saved text and attachment to the recipient', async () => {
    const documentId = '88888888-8888-4888-8888-888888888888';
    repository.messages!.mockResolvedValue([
      {
        id: messageId,
        conversationId,
        senderUserId: actor.userId,
        body: 'متن ارسالی',
        createdAt: now,
        forwardedFrom: null,
        attachments: [{ documentId, title: 'receipt.png' }],
      },
    ]);
    const response = await service.messages(
      conversationId,
      { limit: 50 },
      { ...actor, userId: recipientId },
    );
    expect(response.data[0]).toMatchObject({
      body: 'متن ارسالی',
      attachments: [{ documentId, title: 'receipt.png' }],
    });
    expect(repository.markRead).not.toHaveBeenCalled();
  });

  it('does not expose an attachment to a non-member', async () => {
    repository.conversation!.mockResolvedValue(null);
    await expect(
      service.downloadAttachment(
        conversationId,
        '88888888-8888-4888-8888-888888888888',
        actor,
        {},
      ),
    ).rejects.toBeInstanceOf(ForbiddenException);
    expect(repository.attachmentReference).not.toHaveBeenCalled();
  });

  it('denies a file outside the member conversation', async () => {
    repository.attachmentReference!.mockResolvedValue(null);
    await expect(
      service.downloadAttachment(
        conversationId,
        '88888888-8888-4888-8888-888888888888',
        actor,
        {},
      ),
    ).rejects.toBeInstanceOf(NotFoundException);
    expect(documents.downloadMessagingAttachment).not.toHaveBeenCalled();
  });

  it('forwards the server copy of an accessible source message', async () => {
    repository.sourceMessage!.mockResolvedValue({
      id: messageId,
      conversationId,
      senderUserId: recipientId,
      body: 'متن ثبت‌شده مبدأ',
      createdAt: now,
      forwardedFrom: null,
      attachments: [],
    });
    repository.createMessage!.mockResolvedValue({
      id: '77777777-7777-4777-8777-777777777777',
      conversationId,
      senderUserId: actor.userId,
      body: 'متن ثبت‌شده مبدأ',
      createdAt: now,
      forwardedFrom: { id: messageId, senderUserId: recipientId },
      attachments: [],
    });

    const response = await service.forward(
      conversationId,
      { sourceMessageId: messageId, clientRequestId: 'forward:request-0001' },
      actor,
    );

    expect(repository.createMessage).toHaveBeenCalledWith({
      conversationId,
      senderUserId: actor.userId,
      body: 'متن ثبت‌شده مبدأ',
      forwardedFromMessageId: messageId,
      clientRequestId: 'forward:request-0001',
      attachments: [],
      recipientUserIds: [recipientId],
    });
    expect(response.data.forwardedFrom).toEqual({
      id: messageId,
      senderDisplayName: 'گیرنده',
    });
  });

  it('does not forward a source message outside the actor conversations', async () => {
    repository.sourceMessage!.mockResolvedValue(null);

    await expect(
      service.forward(
        conversationId,
        { sourceMessageId: messageId, clientRequestId: 'forward:request-0001' },
        actor,
      ),
    ).rejects.toBeInstanceOf(NotFoundException);
    expect(repository.createMessage).not.toHaveBeenCalled();
  });
  it('persists a reply only to a message in the selected conversation', async () => {
    repository.replyTarget!.mockResolvedValue({ id: messageId });
    documents.assertWorkbenchOwnedAttachments!.mockResolvedValue([]);
    repository.createMessage!.mockResolvedValue({
      id: 'reply',
      conversationId,
      senderUserId: actor.userId,
      body: 'پاسخ',
      createdAt: now,
      forwardedFrom: null,
      attachments: [],
      replyTo: { id: messageId, body: 'متن مبدأ', senderUserId: recipientId },
      reactions: [],
    });
    const response = await service.send(
      conversationId,
      {
        body: 'پاسخ',
        clientRequestId: 'message:reply-0001',
        replyToMessageId: messageId,
      },
      actor,
    );
    expect(repository.replyTarget).toHaveBeenCalledWith(
      conversationId,
      messageId,
      actor.userId,
    );
    expect(repository.createMessage).toHaveBeenCalledWith(
      expect.objectContaining({ replyToMessageId: messageId }),
    );
    expect(response.data.replyTo?.sender.id).toBe(recipientId);
    repository.replyTarget!.mockResolvedValue(null);
    await expect(
      service.send(
        conversationId,
        {
          body: 'پاسخ',
          clientRequestId: 'message:reply-0002',
          replyToMessageId: messageId,
        },
        actor,
      ),
    ).rejects.toBeInstanceOf(NotFoundException);
    expect(repository.createMessage).toHaveBeenCalledOnce();
  });
  it.each(['👍', '❤️', '😂', '😮', '🙏', null])(
    'sets or removes a supported reaction %s and returns shared counts',
    async (emoji) => {
      repository.setReaction!.mockResolvedValue({
        id: messageId,
        conversationId,
        senderUserId: recipientId,
        body: 'متن',
        createdAt: now,
        forwardedFrom: null,
        attachments: [],
        reactions: emoji
          ? [
              { emoji, userId: actor.userId },
              { emoji, userId: recipientId },
            ]
          : [],
      });
      const response = await service.setReaction(
        conversationId,
        messageId,
        { emoji },
        actor,
      );
      expect(repository.setReaction).toHaveBeenCalledWith(
        conversationId,
        messageId,
        actor.userId,
        emoji,
      );
      expect(response.data.reactions).toEqual(
        emoji
          ? [
              expect.objectContaining({
                emoji,
                count: 2,
                userIds: [actor.userId, recipientId],
                users: [
                  expect.objectContaining({
                    id: actor.userId,
                    displayName: expect.any(String),
                  }),
                  expect.objectContaining({
                    id: recipientId,
                    displayName: expect.any(String),
                  }),
                ],
              }),
            ]
          : [],
      );
    },
  );
  it('rejects unsupported reaction payloads before writing', async () => {
    for (const payload of [
      { emoji: '<script>' },
      { emoji: '😡' },
      {},
      { emoji: '👍', userId: recipientId },
    ])
      await expect(
        service.setReaction(conversationId, messageId, payload, actor),
      ).rejects.toThrow();
    expect(repository.setReaction).not.toHaveBeenCalled();
  });
  it('does not react to a conversation the current actor cannot access', async () => {
    repository.conversation!.mockResolvedValue(null);
    await expect(
      service.setReaction(conversationId, messageId, { emoji: '👍' }, actor),
    ).rejects.toBeInstanceOf(ForbiddenException);
    expect(repository.setReaction).not.toHaveBeenCalled();
  });
});
