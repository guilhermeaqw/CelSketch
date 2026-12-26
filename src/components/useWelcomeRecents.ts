import { useCallback, useEffect, useRef, useState } from 'react';
import { unpackProjectPayload } from '../utils/projectCodec';
import {
  buildProjectPreviewFrames,
  clearAllCachedPreviews,
  deleteCachedPreview,
  getCachedPreview,
  saveCachedPreview,
  type CachedAnimPreview
} from '../utils/previewCache';

const RECENT_KEY = 'celsketch_recent_projects';
const THUMBS_KEY = 'celsketch_recent_thumbs';

function loadRecentThumbs(): Record<string, string> {
  try {
    return JSON.parse(localStorage.getItem(THUMBS_KEY) || '{}');
  } catch {
    return {};
  }
}

function loadRecentPaths(): string[] {
  try {
    const raw = localStorage.getItem(RECENT_KEY);
    return raw ? JSON.parse(raw) : [];
  } catch {
    return [];
  }
}

function saveRecentPath(filePath: string): string[] {
  const existing = loadRecentPaths().filter((p) => p !== filePath);
  const updated = [filePath, ...existing].slice(0, 12);
  try {
    localStorage.setItem(RECENT_KEY, JSON.stringify(updated));
  } catch {
    // ignore
  }
  return updated;
}

