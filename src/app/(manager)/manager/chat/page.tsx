'use client';

/**
 * Afzal Healthcare — Manager Chat Inbox Page
 * Renders list of assigned patient conversation threads with messaging feeds.
 */

import { useState, useEffect, useRef, useMemo } from 'react';
import { useLocale, useTranslations } from 'next-intl';
import { Card } from '@/components/ui/Card';
import { Button } from '@/components/ui/Button';
import { PageHeader } from '@/components/ui/PageHeader';
import { toast } from '@/components/ui/Toast';
import { formatLocalizedDate, translateApiError } from '@/lib/i18n/format';
import { ArrowLeft, MessageSquare, Search } from 'lucide-react';

interface ChatThread {
  patientUserId: string;
  fullName: string;
  email: string;
  lastMessage: string | null;
  lastMessageTime: string | null;
  unreadCount: number;
}

interface Message {
  id: string;
  senderId: string;
  receiverId: string;
  body: string;
  createdAt: string;
}

export default function ChatCenter() {
  const locale = useLocale();
  const t = useTranslations('portals.manager.chat');
  const tCommonActions = useTranslations('common.actions');
  const tPatientMessages = useTranslations('patient.messages');
  const tErrors = useTranslations('errors');
  const [threads, setThreads] = useState<ChatThread[]>([]);
  const [threadSearch, setThreadSearch] = useState('');
  const [selectedThread, setSelectedThread] = useState<ChatThread | null>(null);
  const [messages, setMessages] = useState<Message[]>([]);
  const [currentUserId, setCurrentUserId] = useState<string | null>(null);
  const [inputText, setInputText] = useState('');
  const [sending, setSending] = useState(false);
  const [loadingThreads, setLoadingThreads] = useState(true);
  const [loadingMessages, setLoadingMessages] = useState(false);
  
  const chatEndRef = useRef<HTMLDivElement>(null);
  const lastMessageIdRef = useRef<string | null>(null);
  const activeThreadIdRef = useRef<string | null>(null);

  // Poll for thread changes and message logs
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
          setThreads(data.threads);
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
          setMessages(data.messages);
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
      if (latestId) {
        chatEndRef.current?.scrollIntoView({ behavior: 'smooth' });
      }
    }
  }, [messages]);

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
        setMessages(data.messages);
        if (data.currentUserId) {
          setCurrentUserId(data.currentUserId);
        }

        // Reset unread count locally
        setThreads((prev) =>
          prev.map((thread) =>
            thread.patientUserId === threadId
              ? { ...thread, unreadCount: 0 }
              : thread
          )
        );
      } else {
        const errData = await res.json().catch(() => null);
        toast.error(
          translateApiError(errData, tErrors, tPatientMessages('loadErrorFallback'))
        );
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

  const handleSendMessage = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedThread || !inputText.trim() || sending) return;

    const bodyText = inputText.trim();
    setSending(true);

    try {
      const res = await fetch('/api/v1/manager/chat', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          patientUserId: selectedThread.patientUserId,
          body: bodyText,
        }),
      });

      if (res.ok) {
        const data = await res.json();
        setInputText('');
        setMessages((prev) => [...prev, data.message]);

        // Update threads list locally
        setThreads((prev) =>
          prev.map((t) =>
            t.patientUserId === selectedThread.patientUserId
              ? { ...t, lastMessage: bodyText, lastMessageTime: new Date().toISOString() }
              : t
          )
        );
      } else {
        const errData = await res.json().catch(() => null);
        toast.error(
          translateApiError(errData, tErrors, t('sendFailedToast')),
          t('sendFailedTitle')
        );
      }
    } catch (err) {
      console.error('Failed to send message:', err);
      toast.error(t('networkError'), t('sendFailedTitle'));
    } finally {
      setSending(false);
    }
  };

  const filteredThreads = useMemo(() => {
    const q = threadSearch.trim().toLowerCase();
    if (!q) return threads;
    return threads.filter(
      (t) =>
        t.fullName.toLowerCase().includes(q) ||
        t.email.toLowerCase().includes(q) ||
        (t.lastMessage || '').toLowerCase().includes(q)
    );
  }, [threads, threadSearch]);

  if (loadingThreads) {
    return (
      <div className="flex items-center justify-center py-20">
        <div className="flex flex-col items-center gap-3">
          <div className="w-7 h-7 border-2 border-primary-600 border-t-transparent rounded-full animate-spin" />
          <span className="text-xs font-medium text-surface-500">{t('loading')}</span>
        </div>
      </div>
    );
  }

  return (
    <div className="space-y-6">
      <PageHeader title={t('title')} subtitle={t('subtitle')} />

      <div className="md:grid md:grid-cols-3 md:gap-6 h-[calc(100dvh-13rem)] min-h-[480px] items-stretch text-xs">
        {/* Threads Side Panel — full width on < md when no conversation is open */}
        <Card
          padding="none"
          className={`overflow-hidden flex-col md:col-span-1 h-full ${
            selectedThread ? 'hidden md:flex' : 'flex'
          }`}
        >
          <div className="px-4 py-3 border-b border-surface-200 bg-surface-50 space-y-2.5 shrink-0">
            <h2 className="font-semibold text-surface-900 text-sm">{t('threadsHeading')}</h2>
            <div className="relative">
              <Search
                className="w-3.5 h-3.5 text-surface-500 absolute start-3 top-1/2 -translate-y-1/2 pointer-events-none"
                aria-hidden="true"
              />
              <input
                type="search"
                aria-label={t('searchAria')}
                value={threadSearch}
                onChange={(e) => setThreadSearch(e.target.value)}
                placeholder={t('searchPlaceholder')}
                className="w-full min-h-10 ps-8 pe-3 py-1.5 rounded-md border border-surface-400 bg-white text-xs text-surface-900 placeholder:text-surface-500 focus:outline-none focus:border-primary-600"
              />
            </div>
          </div>
          <div className="divide-y divide-surface-200 flex-1 overflow-y-auto">
            {filteredThreads.length === 0 ? (
              <div className="p-8 text-center text-surface-500 font-medium">
                {threads.length === 0 ? t('noChannels') : t('noMatchingThreads')}
              </div>
            ) : (
              filteredThreads.map((thread) => (
                <button
                  key={thread.patientUserId}
                  type="button"
                  onClick={() => void handleSelectThread(thread)}
                  className={`w-full text-start p-4 cursor-pointer transition-colors flex justify-between items-start gap-3 hover:bg-surface-50 ${
                    selectedThread?.patientUserId === thread.patientUserId ? 'bg-primary-50/40' : ''
                  }`}
                >
                  <div className="min-w-0 flex-1">
                    <div className="flex items-center gap-2">
                      <p className="font-semibold text-surface-900 truncate text-sm">{thread.fullName}</p>
                      {thread.unreadCount > 0 && (
                        <span className="bg-primary-600 text-white font-medium text-xs px-1.5 py-0.5 rounded tabular-nums shrink-0">
                          {thread.unreadCount}
                        </span>
                      )}
                    </div>
                    <p className="text-xs text-surface-500 truncate mt-0.5">{thread.email}</p>
                    {thread.lastMessage && (
                      <p className="text-xs text-surface-600 mt-1.5 truncate">
                        {thread.lastMessage}
                      </p>
                    )}
                  </div>
                  {thread.lastMessageTime && (
                    <span className="text-xs text-surface-500 whitespace-nowrap tabular-nums">
                      {formatLocalizedDate(thread.lastMessageTime, locale, 'short')}
                    </span>
                  )}
                </button>
              ))
            )}
          </div>
        </Card>

        {/* Message Feed Display — full width on < md when a thread is selected */}
        <Card
          padding="none"
          className={`flex-col md:col-span-2 h-full overflow-hidden ${
            selectedThread ? 'flex' : 'hidden md:flex'
          }`}
        >
          {selectedThread ? (
            <div className="flex flex-col h-full overflow-hidden">
              {/* Header with Mobile Back Button */}
              <div className="px-4 py-3 border-b border-surface-200 bg-surface-50 shrink-0 flex items-center gap-2.5">
                <button
                  type="button"
                  onClick={() => setSelectedThread(null)}
                  className="md:hidden inline-flex items-center gap-1.5 min-h-10 px-2.5 -ms-1.5 rounded-md border border-surface-300 bg-white hover:bg-surface-100 text-surface-700 text-xs font-medium transition-colors shrink-0"
                >
                  <ArrowLeft className="w-3.5 h-3.5 rtl-flip" aria-hidden="true" />
                  <span>{tCommonActions('back')}</span>
                </button>
                <div className="w-8 h-8 rounded-full bg-surface-100 text-surface-700 border border-surface-200 flex items-center justify-center font-semibold text-xs shrink-0">
                  {selectedThread.fullName.charAt(0)}
                </div>
                <div className="min-w-0 flex-1">
                  <h2 className="font-semibold text-surface-900 text-sm truncate">{selectedThread.fullName}</h2>
                  <p className="text-xs text-surface-500 truncate">{selectedThread.email}</p>
                </div>
              </div>

              {/* Feed logs */}
              <div className="flex-1 overflow-y-auto p-4 space-y-3 bg-surface-50/30">
                {loadingMessages ? (
                  <div className="flex justify-center items-center h-full">
                    <div className="w-6 h-6 border-2 border-primary-600 border-t-transparent rounded-full animate-spin" />
                  </div>
                ) : messages.length === 0 ? (
                  <div className="flex items-center justify-center h-full text-surface-500 font-medium">
                    {t('emptyHistory')}
                  </div>
                ) : (
                  messages.map((msg) => {
                    const isSelf = currentUserId ? msg.senderId === currentUserId : false;
                    return (
                      <div key={msg.id} className={`flex ${isSelf ? 'justify-end' : 'justify-start'}`}>
                        <div
                          className={`max-w-[82%] sm:max-w-[70%] p-3 rounded-md border text-xs leading-relaxed break-words ${
                            isSelf
                              ? 'bg-primary-600 text-white border-primary-700'
                              : 'bg-white text-surface-800 border-surface-200'
                          }`}
                        >
                          <p>{msg.body}</p>
                          <p
                            className={`text-xs mt-1 text-end block tabular-nums ${
                              isSelf ? 'text-primary-100' : 'text-surface-500'
                            }`}
                          >
                            {formatLocalizedDate(msg.createdAt, locale, 'time')}
                          </p>
                        </div>
                      </div>
                    );
                  })
                )}
                <div ref={chatEndRef} />
              </div>

              {/* Input section */}
              <form onSubmit={handleSendMessage} className="p-3 border-t border-surface-200 bg-white flex gap-2 shrink-0">
                <input
                  type="text"
                  aria-label={t('messageAria', { name: selectedThread.fullName })}
                  placeholder={t('messagePlaceholder', { name: selectedThread.fullName })}
                  className="flex-1 min-w-0 min-h-11 px-3.5 py-2 rounded-md border border-surface-400 bg-white text-surface-900 placeholder:text-surface-500 focus:outline-none focus:border-primary-600 text-xs"
                  value={inputText}
                  onChange={(e) => setInputText(e.target.value)}
                  disabled={sending}
                  required
                />
                <Button type="submit" size="sm" disabled={sending || !inputText.trim()}>
                  {sending ? t('sending') : t('sendBtn')}
                </Button>
              </form>
            </div>
          ) : (
            <div className="flex flex-col items-center justify-center h-full p-6 text-center">
              <MessageSquare className="w-10 h-10 text-surface-500 mb-3" strokeWidth={1.5} aria-hidden="true" />
              <h2 className="text-sm font-semibold text-surface-700 mb-1">{t('noActiveTitle')}</h2>
              <p className="text-xs text-surface-500 max-w-xs mx-auto">
                {t('noActiveSubtitle')}
              </p>
            </div>
          )}
        </Card>
      </div>
    </div>
  );
}
