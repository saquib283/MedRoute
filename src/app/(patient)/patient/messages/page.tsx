'use client';

/**
 * Afzal Healthcare — Patient Coordinator Messages
 * Matches the unified Manager Inbox visual language with calm slate backdrop,
 * day & sender-burst grouping, quick starters, and elevated auto-sizing composer.
 */

import { useState, useEffect, useRef, useMemo, useCallback } from 'react';
import { useLocale, useTranslations } from 'next-intl';
import { LOCALE_META, normalizeLocale } from '@/i18n/config';
import { translateApiError } from '@/lib/i18n/format';
import { Button } from '@/components/ui/Button';
import { Badge } from '@/components/ui/Badge';
import { usePatientSession } from '../patient-session-context';
import {
  ChatAvatar,
  ChatComposer,
  ChatMessageBubble,
  groupMessagesByDateAndSender,
  type ChatMessageItem,
  type ComposerQuickReply,
} from '@/components/chat/ChatPrimitives';
import {
  AlertCircle,
  Calendar,
  FileSearch,
  Lock,
  MessageSquare,
  Plane,
  RefreshCw,
} from 'lucide-react';

interface Manager {
  id: string;
  fullName: string;
  email: string;
}

export default function SecureMessagesPage() {
  const locale = normalizeLocale(useLocale());
  const intlTag = LOCALE_META[locale].intlTag;
  const t = useTranslations('patient.messages');
  const tErrors = useTranslations('errors');
  const session = usePatientSession();

  const quickPrompts: ComposerQuickReply[] = useMemo(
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

  const [messages, setMessages] = useState<ChatMessageItem[]>([]);
  const [manager, setManager] = useState<Manager | null>(null);
  const [fallbackUserId, setFallbackUserId] = useState<string | null>(null);

  const [isLoading, setIsLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [isSending, setIsSending] = useState(false);
  const [inputMessage, setInputMessage] = useState('');
  const [errorMsg, setErrorMsg] = useState('');
  const [isRefreshing, setIsRefreshing] = useState(false);

  const feedRef = useRef<HTMLDivElement>(null);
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

  const fetchMessages = useCallback(
    async (background = false) => {
      if (!background) {
        setLoadError(null);
      }
      try {
        const res = await fetch('/api/v1/patient/messages');
        const data = await res.json();
        if (res.ok && data.success && data.data) {
          setMessages(Array.isArray(data.data.messages) ? data.data.messages : []);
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
    },
    [t, tErrors]
  );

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

  const handleSend = async () => {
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

  const groupedMessages = useMemo(
    () =>
      groupMessagesByDateAndSender(messages, patientUserId, intlTag, {
        today: t('todayLabel'),
        yesterday: t('yesterdayLabel'),
      }),
    [messages, patientUserId, intlTag, t]
  );

  if (isLoading) {
    return (
      <div className="h-[calc(100dvh-7.5rem)] min-h-[28rem] flex flex-col">
        <div className="flex-1 rounded-xl bg-white border border-surface-200 animate-pulse" />
      </div>
    );
  }

  return (
    <div className="h-[calc(100dvh-7.5rem)] min-h-[500px] flex flex-col">
      <div className="flex-1 flex flex-col min-h-0 rounded-xl border border-surface-200 bg-white shadow-xs overflow-hidden">
        {/* Coordinator Header */}
        <header className="px-4 sm:px-5 py-3.5 border-b border-surface-200 flex items-center justify-between gap-3 shrink-0 bg-white">
          <div className="flex items-center gap-3 min-w-0">
            <ChatAvatar
              name={manager ? manager.fullName : '?'}
              size="md"
              accent={Boolean(manager)}
              onlineDot={manager ? 'online' : 'offline'}
            />

            <div className="min-w-0">
              <div className="flex items-center gap-2 flex-wrap">
                <h1 className="text-base sm:text-lg font-bold tracking-[-0.015em] text-surface-900 truncate">
                  {manager ? manager.fullName : t('awaitingCoordinator')}
                </h1>
                {manager && (
                  <Badge variant="primary" size="sm">
                    {t('assignedBadge')}
                  </Badge>
                )}
              </div>
              <p className="text-xs text-surface-500 truncate mt-0.5">
                {manager
                  ? t('coordinatorSubline', { email: manager.email })
                  : t('coordinatorAwaitingDesc')}
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            <div className="hidden md:inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-surface-50 border border-surface-200 text-[11px] font-medium text-surface-600">
              <Lock className="w-3 h-3 text-primary-600" aria-hidden="true" />
              <span>{t('encryptedChannel')}</span>
            </div>

            <button
              type="button"
              onClick={handleManualRefresh}
              aria-label={t('refreshAria')}
              className="inline-flex items-center justify-center w-10 h-10 rounded-lg border border-surface-200 bg-white text-surface-600 hover:text-surface-900 hover:bg-surface-50 transition-colors"
            >
              <RefreshCw
                className={`w-4 h-4 ${isRefreshing ? 'animate-spin' : ''}`}
                aria-hidden="true"
              />
            </button>
          </div>
        </header>

        {/* Message Feed */}
        <div
          ref={feedRef}
          role="log"
          aria-live="polite"
          aria-relevant="additions"
          aria-label={t('title')}
          className="flex-1 overflow-y-auto px-4 sm:px-6 py-5 bg-surface-50/60 chat-scrollbar"
        >
          {loadError && (
            <div
              role="alert"
              className="mb-4 p-3.5 rounded-lg bg-danger-50 border border-danger-200 text-danger-900 flex flex-col sm:flex-row sm:items-center justify-between gap-3 max-w-3xl mx-auto"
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

          {groupedMessages.length > 0 && (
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
                      peerName={manager ? manager.fullName : 'C'}
                      locale={locale}
                      showReadReceipt
                    />
                  ))}
                </div>
              ))}
            </div>
          )}

          {!loadError && messages.length === 0 && (
            <div className="flex flex-col items-center justify-center h-full text-center px-6 space-y-2.5">
              <div className="w-12 h-12 rounded-full bg-white border border-surface-200 flex items-center justify-center text-primary-600 shadow-2xs">
                <MessageSquare className="w-5 h-5" aria-hidden="true" />
              </div>
              <h2 className="text-[15px] font-semibold text-surface-900">{t('emptyTitle')}</h2>
              <p className="text-xs text-surface-500 max-w-sm leading-relaxed">
                {t('emptyDesc')}
              </p>
            </div>
          )}
        </div>

        {/* Footer Quick Prompts & Elevated Compose Dock */}
        <ChatComposer
          value={inputMessage}
          onChange={setInputMessage}
          onSubmit={() => void handleSend()}
          placeholder={manager ? t('placeholderAssigned') : t('placeholderWaiting')}
          ariaLabel={t('writeMessageAria')}
          sendLabel={t('sendBtn')}
          hintText={t('composerHint')}
          disabled={!manager}
          sending={isSending}
          quickReplies={quickPrompts}
          quickRepliesAria={t('suggestedStartersAria')}
          errorBanner={
            errorMsg ? (
              <div
                role="alert"
                className="bg-danger-50 border border-danger-200 text-danger-800 px-3 py-2 rounded-lg text-xs flex items-center gap-2"
              >
                <AlertCircle className="w-4 h-4 text-danger-600 shrink-0" aria-hidden="true" />
                <span>{errorMsg}</span>
              </div>
            ) : null
          }
          footerNote={
            <span>
              {t('emergencyFooterPrefix')}
              <a href="tel:112" className="text-danger-700 font-semibold underline">
                112
              </a>
              {t('emergencyFooterMid')}
              <a href="tel:+911140501122" className="text-primary-700 font-semibold underline">
                +91 11 4050 1122
              </a>
              {t('emergencyFooterSuffix')}
            </span>
          }
        />
      </div>
    </div>
  );
}
