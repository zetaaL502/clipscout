import { useState, useEffect, useRef, useCallback } from 'react';
import { Plus, ChevronDown, Check, Play, Pause, SquareCheck } from 'lucide-react';
import { ClipCard } from './ClipCard';
import { storage } from '../storage';
import { fetchPexelsClips, fetchGiphyClips } from '../api';
import type { Clip, Segment } from '../types';
import { usePlaying } from '../context/PlayingContext';

interface Props {
  segment: Segment;
  index: number;
  total: number;
  initialClips: Clip[];
  isPreloaded: boolean;
  /** Grid already fetched Pexels for this segment (first batch) and got 0 clips */
  pexelsInitialEmpty?: boolean;
  /** Segments 1–5: wait so Grid preload finishes before lazy Pexels (avoids duplicate fetch) */
  deferPexelsLazyUntilFirstBatch?: boolean;
  onSelectionChange: () => void;
  selectionRevision?: number;
  onClipsChange?: () => void;
}

/** One short topic word for "Add 4 More" → Pexels (e.g. "Dubai city skyline…" → "Dubai") */
function topicWordForPexelsLoadMore(segment: Segment): string {
  const raw = segment.pexels_keywords.trim();
  const firstToken = (raw.split(/\s+/)[0] ?? '').replace(/[^a-zA-Z0-9]/g, '');
  if (firstToken.length > 0) return firstToken;
  const fromBody = (segment.text_body.trim().split(/\s+/)[0] ?? '').replace(/[^a-zA-Z0-9]/g, '');
  return fromBody.length > 0 ? fromBody : 'video';
}

function GiphyClipCard({
  clip,
  onSelectionChange,
  selectionRevision = 0,
}: {
  clip: Clip;
  onSelectionChange: () => void;
  selectionRevision?: number;
}) {
  const [selected, setSelected] = useState(() => storage.isSelected(clip.id));
  const [thumbLoaded, setThumbLoaded] = useState(false);
  const [imgError, setImgError] = useState(false);
  const [gifPlaying, setGifPlaying] = useState(false);
  const { playingId, setPlayingId } = usePlaying();

  useEffect(() => {
    if (playingId !== clip.id && gifPlaying) {
      setGifPlaying(false);
    }
  }, [playingId, clip.id, gifPlaying]);

  useEffect(() => {
    setSelected(storage.isSelected(clip.id));
  }, [clip.id, selectionRevision]);

  function handleSelect(e: React.MouseEvent) {
    e.stopPropagation();
    storage.toggleSelection(clip.id);
    setSelected((prev) => !prev);
    onSelectionChange();
  }

  function handlePlayPause(e: React.MouseEvent) {
    e.stopPropagation();

    if (!gifPlaying) {
      setPlayingId(clip.id);
      setGifPlaying(true);
      return;
    }

    setGifPlaying(false);
    if (playingId === clip.id) {
      setPlayingId(null);
    }
  }

  return (
    <div
      className="relative rounded-lg overflow-hidden bg-gray-800 aspect-video group"
      style={{
        border: selected ? '3px solid #22c55e' : '3px solid transparent',
        minHeight: '44px',
        minWidth: '44px',
      }}
    >
      {!thumbLoaded && !imgError && !gifPlaying && (
        <div className="absolute inset-0 animate-pulse bg-gray-800 rounded-lg" />
      )}
      {!imgError && !gifPlaying && (
        <img
          src={clip.thumbnail_url}
          alt=""
          loading="lazy"
          className={`w-full h-full object-cover transition-opacity ${thumbLoaded ? 'opacity-100' : 'opacity-0'}`}
          onLoad={() => setThumbLoaded(true)}
          onError={() => setImgError(true)}
        />
      )}
      {imgError && !gifPlaying && (
        <div className="absolute inset-0 flex items-center justify-center bg-gray-800 text-gray-500 text-xs">
          No preview
        </div>
      )}

      {gifPlaying && (
        <img src={clip.media_url} alt="" className="w-full h-full object-cover" loading="eager" />
      )}

      <button
        type="button"
        onClick={handlePlayPause}
        className="absolute inset-0 flex items-center justify-center bg-black/0 group-hover:bg-black/30 transition-colors focus:outline-none"
        aria-label={gifPlaying ? 'Pause' : 'Play'}
      >
        <div className="w-10 h-10 rounded-full bg-black/60 flex items-center justify-center opacity-0 group-hover:opacity-100 transition-opacity">
          {gifPlaying ? (
            <Pause size={18} className="text-white" fill="white" />
          ) : (
            <Play size={18} className="text-white" fill="white" />
          )}
        </div>
      </button>

      <div className="absolute bottom-7 left-1.5 text-xs bg-black/60 text-white px-1.5 py-0.5 rounded font-medium pointer-events-none">
        GIF
      </div>

      <button
        type="button"
        onClick={handleSelect}
        className={`absolute bottom-0 left-0 right-0 flex items-center justify-center gap-1 py-1 text-xs font-semibold transition-colors ${
          selected
            ? 'bg-[#22c55e] text-white'
            : 'bg-black/60 text-gray-300 hover:bg-black/80 hover:text-white'
        }`}
        aria-label={selected ? 'Deselect clip' : 'Select clip'}
      >
        {selected ? (
          <>
            <Check size={11} strokeWidth={3} />
            Selected
          </>
        ) : (
          <>
            <SquareCheck size={11} />
            Select
          </>
        )}
      </button>

      {selected && (
        <div className="absolute top-1.5 right-1.5 w-5 h-5 bg-[#22c55e] rounded-full flex items-center justify-center shadow pointer-events-none">
          <Check size={11} className="text-white" strokeWidth={3} />
        </div>
      )}
    </div>
  );
}

