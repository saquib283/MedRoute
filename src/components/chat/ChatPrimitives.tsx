'use client';

/**
 * Afzal Healthcare — Shared Clinical Concierge Chat Primitives
 * Unified bubbles, date & sender-burst grouping, initials avatars, and modern composer
 * shared across Manager Coordination Inbox and Patient Coordinator Messages.
 */

import React, { useEffect, useRef } from 'react';
import { CheckCheck, Loader2, Send } from 'lucide-react';
import { formatLocalizedDate } from '@/lib/i18n/format';

export interface ChatMessageItem {
  id: string;
  senderId: string;
  receiverId: string;
  body: string;
  createdAt: string;
}

export interface GroupedMessageRow {
  msg: ChatMessageItem;
  isSelf: boolean;
  isFirstInGroup: boolean;
  isLastInGroup: boolean;
}

export interface MessageDateGroup {
  key: string;
  label: string;
  items: GroupedMessageRow[];
}

const BURST_WINDOW_MS = 5 * 60 * 1000;

/**
 * Group chronological messages by local calendar day and 5-minute same-sender bursts
 * so consecutive messages cluster cleanly without repeating avatars or gaps.
 */
export function groupMessagesByDateAndSender(
  messages: ChatMessageItem[],
  currentUserId: string | null,
  intlTag: string,
  labels: { today: string; yesterday: string }
): MessageDateGroup[] {
  const groups: MessageDateGroup[] = [];
  const now = new Date();
  const todayKey = toDayKey(now);
  const yesterday = new Date(now);
  yesterday.setDate(yesterday.getDate() - 1);
  const yesterdayKey = toDayKey(yesterday);

  const dayFormatter = new Intl.DateTimeFormat(intlTag, {
    weekday: 'short',
    month: 'short',
    day: 'numeric',
    year: 'numeric',
  });
  const shortDayFormatter = new Intl.DateTimeFormat(intlTag, {
    weekday: 'short',
    month: 'short',
    day: 'numeric',
  });

  for (let i = 0; i < messages.length; i += 1) {
    const msg = messages[i];
    const dt = new Date(msg.createdAt);
    const dayKey = Number.isNaN(dt.getTime()) ? 'unknown' : toDayKey(dt);

    let group = groups[groups.length - 1];
    if (!group || group.key !== dayKey) {
      let label = dayKey;
      if (dayKey === todayKey) {
        label = labels.today;
      } else if (dayKey === yesterdayKey) {
        label = labels.yesterday;
      } else if (!Number.isNaN(dt.getTime())) {
        label =
          dt.getFullYear() === now.getFullYear()
            ? shortDayFormatter.format(dt)
            : dayFormatter.format(dt);
      }
      group = { key: dayKey, label, items: [] };
      groups.push(group);
    }

    const isSelf = currentUserId ? msg.senderId === currentUserId : false;
    const prev = group.items[group.items.length - 1];
    const sameAsPrev =
      Boolean(prev) &&
      prev.msg.senderId === msg.senderId &&
      !Number.isNaN(dt.getTime()) &&
      Math.abs(dt.getTime() - new Date(prev.msg.createdAt).getTime()) <= BURST_WINDOW_MS;

    if (sameAsPrev && prev) {
      prev.isLastInGroup = false;
    }

    group.items.push({
      msg,
      isSelf,
      isFirstInGroup: !sameAsPrev,
      isLastInGroup: true,
    });
  }

  return groups;
}