export function useWelcomeRecents() {
  const [recentProjects, setRecentProjects] = useState<string[]>(() => loadRecentPaths());
  useEffect(() => {
    const refresh = (e: StorageEvent) => {
      if (e.key === RECENT_KEY || e.key === null) setRecentProjects(loadRecentPaths());
    };
    window.addEventListener('storage', refresh);
    return () => window.removeEventListener('storage', refresh);
  }, []);
  const [recentThumbs, setRecentThumbs] = useState<Record<string, string>>(() => loadRecentThumbs());
  const [recentAnimData, setRecentAnimData] = useState<Record<string, CachedAnimPreview>>({});
  const [hoveredPath, setHoveredPath] = useState<string | null>(null);
  const [loadingHoverPath, setLoadingHoverPath] = useState<string | null>(null);
  const [hoverFrameIdx, setHoverFrameIdx] = useState(0);

  const refreshed=useRef(new Set<string>());
  const inflightRef = useRef<Set<string>>(new Set());
  const loadedFullRef = useRef<Set<string>>(new Set());

  // Shared preview builder: reads from disk once, streams early frames, persists to IndexedDB for 0ms next time!
  const loadPreviewForPath = useCallback(async (fp: string, isCancelled?: () => boolean, coverOnly=false) => {
    if (!window.harmonyAPI || inflightRef.current.has(fp) || loadedFullRef.current.has(fp)) return;
    inflightRef.current.add(fp);
    try {
      const res = await window.harmonyAPI.openProjectByPath(fp);
      if (isCancelled?.() || res.canceled || (!res.content && !res.bytes)) return;
      const parsed = await unpackProjectPayload(res);
      if (isCancelled?.() || !parsed.layers || !parsed.width || !parsed.height) return;

      const finalPreview = await buildProjectPreviewFrames(parsed, {
        isCancelled,coverOnly,
        onPartial: (partial) => {
          if (isCancelled?.()) return;
          setRecentAnimData((prev) => ({ ...prev, [fp]: partial }));
          if (partial.poster) {
            setRecentThumbs((prev) => (prev[fp] ? prev : { ...prev, [fp]: partial.poster }));
          }
        }
      });

      if (isCancelled?.() || !finalPreview || finalPreview.frames.length === 0) return;
      refreshed.current.add(fp);
      if(!coverOnly){
      loadedFullRef.current.add(fp);
      setRecentAnimData((prev) => ({ ...prev, [fp]: finalPreview }));
      }
      saveCachedPreview(fp, finalPreview).catch(() => {});

      const thumbs = loadRecentThumbs();
      thumbs[fp] = finalPreview.poster;
      try {
        localStorage.setItem(THUMBS_KEY, JSON.stringify(thumbs));
      } catch {
        // ignore storage quota
      }
      setRecentThumbs(prev => ({ ...prev, [fp]: finalPreview.poster }));
    } catch {
      // skip unreadable files
    } finally {
      inflightRef.current.delete(fp);
    }
  }, []);

  const queue=useRef(Promise.resolve());
  const mounted=useRef(true);
  useEffect(()=>{
    mounted.current=true;
    return ()=>{mounted.current=false};
  },[]);


  // Only visible cards and the next row enter the queue. Decode one document at a time.
  const ensureCover=useCallback((fp:string,visible:()=>boolean)=>{
    queue.current=queue.current.then(async()=>{
      if(!mounted.current||!visible()||loadedFullRef.current.has(fp))return;
      const hit=await getCachedPreview(fp).catch(()=>null);
      if(!mounted.current||!visible())return;
      if(hit?.poster){
        if(!hit.coverOnly && hit.frames.length){
          loadedFullRef.current.add(fp);
          setRecentAnimData(prev=>({...prev,[fp]:hit}));
        }
        setRecentThumbs(prev=>({...prev,[fp]:hit.poster}));
        return;
      }
      if(refreshed.current.has(fp)||!window.harmonyAPI)return;
      await loadPreviewForPath(fp,()=>!mounted.current,true);
    }).catch(()=>{ /* A damaged file must not block the next cover. */ });
  },[loadPreviewForPath]);

  // 2) Priority hover load if user hovers an uncached card before background pre-warm reaches it
  useEffect(() => {
    if (!hoveredPath) {
      setLoadingHoverPath(null);
      return;
    }
    if (loadedFullRef.current.has(hoveredPath)) {
      setLoadingHoverPath(null);
      return;
    }
    let cancelled = false;
    const fp = hoveredPath;
    setLoadingHoverPath(fp);
    queue.current=queue.current.then(async()=>{
      if(!cancelled)await loadPreviewForPath(fp,()=>!mounted.current);
    }).finally(() => {
      if (!cancelled) setLoadingHoverPath((curr) => (curr === fp ? null : curr));
    });
    return () => {
      cancelled = true;
    };
  }, [hoveredPath, loadPreviewForPath]);

  // 3) Real-FPS hover playback matching each project's exact FPS!
  useEffect(() => {
    if (!hoveredPath) return;
    const data = recentAnimData[hoveredPath];
    if (!data || data.frames.length <= 1) return;
    setHoverFrameIdx(0);
    const intervalMs = Math.max(24, Math.round((1000 / Math.max(1, data.fps)) * data.step));
    const id = window.setInterval(() => {
      setHoverFrameIdx((prev) => (prev + 1) % data.frames.length);
    }, intervalMs);
    return () => window.clearInterval(id);
  }, [hoveredPath, recentAnimData]);

  const handleRemoveRecent = (e: React.MouseEvent, fp: string) => {
    e.stopPropagation();
    const updated = recentProjects.filter((p) => p !== fp);
    setRecentProjects(updated);
    loadedFullRef.current.delete(fp);
    refreshed.current.delete(fp);
    deleteCachedPreview(fp).catch(() => {});
    try {
      localStorage.setItem(RECENT_KEY, JSON.stringify(updated));
      const thumbs = loadRecentThumbs();
      delete thumbs[fp];
      localStorage.setItem(THUMBS_KEY, JSON.stringify(thumbs));
      setRecentThumbs(thumbs);
    } catch {
      // ignore
    }
  };

  const handleClearRecents = () => {
    localStorage.removeItem(RECENT_KEY);
    localStorage.removeItem(THUMBS_KEY);
    refreshed.current.clear();
    loadedFullRef.current.clear();
    clearAllCachedPreviews().catch(() => {});
    setRecentProjects([]);
    setRecentThumbs({});
    setRecentAnimData({});
  };

  const moveRecent = (idx: number, currentOver: number) => {
    setRecentProjects((prev) => {
      const next = [...prev];
      const [moved] = next.splice(idx, 1);
      next.splice(currentOver, 0, moved);
      try {
        localStorage.setItem(RECENT_KEY, JSON.stringify(next));
      } catch {
        // ignore
      }
      return next;
    });
  };

  const rememberRecent = (path: string) => setRecentProjects(saveRecentPath(path));
  return {
    recentProjects, recentThumbs, recentAnimData, hoveredPath, setHoveredPath,
    loadingHoverPath, hoverFrameIdx, handleRemoveRecent, handleClearRecents,
    ensureCover, rememberRecent, moveRecent
  };
}
