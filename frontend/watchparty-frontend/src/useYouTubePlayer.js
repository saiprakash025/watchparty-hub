import { useEffect, useRef } from 'react';

let apiPromise;

const loadYouTubeApi = () => {
  apiPromise ||= new Promise((resolve, reject) => {
    if (window.YT?.Player) return resolve(window.YT);
    window.onYouTubeIframeAPIReady = () => resolve(window.YT);
    const script = document.createElement('script');
    script.src = 'https://www.youtube.com/iframe_api';
    script.onerror = () => {
      apiPromise = undefined;
      script.remove();
      reject(new Error('Could not load the YouTube player'));
    };
    document.head.appendChild(script);
  });
  return apiPromise;
};

// Mounts a YouTube player inside containerRef. playerRef is set once it is ready.
export function useYouTubePlayer(videoUrl, { onReady, onStateChange, onError }) {
  const containerRef = useRef(null);
  const playerRef = useRef(null);
  const handlers = useRef({});
  const videoId = videoUrl.match(/\/embed\/([\w-]{11})/)?.[1];

  useEffect(() => {
    handlers.current = { onReady, onStateChange, onError };
  });

  useEffect(() => {
    const container = containerRef.current;
    if (!videoId || !container) return;
    let player;
    let cancelled = false;

    loadYouTubeApi()
      .then((YT) => {
        if (cancelled) return;
        const mount = document.createElement('div');
        container.appendChild(mount);
        player = new YT.Player(mount, {
          videoId,
          width: '100%',
          height: '100%',
          playerVars: { origin: window.location.origin, playsinline: 1 },
          events: {
            onReady: () => {
              playerRef.current = player;
              handlers.current.onReady?.();
            },
            onStateChange: (e) => handlers.current.onStateChange?.(e.data)
          }
        });
      })
      .catch((err) => handlers.current.onError?.(err.message));

    return () => {
      cancelled = true;
      playerRef.current = null;
      player?.destroy();
      container.replaceChildren();
    };
  }, [videoId]);

  return { containerRef, playerRef };
}
