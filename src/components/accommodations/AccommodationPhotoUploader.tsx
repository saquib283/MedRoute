'use client';

/**
 * Afzal Healthcare — Drag-and-Drop Accommodation Photo Uploader & Gallery Manager
 * Replaces manual URL inputs with direct multipart image uploads (JPEG, PNG, WebP),
 * embedded live carousel preview, cover selection, slide reordering, and orphan cleanup.
 */

import React, { useId, useRef, useState } from 'react';
import { useTranslations } from 'next-intl';
import {
  AlertTriangle,
  ChevronLeft,
  ChevronRight,
  ImagePlus,
  Loader2,
  Star,
  Trash2,
  Upload,
} from 'lucide-react';
import { Button } from '@/components/ui/Button';
import { Badge } from '@/components/ui/Badge';
import { toast } from '@/components/ui/Toast';
import { AccommodationGalleryCarousel } from '@/components/accommodations/AccommodationGalleryCarousel';
import { translateApiError } from '@/lib/i18n/format';
import {
  ALLOWED_HOTEL_IMAGE_MIME_TYPES,
  MAX_HOTEL_IMAGE_SIZE_BYTES,
  MAX_HOTEL_IMAGES,
  extractAccommodationMediaFilename,
  isManagedAccommodationMediaUrl,
  sanitizeHotelImageUrl,
} from '@/lib/validation/hotel-form';

export interface AccommodationPhotoUploaderProps {
  images: string[];
  onChange: (nextImages: string[]) => void;
  uploadEndpoint: '/api/v1/accommodations/media' | '/api/v1/hotel/property/media';
  hotelId?: string;
  propertyName?: string;
  maxImages?: number;
  disabled?: boolean;
  error?: string;
  onBrokenChange?: (hasBrokenCover: boolean) => void;
  onSessionUploadsChange?: (uploadedUrls: string[]) => void;
}

export async function deleteUnsavedAccommodationUpload(
  url: string,
  uploadEndpoint: '/api/v1/accommodations/media' | '/api/v1/hotel/property/media'
): Promise<void> {
  const filename = extractAccommodationMediaFilename(url);
  if (!filename) return;
  const deleteUrl =
    uploadEndpoint === '/api/v1/hotel/property/media'
      ? `/api/v1/hotel/property/media?filename=${encodeURIComponent(filename)}`
      : `/api/v1/accommodations/media/${encodeURIComponent(filename)}`;
  await fetch(deleteUrl, { method: 'DELETE' }).catch(() => {});
}

