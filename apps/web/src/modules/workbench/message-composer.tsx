'use client';
import { VerbatimText } from '@/i18n/verbatim-text';
import {
  messagingMentionAtCaret,
  RECEIPT_FILE_ACCEPT,
  receiptFileSupported,
} from '@nora/contracts';

import type {
  MessagingContactV1,
  MessagingConversationV1,
  MessagingMessageV1,
  MessagingReactionEmojiV1,
} from '@nora/contracts';
import {
  Forward,
  Trash2,
  MessageCircleMore,
  MessagesSquare,
  Paperclip,
  Send,
  Smile,
  Sparkles,
  UserPlus,
  Users,
  X,
} from 'lucide-react';
import {
  useId,
  useCallback,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
} from 'react';

import {
  Alert,
  Button,
  Card,
  Checkbox,
  Dialog,
  DialogContent,
  DialogDescription,
  DialogTitle,
  EmptyState,
  Input,
  Textarea,
} from '@/components/ui';
import {
  insertMessageEmoji,
  messageEmojis,
  MESSAGE_DRAFT_LIMIT,
} from './emoji';
import { getPublicApiBaseUrl } from '@/lib/environment';
import { MessageUnitIcon } from './message-unit-icon';
import { canAddGroupMember } from './group-members';
import { messagingApi, messagingRequestId } from './messaging-api';
import { messageUnits } from './message-templates';
import { MessageReactionMenu, reactionNames } from './message-reaction-menu';

import {
  matchesConversationSearch,
  shouldSendOnEnter,
} from './chat-interaction';

type SidebarMode = 'units' | 'contacts' | 'groups' | 'conversations';
const initials = (name: string) => name.trim().slice(0, 2) || 'ر';
const messageTime = (value: string) =>
  new Intl.DateTimeFormat('fa-IR', {
    hour: '2-digit',
    hourCycle: 'h23',
    minute: '2-digit',
    month: 'short',
    day: 'numeric',
  }).format(new Date(value));

function MessageAvatar({ message }: { message: MessagingMessageV1 }) {
  const [failed, setFailed] = useState(false);
  const base = getPublicApiBaseUrl();
  const { sender, conversationId } = message;
  return (
    <span
      className="grid size-8 shrink-0 place-items-center overflow-hidden rounded-full bg-muted text-xs font-semibold text-muted-foreground"
      title={sender.displayName}
    >
      {base && sender.hasProfilePhoto && !failed ? (
        // The authenticated avatar route uses the current viewer's session.
        // eslint-disable-next-line @next/next/no-img-element
        <img
          alt=""
          loading="lazy"
          className="size-full object-cover"
          src={`${base}/messaging/conversations/${encodeURIComponent(conversationId)}/avatars/${encodeURIComponent(sender.id)}`}
          onError={() => setFailed(true)}
        />
      ) : (
        initials(sender.displayName)
      )}
    </span>
  );
}

