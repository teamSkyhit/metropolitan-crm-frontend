/* eslint-disable @next/next/no-img-element */
'use client';

import React, { useRef, useState } from 'react';
import { Image as ImageIcon, Upload, Trash2, Loader2, EyeOff, Eye, Save } from 'lucide-react';
import toast from 'react-hot-toast';
import { Button } from '@/components/ui/button';
import { mediaService } from '@/features/media/media.service';
import { MediaSelectorModal } from '@/features/media/components/MediaSelectorModal';
import { Media } from '@/features/media/types';

export function parseOverviewField(raw?: string | null): { text: string; imageUrl: string } {
  if (!raw) return { text: '', imageUrl: '' };
  const match = raw.match(/<!--\s*\[overview-image:\s*(.*?)\s*\]\s*-->/);
  if (match) {
    const imageUrl = match[1]?.trim() || '';
    const text = raw.replace(/<!--\s*\[overview-image:\s*.*?\s*\]\s*-->/g, '').trim();
    return { text, imageUrl };
  }
  return { text: raw, imageUrl: '' };
}

export function serializeOverviewField(text: string, imageUrl: string): string | null {
  const trimmedText = text.trim();
  const trimmedImage = imageUrl.trim();
  return trimmedImage
    ? trimmedText
      ? `${trimmedText}\n\n<!-- [overview-image: ${trimmedImage}] -->`
      : `<!-- [overview-image: ${trimmedImage}] -->`
    : trimmedText || null;
}

interface ProductOverviewEditorProps {
  value?: string | null;
  onChange?: (nextOverview: string | null) => void;
  onSaveAsync?: (nextOverview: string | null) => Promise<void>;
  disabled?: boolean;
  readOnly?: boolean;
}