export function SegmentCard({
  segment,
  index,
  total,
  initialClips,
  isPreloaded,
  pexelsInitialEmpty = false,
  deferPexelsLazyUntilFirstBatch = false,
  onSelectionChange,
  selectionRevision = 0,
  onClipsChange,
}: Props) {
  const [clips, setClips] = useState<Clip[]>(initialClips);
  const [loadingMore, setLoadingMore] = useState(false);
  const [loadMoreError, setLoadMoreError] = useState(false);
  const [loadingInitial, setLoadingInitial] = useState(
    () => !pexelsInitialEmpty && !(isPreloaded && initialClips.length > 0)
  );
  const [showDropdown, setShowDropdown] = useState(false);
  const [cooldown, setCooldown] = useState(0);
  const [giphyPage, setGiphyPage] = useState(segment.giphy_page);
  const cardRef = useRef<HTMLDivElement>(null);
  const observerRef = useRef<IntersectionObserver | null>(null);
  const loadedRef = useRef(
    pexelsInitialEmpty || (isPreloaded && initialClips.length > 0)
  );
  const cooldownRef = useRef<ReturnType<typeof setInterval> | null>(null);
  const dropdownRef = useRef<HTMLDivElement>(null);

  const preloadClipIdsKey =
    isPreloaded && initialClips.length > 0 ? initialClips.map((c) => c.id).join('|') : '';

  useEffect(() => {
    if (!isPreloaded || initialClips.length === 0) return;
    setClips(initialClips);
    setLoadingInitial(false);
    loadedRef.current = true;
  }, [isPreloaded, preloadClipIdsKey]);

  useEffect(() => {
    if (!pexelsInitialEmpty) return;
    setClips([]);
    setLoadingInitial(false);
    loadedRef.current = true;
  }, [pexelsInitialEmpty]);

  const loadInitialClips = useCallback(async () => {
    if (loadedRef.current) return;
    loadedRef.current = true;
    setLoadingInitial(true);

    const controller = new AbortController();
    const timeoutId = window.setTimeout(() => controller.abort(), 40000);

    const cleanup = () => {
      clearTimeout(timeoutId);
    };

    try {
      const newClips = await fetchPexelsClips(segment, 1, controller.signal);
      cleanup();

      if (newClips.length > 0) {
        storage.addClips(segment.id, newClips);
        setClips(newClips);
        onClipsChange?.();
      } else {
        setClips([]);
      }
      setLoadingInitial(false);
    } catch (e) {
      cleanup();
      setClips([]);
      setLoadingInitial(false);
    }
  }, [segment, onClipsChange]);

  useEffect(() => {
    if (deferPexelsLazyUntilFirstBatch) return;
    if (pexelsInitialEmpty) return;
    if (isPreloaded && initialClips.length > 0) return;
    const el = cardRef.current;
    if (!el) return;
    const obs = new IntersectionObserver(
      (entries) => {
        if (entries[0]?.isIntersecting) {
          loadInitialClips();
          obs.disconnect();
        }
      },
      { threshold: 0.1 }
    );
    observerRef.current = obs;
    obs.observe(el);
    return () => obs.disconnect();
  }, [
    deferPexelsLazyUntilFirstBatch,
    pexelsInitialEmpty,
    isPreloaded,
    initialClips.length,
    loadInitialClips,
  ]);

  useEffect(() => {
    function handleClickOutside(e: MouseEvent) {
      if (dropdownRef.current && !dropdownRef.current.contains(e.target as Node)) {
        setShowDropdown(false);
      }
    }
    document.addEventListener('mousedown', handleClickOutside);
    return () => document.removeEventListener('mousedown', handleClickOutside);
  }, []);

  async function loadMore(source: 'pexels' | 'giphy') {
    setShowDropdown(false);
    setLoadingMore(true);
    setLoadMoreError(false);
    setCooldown(3);
    cooldownRef.current = setInterval(() => {
      setCooldown((prev) => {
        if (prev <= 1) {
          clearInterval(cooldownRef.current!);
          return 0;
        }
        return prev - 1;
      });
    }, 1000);

    const timeoutMs = source === 'pexels' ? 30000 : 15000;
    const controller = new AbortController();
    const timeoutId = window.setTimeout(() => controller.abort(), timeoutMs);

    try {
      let newClips: Clip[] = [];
      if (source === 'pexels') {
        const topicWord = topicWordForPexelsLoadMore(segment);
        const broadSegment = { ...segment, pexels_keywords: topicWord };
        newClips = await fetchPexelsClips(broadSegment, 1, controller.signal);
      } else {
        const nextPage = giphyPage + 1;
        newClips = await fetchGiphyClips(segment, nextPage);
        setGiphyPage(nextPage);
      }

      clearTimeout(timeoutId);
      if (newClips.length > 0) {
        storage.addClips(segment.id, newClips);
        setClips((prev) => [...prev, ...newClips]);
        onClipsChange?.();
        setLoadMoreError(false);
      } else if (source === 'pexels') {
        setLoadMoreError(true);
      } else {
        setLoadMoreError(true);
      }
    } catch {
      clearTimeout(timeoutId);
      setLoadMoreError(true);
    } finally {
      setLoadingMore(false);
    }
  }

  const skeletons = Array.from({ length: 4 });

  return (
    <div ref={cardRef} className="bg-[#111] rounded-2xl overflow-hidden">
      <div className="px-4 py-3 sm:px-6 sm:py-4 flex items-center justify-between border-b border-gray-800">
        <span className="text-xs font-semibold text-gray-400 uppercase tracking-wider">
          Segment {index + 1} of {total}
        </span>
        <span className="text-xs text-gray-500">{segment.duration_estimate}</span>
      </div>

      <div className="px-4 py-3 sm:px-6 sm:py-4 border-b border-gray-800">
        <p className="text-gray-300 text-sm leading-relaxed line-clamp-3">{segment.text_body}</p>
      </div>

      <div className="px-4 py-3 sm:px-6 border-b border-gray-800 flex justify-center">
        <div className="relative" ref={dropdownRef}>
          <button
            disabled={cooldown > 0 || loadingMore}
            onClick={() => {
              setShowDropdown((v) => !v);
              setLoadMoreError(false);
            }}
            className="flex items-center gap-1.5 text-sm font-medium text-gray-300 hover:text-white disabled:opacity-50 disabled:cursor-not-allowed transition-colors px-3 py-2 rounded-lg hover:bg-gray-800 active:scale-95"
          >
            <Plus size={16} />
            {cooldown > 0 ? `Wait ${cooldown}s…` : loadingMore ? 'Loading…' : 'Add 4 More'}
            <ChevronDown size={14} />
          </button>

          {showDropdown && (
            <div className="absolute top-full left-1/2 -translate-x-1/2 mt-1 bg-[#1a1a1a] border border-gray-700 rounded-xl shadow-xl z-20 overflow-hidden min-w-[140px]">
              <button
                onClick={() => loadMore('pexels')}
                className="w-full text-left px-4 py-3 text-sm text-gray-300 hover:text-white hover:bg-gray-800 transition-colors"
              >
                Pexels
              </button>
              <button
                onClick={() => loadMore('giphy')}
                className="w-full text-left px-4 py-3 text-sm text-gray-300 hover:text-white hover:bg-gray-800 transition-colors border-t border-gray-800"
              >
                Giphy
              </button>
            </div>
          )}
        </div>
      </div>

      <div className="p-4 sm:p-6">
        {loadingInitial ? (
          <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
            {skeletons.map((_, i) => (
              <div key={i} className="aspect-video animate-pulse bg-gray-800 rounded-lg" />
            ))}
          </div>
        ) : clips.length === 0 ? (
          <p className="text-gray-500 text-sm text-center py-4">Clips not found. Try Add 4 More.</p>
        ) : (
          <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
            {clips.map((clip) =>
              clip.source === 'giphy' ? (
                <GiphyClipCard
                  key={clip.id}
                  clip={clip}
                  onSelectionChange={onSelectionChange}
                  selectionRevision={selectionRevision}
                />
              ) : (
                <ClipCard
                  key={clip.id}
                  clip={clip}
                  onSelectionChange={onSelectionChange}
                  selectionRevision={selectionRevision}
                />
              )
            )}
            {loadingMore &&
              skeletons.map((_, i) => (
                <div key={`sk-${i}`} className="aspect-video animate-pulse bg-gray-800 rounded-lg" />
              ))}
          </div>
        )}

        {loadMoreError && (
          <p className="text-gray-500 text-xs text-center mt-3">Clips not found. Try Add 4 More.</p>
        )}
      </div>
    </div>
  );
}
