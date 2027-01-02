'use client';

/**
 * Afzal Healthcare — Manager Coordination Inbox
 * Unified hairline split-pane messaging desk with All/Unread filters, initials avatars,
 * day & sender-burst grouping, coordinator quick replies, and multi-line composer.
 */

import { useState, useEffect, useRef, useMemo, useCallback } from 'react';
import { useLocale, useTranslations } from 'next-intl';
import { LOCALE_META, normalizeLocale } from '@/i18n/config';
import { PageLoader } from '@/components/ui/PageLoader';
import { EmptyState } from '@/components/ui/EmptyState';
import { toast } from '@/components/ui/Toast';
import { translateApiError } from '@/lib/i18n/format';
import {
  ChatAvatar,
  ChatComposer,
  ChatMessageBubble,
  formatThreadTimestamp,
  groupMessagesByDateAndSender,
  type ChatMessageItem,
  type ComposerQuickReply,
} from '@/components/chat/ChatPrimitives';
import {
  ArrowLeft,
  Calendar,
  FileSearch,
  Lock,
  MessageSquare,
  PlaneLanding,
  RefreshCw,
  Search,
} from 'lucide-react';

interface ChatThread {
  patientUserId: string;
  fullName: string;
  email: string;
  lastMessage: string | null;
  lastMessageTime: string | null;
  unreadCount: number;
}