export function MessageComposer({
  currentUserId,
  initialConversationId,
  initialUnit = 'finance',
  initialSidebarMode = 'units',
}: {
  currentUserId: string;
  initialConversationId?: string | null;
  initialUnit?: string;
  initialSidebarMode?: SidebarMode;
}) {
  const [text, setText] = useState('');
  const [unitId, setUnitId] = useState<string>(
    messageUnits.some((item) => item.id === initialUnit)
      ? initialUnit
      : 'finance',
  );
  const unit = messageUnits.find((item) => item.id === unitId)!;
  const [sidebarMode, setSidebarMode] =
    useState<SidebarMode>(initialSidebarMode);
  const [contacts, setContacts] = useState<MessagingContactV1[]>([]);
  const [conversations, setConversations] = useState<MessagingConversationV1[]>(
    [],
  );
  const [activeId, setActiveId] = useState<string | null>(null);
  const active = conversations.find((item) => item.id === activeId) ?? null;
  const mentionsId = useId();
  const [mentionCaret, setMentionCaret] = useState<number | null>(null);
  const [mentionIndex, setMentionIndex] = useState(0);
  const mention =
    active?.type === 'GROUP' && mentionCaret !== null
      ? messagingMentionAtCaret(text, mentionCaret)
      : null;
  const mentionChoices =
    mention && active
      ? active.participants
          .filter(
            ({ id, username, displayName }) =>
              id !== currentUserId &&
              (username.toLowerCase().startsWith(mention.query) ||
                displayName.toLowerCase().includes(mention.query)),
          )
          .sort(
            (left, right) =>
              Number(right.username.toLowerCase() === mention.query) -
              Number(left.username.toLowerCase() === mention.query),
          )
          .slice(0, 8)
      : [];
  const selectedMentionIndex = Math.min(
    mentionIndex,
    Math.max(0, mentionChoices.length - 1),
  );
  const [messages, setMessages] = useState<MessagingMessageV1[]>([]);
  const [messageSearch, setMessageSearch] = useState('');
  const [searchResults, setSearchResults] = useState<MessagingMessageV1[]>([]);
  const [searchCursor, setSearchCursor] = useState<string | undefined>();
  const [nextSearchCursor, setNextSearchCursor] = useState<string | null>(null);
  const [searchLoading, setSearchLoading] = useState(false);
  const [searchError, setSearchError] = useState('');
  const searching = Boolean(messageSearch.trim());
  const visibleMessages = searching ? searchResults : messages;
  const [conversationSearch, setConversationSearch] = useState('');
  const [chatHeight, setChatHeight] = useState(352);
  const messageViewport = useRef<HTMLElement>(null);
  const followLatest = useRef(true);
  const [contactSearch, setContactSearch] = useState('');
  const [unitSearch, setUnitSearch] = useState('');
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [picker, setPicker] = useState(false);
  const [emojiSearch, setEmojiSearch] = useState('');
  const [groupOpen, setGroupOpen] = useState(false);
  const [groupDetails, setGroupDetails] = useState(false);
  const [groupEditing, setGroupEditing] = useState(false);
  const conversationEpoch = useRef(0);
  const [editTitle, setEditTitle] = useState('');
  const [addMembers, setAddMembers] = useState<string[]>([]);
  const canEditGroup = active?.participants.some(
    (member) => member.id === currentUserId && member.role === 'OWNER',
  );
  async function removeConversation(conversation: MessagingConversationV1) {
    if (busy) return;
    setBusy(true);
    try {
      await messagingApi.remove(conversation.id);
      conversationEpoch.current++;
      setConversations((current) =>
        current.filter((item) => item.id !== conversation.id),
      );
      if (activeId === conversation.id) {
        setActiveId(null);
        setMessages([]);
        setGroupDetails(false);
      }
      setError('');
    } catch (reason) {
      setError(
        reason instanceof Error ? reason.message : 'حذف گفتگو انجام نشد.',
      );
    } finally {
      setBusy(false);
    }
  }
  function removeButton(conversation: MessagingConversationV1) {
    return (
      <Button
        variant="ghost"
        size="sm"
        disabled={busy}
        aria-label={
          conversation.type === 'GROUP'
            ? `خروج از گروه ${conversation.title}`
            : `حذف گفتگو ${conversation.title}`
        }
        title={conversation.type === 'GROUP' ? 'خروج از گروه' : 'حذف گفتگو'}
        onClick={() => void removeConversation(conversation)}
      >
        <Trash2 className="size-4" aria-hidden="true" />
      </Button>
    );
  }
  async function manageMember(memberId: string, action: 'REMOVE' | 'PROMOTE') {
    if (!active || !canEditGroup || busy) return;
    setBusy(true);
    setError('');
    conversationEpoch.current++;
    try {
      const response =
        action === 'REMOVE'
          ? await messagingApi.removeMember(active.id, memberId)
          : await messagingApi.promoteMember(active.id, memberId);
      conversationEpoch.current++;
      setConversations((current) =>
        current.map((item) =>
          item.id === response.data.id ? response.data : item,
        ),
      );
      setAddMembers((current) => current.filter((id) => id !== memberId));
    } catch (reason) {
      setError(
        reason instanceof Error ? reason.message : 'ویرایش گروه انجام نشد.',
      );
    } finally {
      setBusy(false);
    }
  }
  async function saveGroup() {
    if (!active || busy) return;
    setBusy(true);
    try {
      const result = await messagingApi.updateGroup(active.id, {
        title: editTitle,
        memberIds: addMembers,
      });
      conversationEpoch.current++;
      setConversations((current) =>
        current.map((item) =>
          item.id === result.data.id ? result.data : item,
        ),
      );
      setAddMembers([]);
      setError('');
    } catch (reason) {
      setError(
        reason instanceof Error ? reason.message : 'ویرایش گروه انجام نشد.',
      );
    } finally {
      setBusy(false);
    }
  }
  const [groupTitle, setGroupTitle] = useState('');
  const [groupMembers, setGroupMembers] = useState<string[]>([]);
  const [groupError, setGroupError] = useState('');
  const [forwarding, setForwarding] = useState<MessagingMessageV1 | null>(null);
  const [attachments, setAttachments] = useState<File[]>([]);
  const input = useRef<HTMLTextAreaElement>(null);
  const selection = useRef({ start: 0, end: 0 });
  const messageSubmissionId = useRef('');
  const [replying, setReplying] = useState<MessagingMessageV1 | null>(null);
  const [messageMenu, setMessageMenu] = useState<{
    message: MessagingMessageV1;
    position: { x: number; y: number };
  } | null>(null);
  const [reactionPending, setReactionPending] = useState(false);
  const reactionLock = useRef(false);
  const touchTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  function clearTouchTimer() {
    if (touchTimer.current) clearTimeout(touchTimer.current);
    touchTimer.current = null;
  }
  useEffect(() => clearTouchTimer, []);
  function replyTo(message: MessagingMessageV1) {
    setReplying(message);
    setMessageMenu(null);
    requestAnimationFrame(() => input.current?.focus());
  }
  async function reactTo(
    message: MessagingMessageV1,
    emoji: MessagingReactionEmojiV1 | null,
  ) {
    if (!active || reactionLock.current) return;
    const conversationId = active.id;
    reactionLock.current = true;
    setReactionPending(true);
    setMessageMenu(null);
    try {
      const response = await messagingApi.react(conversationId, message.id, {
        emoji,
      });
      setMessages((current) =>
        current.map((item) =>
          item.id === response.data.id ? response.data : item,
        ),
      );
      setSearchResults((current) =>
        current.map((item) =>
          item.id === response.data.id ? response.data : item,
        ),
      );
    } catch (reason) {
      if (previousConversationId.current === conversationId)
        setError(
          reason instanceof Error ? reason.message : 'ثبت واکنش انجام نشد.',
        );
    } finally {
      reactionLock.current = false;
      setReactionPending(false);
    }
  }
  const initialConversationIdRef = useRef(initialConversationId);
  const openedFromLink = useRef<string | null>(null);
  const previousConversationId = useRef<string | null>(null);

  useLayoutEffect(() => {
    if (activeId === previousConversationId.current) return;
    previousConversationId.current = activeId;
    followLatest.current = true;
    setText('');
    setMessageSearch('');
    setSearchResults([]);
    setSearchCursor(undefined);
    setNextSearchCursor(null);
    setAttachments([]);
    setMessages([]);
    setPicker(false);
    setError('');
    setForwarding(null);
    setReplying(null);
    setMessageMenu(null);
    clearTouchTimer();
    messageSubmissionId.current = '';
    selection.current = { start: 0, end: 0 };
    setMentionCaret(null);
    setMentionIndex(0);
  }, [activeId]);

  useLayoutEffect(() => {
    const viewport = messageViewport.current;
    if (viewport && followLatest.current)
      viewport.scrollTop = viewport.scrollHeight;
  }, [messages, searchResults, chatHeight, searching]);

  useEffect(() => {
    if (!activeId || !messageSearch.trim()) return;
    let cancelled = false;
    const timer = window.setTimeout(() => {
      setSearchLoading(true);
      setSearchError('');
      void messagingApi
        .messages(activeId, {
          search: messageSearch.trim(),
          ...(searchCursor ? { cursor: searchCursor } : {}),
        })
        .then((response) => {
          if (cancelled) return;
          setSearchResults((current) =>
            searchCursor
              ? [
                  ...response.data,
                  ...current.filter(
                    (item) =>
                      !response.data.some((result) => result.id === item.id),
                  ),
                ]
              : response.data,
          );
          setNextSearchCursor(response.meta.nextCursor);
        })
        .catch((reason: unknown) => {
          if (!cancelled)
            setSearchError(
              reason instanceof Error
                ? reason.message
                : 'دریافت پیام‌ها انجام نشد.',
            );
        })
        .finally(() => {
          if (!cancelled) setSearchLoading(false);
        });
    }, 250);
    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, [activeId, messageSearch, searchCursor]);

  const reloadConversations = useCallback(
    async (selected?: string) => {
      const response = await messagingApi.conversations();
      setConversations(response.data);
      const next = selected ?? activeId;
      if (next && response.data.some((item) => item.id === next))
        setActiveId(next);
      else if (!next && response.data[0]) setActiveId(response.data[0].id);
    },
    [activeId],
  );

  useEffect(() => {
    let cancelled = false;
    Promise.all([messagingApi.contacts(), messagingApi.conversations()])
      .then(([contactResponse, conversationResponse]) => {
        if (cancelled) return;
        setContacts(contactResponse.data);
        setConversations(conversationResponse.data);
        const linked = conversationResponse.data.find(
          (item) => item.id === initialConversationIdRef.current,
        );
        setActiveId(linked?.id ?? conversationResponse.data[0]?.id ?? null);
        if (linked) {
          openedFromLink.current = linked.id;
          setSidebarMode('conversations');
        }
      })
      .catch((reason: unknown) => {
        if (!cancelled)
          setError(
            reason instanceof Error
              ? reason.message
              : 'دریافت پیام‌رسان انجام نشد.',
          );
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, []);

  useEffect(() => {
    if (
      initialConversationId &&
      openedFromLink.current !== initialConversationId &&
      conversations.some((item) => item.id === initialConversationId)
    ) {
      openedFromLink.current = initialConversationId;
      setActiveId(initialConversationId);
      setSidebarMode('conversations');
    }
  }, [initialConversationId, conversations]);

  useEffect(() => {
    if (!activeId) return;
    let cancelled = false;
    messagingApi
      .messages(activeId)
      .then((response) => {
        if (!cancelled) {
          setMessages(response.data);
          setConversations((current) =>
            current.map((conversation) =>
              conversation.id === activeId
                ? { ...conversation, unreadCount: 0 }
                : conversation,
            ),
          );
        }
      })
      .catch((reason: unknown) => {
        if (!cancelled)
          setError(
            reason instanceof Error
              ? reason.message
              : 'دریافت پیام‌ها انجام نشد.',
          );
      });
    return () => {
      cancelled = true;
    };
  }, [activeId]);

  useEffect(() => {
    let cancelled = false;
    const timer = window.setInterval(async () => {
      if (document.hidden) return;
      try {
        const epoch = conversationEpoch.current;
        const conversationResponse = await messagingApi.conversations();
        if (epoch !== conversationEpoch.current) return;
        if (!cancelled) setConversations(conversationResponse.data);
        if (activeId && !searching) {
          const messageResponse = await messagingApi.messages(activeId);
          if (!cancelled) setMessages(messageResponse.data);
        }
      } catch {
        // The initial loads report errors; a transient polling failure retries.
      }
    }, 10000);
    return () => {
      cancelled = true;
      window.clearInterval(timer);
    };
  }, [activeId, searching]);

  useEffect(() => {
    const timer = setTimeout(() => {
      messagingApi
        .contacts(contactSearch)
        .then((response) => setContacts(response.data))
        .catch((reason: unknown) =>
          setError(
            reason instanceof Error
              ? reason.message
              : 'جست‌وجوی مخاطبان انجام نشد.',
          ),
        );
    }, 250);
    return () => clearTimeout(timer);
  }, [contactSearch]);

  function rememberSelection() {
    if (input.current)
      selection.current = {
        start: input.current.selectionStart,
        end: input.current.selectionEnd,
      };
  }
  function chooseMention(username: string) {
    if (!mention) return;
    const suffix = text.slice(mention.end);
    const rest = suffix.replace(/^[\p{L}\p{N}_.-]*/u, '');
    const prefix = `${text.slice(0, mention.start)}@${username} `;
    const next = prefix + rest.replace(/^ /, '');
    if (next.length > MESSAGE_DRAFT_LIMIT) return;
    setText(next);
    setMentionCaret(null);
    setMentionIndex(0);
    selection.current = { start: prefix.length, end: prefix.length };
    requestAnimationFrame(() => {
      input.current?.focus();
      input.current?.setSelectionRange(prefix.length, prefix.length);
    });
  }

  function addEmoji(emoji: string) {
    const result = insertMessageEmoji(
      text,
      emoji,
      selection.current.start,
      selection.current.end,
    );
    if (!result)
      return setError(
        'ظرفیت متن پیام پر شده است. برای افزودن ایموجی، بخشی از متن را کم کنید.',
      );
    setText(result.text);
    setError('');
    setPicker(false);
    selection.current = { start: result.caret, end: result.caret };
    requestAnimationFrame(() => {
      input.current?.focus();
      input.current?.setSelectionRange(result.caret, result.caret);
    });
  }

  async function openContact(contact: MessagingContactV1) {
    if (busy) return;
    setBusy(true);
    setError('');
    try {
      const response = await messagingApi.createDirect({
        recipientId: contact.id,
        clientRequestId: messagingRequestId('direct'),
      });
      await reloadConversations(response.data.id);
      setSidebarMode('conversations');
    } catch (reason) {
      setError(
        reason instanceof Error ? reason.message : 'شروع گفت‌وگو انجام نشد.',
      );
    } finally {
      setBusy(false);
    }
  }

  async function createGroup() {
    if (busy) return;
    setBusy(true);
    setGroupError('');
    try {
      const response = await messagingApi.createGroup({
        title: groupTitle,
        memberIds: groupMembers,
        clientRequestId: messagingRequestId('group'),
      });
      await reloadConversations(response.data.id);
      setGroupOpen(false);
      setGroupTitle('');
      setGroupMembers([]);
      setSidebarMode('conversations');
    } catch (reason) {
      setGroupError(
        reason instanceof Error ? reason.message : 'ساخت گروه انجام نشد.',
      );
    } finally {
      setBusy(false);
    }
  }

  async function sendMessage() {
    if (!active || busy || (!text.trim() && !attachments.length)) return;
    setBusy(true);
    setError('');
    try {
      const clientRequestId =
        messageSubmissionId.current || messagingRequestId('message');
      messageSubmissionId.current = clientRequestId;
      const attachmentDocumentIds: string[] = [];
      for (const file of attachments) {
        const response = await messagingApi.uploadAttachment(
          active.id,
          clientRequestId,
          file,
        );
        attachmentDocumentIds.push(response.data.id);
      }
      const response = await messagingApi.send(active.id, {
        body: text,
        clientRequestId,
        attachmentDocumentIds,
        ...(replying ? { replyToMessageId: replying.id } : {}),
      });
      followLatest.current = true;
      setMessages((current) => [...current, response.data]);
      setText('');
      setReplying(null);
      setAttachments([]);
      messageSubmissionId.current = '';
      await reloadConversations(active.id);
    } catch (reason) {
      setError(
        reason instanceof Error ? reason.message : 'ارسال پیام انجام نشد.',
      );
    } finally {
      setBusy(false);
    }
  }

  async function forwardMessage(destinationId: string) {
    if (!forwarding || busy) return;
    setBusy(true);
    setError('');
    try {
      const response = await messagingApi.forward(destinationId, {
        sourceMessageId: forwarding.id,
        clientRequestId: messagingRequestId('forward'),
      });
      if (destinationId === activeId)
        setMessages((current) => [...current, response.data]);
      setForwarding(null);
      await reloadConversations(destinationId);
      setActiveId(destinationId);
    } catch (reason) {
      setError(
        reason instanceof Error ? reason.message : 'فوروارد پیام انجام نشد.',
      );
    } finally {
      setBusy(false);
    }
  }

  async function downloadMessageAttachment(
    conversationId: string,
    documentId: string,
    fileName: string,
  ) {
    setError('');
    try {
      const blob = await messagingApi.downloadAttachment(
        conversationId,
        documentId,
      );
      const url = URL.createObjectURL(blob);
      const anchor = document.createElement('a');
      anchor.href = url;
      anchor.download = fileName;
      document.body.append(anchor);
      anchor.click();
      anchor.remove();
      window.setTimeout(() => URL.revokeObjectURL(url), 60000);
    } catch (reason) {
      setError(
        reason instanceof Error
          ? reason.message
          : 'دریافت پیوست پیام انجام نشد.',
      );
    }
  }

  const visibleConversations = conversations.filter((conversation) =>
    matchesConversationSearch(
      [
        conversation.title,
        conversation.lastMessage?.body ?? '',
        ...conversation.participants.map((person) => person.displayName),
      ],
      conversationSearch,
    ),
  );
  const visibleEmojis = messageEmojis.filter(
    ([emoji, label]) =>
      label.includes(emojiSearch.trim()) || emoji.includes(emojiSearch.trim()),
  );
  return (
    <Card className="overflow-hidden shadow-none">
      <div className="flex items-center gap-3 p-4 border-b sm:p-5">
        <span className="grid size-10 shrink-0 place-items-center rounded-xl bg-secondary text-secondary-foreground">
          <MessageCircleMore aria-hidden="true" className="size-5" />
        </span>
        <div>
          <h2 className="text-lg font-bold">پیام‌رسان داخلی</h2>
          <p className="mt-1 text-sm text-muted-foreground">
            یک گفت‌وگو را باز کنید یا از مخاطبان، همکارتان را انتخاب کنید.
          </p>
        </div>
      </div>
      <div className="grid min-w-0 lg:grid-cols-[minmax(17rem,30%)_minmax(0,1fr)]">
        <aside className="min-w-0 space-y-3 overflow-hidden border-b bg-muted/40 p-3 sm:p-4 lg:border-b-0 lg:border-e">
          <div
            className="grid grid-cols-2 gap-2"
            role="group"
            aria-label="بخش‌های پیام‌رسان"
          >
            <Button
              aria-pressed={sidebarMode === 'conversations'}
              className="min-w-0 px-2 text-sm"
              variant={sidebarMode === 'conversations' ? 'primary' : 'outline'}
              onClick={() => setSidebarMode('conversations')}
            >
              <MessagesSquare className="size-4" aria-hidden="true" />
              گفت‌وگوها
            </Button>

            <Button
              aria-pressed={sidebarMode === 'units'}
              className="min-w-0 px-2 text-sm"
              variant={sidebarMode === 'units' ? 'primary' : 'outline'}
              onClick={() => setSidebarMode('units')}
            >
              <Sparkles className="size-4" aria-hidden="true" />
              واحدها
            </Button>
            <Button
              aria-pressed={sidebarMode === 'contacts'}
              className="min-w-0 px-2 text-sm"
              variant={sidebarMode === 'contacts' ? 'primary' : 'outline'}
              onClick={() => setSidebarMode('contacts')}
            >
              <Users className="size-4" aria-hidden="true" />
              مخاطبان
            </Button>
            <Button
              aria-pressed={sidebarMode === 'groups'}
              className="min-w-0 px-2 text-sm"
              variant={sidebarMode === 'groups' ? 'primary' : 'outline'}
              onClick={() => setSidebarMode('groups')}
            >
              <UserPlus className="size-4" aria-hidden="true" />
              گروه‌ها
            </Button>
          </div>
          {(sidebarMode === 'conversations' || sidebarMode === 'groups') && (
            <Input
              aria-label="جست‌وجوی گفتگوها"
              placeholder="جست‌وجوی گفتگو، نام یا آخرین پیام…"
              value={conversationSearch}
              onChange={(event) => setConversationSearch(event.target.value)}
            />
          )}
          {sidebarMode === 'units' ? (
            <>
              <Input
                aria-label="جست‌وجوی واحد"
                placeholder="جست‌وجوی واحد…"
                value={unitSearch}
                onChange={(event) => setUnitSearch(event.target.value)}
              />
              <div
                className="grid min-w-0 grid-cols-[minmax(0,1fr)] gap-2"
                aria-label="واحدهای پیام‌رسان"
              >
                {messageUnits
                  .filter((item) =>
                    item.label
                      .toLowerCase()
                      .includes(unitSearch.trim().toLowerCase()),
                  )
                  .map((item) => (
                    <Button
                      key={item.id}
                      variant={unitId === item.id ? 'primary' : 'ghost'}
                      aria-pressed={unitId === item.id}
                      className={`h-auto min-h-16 w-full min-w-0 justify-start overflow-hidden border p-3 text-start ${
                        unitId === item.id
                          ? 'border-primary'
                          : 'border-white/70 bg-surface/80 text-foreground dark:border-white/10'
                      }`}
                      onClick={() => setUnitId(item.id)}
                    >
                      <span
                        className={`grid size-10 shrink-0 place-items-center rounded-xl ${
                          unitId === item.id
                            ? 'bg-white/15 text-primary-foreground'
                            : 'bg-primary/10 text-primary'
                        }`}
                      >
                        <MessageUnitIcon id={item.id} />
                      </span>
                      <span className="min-w-0 flex-1 overflow-hidden">
                        <span className="block truncate font-bold">
                          {item.label}
                        </span>
                        <span className="block truncate text-xs font-normal opacity-75">
                          {item.templates.length.toLocaleString('fa-IR')} قالب
                          آماده
                        </span>
                      </span>
                    </Button>
                  ))}
              </div>
            </>
          ) : sidebarMode === 'contacts' ? (
            <>
              <Input
                aria-label="جست‌وجوی مخاطب"
                placeholder="جست‌وجوی مخاطب…"
                value={contactSearch}
                onChange={(event) => setContactSearch(event.target.value)}
              />
              <div
                className="grid min-w-0 grid-cols-[minmax(0,1fr)] gap-2"
                aria-label="کاربران CRM"
              >
                {contacts.map((contact) => (
                  <Button
                    key={contact.id}
                    variant="ghost"
                    className="h-auto w-full min-w-0 justify-start overflow-hidden border border-white/70 bg-surface/80 p-3 text-start dark:border-white/10"
                    onClick={() => void openContact(contact)}
                    disabled={busy}
                  >
                    <span className="grid size-10 shrink-0 place-items-center rounded-xl bg-primary/10 font-black text-primary">
                      <VerbatimText value={initials(contact.displayName)} />
                    </span>
                    <span className="min-w-0 flex-1 overflow-hidden">
                      <span className="block truncate font-bold">
                        <VerbatimText value={contact.displayName} />
                      </span>
                      <span className="block truncate text-xs font-normal opacity-70">
                        @{contact.username} ·{' '}
                        {contact.branches
                          .map((branch) => branch.name)
                          .join('، ')}
                      </span>
                    </span>
                  </Button>
                ))}
                {!loading && !contacts.length && (
                  <p className="p-4 text-center text-sm text-muted-foreground">
                    مخاطبی در شعب مجاز پیدا نشد.
                  </p>
                )}
              </div>
            </>
          ) : sidebarMode === 'groups' ? (
            <>
              <Button
                className="w-full"
                variant="outline"
                onClick={() => {
                  setGroupError('');
                  setGroupOpen(true);
                }}
                disabled={!contacts.length}
              >
                <UserPlus className="size-4" aria-hidden="true" />
                ایجاد گروه جدید
              </Button>
              <div
                className="grid min-w-0 grid-cols-[minmax(0,1fr)] gap-2"
                aria-label="گروه‌های من"
              >
                {visibleConversations
                  .filter((conversation) => conversation.type === 'GROUP')
                  .map((conversation) => (
                    <div
                      key={conversation.id}
                      className="flex min-w-0 items-center gap-1"
                    >
                      <Button
                        variant={
                          activeId === conversation.id ? 'primary' : 'ghost'
                        }
                        className="h-auto min-h-20 w-full min-w-0 justify-start overflow-hidden border border-white/70 p-3 text-start dark:border-white/10"
                        onClick={() => setActiveId(conversation.id)}
                        disabled={busy}
                      >
                        <span className="grid size-10 shrink-0 place-items-center rounded-xl bg-surface/20">
                          <Users className="size-5" aria-hidden="true" />
                        </span>
                        <span className="min-w-0 flex-1 overflow-hidden">
                          <span className="block truncate font-bold">
                            <VerbatimText value={conversation.title} />
                          </span>
                          <span className="block truncate text-xs font-normal opacity-75">
                            {conversation.participants.length.toLocaleString(
                              'fa-IR',
                            )}{' '}
                            عضو
                          </span>
                        </span>
                        {conversation.unreadCount > 0 ? (
                          <span className="ms-auto rounded-full bg-rose-500 px-2 py-0.5 text-xs font-bold text-white">
                            {conversation.unreadCount.toLocaleString('fa-IR')}
                          </span>
                        ) : null}
                      </Button>
                      {removeButton(conversation)}
                    </div>
                  ))}
                {!loading &&
                  !conversations.some(
                    (conversation) => conversation.type === 'GROUP',
                  ) && (
                    <p className="p-4 text-center text-sm text-muted-foreground">
                      هنوز گروهی نساخته‌اید.
                    </p>
                  )}
              </div>
            </>
          ) : (
            <div
              className="grid min-w-0 grid-cols-[minmax(0,1fr)] gap-2"
              aria-label="گفت‌وگوهای من"
            >
              {visibleConversations.map((conversation) => (
                <div
                  key={conversation.id}
                  className="flex min-w-0 items-center gap-1"
                >
                  <Button
                    variant={activeId === conversation.id ? 'primary' : 'ghost'}
                    className="h-auto min-h-20 w-full min-w-0 justify-start overflow-hidden border border-white/70 p-3 text-start dark:border-white/10"
                    onClick={() => setActiveId(conversation.id)}
                    disabled={busy}
                  >
                    <span className="grid size-10 shrink-0 place-items-center rounded-xl bg-surface/20">
                      <MessageCircleMore
                        className="size-5"
                        aria-hidden="true"
                      />
                    </span>
                    <span className="min-w-0 flex-1 overflow-hidden">
                      <span className="block truncate font-bold">
                        <VerbatimText value={conversation.title} />
                      </span>
                      <span className="block truncate text-xs font-normal opacity-75">
                        {conversation.lastMessage ? (
                          <VerbatimText value={conversation.lastMessage.body} />
                        ) : (
                          `${conversation.participants.length.toLocaleString('fa-IR')} عضو`
                        )}
                      </span>
                    </span>
                    {conversation.unreadCount > 0 ? (
                      <span className="ms-auto rounded-full bg-rose-500 px-2 py-0.5 text-xs font-bold text-white">
                        {conversation.unreadCount.toLocaleString('fa-IR')}
                      </span>
                    ) : null}
                  </Button>
                  {removeButton(conversation)}
                </div>
              ))}
              {!loading && !conversations.length && (
                <p className="p-4 text-center text-sm text-muted-foreground">
                  از بخش مخاطبان یک گفت‌وگو یا گروه بسازید.
                </p>
              )}
            </div>
          )}
        </aside>
        <main className="min-w-0 overflow-x-hidden p-5">
          {!active ? (
            <div className="grid min-h-[560px] place-items-center">
              <EmptyState
                icon={Users}
                title="یک مخاطب انتخاب کنید"
                description="برای شروع، یک مخاطب یا گروه را انتخاب کنید."
              />
            </div>
          ) : (
            <div className="min-w-0 space-y-5">
              <header className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-primary/15 bg-surface/85 p-4 shadow-sm">
                <div className="min-w-0">
                  <h3 className="truncate text-lg font-black">
                    {active.type === 'GROUP' ? (
                      <button
                        type="button"
                        className="text-start hover:underline"
                        onClick={() => {
                          setGroupDetails(true);
                          setGroupEditing(false);
                          setEditTitle(active.title);
                          setAddMembers([]);
                        }}
                      >
                        <VerbatimText value={active.title} />
                      </button>
                    ) : (
                      <VerbatimText value={active.title} />
                    )}
                  </h3>
                  <p className="mt-1 truncate text-xs text-muted-foreground">
                    {active.type === 'GROUP' ? (
                      `${active.participants.length.toLocaleString('fa-IR')} عضو`
                    ) : (
                      <VerbatimText
                        value={active.participants
                          .map((item) => item.displayName)
                          .join('، ')}
                      />
                    )}
                  </p>
                </div>
                {active.type === 'GROUP' && (
                  <span className="rounded-full bg-violet-100 px-3 py-1 text-xs font-bold text-violet-700 dark:bg-violet-950 dark:text-violet-200">
                    گروه
                  </span>
                )}
              </header>
              <div
                className="flex flex-wrap items-center justify-end gap-2"
                aria-label="اندازه پنجره گفتگو"
              >
                <Input
                  className="min-w-40 flex-1"
                  aria-label="جست‌وجو در پیام‌های گفتگو"
                  placeholder="جست‌وجو در پیام‌های گفتگو…"
                  value={messageSearch}
                  maxLength={100}
                  onChange={(event) => {
                    setMessageSearch(event.target.value);
                    setSearchLoading(Boolean(event.target.value.trim()));
                    setSearchError('');
                    setSearchResults([]);
                    setSearchCursor(undefined);
                    setNextSearchCursor(null);
                    followLatest.current = true;
                  }}
                />
                {searching && (
                  <Button
                    variant="ghost"
                    size="icon"
                    aria-label="پاک‌کردن جست‌وجوی پیام"
                    onClick={() => {
                      setMessageSearch('');
                      setSearchCursor(undefined);
                      followLatest.current = true;
                    }}
                  >
                    <X className="size-4" aria-hidden="true" />
                  </Button>
                )}
                <Button
                  size="sm"
                  variant="outline"
                  disabled={chatHeight <= 240}
                  onClick={() =>
                    setChatHeight((height) => Math.max(240, height - 112))
                  }
                >
                  کوچک‌تر
                </Button>
                <Button
                  size="sm"
                  variant="outline"
                  disabled={chatHeight >= 800}
                  onClick={() =>
                    setChatHeight((height) => Math.min(800, height + 112))
                  }
                >
                  بزرگ‌تر
                </Button>
              </div>
              <section
                ref={messageViewport}
                style={{ height: chatHeight }}
                onScroll={(event) => {
                  const viewport = event.currentTarget;
                  followLatest.current =
                    viewport.scrollHeight -
                      viewport.scrollTop -
                      viewport.clientHeight <
                    80;
                }}
                className="relative isolate flex min-h-[240px] max-h-[800px] resize-y min-w-0 flex-col gap-3 overflow-x-hidden overflow-y-auto rounded-2xl border border-sky-200/70 bg-surface/80 p-4 dark:border-sky-800/60"
                aria-label="پیام‌های گفت‌وگو"
              >
                {searching && (
                  <div className="shrink-0 space-y-2" role="status">
                    {searchLoading ? (
                      <p>در حال جست‌وجوی پیام‌ها…</p>
                    ) : searchError ? (
                      <Alert tone="error" title={searchError} />
                    ) : !searchResults.length ? (
                      <p>پیامی با این عبارت پیدا نشد.</p>
                    ) : null}
                    {nextSearchCursor && (
                      <Button
                        variant="outline"
                        size="sm"
                        disabled={searchLoading}
                        onClick={() => {
                          followLatest.current = false;
                          setSearchCursor(nextSearchCursor);
                        }}
                      >
                        نتایج قدیمی‌تر
                      </Button>
                    )}
                  </div>
                )}
                {visibleMessages.map((message) => {
                  const mine = message.sender.id === currentUserId;
                  return (
                    <div
                      key={message.id}
                      className={`flex w-fit min-w-0 max-w-[85%] shrink-0 items-end gap-2 sm:max-w-[75%] ${mine ? 'self-start' : 'self-end'}`}
                    >
                      {!mine && <MessageAvatar message={message} />}
                      <article
                        id={`chat-message-${message.id}`}
                        tabIndex={0}
                        onContextMenu={(event) => {
                          event.preventDefault();
                          clearTouchTimer();
                          setMessageMenu({
                            message,
                            position: { x: event.clientX, y: event.clientY },
                          });
                        }}
                        onKeyDown={(event) => {
                          if (
                            event.key === 'ContextMenu' ||
                            (event.shiftKey && event.key === 'F10')
                          ) {
                            event.preventDefault();
                            const box =
                              event.currentTarget.getBoundingClientRect();
                            setMessageMenu({
                              message,
                              position: { x: box.right - 12, y: box.top + 12 },
                            });
                          }
                        }}
                        onPointerDown={(event) => {
                          if (
                            event.pointerType !== 'touch' ||
                            (event.target as HTMLElement).closest('button,a')
                          )
                            return;
                          clearTouchTimer();
                          const position = {
                            x: event.clientX,
                            y: event.clientY,
                          };
                          touchTimer.current = setTimeout(
                            () => setMessageMenu({ message, position }),
                            500,
                          );
                        }}
                        onPointerUp={clearTouchTimer}
                        onPointerCancel={clearTouchTimer}
                        onPointerMove={clearTouchTimer}
                        className={`relative box-border w-fit min-w-0 max-w-full overflow-hidden rounded-xl px-3 py-2 text-sm shadow-sm ${mine ? 'self-start bg-primary text-primary-foreground' : 'self-end bg-violet-100 text-violet-950 dark:bg-violet-950 dark:text-violet-50'}`}
                      >
                        {message.replyTo && (
                          <blockquote className="mb-1.5 min-w-0 overflow-hidden rounded-lg border-s-2 border-current bg-black/5 px-2 py-1.5 text-xs dark:bg-white/5">
                            <strong className="block truncate">
                              <VerbatimText
                                value={message.replyTo.sender.displayName}
                              />
                            </strong>
                            <p className="mt-1 line-clamp-2 whitespace-pre-wrap [overflow-wrap:anywhere]">
                              <VerbatimText value={message.replyTo.body} />
                            </p>
                          </blockquote>
                        )}
                        <div className="flex min-w-0 items-center justify-between gap-3 text-[11px] opacity-80">
                          <strong className="truncate">
                            <VerbatimText value={message.sender.displayName} />
                          </strong>
                          <time className="shrink-0">
                            {messageTime(message.createdAt)}
                          </time>
                        </div>
                        {message.forwardedFrom && (
                          <p className="mt-1 border-s-2 border-current/30 ps-2 text-xs opacity-80">
                            فوروارد از{' '}
                            <VerbatimText
                              value={message.forwardedFrom.senderDisplayName}
                            />
                          </p>
                        )}
                        <p className="mt-1 min-w-0 max-w-full whitespace-pre-wrap break-words [overflow-wrap:anywhere] leading-6">
                          <VerbatimText value={message.body} />
                        </p>
                        {message.attachments.length ? (
                          <ul className="mt-2 min-w-0 max-w-full space-y-1">
                            {message.attachments.map((attachment) => (
                              <li key={attachment.documentId}>
                                <button
                                  type="button"
                                  className="inline-flex min-w-0 max-w-full items-center gap-2 rounded-lg bg-white/15 px-2 py-1 text-xs hover:underline"
                                  onClick={() =>
                                    void downloadMessageAttachment(
                                      message.conversationId,
                                      attachment.documentId,
                                      attachment.title,
                                    )
                                  }
                                >
                                  <Paperclip
                                    className="size-3"
                                    aria-hidden="true"
                                  />
                                  <span className="min-w-0 truncate">
                                    <VerbatimText value={attachment.title} />
                                  </span>
                                </button>
                              </li>
                            ))}
                          </ul>
                        ) : null}
                        <div className="mt-1 flex flex-wrap items-center gap-1.5">
                          <Button
                            size="icon"
                            variant="ghost"
                            className="size-8 min-h-8 text-current hover:bg-black/5 hover:text-current dark:hover:bg-white/15"
                            aria-label="فوروارد پیام"
                            title="فوروارد پیام"
                            onClick={() => setForwarding(message)}
                          >
                            <Forward className="size-4" aria-hidden="true" />
                          </Button>
                          {(message.reactions ?? []).map((reaction) => (
                            <button
                              type="button"
                              key={reaction.emoji}
                              disabled={reactionPending}
                              aria-label={reactionNames[reaction.emoji]}
                              aria-pressed={reaction.userIds.includes(
                                currentUserId,
                              )}
                              className="inline-flex min-h-8 items-center gap-1 rounded-full border border-current/20 bg-black/5 px-2 text-xs aria-pressed:ring-2 aria-pressed:ring-current disabled:opacity-50 dark:bg-white/10"
                              onClick={() =>
                                void reactTo(
                                  message,
                                  reaction.userIds.includes(currentUserId)
                                    ? null
                                    : reaction.emoji,
                                )
                              }
                            >
                              <span>{reaction.emoji}</span>
                              <span>
                                {reaction.count.toLocaleString('fa-IR')}
                              </span>
                            </button>
                          ))}
                        </div>
                      </article>
                    </div>
                  );
                })}
                {!searching && !messages.length && (
                  <p className="grid min-h-40 place-items-center text-sm text-muted-foreground">
                    اولین پیام این گفت‌وگو را بنویسید.
                  </p>
                )}
              </section>
              <section
                aria-label={`قالب‌های پیام به ${unit.label}`}
                className="space-y-3 rounded-2xl border border-violet-200/70 bg-gradient-to-l from-violet-100/70 to-sky-100/70 p-4 dark:border-violet-800/60 dark:from-violet-950/30 dark:to-sky-950/30"
              >
                <h3 className="flex items-center gap-2 text-sm font-bold">
                  <Sparkles
                    aria-hidden="true"
                    className="size-4 text-violet-600"
                  />
                  قالب‌های آماده {unit.label}
                </h3>
                <div className="flex flex-wrap gap-2">
                  {unit.templates.map((template) => (
                    <Button
                      key={template.title}
                      variant="outline"
                      size="sm"
                      onClick={() => {
                        const next = text
                          ? `${text}\n\n${template.text}`
                          : template.text;
                        if (next.length > MESSAGE_DRAFT_LIMIT)
                          return setError(
                            'برای افزودن قالب، بخشی از متن پیام را کم کنید.',
                          );
                        setText(next);
                        setError('');
                      }}
                    >
                      {template.title}
                    </Button>
                  ))}
                </div>
              </section>
              <div className="space-y-2 rounded-2xl border border-primary/15 bg-surface/90 p-4 shadow-sm">
                <label
                  htmlFor="workbench-message-text"
                  className="block text-sm font-semibold"
                >
                  متن پیام
                </label>
                {replying && (
                  <div
                    className="flex min-w-0 items-start gap-2 rounded-xl border-s-4 border-primary bg-primary/5 p-3 text-sm"
                    role="status"
                  >
                    <div className="min-w-0 flex-1">
                      <strong className="block truncate">
                        پاسخ به{' '}
                        <VerbatimText value={replying.sender.displayName} />
                      </strong>
                      <p className="mt-1 line-clamp-2 whitespace-pre-wrap text-muted-foreground [overflow-wrap:anywhere]">
                        <VerbatimText value={replying.body} />
                      </p>
                    </div>
                    <Button
                      size="icon"
                      variant="ghost"
                      aria-label="لغو پاسخ"
                      title="لغو پاسخ"
                      disabled={busy}
                      onClick={() => setReplying(null)}
                    >
                      <X className="size-4" aria-hidden="true" />
                    </Button>
                  </div>
                )}
                <Textarea
                  ref={input}
                  id="workbench-message-text"
                  rows={4}
                  maxLength={MESSAGE_DRAFT_LIMIT}
                  value={text}
                  aria-autocomplete="list"
                  aria-controls={mentionChoices.length ? mentionsId : undefined}
                  aria-activedescendant={
                    mentionChoices.length
                      ? `${mentionsId}-${selectedMentionIndex}`
                      : undefined
                  }
                  placeholder="پیام خود را بنویسید…"
                  onChange={(event) => {
                    setText(event.target.value);
                    setMentionCaret(event.target.selectionStart);
                    setMentionIndex(0);
                    setError('');
                    rememberSelection();
                  }}
                  onKeyDown={(event) => {
                    if (
                      mentionChoices.length &&
                      !event.nativeEvent.isComposing &&
                      event.nativeEvent.keyCode !== 229
                    ) {
                      if (
                        event.key === 'ArrowDown' ||
                        event.key === 'ArrowUp'
                      ) {
                        event.preventDefault();
                        const direction = event.key === 'ArrowDown' ? 1 : -1;
                        setMentionIndex(
                          (selectedMentionIndex +
                            direction +
                            mentionChoices.length) %
                            mentionChoices.length,
                        );
                        return;
                      }
                      if (event.key === 'Escape') {
                        event.preventDefault();
                        setMentionCaret(null);
                        return;
                      }
                      if (
                        event.key === 'Enter' &&
                        !event.shiftKey &&
                        !event.repeat
                      ) {
                        event.preventDefault();
                        chooseMention(
                          mentionChoices[selectedMentionIndex]!.username,
                        );
                        return;
                      }
                    }
                    if (
                      shouldSendOnEnter({
                        key: event.key,
                        shiftKey: event.shiftKey,
                        repeat: event.repeat,
                        isComposing: event.nativeEvent.isComposing,
                        keyCode: event.nativeEvent.keyCode,
                      })
                    ) {
                      event.preventDefault();
                      void sendMessage();
                    }
                  }}
                  onSelect={(event) => {
                    rememberSelection();
                    setMentionCaret(
                      event.currentTarget.selectionStart ===
                        event.currentTarget.selectionEnd
                        ? event.currentTarget.selectionStart
                        : null,
                    );
                  }}
                  onBlur={rememberSelection}
                  className="leading-8"
                />
                {mentionChoices.length > 0 && (
                  <div
                    id={mentionsId}
                    role="listbox"
                    aria-label="اعضای گروه"
                    className="max-h-52 overflow-y-auto rounded-xl border border-border bg-surface p-1"
                  >
                    {mentionChoices.map((person, index) => (
                      <button
                        key={person.id}
                        id={`${mentionsId}-${index}`}
                        type="button"
                        role="option"
                        aria-selected={index === selectedMentionIndex}
                        className="flex w-full items-center justify-between gap-3 rounded-lg px-3 py-2 text-sm hover:bg-muted aria-selected:bg-muted"
                        onMouseDown={(event) => event.preventDefault()}
                        onClick={() => chooseMention(person.username)}
                      >
                        <span>
                          <VerbatimText value={person.displayName} />
                        </span>
                        <bdi className="text-muted-foreground">
                          @{person.username}
                        </bdi>
                      </button>
                    ))}
                  </div>
                )}
                <p className="text-xs text-muted-foreground">
                  {text.length.toLocaleString('fa-IR')} از ۴٬۰۰۰ · Enter ارسال،
                  Shift+Enter خط بعد
                </p>
              </div>
              <section
                className="space-y-3 rounded-2xl border border-dashed border-primary/30 bg-primary/5 p-4"
                aria-label="پیوست‌های پیام"
              >
                <label
                  className="flex items-center gap-2 text-sm font-semibold"
                  htmlFor="workbench-message-files"
                >
                  <Paperclip className="size-4" aria-hidden="true" />
                  افزودن فایل پیوست
                </label>
                <Input
                  id="workbench-message-files"
                  type="file"
                  multiple
                  accept={RECEIPT_FILE_ACCEPT}
                  onChange={(event) => {
                    const picked = Array.from(event.target.files ?? []);
                    event.target.value = '';
                    if (
                      attachments.length + picked.length > 10 ||
                      picked.some(
                        (file) =>
                          file.size > 10 * 1024 * 1024 ||
                          !receiptFileSupported(file.name, file.type),
                      )
                    )
                      return setError(
                        'حداکثر ۱۰ فایل تصویر، PDF یا Excel و هر فایل تا ۱۰ مگابایت انتخاب کنید.',
                      );
                    setAttachments((current) => [...current, ...picked]);
                  }}
                />
                {attachments.map((file, index) => (
                  <div
                    key={`${file.name}-${index}`}
                    className="flex items-center justify-between rounded-xl bg-surface p-2 text-sm"
                  >
                    <span className="truncate">{file.name}</span>
                    <Button
                      size="sm"
                      variant="ghost"
                      onClick={() =>
                        setAttachments((current) =>
                          current.filter((_, position) => position !== index),
                        )
                      }
                    >
                      <X className="size-4" aria-hidden="true" />
                      حذف
                    </Button>
                  </div>
                ))}
              </section>
              <div className="flex flex-wrap items-center gap-2">
                <Button
                  variant="outline"
                  aria-expanded={picker}
                  onClick={() => {
                    setPicker((value) => !value);
                    setEmojiSearch('');
                  }}
                >
                  <Smile className="size-5" aria-hidden="true" />
                  افزودن ایموجی
                </Button>
                <Button
                  disabled={busy || (!text.trim() && !attachments.length)}
                  onClick={() => void sendMessage()}
                >
                  <Send className="size-4" aria-hidden="true" />
                  {busy ? 'در حال ثبت…' : 'ارسال پیام'}
                </Button>
              </div>
              {picker && (
                <section
                  aria-label="انتخاب ایموجی"
                  className="space-y-3 rounded-2xl border border-violet-200 bg-gradient-to-br from-violet-50 to-sky-50 p-3 dark:border-violet-800 dark:from-violet-950/30 dark:to-sky-950/30"
                >
                  <div className="flex items-center gap-2">
                    <Input
                      aria-label="جست‌وجوی ایموجی"
                      placeholder="جست‌وجوی ایموجی"
                      value={emojiSearch}
                      onChange={(event) => setEmojiSearch(event.target.value)}
                    />
                    <Button
                      variant="ghost"
                      aria-label="بستن انتخاب ایموجی"
                      onClick={() => setPicker(false)}
                    >
                      <X className="size-4" aria-hidden="true" />
                    </Button>
                  </div>
                  <div className="flex flex-wrap gap-2">
                    {visibleEmojis.map(([emoji, label]) => (
                      <button
                        type="button"
                        key={emoji}
                        title={label}
                        aria-label={`درج ایموجی ${label}`}
                        className="grid size-11 place-items-center rounded-lg border border-border bg-surface text-2xl"
                        onClick={() => addEmoji(emoji)}
                      >
                        {emoji}
                      </button>
                    ))}
                  </div>
                </section>
              )}
            </div>
          )}
          {error && (
            <div className="mt-4">
              <Alert tone="error" title={error} />
            </div>
          )}
        </main>
      </div>
      <Dialog open={groupOpen} onOpenChange={setGroupOpen}>
        <DialogContent dir="rtl" className="max-w-xl">
          <DialogTitle>ایجاد گروه جدید</DialogTitle>
          <DialogDescription>
            نام گروه را بنویسید و کاربران CRM دارای شعبه مشترک را انتخاب کنید.
          </DialogDescription>
          <label className="mt-4 block space-y-2 text-sm font-semibold">
            نام گروه
            <Input
              value={groupTitle}
              maxLength={160}
              onChange={(event) => setGroupTitle(event.target.value)}
              placeholder="مثلاً پیگیری پرونده تور"
            />
          </label>
          <div
            className="mt-4 max-h-72 space-y-2 overflow-y-auto rounded-xl border border-border p-3"
            aria-label="انتخاب اعضای گروه"
          >
            {contacts.map((contact) => {
              const selected = groupMembers.includes(contact.id);
              const selectedContacts = contacts.filter((item) =>
                groupMembers.includes(item.id),
              );
              const compatible =
                selected || canAddGroupMember(selectedContacts, contact);
              return (
                <label
                  key={contact.id}
                  className={`flex items-center gap-3 rounded-xl p-2 ${compatible ? 'cursor-pointer hover:bg-muted' : 'cursor-not-allowed opacity-50'}`}
                >
                  <Checkbox
                    checked={selected}
                    disabled={!compatible}
                    onCheckedChange={(checked) =>
                      setGroupMembers((current) =>
                        checked
                          ? [...new Set([...current, contact.id])]
                          : current.filter((id) => id !== contact.id),
                      )
                    }
                  />
                  <span>
                    <strong className="block">
                      <VerbatimText value={contact.displayName} />
                    </strong>
                    <span className="text-xs text-muted-foreground">
                      {contact.branches.map((branch) => branch.name).join('، ')}
                    </span>
                  </span>
                </label>
              );
            })}
          </div>
          {groupError && (
            <div className="mt-3" role="alert">
              <Alert tone="error" title={groupError} />
            </div>
          )}
          <Button
            className="mt-4"
            disabled={
              busy || groupTitle.trim().length < 2 || !groupMembers.length
            }
            onClick={() => void createGroup()}
          >
            <UserPlus className="size-4" aria-hidden="true" />
            ایجاد گروه
          </Button>
        </DialogContent>
      </Dialog>
      <Dialog
        open={groupDetails && active?.type === 'GROUP'}
        onOpenChange={setGroupDetails}
      >
        <DialogContent
          dir="rtl"
          className="flex max-h-[85dvh] w-[calc(100%-2rem)] max-w-2xl flex-col gap-0 overflow-hidden p-0"
        >
          <header className="flex items-center gap-3 border-b bg-primary/5 px-5 py-5 pl-12">
            <span className="flex size-12 shrink-0 items-center justify-center rounded-2xl bg-primary text-primary-foreground">
              <Users className="size-6" aria-hidden="true" />
            </span>
            <div className="min-w-0">
              <DialogTitle className="break-words text-lg">
                <VerbatimText value={active?.title} />
              </DialogTitle>
              <DialogDescription className="mt-1">
                <span>اعضای گروه</span> · {active?.participants.length ?? 0}
              </DialogDescription>
            </div>
          </header>
          <div className="min-h-0 overflow-y-auto p-5">
            {error && <Alert tone="error" title={error} />}
            <div className={groupEditing ? 'grid gap-5 sm:grid-cols-2' : ''}>
              <section className="min-w-0">
                <h3 className="mb-3 text-sm font-semibold">اعضای گروه</h3>
                <ul className="max-h-72 space-y-2 overflow-y-auto overscroll-contain">
                  {active?.participants.map((member) => (
                    <li
                      key={member.id}
                      className="flex items-center gap-3 rounded-xl border bg-muted/20 p-3"
                    >
                      <span
                        className="flex size-9 shrink-0 items-center justify-center rounded-full bg-primary/10 text-xs font-bold text-primary"
                        aria-hidden="true"
                      >
                        <VerbatimText value={initials(member.displayName)} />
                      </span>
                      <span className="min-w-0 flex-1 break-words text-sm">
                        <VerbatimText value={member.displayName} />
                      </span>
                      {canEditGroup && member.id !== currentUserId && (
                        <div className="flex shrink-0 items-center gap-1">
                          {member.role !== 'OWNER' && (
                            <Button
                              variant="ghost"
                              size="icon"
                              disabled={busy}
                              aria-label={`مدیر کردن ${member.displayName}`}
                              title="مدیر کردن عضو"
                              onClick={() =>
                                void manageMember(member.id, 'PROMOTE')
                              }
                            >
                              <Sparkles
                                className="size-4 text-amber-500"
                                aria-hidden="true"
                              />
                            </Button>
                          )}
                          <Button
                            variant="ghost"
                            size="icon"
                            disabled={busy}
                            aria-label={`حذف عضو ${member.displayName}`}
                            title="حذف عضو از گروه"
                            onClick={() =>
                              void manageMember(member.id, 'REMOVE')
                            }
                          >
                            <Trash2
                              className="size-4 text-destructive"
                              aria-hidden="true"
                            />
                          </Button>
                        </div>
                      )}
                      {member.role === 'OWNER' && (
                        <span className="shrink-0 rounded-full bg-primary/10 px-2 py-1 text-[10px] font-semibold text-primary">
                          مدیر گروه
                        </span>
                      )}
                    </li>
                  ))}
                </ul>
              </section>
              {canEditGroup && groupEditing && (
                <section className="min-w-0 space-y-4 rounded-2xl border bg-muted/20 p-4">
                  <label className="block space-y-2 text-sm font-medium">
                    <span>نام گروه</span>
                    <Input
                      value={editTitle}
                      onChange={(event) => setEditTitle(event.target.value)}
                      maxLength={160}
                      disabled={busy}
                    />
                  </label>
                  <div className="space-y-2">
                    <p className="text-sm font-medium">افزودن عضو</p>
                    <Input
                      aria-label="جستجوی اعضای جدید"
                      placeholder="جستجو"
                      value={contactSearch}
                      onChange={(event) => setContactSearch(event.target.value)}
                    />
                    <div className="max-h-52 space-y-2 overflow-y-auto overscroll-contain">
                      {contacts
                        .filter(
                          (contact) =>
                            contact.branches.some(
                              (branch) => branch.id === active?.branchId,
                            ) &&
                            !active?.participants.some(
                              (member) => member.id === contact.id,
                            ),
                        )
                        .map((contact) => (
                          <label
                            key={contact.id}
                            className="flex cursor-pointer items-center gap-3 rounded-xl border bg-background p-3 text-sm hover:bg-primary/5"
                          >
                            <Checkbox
                              disabled={busy}
                              checked={addMembers.includes(contact.id)}
                              onCheckedChange={(checked) =>
                                setAddMembers((current) =>
                                  checked
                                    ? [...new Set([...current, contact.id])]
                                    : current.filter((id) => id !== contact.id),
                                )
                              }
                            />
                            <span className="min-w-0 break-words">
                              <VerbatimText value={contact.displayName} />
                            </span>
                          </label>
                        ))}
                    </div>
                  </div>
                  {error && <Alert tone="error" title={error} />}
                </section>
              )}
            </div>
          </div>
          {canEditGroup && (
            <footer className="flex flex-wrap justify-end gap-2 border-t bg-muted/10 px-5 py-4">
              {groupEditing ? (
                <>
                  <Button
                    variant="outline"
                    disabled={busy}
                    onClick={() => setGroupEditing(false)}
                  >
                    انصراف
                  </Button>
                  <Button
                    disabled={busy || editTitle.trim().length < 2}
                    onClick={() => void saveGroup()}
                  >
                    ذخیره تغییرات گروه
                  </Button>
                </>
              ) : (
                <Button variant="outline" onClick={() => setGroupEditing(true)}>
                  ویرایش گروه
                </Button>
              )}
            </footer>
          )}
        </DialogContent>
      </Dialog>
      <Dialog
        open={Boolean(forwarding)}
        onOpenChange={(open) => {
          if (!open) setForwarding(null);
        }}
      >
        <DialogContent dir="rtl" className="max-w-lg">
          <DialogTitle>فوروارد پیام</DialogTitle>
          <DialogDescription>
            گفت‌وگوی مقصد را انتخاب کنید. متن پیام از نسخه ثبت‌شده روی سرور کپی
            می‌شود.
          </DialogDescription>
          <div className="mt-4 grid max-h-80 gap-2 overflow-y-auto">
            {conversations.map((conversation) => (
              <Button
                key={conversation.id}
                variant="outline"
                className="h-auto justify-start p-3"
                disabled={busy}
                onClick={() => void forwardMessage(conversation.id)}
              >
                <Forward className="size-4" aria-hidden="true" />
                <VerbatimText value={conversation.title} />
              </Button>
            ))}
          </div>
        </DialogContent>
      </Dialog>
      {messageMenu && (
        <MessageReactionMenu
          message={
            visibleMessages.find(
              (item) => item.id === messageMenu.message.id,
            ) ?? messageMenu.message
          }
          people={[...(active?.participants ?? []), ...contacts]}
          position={messageMenu.position}
          currentUserId={currentUserId}
          disabled={busy || reactionPending}
          onClose={() => setMessageMenu(null)}
          onReply={replyTo}
          onReact={(message, emoji) => void reactTo(message, emoji)}
        />
      )}
    </Card>
  );
}
