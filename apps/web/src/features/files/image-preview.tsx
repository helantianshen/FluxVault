import { useCallback, useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import {
  Download,
  Expand,
  Maximize2,
  Minimize,
  RotateCcw,
  RotateCw,
  X,
  ZoomIn,
  ZoomOut,
} from "lucide-react";
import type { ApiClient } from "../../api/client";
import { ApiError } from "../../api/client";
import type { VaultFile } from "../../api/types";
import { Button } from "../../components/ui/button";
import { Dialog } from "../../components/ui/dialog";
import { errorMessage } from "../../lib/utils";
import { useAuth } from "../auth/auth";

const imageTypes = new Set([
  "image/jpeg",
  "image/png",
  "image/gif",
  "image/webp",
  "image/avif",
  "image/bmp",
  "image/svg+xml",
  "image/x-icon",
  "image/vnd.microsoft.icon",
]);

const TEXT_EXT =
  /\.(txt|md|markdown|json|jsonc|csv|tsv|log|xml|ya?ml|toml|ini|conf|cfg|env|js|mjs|cjs|ts|tsx|jsx|go|py|rb|rs|java|kt|c|h|cpp|hpp|cs|php|sh|bash|ps1|bat|sql|html?|css|scss|less|vue|svelte|srt|vtt|lrc)$/i;
const AUDIO_EXT = /\.(mp3|wav|ogg|oga|flac|m4a|aac|opus|weba)$/i;
const VIDEO_EXT = /\.(mp4|webm|mov|m4v|ogv|mkv)$/i;
const MAX_TEXT_BYTES = 2 * 1024 * 1024;
const TEXT_PREVIEW_CHARS = 200_000;

type PreviewKind = "video" | "audio" | "pdf" | "text" | "image";

function previewKind(file: VaultFile): PreviewKind {
  const type = file.content_type.toLowerCase();
  if (type.startsWith("video/") || VIDEO_EXT.test(file.name)) return "video";
  if (type.startsWith("audio/") || AUDIO_EXT.test(file.name)) return "audio";
  if (type === "application/pdf" || /\.pdf$/i.test(file.name)) return "pdf";
  if (
    type.startsWith("text/") ||
    type === "application/json" ||
    type === "application/xml" ||
    type === "application/x-yaml" ||
    type === "application/javascript" ||
    TEXT_EXT.test(file.name)
  )
    return "text";
  return "image";
}

/** 下载鉴权正文并生成临时地址，卸载时取消请求并释放 */
function useBlobURL(client: ApiClient, file: VaultFile, enabled = true) {
  const [state, setState] = useState<{
    url: string;
    blob: Blob | null;
    error: string;
    loading: boolean;
  }>({ url: "", blob: null, error: "", loading: true });
  useEffect(() => {
    if (!enabled) return;
    const controller = new AbortController();
    let objectURL = "";
    setState({ url: "", blob: null, error: "", loading: true });
    client
      .download(file.id, controller.signal)
      .then((blob) => {
        if (controller.signal.aborted) return;
        objectURL = URL.createObjectURL(blob);
        setState({ url: objectURL, blob, error: "", loading: false });
      })
      .catch((cause) => {
        if (controller.signal.aborted) return;
        setState({
          url: "",
          blob: null,
          error: errorMessage(cause),
          loading: false,
        });
      });
    return () => {
      controller.abort();
      if (objectURL) URL.revokeObjectURL(objectURL);
    };
  }, [client, file.id, file.updated_at, enabled]);
  return state;
}

function PreviewMessage({
  text,
  busy,
  onRetry,
}: {
  text: string;
  busy?: boolean;
  onRetry?: () => void;
}) {
  return (
    <section className="image-preview" aria-busy={busy}>
      <div className="image-preview-message">
        <p role={busy ? "status" : "alert"}>{text}</p>
        {onRetry && (
          <Button variant="secondary" onClick={onRetry}>
            <RotateCw />
            重试预览
          </Button>
        )}
      </div>
    </section>
  );
}

function VideoPreview({
  file,
  client,
}: {
  file: VaultFile;
  client: ApiClient;
}) {
  const { url, error, loading } = useBlobURL(client, file);
  const [modalOpen, setModalOpen] = useState(false);
  if (loading) return <PreviewMessage text="正在加载视频预览…" busy />;
  if (error || !url) return <PreviewMessage text={error || "无法加载视频"} />;
  return (
    <>
      <div className="detail-preview">
        <video
          controls
          playsInline
          preload="metadata"
          src={url}
          style={{
            width: "100%",
            maxHeight: 220,
            borderRadius: 8,
            background: "#000",
          }}
        />
        <button
          type="button"
          className="preview-enlarge"
          aria-label="放大播放视频"
          onClick={() => setModalOpen(true)}
        >
          <Maximize2 />
          放大播放
        </button>
      </div>
      <Dialog
        open={modalOpen}
        onOpenChange={setModalOpen}
        title={file.name}
        description="视频播放"
        className="image-lightbox-dialog"
      >
        {modalOpen && (
          <video
            controls
            autoPlay
            playsInline
            src={url}
            style={{
              width: "min(84vw, 920px)",
              maxHeight: "74vh",
              borderRadius: 8,
              background: "#000",
            }}
          />
        )}
      </Dialog>
    </>
  );
}

function AudioPreview({
  file,
  client,
}: {
  file: VaultFile;
  client: ApiClient;
}) {
  const { url, error, loading } = useBlobURL(client, file);
  if (loading) return <PreviewMessage text="正在加载音频…" busy />;
  if (error || !url) return <PreviewMessage text={error || "无法加载音频"} />;
  return (
    <div className="detail-preview">
      <audio controls preload="metadata" src={url} style={{ width: "100%" }} />
    </div>
  );
}

function PdfPreview({ file, client }: { file: VaultFile; client: ApiClient }) {
  const { url, error, loading } = useBlobURL(client, file);
  const [modalOpen, setModalOpen] = useState(false);
  if (loading) return <PreviewMessage text="正在加载 PDF…" busy />;
  if (error || !url) return <PreviewMessage text={error || "无法加载 PDF"} />;
  return (
    <>
      <div className="detail-preview">
        <iframe
          title={file.name}
          src={url}
          style={{
            width: "100%",
            height: 260,
            border: 0,
            borderRadius: 8,
            background: "#fff",
          }}
        />
        <button
          type="button"
          className="preview-enlarge"
          aria-label="放大查看 PDF"
          onClick={() => setModalOpen(true)}
        >
          <Maximize2 />
          放大查看
        </button>
      </div>
      <Dialog
        open={modalOpen}
        onOpenChange={setModalOpen}
        title={file.name}
        description="PDF 预览"
        className="image-lightbox-dialog"
      >
        {modalOpen && (
          <iframe
            title={file.name}
            src={url}
            style={{
              width: "min(88vw, 1000px)",
              height: "78vh",
              border: 0,
              borderRadius: 8,
              background: "#fff",
            }}
          />
        )}
      </Dialog>
    </>
  );
}

function TextPreview({ file, client }: { file: VaultFile; client: ApiClient }) {
  const tooLarge = file.size > MAX_TEXT_BYTES;
  const { blob, error, loading } = useBlobURL(client, file, !tooLarge);
  const [text, setText] = useState("");
  const [modalOpen, setModalOpen] = useState(false);
  useEffect(() => {
    if (!blob) return;
    let cancelled = false;
    void blob.text().then((value) => {
      if (!cancelled) setText(value.slice(0, TEXT_PREVIEW_CHARS));
    });
    return () => {
      cancelled = true;
    };
  }, [blob]);
  if (tooLarge)
    return <PreviewMessage text="文本超过 2 MiB，暂不在线预览，请下载查看" />;
  if (loading) return <PreviewMessage text="正在加载文本…" busy />;
  if (error) return <PreviewMessage text={error} />;
  return (
    <>
      <div className="detail-preview">
        <pre className="text-preview">{text || "（空文件）"}</pre>
        <button
          type="button"
          className="preview-enlarge"
          aria-label="放大查看文本"
          onClick={() => setModalOpen(true)}
        >
          <Maximize2 />
          放大查看
        </button>
      </div>
      <Dialog
        open={modalOpen}
        onOpenChange={setModalOpen}
        title={file.name}
        description="文本预览"
        className="image-lightbox-dialog"
      >
        {modalOpen && (
          <pre
            className="text-preview"
            style={{ width: "min(88vw, 1000px)", maxHeight: "74vh" }}
          >
            {text || "（空文件）"}
          </pre>
        )}
      </Dialog>
    </>
  );
}

/** 按文件类型选择预览方式：图片、视频、音频、PDF、文本 */
export function ImagePreview({
  file,
  client: overrideClient,
}: {
  file: VaultFile;
  client?: ApiClient;
}) {
  const { client: activeClient } = useAuth();
  const client = overrideClient ?? activeClient;
  const [attempt, setAttempt] = useState(0);
  const [viewerOpen, setViewerOpen] = useState(false);

  if (file.state !== "ready") return null;
  const kind = previewKind(file);
  if (kind === "video") return <VideoPreview file={file} client={client} />;
  if (kind === "audio") return <AudioPreview file={file} client={client} />;
  if (kind === "pdf") return <PdfPreview file={file} client={client} />;
  if (kind === "text") return <TextPreview file={file} client={client} />;

  return (
    <>
      <ThumbPreview
        key={`${file.id}:${file.updated_at}:${attempt}`}
        file={file}
        client={client}
        onRetry={() => setAttempt((value) => value + 1)}
        onEnlarge={() => setViewerOpen(true)}
      />
      {viewerOpen && (
        <ImageViewer
          file={file}
          client={client}
          onClose={() => setViewerOpen(false)}
        />
      )}
    </>
  );
}

/** 详情栏内的缩略预览，点击打开全屏查看器 */
function ThumbPreview({
  file,
  client,
  onRetry,
  onEnlarge,
}: {
  file: VaultFile;
  client: ApiClient;
  onRetry: () => void;
  onEnlarge: () => void;
}) {
  const [url, setURL] = useState("");
  const [loaded, setLoaded] = useState(false);
  const [error, setError] = useState("");

  useEffect(() => {
    const controller = new AbortController();
    let objectURL = "";
    client
      .preview(file.id, "detail", controller.signal)
      .then((blob) => {
        if (controller.signal.aborted) return;
        if (!imageTypes.has(blob.type))
          throw new Error("此格式暂不支持在线预览，请下载查看");
        objectURL = URL.createObjectURL(blob);
        setURL(objectURL);
      })
      .catch((cause: unknown) => {
        if (controller.signal.aborted) return;
        setError(
          cause instanceof ApiError && cause.code === "not_found"
            ? "缩略预览需要更新 API 服务，请下载原图查看"
            : errorMessage(cause),
        );
      });
    return () => {
      controller.abort();
      if (objectURL) URL.revokeObjectURL(objectURL);
    };
  }, [client, file.id]);

  if (error)
    return <PreviewMessage text={`预览失败：${error}`} onRetry={onRetry} />;

  return (
    <section
      className="image-preview"
      aria-label="图片预览"
      aria-busy={!loaded}
    >
      {!loaded && (
        <p className="image-preview-message" role="status">
          正在加载预览…
        </p>
      )}
      {url && (
        <div className="image-preview-frame">
          <img
            src={url}
            alt={file.name}
            hidden={!loaded}
            draggable={false}
            className={loaded ? "is-clickable" : ""}
            onClick={() => loaded && onEnlarge()}
            onLoad={() => setLoaded(true)}
            onError={() => setError("图片无法解码，请重试或下载查看")}
          />
          {loaded && (
            <button
              type="button"
              className="image-zoom-hint"
              aria-label="放大预览"
              onClick={onEnlarge}
            >
              <Maximize2 />
              点击放大
            </button>
          )}
        </div>
      )}
    </section>
  );
}

/** 全屏图片查看器：缩放、拖拽、旋转、全屏、原图切换 */
function ImageViewer({
  file,
  client,
  onClose,
}: {
  file: VaultFile;
  client: ApiClient;
  onClose: () => void;
}) {
  const rootRef = useRef<HTMLDivElement>(null);
  const stageRef = useRef<HTMLDivElement>(null);
  const [original, setOriginal] = useState(false);
  const [url, setURL] = useState("");
  const [loaded, setLoaded] = useState(false);
  const [error, setError] = useState("");
  const [view, setView] = useState({ scale: 1, x: 0, y: 0 });
  const [rotate, setRotate] = useState(0);
  const [dragging, setDragging] = useState(false);
  const [fullscreen, setFullscreen] = useState(false);
  const dragStart = useRef<{
    x: number;
    y: number;
    ox: number;
    oy: number;
  } | null>(null);
  const backdropDownRef = useRef(false);

  useEffect(() => {
    const controller = new AbortController();
    let objectURL = "";
    setLoaded(false);
    setError("");
    setURL("");
    client
      .preview(file.id, original ? "original" : "detail", controller.signal)
      .then((blob) => {
        if (controller.signal.aborted) return;
        if (!imageTypes.has(blob.type))
          throw new Error("此格式暂不支持在线预览，请下载查看");
        objectURL = URL.createObjectURL(blob);
        setURL(objectURL);
      })
      .catch((cause: unknown) => {
        if (!controller.signal.aborted) setError(errorMessage(cause));
      });
    return () => {
      controller.abort();
      if (objectURL) URL.revokeObjectURL(objectURL);
    };
  }, [client, file.id, original]);

  const reset = useCallback(() => {
    setRotate(0);
    setView({ scale: 1, x: 0, y: 0 });
  }, []);
  const zoom = useCallback(
    (factor: number, clientX?: number, clientY?: number) => {
      setView((prev) => {
        const nextScale = Math.min(
          10,
          Math.max(0.2, Number((prev.scale * factor).toFixed(3))),
        );
        if (nextScale === prev.scale) return prev;
        const ratio = nextScale / prev.scale;
        const rect = stageRef.current?.getBoundingClientRect();
        if (!rect || clientX === undefined || clientY === undefined) {
          return { scale: nextScale, x: prev.x * ratio, y: prev.y * ratio };
        }
        const dx = clientX - (rect.left + rect.width / 2);
        const dy = clientY - (rect.top + rect.height / 2);
        return {
          scale: nextScale,
          x: dx - ratio * (dx - prev.x),
          y: dy - ratio * (dy - prev.y),
        };
      });
    },
    [],
  );

  const toggleFullscreen = useCallback(() => {
    const el = rootRef.current as
      | (HTMLDivElement & {
          webkitRequestFullscreen?: () => Promise<void> | void;
        })
      | null;
    if (!el) return;
    const doc = document as Document & {
      webkitFullscreenElement?: Element;
      webkitExitFullscreen?: () => Promise<void> | void;
    };
    const nativeFs = Boolean(
      document.fullscreenElement || doc.webkitFullscreenElement,
    );
    if (nativeFs) {
      if (document.exitFullscreen) {
        void document.exitFullscreen().catch(() => {});
      } else {
        doc.webkitExitFullscreen?.();
      }
      setFullscreen(false);
      return;
    }
    if (fullscreen) {
      setFullscreen(false);
      return;
    }
    setFullscreen(true);
    if (el.requestFullscreen) {
      void el.requestFullscreen().catch(() => {});
    } else {
      el.webkitRequestFullscreen?.();
    }
  }, [fullscreen]);

  useEffect(() => {
    const doc = document as Document & { webkitFullscreenElement?: Element };
    const onFs = () =>
      setFullscreen(
        Boolean(document.fullscreenElement || doc.webkitFullscreenElement),
      );
    document.addEventListener("fullscreenchange", onFs);
    document.addEventListener("webkitfullscreenchange", onFs);
    return () => {
      document.removeEventListener("fullscreenchange", onFs);
      document.removeEventListener("webkitfullscreenchange", onFs);
    };
  }, []);

  useEffect(() => {
    const prev = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        if (fullscreen) {
          toggleFullscreen();
        } else {
          onClose();
        }
      } else if (event.key === "+" || event.key === "=") zoom(1.2);
      else if (event.key === "-") zoom(1 / 1.2);
      else if (event.key === "0") reset();
      else if (event.key.toLowerCase() === "r")
        setRotate((r) => r + (event.shiftKey ? -90 : 90));
    };
    window.addEventListener("keydown", onKey);
    rootRef.current?.focus();
    return () => {
      document.body.style.overflow = prev;
      window.removeEventListener("keydown", onKey);
      if (document.fullscreenElement) void document.exitFullscreen();
    };
  }, [onClose, zoom, reset, fullscreen, toggleFullscreen]);

  async function downloadOriginal() {
    try {
      const blob = await client.download(file.id);
      const href = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = href;
      a.download = file.name;
      a.click();
      setTimeout(() => URL.revokeObjectURL(href), 1500);
    } catch (cause) {
      setError(errorMessage(cause));
    }
  }

  return createPortal(
    <div
      ref={rootRef}
      className={fullscreen ? "fv-viewer is-fullscreen" : "fv-viewer"}
      role="dialog"
      aria-modal="true"
      aria-label={`查看图片 ${file.name}`}
      tabIndex={-1}
    >
      <div className="fv-viewer-top">
        <span className="fv-viewer-title" title={file.name}>
          {file.name}
          <small>{original ? "原图" : "预览图"}</small>
        </span>
        <div className="fv-viewer-top-actions">
          <button type="button" onClick={() => setOriginal((v) => !v)}>
            {original ? "查看预览图" : "查看原图"}
          </button>
          <button
            type="button"
            aria-label="下载原图"
            title="下载原图"
            onClick={() => void downloadOriginal()}
          >
            <Download />
          </button>
          <button
            type="button"
            aria-label="关闭"
            title="关闭（Esc）"
            onClick={onClose}
          >
            <X />
          </button>
        </div>
      </div>

      <div
        ref={stageRef}
        className={`fv-viewer-stage ${dragging ? "is-dragging" : ""}`}
        onClick={(event) => {
          const fromBackdrop = backdropDownRef.current;
          backdropDownRef.current = false;
          if (fromBackdrop && event.target === event.currentTarget) onClose();
        }}
        onWheel={(event) => {
          if (!loaded) return;
          zoom(
            event.deltaY < 0 ? 1.15 : 1 / 1.15,
            event.clientX,
            event.clientY,
          );
        }}
        onPointerDown={(event) => {
          backdropDownRef.current = event.target === event.currentTarget;
          if (!loaded || event.button !== 0) return;
          if (event.target === event.currentTarget) return;
          event.preventDefault();
          event.currentTarget.setPointerCapture(event.pointerId);
          setDragging(true);
          dragStart.current = {
            x: event.clientX,
            y: event.clientY,
            ox: view.x,
            oy: view.y,
          };
        }}
        onPointerMove={(event) => {
          const start = dragStart.current;
          if (!start) return;
          setView((prev) => ({
            ...prev,
            x: start.ox + (event.clientX - start.x),
            y: start.oy + (event.clientY - start.y),
          }));
        }}
        onPointerUp={(event) => {
          if (!dragStart.current) return;
          dragStart.current = null;
          setDragging(false);
          if (event.currentTarget.hasPointerCapture(event.pointerId))
            event.currentTarget.releasePointerCapture(event.pointerId);
        }}
        onPointerCancel={() => {
          dragStart.current = null;
          setDragging(false);
        }}
        onDoubleClick={(event) => {
          if (!loaded) return;
          if (view.scale !== 1 || view.x || view.y || rotate % 360) reset();
          else zoom(2, event.clientX, event.clientY);
        }}
      >
        {error ? (
          <p className="fv-viewer-message" role="alert">
            {error}
          </p>
        ) : (
          <>
            {!loaded && (
              <p className="fv-viewer-message" role="status">
                {original ? "正在加载原图…" : "正在加载预览…"}
              </p>
            )}
            {url && (
              <img
                src={url}
                alt={file.name}
                hidden={!loaded}
                draggable={false}
                onLoad={() => setLoaded(true)}
                onError={() => setError("图片无法解码，请尝试下载原图查看")}
                style={{
                  transform: `translate(${view.x}px, ${view.y}px) rotate(${rotate}deg) scale(${view.scale})`,
                  transition: dragging ? "none" : "transform 0.18s ease",
                }}
              />
            )}
          </>
        )}
      </div>

      <div className="fv-viewer-toolbar" role="toolbar" aria-label="图片操作">
        <button
          type="button"
          aria-label="缩小"
          title="缩小（-）"
          onClick={() => zoom(1 / 1.25)}
        >
          <ZoomOut />
        </button>
        <span className="fv-viewer-zoom" title="双击图片或按 0 重置">
          {Math.round(view.scale * 100)}%
        </span>
        <button
          type="button"
          aria-label="放大"
          title="放大（+）"
          onClick={() => zoom(1.25)}
        >
          <ZoomIn />
        </button>
        <span className="fv-viewer-sep" aria-hidden="true" />
        <button
          type="button"
          aria-label={fullscreen ? "退出全屏" : "全屏"}
          title={fullscreen ? "退出全屏" : "全屏"}
          onClick={toggleFullscreen}
        >
          {fullscreen ? <Minimize /> : <Expand />}
        </button>
        <button
          type="button"
          aria-label="向左旋转"
          title="向左旋转（Shift+R）"
          onClick={() => setRotate((r) => r - 90)}
        >
          <RotateCcw />
        </button>
        <button
          type="button"
          aria-label="向右旋转"
          title="向右旋转（R）"
          onClick={() => setRotate((r) => r + 90)}
        >
          <RotateCw />
        </button>
        <span className="fv-viewer-sep" aria-hidden="true" />
        <button
          type="button"
          className="fv-viewer-text-btn"
          onClick={reset}
          title="重置（0）"
        >
          重置
        </button>
      </div>
    </div>,
    document.body,
  );
}