export default function ChatCenter() {
  const locale = normalizeLocale(useLocale());
  const intlTag = LOCALE_META[locale].intlTag;
  const t = useTranslations('portals.manager.chat');
  const tCommonActions = useTranslations('common.actions');
  const tPatientMessages = useTranslations('patient.messages');
  const tErrors = useTranslations('errors');

  const [threads, setThreads] = useState<ChatThread[]>([]);
  const [threadSearch, setThreadSearch] = useState('');
  const [inboxFilter, setInboxFilter] = useState<'ALL' | 'UNREAD'>('ALL');
  const [selectedThread, setSelectedThread] = useState<ChatThread | null>(null);
  const [messages, setMessages] = useState<ChatMessageItem[]>([]);
  const [currentUserId, setCurrentUserId] = useState<string | null>(null);
  const [inputText, setInputText] = useState('');
  const [sending, setSending] = useState(false);
  const [refreshing, setRefreshing] = useState(false);
  const [loadingThreads, setLoadingThreads] = useState(true);
  const [loadingMessages, setLoadingMessages] = useState(false);

  const feedRef = useRef<HTMLDivElement>(null);
  const lastMessageIdRef = useRef<string | null>(null);
  const activeThreadIdRef = useRef<string | null>(null);

  const quickReplies: ComposerQuickReply[] = useMemo(
    () => [
      {
        key: 'pickup',
        label: t('quickReplies.pickupLabel'),
        prompt: t('quickReplies.pickupPrompt'),
        icon: PlaneLanding,
      },
      {
        key: 'appt',
        label: t('quickReplies.apptLabel'),
        prompt: t('quickReplies.apptPrompt'),
        icon: Calendar,
      },
      {
        key: 'docs',
        label: t('quickReplies.docsLabel'),
        prompt: t('quickReplies.docsPrompt'),
        icon: FileSearch,
      },
    ],
    [t]
  );

  // Poll threads list
  useEffect(() => {
    let cancelled = false;
    const controller = new AbortController();

    async function loadThreads() {
      try {
        const res = await fetch('/api/v1/manager/chat', { signal: controller.signal });
        if (cancelled) return;
        if (res.ok) {
          const data = await res.json();
          if (cancelled) return;
          setThreads(Array.isArray(data.threads) ? data.threads : []);
          if (data.currentUserId) {
            setCurrentUserId(data.currentUserId);
          }
        }
      } catch (err) {
        if ((err as { name?: string })?.name === 'AbortError' || cancelled) return;
        console.error('Failed to load chat threads:', err);
      } finally {
        if (!cancelled) setLoadingThreads(false);
      }
    }

    void loadThreads();
    const interval = setInterval(() => {
      void loadThreads();
    }, 10000);
    return () => {
      cancelled = true;
      controller.abort();
      clearInterval(interval);
    };
  }, []);

  // Poll messages for selected thread
  useEffect(() => {
    if (!selectedThread) {
      activeThreadIdRef.current = null;
      return;
    }
    const threadId = selectedThread.patientUserId;
    activeThreadIdRef.current = threadId;
    let cancelled = false;
    const controller = new AbortController();

    async function loadMessages() {
      try {
        const res = await fetch(`/api/v1/manager/chat?patientUserId=${threadId}`, {
          signal: controller.signal,
        });
        if (cancelled || activeThreadIdRef.current !== threadId) return;
        if (res.ok) {
          const data = await res.json();
          if (cancelled || activeThreadIdRef.current !== threadId) return;
          setMessages(Array.isArray(data.messages) ? data.messages : []);
          if (data.currentUserId) {
            setCurrentUserId(data.currentUserId);
          }
        }
      } catch (err) {
        if ((err as { name?: string })?.name === 'AbortError' || cancelled) return;
        console.error('Failed to load messages:', err);
      }
    }

    void loadMessages();
    const interval = setInterval(() => {
      void loadMessages();
    }, 10000);
    return () => {
      cancelled = true;
      controller.abort();
      clearInterval(interval);
    };
  }, [selectedThread]);

  useEffect(() => {
    lastMessageIdRef.current = null;
  }, [selectedThread?.patientUserId]);

  useEffect(() => {
    const latestId = messages.length > 0 ? messages[messages.length - 1].id : null;
    if (latestId !== lastMessageIdRef.current) {
      lastMessageIdRef.current = latestId;
      if (latestId && feedRef.current) {
        feedRef.current.scrollTop = feedRef.current.scrollHeight;
      }
    }
  }, [messages]);

  const handleRefresh = useCallback(async () => {
    setRefreshing(true);
    try {
      const requests: Promise<Response>[] = [fetch('/api/v1/manager/chat')];
      const activeId = activeThreadIdRef.current;
      if (activeId) {
        requests.push(fetch(`/api/v1/manager/chat?patientUserId=${activeId}`));
      }
      const [threadsRes, msgsRes] = await Promise.all(requests);
      if (threadsRes.ok) {
        const data = await threadsRes.json();
        setThreads(Array.isArray(data.threads) ? data.threads : []);
      }
      if (msgsRes && msgsRes.ok && activeThreadIdRef.current === activeId) {
        const msgData = await msgsRes.json();
        setMessages(Array.isArray(msgData.messages) ? msgData.messages : []);
      }
    } catch (err) {
      console.error('Failed to refresh inbox:', err);
    } finally {
      setRefreshing(false);
    }
  }, []);

  const handleSelectThread = async (threadItem: ChatThread) => {
    const threadId = threadItem.patientUserId;
    lastMessageIdRef.current = null;
    activeThreadIdRef.current = threadId;
    setSelectedThread(threadItem);
    setLoadingMessages(true);
    try {
      const res = await fetch(`/api/v1/manager/chat?patientUserId=${threadId}`);
      if (activeThreadIdRef.current !== threadId) return;
      if (res.ok) {
        const data = await res.json();
        if (activeThreadIdRef.current !== threadId) return;
        setMessages(Array.isArray(data.messages) ? data.messages : []);
        if (data.currentUserId) {
          setCurrentUserId(data.currentUserId);
        }
        setThreads((prev) =>
          prev.map((thread) =>
            thread.patientUserId === threadId ? { ...thread, unreadCount: 0 } : thread
          )
        );
      } else {
        const errData = await res.json().catch(() => null);
        toast.error(translateApiError(errData, tErrors, tPatientMessages('loadErrorFallback')));
      }
    } catch (err) {
      if (activeThreadIdRef.current !== threadId) return;
      console.error('Failed to load thread messages:', err);
      toast.error(tPatientMessages('loadNetworkError'));
    } finally {
      if (activeThreadIdRef.current === threadId) {
        setLoadingMessages(false);
      }
    }
  };

  const handleSendMessage = async () => {
    if (!selectedThread || !inputText.trim() || sending) return;

    const bodyText = inputText.trim();
    const targetId = selectedThread.patientUserId;
    setSending(true);
    try {
      const res = await fetch('/api/v1/manager/chat', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          patientUserId: targetId,
          body: bodyText,
        }),
      });

      if (res.ok) {
        const data = await res.json();
        setInputText('');
        setMessages((prev) => [...prev, data.message]);
        setThreads((prev) => {
          const updated = prev.map((item) =>
            item.patientUserId === targetId
              ? { ...item, lastMessage: bodyText, lastMessageTime: new Date().toISOString() }
              : item
          );
          const idx = updated.findIndex((i) => i.patientUserId === targetId);
          if (idx > 0) {
            const [moved] = updated.splice(idx, 1);
            updated.unshift(moved);
          }
          return updated;
        });
      } else {
        const errData = await res.json().catch(() => null);
        toast.error(translateApiError(errData, tErrors, t('sendFailedToast')), t('sendFailedTitle'));
      }
    } catch (err) {
      console.error('Failed to send message:', err);
      toast.error(t('networkError'), t('sendFailedTitle'));
    } finally {
      setSending(false);
    }
  };

  const totalUnread = useMemo(
    () => threads.reduce((acc, item) => acc + (item.unreadCount || 0), 0),
    [threads]
  );

  const filteredThreads = useMemo(() => {
    const q = threadSearch.trim().toLowerCase();
    return threads.filter((item) => {
      if (inboxFilter === 'UNREAD' && item.unreadCount === 0) return false;
      if (!q) return true;
      return (
        item.fullName.toLowerCase().includes(q) ||
        item.email.toLowerCase().includes(q) ||
        (item.lastMessage || '').toLowerCase().includes(q)
      );
    });
  }, [threads, threadSearch, inboxFilter]);

  const groupedMessages = useMemo(
    () =>
      groupMessagesByDateAndSender(messages, currentUserId, intlTag, {
        today: t('todayLabel'),
        yesterday: t('yesterdayLabel'),
      }),
    [messages, currentUserId, intlTag, t]
  );

  if (loadingThreads) {
    return <PageLoader label={t('loading')} />;
  }

  return (
    <div className="h-[calc(100dvh-7.5rem)] min-h-[540px] flex flex-col">
      {/* Unified Hairline Split-Pane Shell */}
      <div className="flex-1 min-h-0 flex rounded-xl border border-surface-200 bg-white shadow-xs overflow-hidden">
        {/* Left Pane — Inbox Thread List */}
        <aside
          aria-label={t('threadsHeading')}
          className={`w-full md:w-[320px] lg:w-[350px] md:shrink-0 border-e border-surface-200 flex-col bg-white ${
            selectedThread ? 'hidden md:flex' : 'flex'
          }`}
        >
          <div className="px-4 pt-4 pb-3 border-b border-surface-200 space-y-3 shrink-0">
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-2 min-w-0">
                <h1 className="text-lg font-bold tracking-[-0.02em] text-surface-900 truncate">
                  {t('inboxTitle')}
                </h1>
                {totalUnread > 0 && (
                  <span className="inline-flex items-center justify-center min-w-[22px] h-[22px] px-1.5 rounded-full bg-primary-600 text-white text-[11px] font-semibold tabular-nums">
                    {totalUnread}
                  </span>
                )}
              </div>
              <button
                type="button"
                onClick={() => void handleRefresh()}
                aria-label={tPatientMessages('refreshAria')}
                className="inline-flex items-center justify-center w-9 h-9 rounded-lg text-surface-500 hover:text-surface-900 hover:bg-surface-100 transition-colors"
              >
                <RefreshCw
                  className={`w-4 h-4 ${refreshing ? 'animate-spin' : ''}`}
                  aria-hidden="true"
                />
              </button>
            </div>

            {/* Search Well */}
            <div className="relative">
              <Search
                className="w-4 h-4 text-surface-400 absolute start-3 top-1/2 -translate-y-1/2 pointer-events-none"
                aria-hidden="true"
              />
              <input
                type="search"
                aria-label={t('searchAria')}
                value={threadSearch}
                onChange={(e) => setThreadSearch(e.target.value)}
                placeholder={t('searchPlaceholder')}
                className="w-full h-10 ps-9 pe-3 rounded-lg border border-surface-200 bg-surface-50/80 text-xs text-surface-900 placeholder:text-surface-400 caret-primary-600 focus:outline-none focus:bg-white focus:border-primary-600 focus:ring-2 focus:ring-primary-100 transition-all"
              />
            </div>

            {/* All / Unread Segmented Tabs */}
            <div className="flex items-center gap-1 p-0.5 rounded-lg bg-surface-100">
              {(['ALL', 'UNREAD'] as const).map((tab) => {
                const active = inboxFilter === tab;
                return (
                  <button
                    key={tab}
                    type="button"
                    aria-pressed={active}
                    onClick={() => setInboxFilter(tab)}
                    className={`flex-1 min-h-8 px-2.5 rounded-md text-xs font-medium transition-all inline-flex items-center justify-center gap-1.5 ${
                      active
                        ? 'bg-white text-surface-900 shadow-2xs'
                        : 'text-surface-600 hover:text-surface-900'
                    }`}
                  >
                    <span>{tab === 'ALL' ? t('allThreads') : t('unreadFilter')}</span>
                    {tab === 'UNREAD' && totalUnread > 0 && (
                      <span className="text-[11px] font-semibold text-primary-700 tabular-nums">
                        {totalUnread}
                      </span>
                    )}
                  </button>
                );
              })}
            </div>
          </div>

          <div className="flex-1 overflow-y-auto divide-y divide-surface-100 chat-scrollbar">
            {filteredThreads.length === 0 ? (
              <div className="p-8 text-center text-xs text-surface-500 leading-relaxed">
                {threads.length === 0 ? t('noChannels') : t('noMatchingThreads')}
              </div>
            ) : (
              filteredThreads.map((thread) => {
                const isSelected = selectedThread?.patientUserId === thread.patientUserId;
                const hasUnread = thread.unreadCount > 0;
                return (
                  <button
                    key={thread.patientUserId}
                    type="button"
                    aria-current={isSelected ? 'true' : undefined}
                    onClick={() => void handleSelectThread(thread)}
                    className={`w-full text-start px-3.5 py-3 flex items-center gap-3 transition-colors cursor-pointer ${
                      isSelected
                        ? 'bg-primary-50/90'
                        : hasUnread
                        ? 'bg-white hover:bg-surface-50'
                        : 'bg-white hover:bg-surface-50'
                    }`}
                  >
                    <ChatAvatar name={thread.fullName} size="md" accent={isSelected} />

                    <div className="min-w-0 flex-1 space-y-0.5">
                      <div className="flex items-baseline justify-between gap-2">
                        <p
                          className={`truncate text-sm ${
                            isSelected
                              ? 'font-semibold text-primary-900'
                              : hasUnread
                              ? 'font-semibold text-surface-900'
                              : 'font-medium text-surface-900'
                          }`}
                        >
                          {thread.fullName}
                        </p>
                        {thread.lastMessageTime && (
                          <span
                            className={`text-[11px] whitespace-nowrap tabular-nums shrink-0 ${
                              hasUnread ? 'font-semibold text-primary-700' : 'text-surface-500'
                            }`}
                          >
                            {formatThreadTimestamp(
                              thread.lastMessageTime,
                              locale,
                              t('yesterdayLabel')
                            )}
                          </span>
                        )}
                      </div>

                      <div className="flex items-center justify-between gap-2">
                        <p
                          className={`text-xs truncate ${
                            hasUnread ? 'font-medium text-surface-800' : 'text-surface-500'
                          }`}
                        >
                          {thread.lastMessage || thread.email}
                        </p>
                        {hasUnread && (
                          <span className="inline-flex items-center justify-center min-w-[20px] h-5 px-1.5 rounded-full bg-primary-600 text-white font-semibold text-[11px] tabular-nums shrink-0">
                            {thread.unreadCount}
                          </span>
                        )}
                      </div>
                    </div>
                  </button>
                );
              })
            )}
          </div>
        </aside>

        {/* Right Pane — Active Conversation */}
        <section
          aria-label={selectedThread ? selectedThread.fullName : t('title')}
          className={`flex-1 min-w-0 flex-col bg-surface-50/60 ${
            selectedThread ? 'flex' : 'hidden md:flex'
          }`}
        >
          {selectedThread ? (
            <>
              {/* Calm Conversation Header */}
              <header className="px-4 sm:px-5 py-3 border-b border-surface-200 bg-white shrink-0 flex items-center justify-between gap-3">
                <div className="flex items-center gap-3 min-w-0">
                  <button
                    type="button"
                    onClick={() => setSelectedThread(null)}
                    aria-label={tCommonActions('back')}
                    className="md:hidden inline-flex items-center justify-center w-10 h-10 -ms-1.5 rounded-lg border border-surface-200 bg-white hover:bg-surface-100 text-surface-700 transition-colors shrink-0"
                  >
                    <ArrowLeft className="w-4 h-4 rtl-flip" aria-hidden="true" />
                  </button>

                  <ChatAvatar
                    name={selectedThread.fullName}
                    size="sm"
                    accent
                    onlineDot="online"
                  />

                  <div className="min-w-0">
                    <h2 className="text-[15px] font-semibold tracking-[-0.01em] text-surface-900 truncate">
                      {selectedThread.fullName}
                    </h2>
                    <p className="text-xs text-surface-500 truncate">{selectedThread.email}</p>
                  </div>
                </div>

                <div className="hidden sm:inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-surface-50 border border-surface-200 text-[11px] font-medium text-surface-600 shrink-0">
                  <Lock className="w-3 h-3 text-primary-600" aria-hidden="true" />
                  <span>{tPatientMessages('encryptedChannel')}</span>
                </div>
              </header>

              {/* Scrollable Feed with Date Dividers & Grouped Bubbles */}
              <div
                ref={feedRef}
                role="log"
                aria-live="polite"
                aria-relevant="additions"
                className="flex-1 overflow-y-auto px-4 sm:px-6 py-5 chat-scrollbar"
              >
                {loadingMessages ? (
                  <div className="space-y-4 py-4">
                    <div className="flex justify-start">
                      <div className="h-12 w-56 rounded-2xl bg-surface-200/60 animate-pulse" />
                    </div>
                    <div className="flex justify-end">
                      <div className="h-16 w-72 rounded-2xl bg-primary-100/70 animate-pulse" />
                    </div>
                    <div className="flex justify-start">
                      <div className="h-10 w-44 rounded-2xl bg-surface-200/60 animate-pulse" />
                    </div>
                  </div>
                ) : messages.length === 0 ? (
                  <div className="flex flex-col items-center justify-center h-full text-center px-6 space-y-2">
                    <div className="w-11 h-11 rounded-full bg-white border border-surface-200 flex items-center justify-center text-surface-500 shadow-2xs">
                      <MessageSquare className="w-5 h-5" aria-hidden="true" />
                    </div>
                    <p className="text-sm font-semibold text-surface-800">{t('noMessagesYetTitle')}</p>
                    <p className="text-xs text-surface-500 max-w-sm leading-relaxed">
                      {t('emptyHistory')}
                    </p>
                  </div>
                ) : (
                  <div className="space-y-5 max-w-3xl mx-auto">
                    {groupedMessages.map((group) => (
                      <div key={group.key}>
                        <div className="flex items-center justify-center my-3">
                          <span className="px-3 py-1 rounded-full bg-white/90 border border-surface-200/80 text-[11px] font-medium text-surface-600 shadow-2xs">
                            {group.label}
                          </span>
                        </div>

                        {group.items.map((row) => (
                          <ChatMessageBubble
                            key={row.msg.id}
                            row={row}
                            peerName={selectedThread.fullName}
                            locale={locale}
                          />
                        ))}
                      </div>
                    ))}
                  </div>
                )}
              </div>

              {/* Elevated Composer Dock with Coordinator Quick Replies */}
              <ChatComposer
                value={inputText}
                onChange={setInputText}
                onSubmit={() => void handleSendMessage()}
                placeholder={t('messagePlaceholder', { name: selectedThread.fullName })}
                ariaLabel={t('messageAria', { name: selectedThread.fullName })}
                sendLabel={t('sendBtn')}
                sendingLabel={t('sending')}
                hintText={t('composerHint')}
                sending={sending}
                quickReplies={quickReplies}
                quickRepliesAria={t('quickRepliesAria')}
              />
            </>
          ) : (
            <EmptyState
              className="h-full bg-surface-50/40"
              icon={<MessageSquare className="w-6 h-6" aria-hidden="true" />}
              title={t('noActiveTitle')}
              description={t('noActiveSubtitle')}
            />
          )}
        </section>
      </div>
    </div>
  );
}