function toDayKey(date: Date): string {
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(
    date.getDate()
  ).padStart(2, '0')}`;
}

export function getInitials(name: string): string {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return '?';
  if (parts.length === 1) return parts[0].charAt(0).toUpperCase();
  return `${parts[0].charAt(0)}${parts[parts.length - 1].charAt(0)}`.toUpperCase();
}

const AVATAR_TONES = [
  'bg-primary-50 text-primary-800 border-primary-200',
  'bg-surface-100 text-surface-700 border-surface-200',
  'bg-info-50 text-info-800 border-info-200',
  'bg-surface-150 text-surface-800 border-surface-300',
] as const;

function toneForName(name: string, accent?: boolean): string {
  if (accent) return AVATAR_TONES[0];
  let hash = 0;
  for (let i = 0; i < name.length; i += 1) {
    hash = (hash * 31 + name.charCodeAt(i)) >>> 0;
  }
  return AVATAR_TONES[hash % AVATAR_TONES.length];
}

export function ChatAvatar({
  name,
  size = 'md',
  accent = false,
  onlineDot,
}: {
  name: string;
  size?: 'xs' | 'sm' | 'md';
  accent?: boolean;
  onlineDot?: 'online' | 'offline';
}) {
  const sizeClass =
    size === 'xs'
      ? 'w-7 h-7 text-[11px]'
      : size === 'sm'
      ? 'w-9 h-9 text-xs'
      : 'w-10 h-10 text-xs';

  return (
    <div className="relative shrink-0">
      <div
        aria-hidden="true"
        className={`${sizeClass} rounded-full border font-semibold flex items-center justify-center select-none ${toneForName(
          name,
          accent
        )}`}
      >
        {getInitials(name)}
      </div>
      {onlineDot && (
        <span
          aria-hidden="true"
          className={`absolute bottom-0 end-0 w-2.5 h-2.5 rounded-full border-2 border-white ${
            onlineDot === 'online' ? 'bg-success-600' : 'bg-surface-300'
          }`}
        />
      )}
    </div>
  );
}

/** Format a thread timestamp cleanly: time for today, short date otherwise. */
export function formatThreadTimestamp(
  iso: string | null,
  locale: string,
  yesterdayLabel: string
): string {
  if (!iso) return '';
  const dt = new Date(iso);
  if (Number.isNaN(dt.getTime())) return '';
  const now = new Date();
  if (toDayKey(dt) === toDayKey(now)) {
    return formatLocalizedDate(iso, locale, 'time');
  }
  const yesterday = new Date(now);
  yesterday.setDate(yesterday.getDate() - 1);
  if (toDayKey(dt) === toDayKey(yesterday)) {
    return yesterdayLabel;
  }
  return formatLocalizedDate(iso, locale, 'short');
}

export function ChatMessageBubble({
  row,
  peerName,
  locale,
  showReadReceipt = false,
}: {
  row: GroupedMessageRow;
  peerName: string;
  locale: string;
  showReadReceipt?: boolean;
}) {
  const { msg, isSelf, isFirstInGroup, isLastInGroup } = row;

  const bubbleRadius = isSelf
    ? `rounded-2xl ${isLastInGroup ? 'rounded-ee-sm' : ''} ${
        !isFirstInGroup ? 'rounded-se-md' : ''
      }`
    : `rounded-2xl ${isLastInGroup ? 'rounded-es-sm' : ''} ${
        !isFirstInGroup ? 'rounded-ss-md' : ''
      }`;

  return (
    <div
      className={`flex items-end gap-2 ${isSelf ? 'justify-end' : 'justify-start'} ${
        isFirstInGroup ? 'mt-4 first:mt-0' : 'mt-1'
      }`}
    >
      {!isSelf && (
        <div className="w-7 shrink-0">
          {isLastInGroup ? <ChatAvatar name={peerName} size="xs" accent /> : null}
        </div>
      )}

      <div className={`max-w-[82%] sm:max-w-[68%] flex flex-col ${isSelf ? 'items-end' : 'items-start'}`}>
        <div
          className={`px-3.5 py-2.5 text-[13.5px] sm:text-sm leading-[1.5] whitespace-pre-wrap break-words transition-colors ${bubbleRadius} ${
            isSelf
              ? 'bg-primary-600 text-white shadow-2xs selection:bg-white/25 selection:text-white'
              : 'bg-white text-surface-900 border border-surface-200 shadow-2xs selection:bg-primary-100 selection:text-primary-900'
          }`}
        >
          {msg.body}
        </div>

        {isLastInGroup && (
          <div className="flex items-center gap-1 mt-1 px-1 text-[11px] text-surface-500 tabular-nums">
            <span>{formatLocalizedDate(msg.createdAt, locale, 'time')}</span>
            {isSelf && showReadReceipt && (
              <CheckCheck className="w-3.5 h-3.5 text-primary-600" aria-hidden="true" />
            )}
          </div>
        )}
      </div>
    </div>
  );
}

export interface ComposerQuickReply {
  key: string;
  label: string;
  prompt: string;
  icon: React.ComponentType<{ className?: string; 'aria-hidden'?: boolean }>;
}

export function ChatComposer({
  value,
  onChange,
  onSubmit,
  placeholder,
  ariaLabel,
  sendLabel,
  sendingLabel,
  hintText,
  disabled = false,
  sending = false,
  quickReplies,
  quickRepliesAria,
  errorBanner,
  footerNote,
}: {
  value: string;
  onChange: (next: string) => void;
  onSubmit: () => void;
  placeholder: string;
  ariaLabel: string;
  sendLabel: string;
  sendingLabel?: string;
  hintText?: string;
  disabled?: boolean;
  sending?: boolean;
  quickReplies?: ComposerQuickReply[];
  quickRepliesAria?: string;
  errorBanner?: React.ReactNode;
  footerNote?: React.ReactNode;
}) {
  const textareaRef = useRef<HTMLTextAreaElement>(null);

  useEffect(() => {
    const el = textareaRef.current;
    if (!el) return;
    el.style.height = 'auto';
    el.style.height = `${Math.min(el.scrollHeight, 128)}px`;
  }, [value]);

  const handleFormSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (disabled || sending || !value.trim()) return;
    onSubmit();
  };

  return (
    <div className="px-3.5 sm:px-5 py-3 border-t border-surface-200 bg-white shrink-0 space-y-2">
      {quickReplies && quickReplies.length > 0 && (
        <div
          role="group"
          aria-label={quickRepliesAria}
          className="edge-fade-scroller flex items-center gap-1.5 overflow-x-auto pb-0.5 chat-scrollbar"
        >
          {quickReplies.map((item) => {
            const Icon = item.icon;
            return (
              <button
                key={item.key}
                type="button"
                disabled={disabled}
                onClick={() => {
                  onChange(value.trim() ? `${value.trim()}\n\n${item.prompt}` : item.prompt);
                  textareaRef.current?.focus();
                }}
                className="flex-none min-h-9 px-3 rounded-full bg-surface-50 hover:bg-primary-50 border border-surface-200 hover:border-primary-200 text-xs font-medium text-surface-700 hover:text-primary-800 whitespace-nowrap transition-colors inline-flex items-center gap-1.5 disabled:opacity-50 disabled:cursor-not-allowed"
              >
                <Icon className="w-3.5 h-3.5 text-surface-500 shrink-0" aria-hidden={true} />
                <span>{item.label}</span>
              </button>
            );
          })}
        </div>
      )}

      {errorBanner}

      <form onSubmit={handleFormSubmit}>
        <div className="flex items-end gap-2 rounded-xl border border-surface-300 bg-white px-3 py-1.5 shadow-2xs transition-all focus-within:border-primary-600 focus-within:ring-2 focus-within:ring-primary-100">
          <textarea
            ref={textareaRef}
            rows={1}
            aria-label={ariaLabel}
            placeholder={placeholder}
            value={value}
            disabled={disabled || sending}
            onChange={(e) => onChange(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter' && !e.shiftKey) {
                e.preventDefault();
                if (!disabled && !sending && value.trim()) {
                  onSubmit();
                }
              }
            }}
            className="flex-1 min-w-0 py-2 bg-transparent text-sm leading-relaxed text-surface-900 placeholder:text-surface-400 caret-primary-600 focus:outline-none resize-none max-h-32 chat-scrollbar disabled:cursor-not-allowed disabled:text-surface-400"
          />
          <button
            type="submit"
            disabled={disabled || sending || !value.trim()}
            aria-label={sending && sendingLabel ? sendingLabel : sendLabel}
            className="shrink-0 inline-flex items-center justify-center gap-1.5 min-h-10 min-w-10 px-3.5 rounded-lg bg-primary-600 hover:bg-primary-700 active:bg-primary-800 text-white text-xs font-semibold shadow-2xs transition-colors disabled:bg-surface-200 disabled:text-surface-400 disabled:cursor-not-allowed"
          >
            {sending ? (
              <Loader2 className="w-4 h-4 animate-spin" aria-hidden="true" />
            ) : (
              <Send className="w-4 h-4 rtl-flip" aria-hidden="true" />
            )}
            <span className="hidden sm:inline">
              {sending && sendingLabel ? sendingLabel : sendLabel}
            </span>
          </button>
        </div>

        {(hintText || footerNote) && (
          <div className="flex flex-wrap items-center justify-between gap-2 px-1 pt-1.5 text-[11px] text-surface-500">
            <span>{footerNote}</span>
            {hintText && <span className="hidden sm:inline">{hintText}</span>}
          </div>
        )}
      </form>
    </div>
  );
}