export function AccommodationPhotoUploader({
  images,
  onChange,
  uploadEndpoint,
  hotelId,
  propertyName = 'Partner hotel',
  maxImages = MAX_HOTEL_IMAGES,
  disabled = false,
  error,
  onBrokenChange,
  onSessionUploadsChange,
}: AccommodationPhotoUploaderProps) {
  const t = useTranslations('clinical.accommodations.uploader');
  const tErrors = useTranslations('errors');
  const fileInputId = useId();
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const sessionUploadsRef = useRef<Set<string>>(new Set());

  const [isDragging, setIsDragging] = useState(false);
  const [isUploading, setIsUploading] = useState(false);
  const [uploadingCount, setUploadingCount] = useState(0);
  const [localError, setLocalError] = useState<string | null>(null);
  const [brokenImages, setBrokenImages] = useState<Record<string, boolean>>({});

  const remainingSlots = Math.max(0, maxImages - images.length);
  const isAtCapacity = remainingSlots === 0;

  const notifySessionUploads = () => {
    onSessionUploadsChange?.(Array.from(sessionUploadsRef.current));
  };

  const handleFilesSelected = async (rawFiles: FileList | File[]) => {
    if (disabled || isUploading) return;
    setLocalError(null);

    const fileList = Array.from(rawFiles);
    if (fileList.length === 0) return;

    if (remainingSlots <= 0) {
      const msg = t('maxFilesError', { max: maxImages });
      setLocalError(msg);
      toast.error(msg);
      return;
    }

    const accepted: File[] = [];
    const rejectedMessages: string[] = [];

    for (const file of fileList) {
      const mimeOk = (ALLOWED_HOTEL_IMAGE_MIME_TYPES as readonly string[]).includes(
        (file.type || '').toLowerCase()
      );
      if (!mimeOk) {
        rejectedMessages.push(t('invalidTypeError', { name: file.name }));
        continue;
      }
      if (file.size > MAX_HOTEL_IMAGE_SIZE_BYTES) {
        rejectedMessages.push(t('fileTooLargeError', { name: file.name }));
        continue;
      }
      if (accepted.length >= remainingSlots) {
        rejectedMessages.push(t('maxFilesError', { max: maxImages }));
        break;
      }
      accepted.push(file);
    }

    if (rejectedMessages.length > 0) {
      setLocalError(rejectedMessages[0]);
      toast.error(rejectedMessages[0]);
    }

    if (accepted.length === 0) return;

    setIsUploading(true);
    setUploadingCount(accepted.length);

    try {
      const formData = new FormData();
      for (const file of accepted) {
        formData.append('files', file);
      }
      if (hotelId) {
        formData.append('hotelId', hotelId);
      }

      const res = await fetch(uploadEndpoint, {
        method: 'POST',
        body: formData,
      });

      const json = await res.json().catch(() => ({}));
      if (!res.ok || !json.success || !Array.isArray(json.data?.media)) {
        const msg = translateApiError(json.error ?? json, tErrors, t('uploadFailedError'));
        setLocalError(msg);
        toast.error(msg);
        return;
      }

      const newUrls = (json.data.media as Array<{ url?: string }>)
        .map((item) => item.url)
        .filter((u): u is string => typeof u === 'string' && u.length > 0);

      if (newUrls.length > 0) {
        for (const u of newUrls) {
          sessionUploadsRef.current.add(u);
        }
        notifySessionUploads();

        const merged = Array.from(new Set([...images, ...newUrls])).slice(0, maxImages);
        onChange(merged);
        toast.success(t('uploadSuccessToast', { count: newUrls.length }));
      }
    } catch (err) {
      const msg = translateApiError(err, tErrors, t('uploadFailedError'));
      setLocalError(msg);
      toast.error(msg);
    } finally {
      setIsUploading(false);
      setUploadingCount(0);
      if (fileInputRef.current) {
        fileInputRef.current.value = '';
      }
    }
  };

  const handleDragOver = (e: React.DragEvent) => {
    e.preventDefault();
    e.stopPropagation();
    if (!disabled && !isUploading && !isAtCapacity) {
      setIsDragging(true);
    }
  };

  const handleDragLeave = (e: React.DragEvent) => {
    e.preventDefault();
    e.stopPropagation();
    setIsDragging(false);
  };

  const handleDrop = (e: React.DragEvent) => {
    e.preventDefault();
    e.stopPropagation();
    setIsDragging(false);
    if (disabled || isUploading || isAtCapacity) return;
    if (e.dataTransfer?.files?.length) {
      void handleFilesSelected(e.dataTransfer.files);
    }
  };

  const handleMove = (index: number, delta: -1 | 1) => {
    const target = index + delta;
    if (target < 0 || target >= images.length) return;
    const next = [...images];
    const [moved] = next.splice(index, 1);
    next.splice(target, 0, moved);
    onChange(next);
  };

  const handleSetCover = (index: number) => {
    if (index <= 0 || index >= images.length) return;
    const chosen = images[index];
    const next = [chosen, ...images.slice(0, index), ...images.slice(index + 1)];
    onChange(next);
  };

  const handleRemove = (index: number) => {
    const targetUrl = images[index];
    const next = images.filter((_, idx) => idx !== index);
    onChange(next);

    if (targetUrl && sessionUploadsRef.current.has(targetUrl)) {
      sessionUploadsRef.current.delete(targetUrl);
      notifySessionUploads();
      void deleteUnsavedAccommodationUpload(targetUrl, uploadEndpoint);
    }
  };

  const markBroken = (url: string, broken: boolean) => {
    setBrokenImages((prev) => {
      if (Boolean(prev[url]) === broken) return prev;
      const next = { ...prev };
      if (broken) next[url] = true;
      else delete next[url];
      onBrokenChange?.(Boolean(images[0] && next[images[0]]));
      return next;
    });
  };

  const displayError = error || localError;

  return (
    <div className="space-y-5">
      {/* Drag-and-drop & File Picker Dropzone */}
      <div
        onDragOver={handleDragOver}
        onDragEnter={handleDragOver}
        onDragLeave={handleDragLeave}
        onDrop={handleDrop}
        className={`relative rounded-lg border-2 border-dashed p-5 sm:p-6 transition-colors ${
          isDragging
            ? 'border-primary-600 bg-primary-50/70'
            : displayError
              ? 'border-danger-400 bg-danger-50/30'
              : 'border-surface-300 bg-surface-50/70 hover:border-surface-400'
        } ${disabled || isAtCapacity ? 'opacity-70' : ''}`}
      >
        <label htmlFor={fileInputId} className="sr-only">
          {t('dropzoneTitle')}
        </label>
        <input
          ref={fileInputRef}
          id={fileInputId}
          type="file"
          accept={ALLOWED_HOTEL_IMAGE_MIME_TYPES.join(',')}
          multiple
          disabled={disabled || isUploading || isAtCapacity}
          onChange={(e) => {
            if (e.target.files?.length) {
              void handleFilesSelected(e.target.files);
            }
          }}
          className="sr-only"
        />

        <div className="flex flex-col items-center justify-center text-center gap-3">
          <div className="w-11 h-11 rounded-md bg-white border border-surface-200 text-primary-700 flex items-center justify-center shadow-2xs">
            {isUploading ? (
              <Loader2 className="w-5 h-5 animate-spin" aria-hidden="true" />
            ) : (
              <Upload className="w-5 h-5" aria-hidden="true" />
            )}
          </div>

          <div className="space-y-1">
            <p className="text-sm font-semibold text-surface-900">
              {isUploading
                ? t('uploadingLabel', { count: uploadingCount })
                : isAtCapacity
                  ? t('capacityReachedTitle', { max: maxImages })
                  : t('dropzoneTitle')}
            </p>
            <p className="text-xs text-surface-600">
              {t('formatsHint', { max: maxImages })}
            </p>
          </div>

          <div className="flex flex-wrap items-center justify-center gap-2 pt-1">
            <Button
              type="button"
              variant="secondary"
              size="sm"
              disabled={disabled || isUploading || isAtCapacity}
              onClick={() => fileInputRef.current?.click()}
            >
              <ImagePlus className="w-4 h-4" aria-hidden="true" />
              <span>{images.length > 0 ? t('addMoreBtn') : t('selectFilesBtn')}</span>
            </Button>
            <Badge variant={images.length > 0 ? 'primary' : 'default'}>
              {t('photoCount', { count: images.length, max: maxImages })}
            </Badge>
          </div>
        </div>
      </div>

      {displayError && (
        <p
          role="alert"
          className="text-xs font-medium text-danger-800 bg-danger-50 border border-danger-200 rounded-md px-3 py-2 flex items-center gap-2"
        >
          <AlertTriangle className="w-4 h-4 text-danger-600 shrink-0" aria-hidden="true" />
          <span>{displayError}</span>
        </p>
      )}

      {/* Embedded Interactive Gallery Carousel Preview */}
      {images.length > 0 ? (
        <div className="space-y-4">
          <div className="space-y-2">
            <div className="flex items-center justify-between gap-2">
              <span className="text-xs font-semibold uppercase tracking-[0.05em] text-surface-500">
                {t('liveCarouselPreviewLabel')}
              </span>
              <span className="text-xs text-surface-500 tabular-nums">
                {t('photoCount', { count: images.length, max: maxImages })}
              </span>
            </div>
            <div className="rounded-lg overflow-hidden border border-surface-200 bg-surface-100">
              <AccommodationGalleryCarousel
                images={images}
                altPrefix={propertyName}
                variant="hero"
                aspectClassName="h-56 sm:h-64"
                showCounter
                showThumbnails={false}
              />
            </div>
          </div>

          {/* Reorderable Photo Management Grid */}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            {images.map((url, idx) => {
              const safeImg = sanitizeHotelImageUrl(url);
              const isCover = idx === 0;
              const isManaged = isManagedAccommodationMediaUrl(url);
              const hasLoadError = Boolean(brokenImages[url]);

              return (
                <div
                  key={`${url}-${idx}`}
                  className="border border-surface-200 rounded-lg overflow-hidden bg-white flex flex-col"
                >
                  <div className="relative aspect-[16/10] bg-surface-100 border-b border-surface-200 overflow-hidden">
                    {safeImg && (
                      /* eslint-disable-next-line @next/next/no-img-element */
                      <img
                        src={safeImg}
                        alt={`${propertyName} #${idx + 1}`}
                        loading="lazy"
                        decoding="async"
                        className="w-full h-full object-cover"
                        onError={() => markBroken(url, true)}
                        onLoad={() => markBroken(url, false)}
                      />
                    )}
                    <span
                      className={`absolute top-2.5 start-2.5 px-2 py-0.5 rounded text-xs font-medium shadow-2xs ${
                        isCover
                          ? 'bg-primary-700 text-white'
                          : 'bg-surface-900/80 text-white tabular-nums'
                      }`}
                    >
                      {isCover ? t('coverBadge') : `#${idx + 1}`}
                    </span>

                    <span className="absolute top-2.5 end-2.5 px-2 py-0.5 rounded bg-white/90 text-surface-700 border border-surface-200 text-xs font-medium">
                      {isManaged ? t('uploadedTag') : t('externalTag')}
                    </span>

                    {hasLoadError && (
                      <span className="absolute bottom-2.5 start-2.5 end-2.5 px-2 py-1 rounded bg-danger-50/95 border border-danger-200 text-danger-800 text-xs font-medium flex items-center gap-1.5">
                        <AlertTriangle className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                        <span className="truncate">{t('imageLoadError')}</span>
                      </span>
                    )}
                  </div>

                  <div className="p-2.5 flex items-center justify-between gap-2 bg-surface-50/60">
                    <div className="flex items-center gap-1">
                      <button
                        type="button"
                        disabled={disabled || idx === 0}
                        onClick={() => handleMove(idx, -1)}
                        aria-label={t('movePrevAria', { index: idx + 1 })}
                        title={t('movePrevAria', { index: idx + 1 })}
                        className="min-h-[44px] min-w-[44px] inline-flex items-center justify-center rounded-md border border-surface-300 bg-white text-surface-700 hover:bg-surface-100 disabled:opacity-40 disabled:cursor-not-allowed transition-colors"
                      >
                        <ChevronLeft className="w-4 h-4 rtl-flip" aria-hidden="true" />
                      </button>
                      <button
                        type="button"
                        disabled={disabled || idx === images.length - 1}
                        onClick={() => handleMove(idx, 1)}
                        aria-label={t('moveNextAria', { index: idx + 1 })}
                        title={t('moveNextAria', { index: idx + 1 })}
                        className="min-h-[44px] min-w-[44px] inline-flex items-center justify-center rounded-md border border-surface-300 bg-white text-surface-700 hover:bg-surface-100 disabled:opacity-40 disabled:cursor-not-allowed transition-colors"
                      >
                        <ChevronRight className="w-4 h-4 rtl-flip" aria-hidden="true" />
                      </button>
                    </div>

                    <div className="flex items-center gap-1.5 shrink-0">
                      {!isCover && (
                        <Button
                          type="button"
                          size="sm"
                          variant="secondary"
                          disabled={disabled}
                          onClick={() => handleSetCover(idx)}
                        >
                          <Star className="w-3.5 h-3.5" aria-hidden="true" />
                          <span>{t('setCoverBtn')}</span>
                        </Button>
                      )}
                      <button
                        type="button"
                        disabled={disabled}
                        onClick={() => handleRemove(idx)}
                        aria-label={t('removePhotoAria', { index: idx + 1 })}
                        title={t('removePhotoAria', { index: idx + 1 })}
                        className="min-h-[44px] min-w-[44px] inline-flex items-center justify-center rounded-md border border-surface-300 bg-white text-danger-700 hover:bg-danger-50 disabled:opacity-40 transition-colors"
                      >
                        <Trash2 className="w-4 h-4" aria-hidden="true" />
                      </button>
                    </div>
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      ) : (
        <div className="p-4 bg-surface-50 border border-surface-200 rounded-lg text-xs text-surface-600 leading-relaxed">
          {t('emptyHint')}
        </div>
      )}
    </div>
  );
}

