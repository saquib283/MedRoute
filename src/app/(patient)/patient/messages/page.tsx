'use client';

/**
 * Afzal Healthcare — Coordinator Chat
 * Clean 8px/6px messaging workspace aligned to the shared max-w-6xl portal container.
 */

import { useState, useEffect, useRef, useMemo, useCallback } from 'react';
import { useLocale, useTranslations } from 'next-intl';
import { LOCALE_META, normalizeLocale } from '@/i18n/config';
import { formatLocalizedDate, translateApiError } from '@/lib/i18n/format';
import { Card } from '@/components/ui/Card';
import { Button } from '@/components/ui/Button';
import { Badge } from '@/components/ui/Badge';
import { usePatientSession } from '../patient-session-context';
import {
  Calendar,
  Plane,
  FileSearch,
  Lock,
  RefreshCw,
  Send,
  CheckCheck,
  MessageSquare,
  AlertCircle,
} from 'lucide-react';

interface Message {
  id: string;
  senderId: string;
  receiverId: string;
  body: string;
  createdAt: string;
}

interface Manager {
  id: string;
  fullName: string;
  email: string;
}

export default function SecureMessagesPage() {
  const locale = normalizeLocale(useLocale());
  const t = useTranslations('patient.messages');
  const tErrors = useTranslations('errors');
  const session = usePatientSession();

  const quickPrompts = useMemo(
    () => [
      {
        key: 'apt',
        label: t('quickPrompts.aptLabel'),
        icon: Calendar,
        prompt: t('quickPrompts.aptPrompt'),
      },
      {
        key: 'vil',
        label: t('quickPrompts.vilLabel'),
        icon: Plane,
        prompt: t('quickPrompts.vilPrompt'),
      },
      {
        key: 'reports',
        label: t('quickPrompts.reportsLabel'),
        icon: FileSearch,
        prompt: t('quickPrompts.reportsPrompt'),
      },
    ],
    [t]
  );
  const [messages, setMessages] = useState<Message[]>([]);
  const [manager, setManager] = useState<Manager | null>(null);
  const [fallbackUserId, setFallbackUserId] = useState<string | null>(null);

  const [isLoading, setIsLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [isSending, setIsSending] = useState(false);
  const [inputMessage, setInputMessage] = useState('');
  const [errorMsg, setErrorMsg] = useState('');
  const [isRefreshing, setIsRefreshing] = useState(false);

  const feedRef = useRef<HTMLDivElement>(null);
  const promptScrollerRef = useRef<HTMLDivElement>(null);
  const lastMessageIdRef = useRef<string | null>(null);

  const patientUserId = session.userId || fallbackUserId;

  useEffect(() => {
    if (session.userId || session.isLoading) return;
    let cancelled = false;
    const fetchMe = async () => {
      try {
        const res = await fetch('/api/v1/auth/me');
        const data = await res.json();
        if (!cancelled && data.success && data.data?.user?.id) {
          setFallbackUserId(data.data.user.id);
        }
      } catch (err) {
        console.error('Failed to resolve patient identity', err);
      }
    };
    void fetchMe();
    return () => {
      cancelled = true;
    };
  }, [session.userId, session.isLoading]);

  const fetchMessages = useCallback(async (background = false) => {
    if (!background) {
      setLoadError(null);
    }
    try {
      const res = await fetch('/api/v1/patient/messages');
      const data = await res.json();
      if (res.ok && data.success && data.data) {
        setMessages(data.data.messages || []);
        setManager(data.data.manager || null);
        setLoadError(null);
      } else if (!background) {
        setLoadError(translateApiError(data?.error, tErrors, t('loadErrorFallback')));
      }
    } catch (err) {
      console.error('Failed to load message history', err);
      if (!background) {
        setLoadError(t('loadNetworkError'));
      }
    } finally {
      setIsLoading(false);
      setIsRefreshing(false);
    }
  }, [t, tErrors]);

  useEffect(() => {
    const timer = setTimeout(() => {
      void fetchMessages(false);
    }, 0);
    const interval = setInterval(() => {
      void fetchMessages(true);
    }, 15000);
    return () => {
      clearTimeout(timer);
      clearInterval(interval);
    };
  }, [fetchMessages]);

  useEffect(() => {
    const scroller = promptScrollerRef.current;
    if (!scroller) return;
    if (typeof CSS !== 'undefined' && CSS.supports('animation-timeline', 'scroll()')) {
      return;
    }

    const first = scroller.firstElementChild;
    const last = scroller.lastElementChild;
    if (!first || !last) return;

    const observer = new IntersectionObserver(
      (entries) => {
        for (const { target, intersectionRatio } of entries) {
          scroller.classList.toggle(
            target === first ? 'more-start' : 'more-end',
            intersectionRatio < 1
          );
        }
      },
      { root: scroller, threshold: 1, rootMargin: '1px' }
    );

    observer.observe(first);
    observer.observe(last);
    return () => observer.disconnect();
  }, [isLoading]);

  useEffect(() => {
    const latestId = messages.length > 0 ? messages[messages.length - 1].id : null;
    if (latestId !== lastMessageIdRef.current) {
      lastMessageIdRef.current = latestId;
      if (latestId && feedRef.current) {
        feedRef.current.scrollTop = feedRef.current.scrollHeight;
      }
    }
  }, [messages]);

  const handleManualRefresh = () => {
    setIsRefreshing(true);
    void fetchMessages(false);
  };

  const handleSend = async (e?: React.FormEvent) => {
    if (e) e.preventDefault();
    setErrorMsg('');

    if (!inputMessage.trim()) return;
    if (!manager) {
      setErrorMsg(t('noCoordinatorError'));
      return;
    }

    setIsSending(true);
    try {
      const res = await fetch('/api/v1/patient/messages', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ message: inputMessage.trim() }),
      });

      const data = await res.json();
      if (data.success) {
        setInputMessage('');
        void fetchMessages(true);
      } else {
        setErrorMsg(translateApiError(data.error, tErrors, t('sendErrorFallback')));
      }
    } catch {
      setErrorMsg(t('sendNetworkError'));
    } finally {
      setIsSending(false);
    }
  };

  const groupedMessages = useMemo(() => {
    const groups: { date: string; msgs: Message[] }[] = [];
    const tag = LOCALE_META[locale].intlTag;
    messages.forEach((msg) => {
      const dateStr = new Intl.DateTimeFormat(tag, {
        weekday: 'short',
        month: 'short',
        day: 'numeric',
      }).format(new Date(msg.createdAt));
      const existing = groups.find((g) => g.date === dateStr);
      if (existing) {
        existing.msgs.push(msg);
      } else {
        groups.push({ date: dateStr, msgs: [msg] });
      }
    });
    return groups;
  }, [messages, locale]);

  if (isLoading) {
    return (
      <div className="h-[calc(100dvh-7.5rem)] min-h-[28rem] flex flex-col">
        <div className="flex-1 rounded-lg bg-white border border-surface-200 animate-pulse" />
      </div>
    );
  }

  return (
    <div className="h-[calc(100dvh-7.5rem)] min-h-[28rem] flex flex-col">
      <Card
        padding="none"
        className="flex-1 flex flex-col min-h-0 overflow-hidden relative"
      >
        {/* Coordinator Header */}
        <div className="px-4 sm:px-5 py-3 border-b border-surface-200 flex items-center justify-between gap-3 shrink-0 bg-white">
          <div className="flex items-center gap-3 min-w-0">
            <div className="relative shrink-0">
              <div className="w-10 h-10 rounded-full bg-primary-50 text-primary-800 border border-primary-200 flex items-center justify-center font-semibold text-sm">
                {manager ? manager.fullName.charAt(0) : '?'}
              </div>
              <span
                aria-hidden="true"
                className={`absolute bottom-0 end-0 w-2.5 h-2.5 rounded-full border-2 border-white ${
                  manager ? 'bg-success-600' : 'bg-surface-300'
                }`}
              />
            </div>

            <div className="min-w-0">
              <div className="flex items-center gap-2 flex-wrap">
                <h1 className="text-xl sm:text-2xl font-bold tracking-[-0.02em] leading-[1.2] text-surface-900 truncate">
                  {manager ? manager.fullName : t('awaitingCoordinator')}
                </h1>
                {manager && <Badge variant="primary" size="sm">{t('assignedBadge')}</Badge>}
              </div>
              <p className="text-[13px] text-surface-500 truncate mt-0.5 leading-[1.45]">
                {manager
                  ? t('coordinatorSubline', { email: manager.email })
                  : t('coordinatorAwaitingDesc')}
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            <div className="hidden md:flex items-center gap-1.5 text-xs font-medium text-surface-600">
              <Lock className="w-3.5 h-3.5 text-primary-600" aria-hidden="true" />
              <span>{t('encryptedChannel')}</span>
            </div>

            <button
              type="button"
              onClick={handleManualRefresh}
              aria-label={t('refreshAria')}
              className="inline-flex items-center justify-center w-11 h-11 rounded-md border border-surface-300 bg-white text-surface-600 hover:text-surface-900 hover:bg-surface-50 transition-colors shadow-2xs"
            >
              <RefreshCw
                className={`w-4 h-4 ${isRefreshing ? 'animate-spin' : ''}`}
                aria-hidden="true"
              />
            </button>
          </div>
        </div>

        {/* Message Feed */}
        <div
          ref={feedRef}
          role="log"
          aria-live="polite"
          aria-relevant="additions"
          aria-label={t('title')}
          className="flex-1 overflow-y-auto p-4 sm:p-5 space-y-5 bg-surface-50/50"
        >
          {loadError && (
            <div
              role="alert"
              className="p-3.5 rounded-lg bg-danger-50 border border-danger-200 text-danger-900 flex flex-col sm:flex-row sm:items-center justify-between gap-3"
            >
              <div className="flex items-start gap-2.5">
                <AlertCircle className="w-4 h-4 text-danger-600 shrink-0 mt-0.5" aria-hidden="true" />
                <span className="text-xs font-medium">{loadError}</span>
              </div>
              <Button
                type="button"
                variant="secondary"
                size="sm"
                onClick={() => void fetchMessages(false)}
              >
                {t('retry')}
              </Button>
            </div>
          )}

          {groupedMessages.map((group) => (
            <div key={group.date} className="space-y-3.5">
              <div className="flex items-center justify-center my-1">
                <span className="px-2.5 py-0.5 bg-white border border-surface-200 text-surface-600 rounded text-xs font-medium">
                  {group.date}
                </span>
              </div>

              {group.msgs.map((msg) => {
                const isMe = msg.senderId === patientUserId;
                return (
                  <div
                    key={msg.id}
                    className={`flex items-end gap-2 ${isMe ? 'justify-end' : 'justify-start'}`}
                  >
                    {!isMe && (
                      <div className="w-7 h-7 rounded-full bg-primary-50 text-primary-800 font-semibold text-xs flex items-center justify-center shrink-0 mb-1 border border-primary-200">
                        {manager ? manager.fullName.charAt(0) : 'C'}
                      </div>
                    )}

                    <div
                      className={`max-w-[85%] sm:max-w-[70%] px-3.5 py-2.5 text-xs sm:text-sm leading-relaxed rounded-lg ${
                        isMe
                          ? 'bg-primary-600 text-white'
                          : 'bg-white border border-surface-200 text-surface-900 shadow-2xs'
                      }`}
                    >
                      <p className="whitespace-pre-wrap">{msg.body}</p>

                      <div
                        className={`flex items-center justify-end gap-1 text-xs mt-1.5 tabular-nums ${
                          isMe ? 'text-primary-100' : 'text-surface-500'
                        }`}
                      >
                        <span>
                          {formatLocalizedDate(msg.createdAt, locale, 'time')}
                        </span>
                        {isMe && (
                          <CheckCheck className="w-3.5 h-3.5 text-primary-200" aria-hidden="true" />
                        )}
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>
          ))}

          {!loadError && messages.length === 0 && (
            <div className="flex flex-col items-center justify-center h-full text-center p-6 space-y-2.5">
              <div className="w-11 h-11 rounded-md bg-white border border-surface-200 flex items-center justify-center text-surface-500">
                <MessageSquare className="w-5 h-5" aria-hidden="true" />
              </div>
              <h2 className="text-[15px] font-semibold leading-[1.4] text-surface-900">
                {t('emptyTitle')}
              </h2>
              <p className="text-[13px] text-surface-500 max-w-sm leading-[1.45]">
                {t('emptyDesc')}
              </p>
            </div>
          )}
        </div>

        {/* Footer Quick Prompts & Mobile-Safe Compose Bar */}
        <div className="p-3.5 sm:p-4 border-t border-surface-200 bg-white shrink-0 space-y-2.5">
          <div
            ref={promptScrollerRef}
            role="group"
            aria-label={t('suggestedStartersAria')}
            className="edge-fade-scroller flex items-center gap-2"
          >
            {quickPrompts.map((item) => {
              const IconComponent = item.icon;
              return (
                <button
                  key={item.key}
                  type="button"
                  onClick={() =>
                    setInputMessage((prev) =>
                      prev.trim() ? `${prev.trim()}\n\n${item.prompt}` : item.prompt
                    )
                  }
                  disabled={!manager}
                  className="flex-none min-h-11 px-3 bg-surface-50 hover:bg-surface-100 border border-surface-200 rounded-md text-xs font-medium text-surface-700 whitespace-nowrap transition-colors flex items-center gap-1.5 disabled:opacity-50 disabled:cursor-not-allowed"
                >
                  <IconComponent
                    className="w-3.5 h-3.5 text-surface-500 shrink-0"
                    aria-hidden="true"
                  />
                  <span>{item.label}</span>
                </button>
              );
            })}
          </div>

          <form onSubmit={handleSend} className="space-y-2">
            {errorMsg && (
              <div
                role="alert"
                className="bg-danger-50 border border-danger-200 text-danger-800 p-2.5 rounded-md text-xs flex items-center gap-2"
              >
                <AlertCircle className="w-4 h-4 text-danger-600 shrink-0" aria-hidden="true" />
                <span>{errorMsg}</span>
              </div>
            )}

            <div className="flex items-end gap-2 min-w-0">
              <textarea
                rows={2}
                aria-label={t('writeMessageAria')}
                placeholder={
                  manager
                    ? t('placeholderAssigned')
                    : t('placeholderWaiting')
                }
                value={inputMessage}
                onChange={(e) => setInputMessage(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' && !e.shiftKey) {
                    e.preventDefault();
                    void handleSend();
                  }
                }}
                disabled={!manager || isSending}
                className="flex-1 min-w-0 px-3 py-2.5 bg-white border border-surface-400 rounded-md text-sm text-surface-900 placeholder:text-surface-500 focus:outline-none focus:border-primary-600 transition-colors disabled:bg-surface-100 disabled:cursor-not-allowed resize-none"
              />
              <Button
                type="submit"
                isLoading={isSending}
                disabled={!manager || !inputMessage.trim()}
                size="md"
                className="shrink-0"
              >
                <Send className="w-3.5 h-3.5" aria-hidden="true" />
                <span>{t('sendBtn')}</span>
              </Button>
            </div>
            <p className="text-xs text-surface-500 flex flex-wrap items-center gap-x-1">
              <span>{t('emergencyFooterPrefix')}</span>
              <a href="tel:112" className="text-danger-700 font-semibold underline min-h-11 inline-flex items-center px-1">112</a>
              <span>{t('emergencyFooterMid')}</span>
              <a href="tel:+911140501122" className="text-primary-700 font-semibold underline min-h-11 inline-flex items-center px-1">+91 11 4050 1122</a>
              <span>{t('emergencyFooterSuffix')}</span>
            </p>
          </form>
        </div>
      </Card>
    </div>
  );
}
