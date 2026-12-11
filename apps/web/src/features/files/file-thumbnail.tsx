import { useEffect, useRef, useState } from "react";
import type { ApiClient } from "../../api/client";
import type { VaultFile } from "../../api/types";
import { useAuth } from "../auth/auth";
import { FileIcon } from "./file-presentation";

export function FileThumbnail({
  file,
  client,
}: {
  file: VaultFile;
  client?: ApiClient;
}) {
  if (
    file.state !== "ready" ||
    !(
      /^(image\/(jpeg|png|gif|webp|bmp|avif|svg\+xml|x-icon)|image\/x-ms-bmp)$/.test(
        file.content_type,
      ) || /\.(jpe?g|png|gif|webp|bmp|avif|svg|ico)$/i.test(file.name)
    )
  )
    return <FileIcon file={file} />;
  return (
    <Thumbnail
      key={`${file.id}:${file.updated_at}`}
      file={file}
      client={client}
    />
  );
}

const MAX_CONCURRENT_THUMBS = 3;
const MAX_THUMB_CACHE = 300;
const thumbCache = new WeakMap<ApiClient, Map<string, string>>();
const thumbQueue: Array<() => Promise<void>> = [];
let activeThumbs = 0;

function getThumbMap(client: ApiClient): Map<string, string> {
  let map = thumbCache.get(client);
  if (!map) {
    map = new Map();
    thumbCache.set(client, map);
  }
  return map;
}

function getCachedThumb(client: ApiClient, key: string): string | undefined {
  const map = getThumbMap(client);
  const hit = map.get(key);
  if (hit) {
    map.delete(key);
    map.set(key, hit);
  }
  return hit;
}

function setCachedThumb(client: ApiClient, key: string, url: string) {
  const map = getThumbMap(client);
  if (map.has(key)) map.delete(key);
  while (map.size >= MAX_THUMB_CACHE) {
    const oldest = map.keys().next().value;
    if (!oldest) break;
    const oldUrl = map.get(oldest);
    map.delete(oldest);
    if (oldUrl) URL.revokeObjectURL(oldUrl);
  }
  map.set(key, url);
}

function drainThumbQueue() {
  while (activeThumbs < MAX_CONCURRENT_THUMBS && thumbQueue.length > 0) {
    const task = thumbQueue.shift()!;
    activeThumbs += 1;
    void task().finally(() => {
      activeThumbs -= 1;
      drainThumbQueue();
    });
  }
}

function enqueueThumbTask(task: () => Promise<void>) {
  thumbQueue.push(task);
  drainThumbQueue();
}

function Thumbnail({
  file,
  client: overrideClient,
}: {
  file: VaultFile;
  client?: ApiClient;
}) {
  const { client: activeClient } = useAuth();
  const client = overrideClient ?? activeClient;
  const cacheKey = `${file.id}:${file.updated_at}`;
  const element = useRef<HTMLSpanElement>(null);
  const [url, setURL] = useState(() => getCachedThumb(client, cacheKey) ?? "");
  useEffect(() => {
    const cached = getCachedThumb(client, cacheKey);
    if (cached) {
      setURL(cached);
      return;
    }
    const controller = new AbortController();
    const observer = new IntersectionObserver(
      ([entry]) => {
        if (!entry.isIntersecting) return;
        observer.disconnect();
        enqueueThumbTask(async () => {
          if (controller.signal.aborted) return;
          const hit = getCachedThumb(client, cacheKey);
          if (hit) {
            setURL(hit);
            return;
          }
          try {
            const blob = await client.preview(
              file.id,
              "thumbnail",
              controller.signal,
            );
            if (controller.signal.aborted) return;
            const objectURL = URL.createObjectURL(blob);
            setCachedThumb(client, cacheKey, objectURL);
            setURL(objectURL);
          } catch {
            /* 列表在预览不可用时保留文件图标 */
          }
        });
      },
      { rootMargin: "160px" },
    );
    if (element.current) observer.observe(element.current);
    return () => {
      observer.disconnect();
      controller.abort();
    };
  }, [client, file.id, cacheKey]);
  return (
    <span ref={element} className="file-thumbnail" aria-hidden="true">
      {url ? (
        <img src={url} alt="" onError={() => setURL("")} />
      ) : (
        <FileIcon file={file} />
      )}
    </span>
  );
}