export function ProductOverviewEditor({
  value,
  onChange,
  onSaveAsync,
  disabled = false,
  readOnly = false,
}: ProductOverviewEditorProps) {
  const initialOverview = parseOverviewField(value);
  const [overviewText, setOverviewText] = useState(initialOverview.text);
  const [overviewImageUrl, setOverviewImageUrl] = useState(initialOverview.imageUrl);
  const [isUploadingOverviewImage, setIsUploadingOverviewImage] = useState(false);
  const [isOverviewMediaModalOpen, setIsOverviewMediaModalOpen] = useState(false);
  const [isSaving, setIsSaving] = useState(false);
  const overviewFileInputRef = useRef<HTMLInputElement>(null);

  const [prevValueProp, setPrevValueProp] = useState(value);
  if (value !== prevValueProp) {
    setPrevValueProp(value);
    const parsed = parseOverviewField(value);
    setOverviewText(parsed.text);
    setOverviewImageUrl(parsed.imageUrl);
  }

  const updateOverviewState = (nextText: string, nextImageUrl: string) => {
    setOverviewText(nextText);
    setOverviewImageUrl(nextImageUrl);
    onChange?.(serializeOverviewField(nextText, nextImageUrl));
  };

  const handleOverviewImageUpload = async (file?: File) => {
    if (!file) return;
    if (file.size > 5 * 1024 * 1024) {
      toast.error('Overview image must be smaller than 5 MB.');
      return;
    }
    if (!['image/jpeg', 'image/png', 'image/webp', 'image/svg+xml'].includes(file.type)) {
      toast.error('Only JPG, PNG, WebP, or SVG images are supported.');
      return;
    }
    setIsUploadingOverviewImage(true);
    try {
      const uploaded = await mediaService.uploadMedia(file);
      const url = uploaded.publicUrl || (uploaded as unknown as { url?: string }).url;
      if (url) {
        updateOverviewState(overviewText, url);
        toast.success('Overview image uploaded successfully.');
      } else {
        toast.error('Failed to get URL for uploaded image.');
      }
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : 'Failed to upload overview image.';
      toast.error(msg);
    } finally {
      setIsUploadingOverviewImage(false);
      if (overviewFileInputRef.current) overviewFileInputRef.current.value = '';
    }
  };

  const handleSelectMediaForOverview = (media: Media) => {
    const url = media.publicUrl || (media as unknown as { url?: string }).url;
    if (url) {
      updateOverviewState(overviewText, url);
      toast.success('Overview image selected from media library.');
    }
    setIsOverviewMediaModalOpen(false);
  };

  const handleSave = async () => {
    if (!onSaveAsync) return;
    setIsSaving(true);
    try {
      await onSaveAsync(serializeOverviewField(overviewText, overviewImageUrl));
    } finally {
      setIsSaving(false);
    }
  };

  const hasContent = Boolean((overviewText && overviewText.trim().length > 0) || overviewImageUrl);
  const isDisabled = disabled || readOnly || isSaving;

  return (
    <div id="product-overview" className="scroll-mt-24 space-y-4">
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between pb-1 gap-3">
        <div>
          <div className="flex flex-wrap items-center gap-2">
            <h3 className="text-base font-semibold text-gray-900">Product Overview (Optional)</h3>
            {hasContent ? (
              <span className="inline-flex items-center gap-1 rounded-md bg-emerald-50 border border-emerald-200 px-2 py-0.5 text-[11px] font-semibold text-emerald-800">
                <Eye className="w-3 h-3 text-emerald-600" />
                Visible on Website
              </span>
            ) : (
              <span className="inline-flex items-center gap-1 rounded-md bg-amber-50 border border-amber-200 px-2 py-0.5 text-[11px] font-semibold text-amber-800">
                <EyeOff className="w-3 h-3 text-amber-600" />
                Hidden on Website
              </span>
            )}
          </div>
          <p className="text-xs text-gray-500 mt-0.5">
            Comprehensive technical overview text and diagram. Preserved in the database for
            reference.
          </p>
        </div>

        {onSaveAsync && !readOnly && (
          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={handleSave}
            disabled={isDisabled || isUploadingOverviewImage}
            className="gap-1.5 self-start sm:self-auto"
          >
            {isSaving ? (
              <>
                <Loader2 className="h-3.5 w-3.5 animate-spin" />
                Saving...
              </>
            ) : (
              <>
                <Save className="h-3.5 w-3.5" />
                Save Overview
              </>
            )}
          </Button>
        )}
      </div>

      <div
        className={`rounded-xl border p-3.5 text-xs flex items-start gap-2 ${
          hasContent
            ? 'border-emerald-200/70 bg-emerald-50/50 text-emerald-900'
            : 'border-amber-200/70 bg-amber-50/50 text-amber-900'
        }`}
      >
        {hasContent ? (
          <>
            <Eye className="w-4 h-4 text-emerald-600 shrink-0 mt-0.5" />
            <div>
              <span className="font-semibold">Storefront status:</span> Product Overview has content
              and is visible on the public website.
            </div>
          </>
        ) : (
          <>
            <EyeOff className="w-4 h-4 text-amber-600 shrink-0 mt-0.5" />
            <div>
              <span className="font-semibold">Storefront status:</span> No overview data entered.
              Section remains hidden on website until content is added.
            </div>
          </>
        )}
      </div>

      <textarea
        id="overview"
        name="overview"
        rows={4}
        value={overviewText}
        onChange={(e) => updateOverviewState(e.target.value, overviewImageUrl)}
        disabled={isDisabled}
        placeholder="Comprehensive technical overview..."
        aria-label="Product overview"
        className="min-h-32 w-full resize-y rounded-xl border border-[#dce3ec] bg-white px-3.5 py-3 text-sm text-[#1e2d41] shadow-[0_1px_2px_rgba(15,38,68,0.03)] outline-none transition placeholder:text-gray-400 hover:border-[#c4cfdd] focus:border-[var(--color-metro-navy)] focus:ring-4 focus:ring-[#102f57]/10 disabled:cursor-not-allowed disabled:bg-gray-50 disabled:opacity-60"
      />

      {/* Dedicated Product Overview Image (Right-side diagram) */}
      <div className="rounded-2xl border border-slate-200 bg-slate-50/70 p-4 sm:p-5 space-y-3.5">
        <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2">
          <div>
            <label className="text-xs font-bold uppercase tracking-wider text-slate-800">
              Overview Diagram / Right-Side Image (Optional)
            </label>
            <p className="text-[11px] text-slate-500">
              Right-side visual blueprint or diagram for the Product Overview section.
            </p>
            <p className="mt-0.5 text-[11px] text-slate-600">
              <span className="font-semibold text-slate-700">Recommended size:</span> 1200 × 900 px
              (or 800 × 600 px, 4:3 Landscape). WebP or PNG, blueprint, cutaway, or specs chart.
            </p>
          </div>
          {overviewImageUrl && (
            <button
              type="button"
              disabled={isDisabled}
              onClick={() => updateOverviewState(overviewText, '')}
              className="inline-flex items-center gap-1 self-start sm:self-auto text-xs font-semibold text-red-600 hover:text-red-700 transition"
            >
              <Trash2 className="h-3.5 w-3.5" />
              Remove Image
            </button>
          )}
        </div>

        {overviewImageUrl ? (
          <div className="flex flex-col sm:flex-row sm:items-center gap-4 rounded-xl border border-slate-200 bg-white p-3.5 shadow-2xs">
            <div className="relative h-28 w-36 shrink-0 overflow-hidden rounded-xl border border-slate-200 bg-slate-100/80 p-1 flex items-center justify-center">
              <img
                src={overviewImageUrl}
                alt="Product Overview Diagram"
                className="max-h-full max-w-full object-contain"
              />
            </div>
            <div className="flex-1 min-w-0 space-y-2">
              <p className="text-xs font-medium text-slate-700 truncate" title={overviewImageUrl}>
                {overviewImageUrl}
              </p>
              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  disabled={isDisabled || isUploadingOverviewImage}
                  onClick={() => overviewFileInputRef.current?.click()}
                  className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50 shadow-2xs transition"
                >
                  <Upload className="h-3.5 w-3.5 text-slate-500" />
                  Change Image
                </button>
                <button
                  type="button"
                  disabled={isDisabled || isUploadingOverviewImage}
                  onClick={() => setIsOverviewMediaModalOpen(true)}
                  className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50 shadow-2xs transition"
                >
                  <ImageIcon className="h-3.5 w-3.5 text-slate-500" />
                  Media Library
                </button>
              </div>
            </div>
          </div>
        ) : (
          <div className="flex flex-col sm:flex-row items-center justify-between gap-4 rounded-xl border border-dashed border-slate-300 bg-white p-4 shadow-2xs">
            <div className="flex items-center gap-3">
              <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-slate-100 text-slate-500">
                <ImageIcon className="h-5 w-5" />
              </div>
              <div>
                <p className="text-xs font-bold text-slate-800">No overview diagram selected</p>
                <p className="text-[11px] text-slate-400">
                  Upload a PNG, JPG, WebP, or SVG diagram (Max 5 MB)
                </p>
              </div>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                disabled={isDisabled || isUploadingOverviewImage}
                onClick={() => overviewFileInputRef.current?.click()}
                className="inline-flex items-center gap-1.5 rounded-lg bg-[var(--color-metro-navy)] px-3.5 py-1.5 text-xs font-semibold text-white shadow-2xs hover:bg-[#153866] transition disabled:opacity-50"
              >
                {isUploadingOverviewImage ? (
                  <>
                    <Loader2 className="h-3.5 w-3.5 animate-spin" />
                    Uploading...
                  </>
                ) : (
                  <>
                    <Upload className="h-3.5 w-3.5" />
                    Upload Diagram
                  </>
                )}
              </button>
              <button
                type="button"
                disabled={isDisabled || isUploadingOverviewImage}
                onClick={() => setIsOverviewMediaModalOpen(true)}
                className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3.5 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50 shadow-2xs transition"
              >
                <ImageIcon className="h-3.5 w-3.5 text-slate-500" />
                Media Library
              </button>
            </div>
          </div>
        )}

        <input
          ref={overviewFileInputRef}
          type="file"
          accept="image/jpeg,image/png,image/webp,image/svg+xml"
          className="hidden"
          onChange={(e) => {
            const file = e.target.files?.[0];
            if (file) handleOverviewImageUpload(file);
          }}
        />
      </div>

      {isOverviewMediaModalOpen && (
        <MediaSelectorModal
          isOpen={isOverviewMediaModalOpen}
          onClose={() => setIsOverviewMediaModalOpen(false)}
          onSelect={handleSelectMediaForOverview}
        />
      )}
    </div>
  );
}
