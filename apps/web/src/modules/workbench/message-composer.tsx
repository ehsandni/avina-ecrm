'use client';
import { showActionResult } from '@/components/ui/toast';
import { downloadStarted, downloadFailed } from '@/components/ui/file-feedback';
import * as Menu from '@radix-ui/react-dropdown-menu';
import { layoutPoint, layoutRect } from '@/lib/handset-viewport';
import chat from './messenger.module.css';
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
  ArrowRight,
  Forward,
  Trash2,
  Search,
  ImageIcon,
  FileText,
  ChevronLeft,
  Plus,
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
  Fragment,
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

type SidebarMode =
  | 'private'
  | 'new'
  | 'members'
  | 'title'
  | 'contacts'
  | 'groups'
  | 'conversations';
const initials = (name: string) => name.trim().slice(0, 2) || 'ر';
const messageTime = (value: string) =>
  new Intl.DateTimeFormat('fa-IR', {
    hour: '2-digit',
    hourCycle: 'h23',
    minute: '2-digit',
    timeZone: 'Asia/Tehran',
  }).format(new Date(value));

const messageDay = (value: string) =>
  new Intl.DateTimeFormat('fa-IR', {
    timeZone: 'Asia/Tehran',
    year: 'numeric',
    month: 'long',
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
  onUnreadChange,
  initialSidebarMode = 'conversations',
}: {
  currentUserId: string;
  initialConversationId?: string | null;
  initialUnit?: string;
  onUnreadChange?: (count: number) => void;
  initialSidebarMode?: SidebarMode;
}) {
  const [text, setText] = useState('');
  const files = useRef<HTMLInputElement>(null);
  const [pinPage, setPinPage] = useState<string>('');
  const unit = messageUnits.find((item) => item.id === pinPage);
  const [showSearch, setShowSearch] = useState(false);
  function pickFile(images: boolean) {
    if (!files.current) return;
    files.current.accept = images
      ? 'image/jpeg,image/png'
      : RECEIPT_FILE_ACCEPT;
    files.current.click();
  }
  const [sidebarMode, setSidebarMode] =
    useState<SidebarMode>(initialSidebarMode);
  const [contacts, setContacts] = useState<MessagingContactV1[]>([]);
  const [conversations, setConversations] = useState<MessagingConversationV1[]>(
    [],
  );
  useEffect(() => {
    if (conversations) {
      onUnreadChange?.(
        conversations.reduce((sum, item) => sum + item.unreadCount, 0),
      );
    }
  }, [conversations, onUnreadChange]);

  const [activeId, setSelectedId] = useState<string | null>(null);
  const [mobileList, setMobileList] = useState(true);
  const setActiveId = useCallback((value: string | null) => {
    setSelectedId(value);
    if (value) setMobileList(false);
  }, []);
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
  const messageViewport = useRef<HTMLElement>(null);
  const followLatest = useRef(true);
  const [contactSearch, setContactSearch] = useState('');

  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [picker, setPicker] = useState(false);
  const [emojiSearch, setEmojiSearch] = useState('');
  const [lastList, setLastList] = useState<SidebarMode>('conversations');
  const creating = ['contacts', 'new', 'members', 'title'].includes(
    sidebarMode,
  );
  function goTo(mode: SidebarMode) {
    setContactSearch('');
    setGroupError('');
    setSidebarMode(mode);
  }
  const [groupDetails, setGroupDetails] = useState(false);
  const [groupEditing, setGroupEditing] = useState(false);
  const conversationEpoch = useRef(0);
  const [pickedIds, setPickedIds] = useState<string[]>([]);
  const [confirmIds, setConfirmIds] = useState<string[]>([]);
  const [scope, setScope] = useState<'ME' | 'EVERYONE' | 'RECIPIENT'>('ME');
  const [deleting, setDeleting] = useState(false);
  const [deleteError, setDeleteError] = useState('');
  const ownSelection = confirmIds.every((id) =>
    visibleMessages.some((m) => m.id === id && m.sender.id === currentUserId),
  );
  function allowedScope(key: typeof scope) {
    if (key === 'ME') return true;
    if (key === 'RECIPIENT') return active?.type === 'DIRECT' && ownSelection;
    return ownSelection;
  }
  function askDelete(ids: string[]) {
    setMessageMenu(null);
    setScope('ME');
    setDeleteError('');
    setConfirmIds(ids);
  }
  function togglePick(id: string) {
    setPickedIds((prev) =>
      prev.includes(id)
        ? prev.filter((key) => key !== id)
        : prev.length < 100
          ? [...prev, id]
          : prev,
    );
  }
  async function deleteSelected() {
    if (!activeId || deleting || !confirmIds.length) return;
    setDeleting(true);
    try {
      await messagingApi.deleteMessages(activeId, confirmIds, scope);
      const epoch = ++conversationEpoch.current;
      setConfirmIds([]);
      setPickedIds([]);
      if (scope !== 'RECIPIENT') {
        const clean = (rows: MessagingMessageV1[]) =>
          rows
            .filter((m) => !confirmIds.includes(m.id))
            .map((m) =>
              m.replyTo && confirmIds.includes(m.replyTo.id)
                ? { ...m, replyTo: null }
                : m,
            );
        setMessages(clean);
        setSearchResults(clean);
        setReplying((m) => (m && confirmIds.includes(m.id) ? null : m));
        setForwarding((m) => (m && confirmIds.includes(m.id) ? null : m));
        setConversations((rows) =>
          rows.map((c) =>
            c.id === activeId &&
            c.lastMessage &&
            confirmIds.includes(c.lastMessage.id)
              ? { ...c, lastMessage: null }
              : c,
          ),
        );
      }
      showActionResult(
        'حذف پیام',
        scope === 'RECIPIENT'
          ? 'پیام از گفت‌وگوی طرف مقابل حذف شد.'
          : 'حذف انجام شد.',
        'success',
      );
      void messagingApi
        .conversations()
        .then((r) => {
          if (epoch === conversationEpoch.current) setConversations(r.data);
        })
        .catch(() => {
          /* polling retries */
        });
    } catch (err) {
      setDeleteError(
        err instanceof Error ? err.message : 'حذف پیام انجام نشد.',
      );
    } finally {
      setDeleting(false);
    }
  }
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
  const [conversationMenu, setConversationMenu] = useState<{
    conversation: MessagingConversationV1;
    x: number;
    y: number;
  } | null>(null);
  const [removeTarget, setRemoveTarget] =
    useState<MessagingConversationV1 | null>(null);
  const [forwardSearch, setForwardSearch] = useState('');
  const [forwardContacts, setForwardContacts] = useState<MessagingContactV1[]>(
    [],
  );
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
  const [groupMembers, setGroupMembers] = useState<MessagingContactV1[]>([]);
  const [groupError, setGroupError] = useState('');
  const [forwarding, setForwarding] = useState<MessagingMessageV1 | null>(null);
  useEffect(() => {
    if (!forwarding) return;
    let active = true;
    const timer = setTimeout(() => {
      void messagingApi
        .contacts(forwardSearch)
        .then((response) => {
          if (active) setForwardContacts(response.data);
        })
        .catch(() => {
          if (active) setForwardContacts([]);
        });
    }, 200);
    return () => {
      active = false;
      clearTimeout(timer);
    };
  }, [forwarding, forwardSearch]);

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
    setPickedIds([]);
    setConfirmIds([]);
    followLatest.current = true;
    setText('');
    setShowSearch(false);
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
  }, [messages, searchResults, searching]);

  const unread = active?.unreadCount ?? 0;
  useEffect(() => {
    const viewport = messageViewport.current;
    if (!activeId || !viewport || searching || !unread) return;
    let disposed = false;
    const pending = new Set<string>();
    let timer: number | undefined;
    const flush = async () => {
      timer = undefined;
      if (disposed || !pending.size) return;
      const ids = [...pending];
      pending.clear();
      try {
        const result = await messagingApi.read(activeId, ids);
        if (!disposed)
          setConversations((items) =>
            items.map((item) =>
              item.id === activeId
                ? { ...item, unreadCount: result.unreadCount }
                : item,
            ),
          );
      } catch {
        // The next polling cycle observes visible messages again.
      }
    };
    const observer = new IntersectionObserver(
      (entries) => {
        for (const entry of entries) {
          const id = entry.target.getAttribute('data-incoming-id');
          if (
            !id ||
            !entry.isIntersecting ||
            document.hidden ||
            !document.hasFocus()
          )
            continue;
          const { height, width } = entry.intersectionRect;
          if (
            height <
              Math.min(entry.boundingClientRect.height, viewport.clientHeight) *
                0.5 ||
            !width
          )
            continue;
          pending.add(id);
          observer.unobserve(entry.target);
        }
        if (pending.size && timer === undefined)
          timer = window.setTimeout(flush, 100);
      },
      { threshold: Array.from({ length: 21 }, (_, i) => i / 20) },
    );
    const observe = () => {
      observer.disconnect();
      if (document.hidden || !document.hasFocus()) return;
      viewport
        .querySelectorAll('[data-incoming-id]')
        .forEach((node) => observer.observe(node));
    };
    observe();
    window.addEventListener('focus', observe);
    document.addEventListener('visibilitychange', observe);
    return () => {
      observer.disconnect();
      window.removeEventListener('focus', observe);
      document.removeEventListener('visibilitychange', observe);
      window.clearTimeout(timer);
      void flush();
      disposed = true;
    };
  }, [activeId, messages, searching, unread, mobileList]);

  useEffect(() => {
    if (!activeId || !messageSearch.trim()) return;
    let cancelled = false;
    const timer = window.setTimeout(() => {
      const epoch = conversationEpoch.current;
      setSearchLoading(true);
      setSearchError('');
      void messagingApi
        .messages(activeId, {
          search: messageSearch.trim(),
          ...(searchCursor ? { cursor: searchCursor } : {}),
        })
        .then((response) => {
          if (cancelled || epoch !== conversationEpoch.current) return;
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
      if (
        next &&
        next !== activeId &&
        response.data.some((item) => item.id === next)
      )
        setActiveId(next);
      else if (!next && response.data[0]) setActiveId(response.data[0].id);
    },
    [activeId, setActiveId],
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
        if (linked) setActiveId(linked.id);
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
  }, [setActiveId]);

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
  }, [initialConversationId, conversations, setActiveId]);

  useEffect(() => {
    if (!activeId) return;
    let cancelled = false;
    const loadVisible = () => {
      const epoch = conversationEpoch.current;
      if (document.hidden) return;
      messagingApi
        .messages(activeId)
        .then((response) => {
          if (!cancelled && epoch === conversationEpoch.current) {
            setMessages(response.data);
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
    };
    loadVisible();
    document.addEventListener('visibilitychange', loadVisible);
    return () => {
      document.removeEventListener('visibilitychange', loadVisible);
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
        if (cancelled) return;
        if (activeId && searching && !searchCursor) {
          const result = await messagingApi.messages(activeId, {
            search: messageSearch.trim(),
          });
          if (cancelled || epoch !== conversationEpoch.current) return;
          setSearchResults(result.data);
          setNextSearchCursor(result.meta.nextCursor);
        }
        if (activeId && !searching) {
          const messageResponse = await messagingApi.messages(activeId);
          if (cancelled || epoch !== conversationEpoch.current) return;
          setMessages(messageResponse.data);
        }
        setConversations(conversationResponse.data);
      } catch {
        // The initial loads report errors; a transient polling failure retries.
      }
    }, 10000);
    return () => {
      cancelled = true;
      window.clearInterval(timer);
    };
  }, [activeId, searching, messageSearch, searchCursor]);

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
    let created = false;
    try {
      const response = await messagingApi.createDirect({
        recipientId: contact.id,
        clientRequestId: messagingRequestId('direct'),
      });
      created = true;
      await reloadConversations(response.data.id);
      setMobileList(false);
      setConversationSearch('');
      goTo('conversations');
    } catch (reason) {
      if (reason instanceof Error && reason.name === 'AbortError') return;
      if (created) {
        const warning = 'گفت‌وگو آماده است. فهرست پیام‌ها را به‌روز کنید.';
        showActionResult('شروع گفت‌وگو', warning, 'warning');
        setError(warning);
        return;
      }
      showActionResult(
        'شروع گفت‌وگو انجام نشد',
        'دوباره مخاطب را انتخاب کنید.',
        'error',
      );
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
        memberIds: groupMembers.map((m) => m.id),
        clientRequestId: messagingRequestId('group'),
      });
      await reloadConversations(response.data.id);
      setConversationSearch('');
      setContactSearch('');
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
    let stage: 'attachment' | 'send' | 'refresh' = 'attachment';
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
      stage = 'send';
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
      stage = 'refresh';
      await reloadConversations(active.id);
    } catch (reason) {
      if (reason instanceof Error && reason.name === 'AbortError') return;
      if (stage === 'refresh') {
        const warning = 'پیام ارسال شد. فهرست گفت‌وگوها به‌روز نشد.';
        showActionResult('ارسال پیام', warning, 'warning');
        setError(warning);
        return;
      }
      if (stage === 'attachment') {
        showActionResult(
          'پیوست پیام بارگذاری نشد',
          'پیام ارسال نشد. فایل‌ها را بررسی کنید.',
          'error',
        );
      } else {
        showActionResult(
          'ارسال پیام تأیید نشد',
          'پیش از ارسال دوباره، گفت‌وگو را بررسی کنید.',
          'error',
        );
      }
      setError(
        reason instanceof Error ? reason.message : 'ارسال پیام انجام نشد.',
      );
    } finally {
      setBusy(false);
    }
  }

  async function forwardMessage(destination: string | MessagingContactV1) {
    if (!forwarding || busy) return;
    setBusy(true);
    setError('');
    let openingContact = typeof destination !== 'string';
    try {
      const destinationId =
        typeof destination === 'string'
          ? destination
          : (
              await messagingApi.createDirect({
                recipientId: destination.id,
                clientRequestId: messagingRequestId('direct'),
              })
            ).data.id;
      openingContact = false;
      const response = await messagingApi.forward(destinationId, {
        sourceMessageId: forwarding.id,
        clientRequestId: messagingRequestId('forward'),
      });
      if (destinationId === activeId)
        setMessages((current) => [...current, response.data]);
      setForwarding(null);
      setForwardSearch('');
      await reloadConversations(destinationId);
      setActiveId(destinationId);
    } catch (reason) {
      if (
        openingContact &&
        !(reason instanceof Error && reason.name === 'AbortError')
      ) {
        showActionResult(
          'شروع گفت‌وگو انجام نشد',
          'دوباره مخاطب را انتخاب کنید.',
          'error',
        );
      }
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
      downloadStarted('دریافت پیوست پیام');
      anchor.remove();
      window.setTimeout(() => URL.revokeObjectURL(url), 60000);
    } catch (reason) {
      downloadFailed('دریافت پیوست پیام', reason);
      setError(
        reason instanceof Error
          ? reason.message
          : 'دریافت پیوست پیام انجام نشد.',
      );
    }
  }

  const visibleConversations = conversations.filter(
    (conversation) =>
      (sidebarMode === 'groups'
        ? conversation.type === 'GROUP'
        : sidebarMode === 'private'
          ? conversation.type !== 'GROUP'
          : true) &&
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
    <Card className={chat.shell} data-mobile-list={mobileList || !active}>
      <div className={chat.layout}>
        <aside className={chat.sidebar}>
          {creating ? (
            <div className={chat.createHeader}>
              <button
                type="button"
                className={chat.icon}
                aria-label="بازگشت"
                disabled={busy}
                onClick={() =>
                  goTo(
                    sidebarMode === 'new'
                      ? lastList
                      : sidebarMode === 'title'
                        ? 'members'
                        : 'new',
                  )
                }
              >
                <ArrowRight />
              </button>
              <strong>
                {sidebarMode === 'new'
                  ? 'گفت‌وگوی جدید'
                  : sidebarMode === 'contacts'
                    ? 'چت شخصی جدید'
                    : sidebarMode === 'members'
                      ? 'انتخاب اعضای گروه'
                      : 'گروه جدید'}
              </strong>
            </div>
          ) : (
            <>
              <div
                className={chat.navigation}
                role="group"
                aria-label="بخش‌های پیام‌رسان"
              >
                {(['conversations', 'private', 'groups'] as const).map(
                  (mode) => (
                    <button
                      type="button"
                      key={mode}
                      aria-pressed={sidebarMode === mode}
                      onClick={() => setSidebarMode(mode)}
                    >
                      {mode === 'conversations'
                        ? 'گفت‌وگوها'
                        : mode === 'private'
                          ? 'شخصی'
                          : 'گروه‌ها'}
                    </button>
                  ),
                )}
                <button
                  type="button"
                  aria-label="گفت‌وگوی جدید"
                  className={chat.plus}
                  onClick={() => {
                    setLastList(sidebarMode);
                    goTo('new');
                  }}
                >
                  <Plus />
                </button>
              </div>
              <Input
                aria-label="جست‌وجوی گفتگو"
                placeholder="جست‌وجوی گفتگو…"
                value={conversationSearch}
                onChange={(event) => setConversationSearch(event.target.value)}
              />
            </>
          )}
          {sidebarMode === 'new' ? (
            <div className={chat.choices}>
              <button
                type="button"
                onClick={() => {
                  setGroupMembers([]);
                  setGroupTitle('');
                  goTo('members');
                }}
              >
                <Users />
                گروه جدید
              </button>
              <button type="button" onClick={() => goTo('contacts')}>
                <MessagesSquare />
                چت شخصی جدید
              </button>
            </div>
          ) : sidebarMode === 'members' ? (
            <>
              <Input
                aria-label="جست‌وجوی مخاطب"
                placeholder="جست‌وجوی مخاطب…"
                value={contactSearch}
                onChange={(e) => setContactSearch(e.target.value)}
              />
              <div className={chat.chips}>
                {groupMembers.map((m) => (
                  <button
                    type="button"
                    key={m.id}
                    onClick={() =>
                      setGroupMembers((prev) =>
                        prev.filter((person) => person.id !== m.id),
                      )
                    }
                  >
                    {m.displayName}
                    <X size={14} />
                  </button>
                ))}
              </div>
              <div
                className="mt-4 max-h-72 space-y-2 overflow-y-auto rounded-xl border border-border p-3"
                aria-label="انتخاب اعضای گروه"
              >
                {contacts.map((contact) => {
                  const selected = groupMembers.some(
                    (m) => m.id === contact.id,
                  );
                  const selectedContacts = groupMembers;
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
                              ? [...current, contact]
                              : current.filter((m) => m.id !== contact.id),
                          )
                        }
                      />
                      <span>
                        <strong className="block">
                          <VerbatimText value={contact.displayName} />
                        </strong>
                        <span className="text-xs text-muted-foreground">
                          {contact.branches
                            .map((branch) => branch.name)
                            .join('، ')}
                        </span>
                      </span>
                    </label>
                  );
                })}
              </div>

              {!contacts.length && !loading && (
                <p>مخاطبی در شعب مجاز پیدا نشد.</p>
              )}
              <Button
                disabled={!groupMembers.length}
                onClick={() => goTo('title')}
              >
                ادامه
              </Button>
            </>
          ) : sidebarMode === 'title' ? (
            <>
              <div className={chat.chips}>
                {groupMembers.map((m) => (
                  <span key={m.id}>{m.displayName}</span>
                ))}
              </div>
              <label className="mt-4 block space-y-2 text-sm font-semibold">
                نام گروه
                <Input
                  value={groupTitle}
                  maxLength={160}
                  onChange={(event) => setGroupTitle(event.target.value)}
                  placeholder="مثلاً پیگیری پرونده تور"
                />
              </label>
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
                    className={chat.conversation}
                    onClick={() => setActiveId(conversation.id)}
                    onContextMenu={(event) => {
                      event.preventDefault();
                      setConversationMenu({
                        conversation,
                        ...layoutPoint(event.clientX, event.clientY),
                      });
                    }}
                    onKeyDown={(event) => {
                      if (
                        event.key === 'ContextMenu' ||
                        (event.shiftKey && event.key === 'F10')
                      ) {
                        event.preventDefault();
                        const box = layoutRect(
                          event.currentTarget.getBoundingClientRect(),
                        );
                        setConversationMenu({
                          conversation,
                          x: box.right,
                          y: box.top,
                        });
                      }
                    }}
                    disabled={busy}
                  >
                    <span className={chat.avatar}>
                      {conversation.title.slice(0, 1)}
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
                </div>
              ))}
              {!loading && !visibleConversations.length && (
                <p className="p-4 text-center text-sm text-muted-foreground">
                  گفت‌وگویی در این فهرست نیست.
                </p>
              )}
            </div>
          )}
        </aside>
        <div className={chat.main}>
          {!active ? (
            <div className="grid min-h-[560px] place-items-center">
              <EmptyState
                icon={Users}
                title="یک مخاطب انتخاب کنید"
                description="برای شروع، یک مخاطب یا گروه را انتخاب کنید."
              />
            </div>
          ) : (
            <div className={chat.active}>
              <header className={chat.chatHeader}>
                <Button
                  variant="ghost"
                  size="icon"
                  className={chat.back}
                  aria-label="بازگشت به گفت‌وگوها"
                  onClick={() => setMobileList(true)}
                >
                  <ArrowRight className="size-5" aria-hidden="true" />
                </Button>
                <span className={chat.avatar}>{active.title.slice(0, 1)}</span>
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
                <button
                  type="button"
                  className={chat.icon}
                  aria-expanded={showSearch}
                  aria-label="جست‌وجوی پیام‌ها"
                  onClick={() => {
                    setShowSearch(!showSearch);
                    setPickedIds([]);
                    setMessageSearch('');
                    setSearchCursor(undefined);
                    followLatest.current = true;
                  }}
                >
                  {showSearch ? <X /> : <Search />}
                </button>
              </header>
              {showSearch && (
                <div className={chat.search} aria-label="جست‌وجوی پیام‌ها">
                  <Input
                    className="min-w-40 flex-1"
                    aria-label="جست‌وجو در پیام‌های گفتگو"
                    placeholder="جست‌وجو در پیام‌های گفتگو…"
                    value={messageSearch}
                    maxLength={100}
                    onChange={(event) => {
                      setPickedIds([]);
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
                        setPickedIds([]);
                        setMessageSearch('');
                        setSearchCursor(undefined);
                        followLatest.current = true;
                      }}
                    >
                      <X className="size-4" aria-hidden="true" />
                    </Button>
                  )}
                </div>
              )}
              <section
                ref={messageViewport}
                onScroll={(event) => {
                  const viewport = event.currentTarget;
                  followLatest.current =
                    viewport.scrollHeight -
                      viewport.scrollTop -
                      viewport.clientHeight <
                    80;
                }}
                className={chat.messages}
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
                {visibleMessages.map((message, index) => {
                  const mine = message.sender.id === currentUserId;
                  const day = messageDay(message.createdAt);
                  const previous = visibleMessages[index - 1];
                  const startsDay =
                    !previous || day !== messageDay(previous.createdAt);
                  return (
                    <Fragment key={message.id}>
                      {startsDay && (
                        <div className={chat.dayDivider}>
                          <time dateTime={message.createdAt}>{day}</time>
                        </div>
                      )}
                      <div
                        className={`relative flex w-full min-w-0 shrink-0 items-end gap-2 rounded-xl ${pickedIds.includes(message.id) ? 'bg-primary/10' : ''} ${mine ? 'justify-start' : 'justify-end'}`}
                        onDoubleClick={(event) => {
                          if (pickedIds.length) return;
                          if (
                            !(event.target as HTMLElement).closest('button,a')
                          )
                            replyTo(message);
                        }}
                      >
                        {pickedIds.length > 0 && (
                          <button
                            type="button"
                            className="absolute inset-0 z-10 rounded-xl outline-none hover:bg-primary/5 focus-visible:ring-2 focus-visible:ring-ring"
                            aria-label={
                              'انتخاب پیام ' +
                              (message.body || '').slice(0, 100)
                            }
                            aria-pressed={pickedIds.includes(message.id)}
                            disabled={
                              pickedIds.length >= 100 &&
                              !pickedIds.includes(message.id)
                            }
                            onClick={() => togglePick(message.id)}
                            onContextMenu={(event) => event.preventDefault()}
                          />
                        )}
                        {pickedIds.length > 0 && (
                          <input
                            type="checkbox"
                            className="size-5 shrink-0 self-center accent-primary"
                            aria-label="انتخاب پیام"
                            checked={pickedIds.includes(message.id)}
                            disabled={
                              pickedIds.length >= 100 &&
                              !pickedIds.includes(message.id)
                            }
                            readOnly
                            tabIndex={-1}
                            aria-hidden="true"
                          />
                        )}
                        <article
                          inert={pickedIds.length > 0 || undefined}
                          data-incoming-id={mine ? undefined : message.id}
                          id={`chat-message-${message.id}`}
                          tabIndex={0}
                          onContextMenu={(event) => {
                            event.preventDefault();
                            if (pickedIds.length) return;
                            clearTouchTimer();
                            setMessageMenu({
                              message,
                              position: layoutPoint(
                                event.clientX,
                                event.clientY,
                              ),
                            });
                          }}
                          onKeyDown={(event) => {
                            if (pickedIds.length) return;
                            if (
                              event.key === 'ContextMenu' ||
                              (event.shiftKey && event.key === 'F10')
                            ) {
                              event.preventDefault();
                              const box = layoutRect(
                                event.currentTarget.getBoundingClientRect(),
                              );
                              setMessageMenu({
                                message,
                                position: {
                                  x: box.right - 12,
                                  y: box.top + 12,
                                },
                              });
                            }
                          }}
                          onPointerDown={(event) => {
                            if (
                              pickedIds.length > 0 ||
                              event.pointerType !== 'touch' ||
                              (event.target as HTMLElement).closest('button,a')
                            )
                              return;
                            clearTouchTimer();
                            const position = layoutPoint(
                              event.clientX,
                              event.clientY,
                            );
                            touchTimer.current = setTimeout(
                              () => setMessageMenu({ message, position }),
                              500,
                            );
                          }}
                          onPointerUp={clearTouchTimer}
                          onPointerCancel={clearTouchTimer}
                          onPointerMove={clearTouchTimer}
                          className={`relative box-border w-fit min-w-0 max-w-[80%] sm:max-w-[75%] overflow-hidden rounded-xl px-3 py-2 text-sm shadow-sm ${mine ? 'self-start bg-primary text-primary-foreground' : 'self-end bg-surface text-foreground border border-border'}`}
                        >
                          {!mine && (
                            <strong className={chat.senderName}>
                              <VerbatimText
                                value={message.sender.displayName}
                              />
                            </strong>
                          )}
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
                          {message.forwardedFrom && (
                            <p className={chat.forwardedBanner}>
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
                          <div className={chat.messageFooter}>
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
                            <time
                              className={chat.timestamp}
                              dateTime={message.createdAt}
                            >
                              {messageTime(message.createdAt)}
                            </time>
                          </div>
                        </article>
                        {!mine && <MessageAvatar message={message} />}
                      </div>
                    </Fragment>
                  );
                })}
                {!searching && !messages.length && (
                  <p className="grid min-h-40 place-items-center text-sm text-muted-foreground">
                    اولین پیام این گفت‌وگو را بنویسید.
                  </p>
                )}
              </section>
              {pickedIds.length > 0 && (
                <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl bg-surface p-3">
                  <Button variant="ghost" onClick={() => setPickedIds([])}>
                    انصراف
                  </Button>
                  <span aria-live="polite" className="text-sm">
                    {pickedIds.length.toLocaleString('fa-IR')} از ۱۰۰ پیام
                  </span>
                  <Button
                    className="bg-red-700 text-white hover:bg-red-800"
                    onClick={() => askDelete(pickedIds)}
                  >
                    حذف پیام‌ها
                  </Button>
                </div>
              )}
              <div
                style={pickedIds.length ? { display: 'none' } : undefined}
                className={chat.composer}
              >
                <input
                  hidden
                  ref={files}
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
                    ) {
                      const warning =
                        'حداکثر ۱۰ فایل تصویر، PDF یا Excel و هر فایل تا ۱۰ مگابایت انتخاب کنید.';
                      showActionResult(
                        'پیوست پیام معتبر نیست',
                        warning,
                        'warning',
                      );
                      return setError(warning);
                    }
                    setAttachments((current) => [...current, ...picked]);
                  }}
                />
                <Menu.Root
                  onOpenChange={(open) => {
                    if (open) setPinPage('');
                  }}
                  dir="rtl"
                  modal={false}
                >
                  <Menu.Trigger
                    className={chat.icon}
                    aria-label="افزودن پیوست یا قالب"
                  >
                    <Paperclip />
                  </Menu.Trigger>
                  <Menu.Portal>
                    <Menu.Content
                      className={chat.popup}
                      side="top"
                      align="end"
                      sideOffset={10}
                      collisionPadding={8}
                    >
                      {!pinPage && (
                        <>
                          <Menu.Item onSelect={() => pickFile(true)}>
                            <ImageIcon />
                            تصویر
                          </Menu.Item>
                          <Menu.Item onSelect={() => pickFile(false)}>
                            <FileText />
                            فایل
                          </Menu.Item>
                          <Menu.Item
                            onSelect={(e) => {
                              e.preventDefault();
                              setPinPage('units');
                            }}
                          >
                            <Sparkles />
                            قالب‌های آمادهٔ واحدها
                            <ChevronLeft />
                          </Menu.Item>
                        </>
                      )}
                      {pinPage && (
                        <Menu.Item
                          onSelect={(e) => {
                            e.preventDefault();
                            setPinPage(unit ? 'units' : '');
                          }}
                        >
                          <ArrowRight />
                          {unit?.label ?? 'قالب‌های آمادهٔ واحدها'}
                        </Menu.Item>
                      )}
                      {pinPage === 'units' &&
                        [...messageUnits]
                          .sort(
                            (a, b) =>
                              Number(b.id === initialUnit) -
                              Number(a.id === initialUnit),
                          )
                          .map((item) => (
                            <Menu.Item
                              key={item.id}
                              onSelect={(e) => {
                                e.preventDefault();
                                setPinPage(item.id);
                              }}
                            >
                              <MessageUnitIcon id={item.id} />
                              {item.label}
                              <ChevronLeft />
                            </Menu.Item>
                          ))}
                      {unit && (
                        <>
                          {unit.templates.map((template) => (
                            <Menu.Item
                              key={template.title}
                              onSelect={() => {
                                const next = text
                                  ? text + '\n\n' + template.text
                                  : template.text;
                                if (next.length > MESSAGE_DRAFT_LIMIT)
                                  return setError(
                                    'برای افزودن قالب، بخشی از متن پیام را کم کنید.',
                                  );
                                setText(next);
                                setError('');
                                requestAnimationFrame(() =>
                                  input.current?.focus(),
                                );
                              }}
                            >
                              {template.title}
                            </Menu.Item>
                          ))}
                        </>
                      )}
                    </Menu.Content>
                  </Menu.Portal>
                </Menu.Root>
                <div className={chat.inputBox}>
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
                    rows={1}
                    maxLength={MESSAGE_DRAFT_LIMIT}
                    value={text}
                    aria-autocomplete="list"
                    aria-controls={
                      mentionChoices.length ? mentionsId : undefined
                    }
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
                  <p className="sr-only">
                    {text.length.toLocaleString('fa-IR')} از ۴٬۰۰۰ · Enter
                    ارسال، Shift+Enter خط بعد
                  </p>
                </div>
                {attachments.length > 0 && (
                  <div className={chat.attachments}>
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
                              current.filter(
                                (_, position) => position !== index,
                              ),
                            )
                          }
                        >
                          <X className="size-4" aria-hidden="true" />
                          حذف
                        </Button>
                      </div>
                    ))}
                  </div>
                )}
                <div className={chat.sendActions}>
                  <Button
                    variant="outline"
                    aria-expanded={picker}
                    onClick={() => {
                      setPicker((value) => !value);
                      setEmojiSearch('');
                    }}
                  >
                    <Smile className="size-5" aria-hidden="true" />
                    <span className="sr-only">افزودن ایموجی</span>
                  </Button>
                  <Button
                    disabled={busy || (!text.trim() && !attachments.length)}
                    onClick={() => void sendMessage()}
                  >
                    <Send className="size-4" aria-hidden="true" />
                    <span className="sr-only">
                      {busy ? 'در حال ثبت…' : 'ارسال پیام'}
                    </span>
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
            </div>
          )}
          {error && (
            <div className="mt-4">
              <Alert tone="error" title={error} />
            </div>
          )}
        </div>
      </div>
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
          if (!open) {
            setForwarding(null);
            setForwardSearch('');
          }
        }}
      >
        <DialogContent dir="rtl" className="max-w-lg">
          <DialogTitle>فوروارد پیام</DialogTitle>
          <DialogDescription>گفت‌وگوی مقصد را انتخاب کنید.</DialogDescription>
          <div className={chat.forwardPreview}>
            <span className="text-xs text-muted-foreground">
              پیام انتخاب‌شده
            </span>
            <p className="line-clamp-2 whitespace-pre-wrap">
              <VerbatimText value={forwarding?.body ?? ''} />
            </p>
          </div>
          <Input
            aria-label="جست‌وجوی گفت‌وگوی مقصد"
            placeholder="جست‌وجوی گفت‌وگو…"
            value={forwardSearch}
            onChange={(event) => setForwardSearch(event.target.value)}
          />
          {error && <Alert tone="error" title={error} />}
          <div className="mt-2 grid max-h-80 gap-1 overflow-y-auto">
            {conversations
              .filter((conversation) =>
                matchesConversationSearch(
                  [
                    conversation.title,
                    ...conversation.participants.map(
                      (person) => person.displayName,
                    ),
                  ],
                  forwardSearch,
                ),
              )
              .map((conversation) => (
                <Button
                  key={conversation.id}
                  variant="ghost"
                  className={chat.forwardRow}
                  disabled={busy}
                  onClick={() => void forwardMessage(conversation.id)}
                >
                  <span className={chat.avatar}>
                    {conversation.title.slice(0, 1)}
                  </span>
                  <span className="min-w-0 flex-1 truncate">
                    <VerbatimText value={conversation.title} />
                  </span>
                </Button>
              ))}
            {forwardContacts
              .filter(
                (contact) =>
                  !conversations.some(
                    (conversation) =>
                      conversation.type === 'DIRECT' &&
                      conversation.participants.some(
                        (person) => person.id === contact.id,
                      ),
                  ),
              )
              .map((contact) => (
                <Button
                  key={contact.id}
                  variant="ghost"
                  className={chat.forwardRow}
                  disabled={busy}
                  onClick={() => void forwardMessage(contact)}
                >
                  <span className={chat.avatar}>
                    {initials(contact.displayName)}
                  </span>
                  <span className="min-w-0 flex-1 truncate">
                    <VerbatimText value={contact.displayName} />
                  </span>
                </Button>
              ))}
          </div>
        </DialogContent>
      </Dialog>
      {conversationMenu && (
        <Menu.Root
          open
          modal={false}
          onOpenChange={(open) => {
            if (!open) setConversationMenu(null);
          }}
          dir="rtl"
        >
          <Menu.Trigger asChild>
            <button
              type="button"
              aria-hidden="true"
              tabIndex={-1}
              className="pointer-events-none fixed size-px opacity-0"
              style={{ left: conversationMenu.x, top: conversationMenu.y }}
            />
          </Menu.Trigger>
          <Menu.Portal>
            <Menu.Content className={chat.popup} collisionPadding={12}>
              <Menu.Item
                onSelect={() => setRemoveTarget(conversationMenu.conversation)}
              >
                <Trash2 className="text-destructive" />{' '}
                {conversationMenu.conversation.type === 'GROUP'
                  ? 'خروج از گروه'
                  : 'حذف گفتگو'}
              </Menu.Item>
            </Menu.Content>
          </Menu.Portal>
        </Menu.Root>
      )}
      <Dialog
        open={!!removeTarget}
        onOpenChange={(open) => {
          if (!open) setRemoveTarget(null);
        }}
      >
        <DialogContent dir="rtl" className="max-w-sm">
          <DialogTitle>
            {removeTarget?.type === 'GROUP' ? 'خروج از گروه' : 'حذف گفتگو'}
          </DialogTitle>
          <DialogDescription>
            آیا می‌خواهید{' '}
            {removeTarget?.type === 'GROUP'
              ? 'از گروه خارج شوید؟'
              : 'این گفت‌وگو را حذف کنید؟'}
          </DialogDescription>
          <p className="font-semibold">
            <VerbatimText value={removeTarget?.title ?? ''} />
          </p>
          <div className="flex justify-end gap-2">
            <Button variant="outline" onClick={() => setRemoveTarget(null)}>
              انصراف
            </Button>
            <Button
              disabled={busy}
              onClick={() => {
                if (removeTarget) {
                  void removeConversation(removeTarget);
                  setRemoveTarget(null);
                }
              }}
            >
              {removeTarget?.type === 'GROUP' ? 'خروج از گروه' : 'حذف گفتگو'}
            </Button>
          </div>
        </DialogContent>
      </Dialog>
      <Dialog
        open={confirmIds.length > 0}
        onOpenChange={(open) => {
          if (!open && !deleting) setConfirmIds([]);
        }}
      >
        <DialogContent dir="rtl" className="max-w-sm">
          <DialogTitle>حذف پیام</DialogTitle>
          <DialogDescription>
            {confirmIds.length.toLocaleString('fa-IR')} پیام انتخاب شده است. این
            کار قابل بازگشت نیست. نسخه‌های فوروارد یا دانلودشده باقی می‌مانند.
          </DialogDescription>
          <fieldset disabled={deleting} className="grid gap-2 text-sm">
            {(['ME', 'RECIPIENT', 'EVERYONE'] as const).map((key) => {
              if (!allowedScope(key)) return null;
              return (
                <label
                  key={key}
                  className="flex min-h-11 cursor-pointer items-center gap-3 rounded-xl border border-border px-3 has-[:checked]:border-primary has-[:checked]:bg-primary/5"
                >
                  <input
                    type="radio"
                    name="deleteScope"
                    checked={key === scope}
                    onChange={() => setScope(key)}
                    className="size-4 accent-primary"
                  />
                  {key === 'ME'
                    ? 'فقط برای من'
                    : key === 'RECIPIENT'
                      ? 'فقط برای طرف مقابل'
                      : active?.type === 'DIRECT'
                        ? 'برای هر دو نفر'
                        : 'برای همه'}
                </label>
              );
            })}
          </fieldset>
          {deleteError && <Alert tone="error" title={deleteError} />}
          <div className="flex justify-end gap-2">
            <Button
              variant="outline"
              disabled={deleting}
              onClick={() => setConfirmIds([])}
            >
              انصراف
            </Button>
            <Button
              className="bg-red-700 text-white hover:bg-red-800"
              disabled={deleting || !allowedScope(scope)}
              onClick={() => void deleteSelected()}
            >
              تأیید حذف
            </Button>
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
          onDelete={(m) => askDelete([m.id])}
          onSelectMessage={(m) => {
            setMessageMenu(null);
            setPickedIds([m.id]);
          }}
          onReply={replyTo}
          onForward={(message) => {
            setMessageMenu(null);
            setForwardSearch('');
            setForwarding(message);
          }}
          onReact={(message, emoji) => void reactTo(message, emoji)}
        />
      )}
    </Card>
  );
}
