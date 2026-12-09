import { useEffect, useRef, useState } from "react";
import { Maximize2, RotateCw } from "lucide-react";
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
]);

function isVideoFile(file: VaultFile): boolean {
  return (
    file.content_type.startsWith("video/") ||
    /\.(mp4|webm|mov|m4v|ogg)$/i.test(file.name)
  );
}

function VideoPreview({
  file,
  client,
}: {
  file: VaultFile;
  client: ApiClient;
}) {
  const [url, setUrl] = useState<string | null>(null);
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(true);
  const [modalOpen, setModalOpen] = useState(false);

  useEffect(() => {
    const controller = new AbortController();
    let objectURL = "";
    setLoading(true);
    setError("");
    client
      .download(file.id, controller.signal)
      .then((blob) => {
        if (controller.signal.aborted) return;
        objectURL = URL.createObjectURL(blob);
        setUrl(objectURL);
        setLoading(false);
      })
      .catch((cause) => {
        if (controller.signal.aborted) return;
        setError(errorMessage(cause));
        setLoading(false);
      });
    return () => {
      controller.abort();
      if (objectURL) URL.revokeObjectURL(objectURL);
    };
  }, [client, file.id, file.updated_at]);

  if (loading) {
    return (
      <div className="detail-preview is-loading" aria-busy="true">
        <span>正在加载视频预览…</span>
      </div>
    );
  }
  if (error || !url) {
    return (
      <div className="detail-preview is-error">
        <span>{error || "无法加载视频"}</span>
      </div>
    );
  }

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

/** 对就绪文件按内容尝试预览，点击图片放大后可在弹窗内切换查看原图，视频支持直接播放 */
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
  const [lightboxOpen, setLightboxOpen] = useState(false);
  const [original, setOriginal] = useState(false);

  if (file.state !== "ready") return null;
  if (isVideoFile(file)) {
    return <VideoPreview file={file} client={client} />;
  }

  return (
    <>
      <PreviewContent
        key={`${file.id}:${file.updated_at}:detail:${attempt}`}
        file={file}
        client={client}
        original={false}
        onRetry={() => setAttempt((value) => value + 1)}
        onEnlarge={() => {
          setOriginal(false);
          setLightboxOpen(true);
        }}
      />
      <Dialog
        open={lightboxOpen}
        onOpenChange={(open) => {
          setLightboxOpen(open);
          if (!open) setOriginal(false);
        }}
        title={file.name}
        description={
          original
            ? "正在查看原图 · 滚轮缩放，按住拖动，双击重置"
            : "当前为缩略预览 · 滚轮缩放，按住拖动，双击重置"
        }
        className="image-lightbox-dialog"
      >
        {lightboxOpen && (
          <div className="image-lightbox">
            <PreviewContent
              key={`${file.id}:${file.updated_at}:lightbox:${original}:${attempt}`}
              file={file}
              client={client}
              original={original}
              enlarged
              onRetry={() => setAttempt((value) => value + 1)}
            />
            <div className="dialog-actions">
              <Button
                type="button"
                variant="secondary"
                onClick={() => setOriginal((prev) => !prev)}
              >
                {original ? "返回缩略预览" : "查看原图"}
              </Button>
              <Button type="button" onClick={() => setLightboxOpen(false)}>
                关闭
              </Button>
            </div>
          </div>
        )}
      </Dialog>
    </>
  );
}

/** 使用鉴权正文创建临时图片地址，离开详情或弹窗时取消请求并释放正文 */
function PreviewContent({
  file,
  client,
  original,
  enlarged = false,
  onRetry,
  onEnlarge,
}: {
  file: VaultFile;
  client: ApiClient;
  original: boolean;
  enlarged?: boolean;
  onRetry: () => void;
  onEnlarge?: () => void;
}) {
  const [url, setURL] = useState("");
  const [loaded, setLoaded] = useState(false);
  const [error, setError] = useState("");
  const [scale, setScale] = useState(1);
  const [offset, setOffset] = useState({ x: 0, y: 0 });
  const [dragging, setDragging] = useState(false);
  const dragStart = useRef<{
    x: number;
    y: number;
    ox: number;
    oy: number;
  } | null>(null);

  useEffect(() => {
    const controller = new AbortController();
    let objectURL = "";
    client
      .preview(file.id, original ? "original" : "detail", controller.signal)
      .then((blob) => {
        if (controller.signal.aborted) return;
        if (!imageTypes.has(blob.type))
          throw new Error("此格式暂不支持预览，请下载查看");
        objectURL = URL.createObjectURL(blob);
        setURL(objectURL);
      })
      .catch((cause: unknown) => {
        if (!controller.signal.aborted) {
          setError(
            !original && cause instanceof ApiError && cause.code === "not_found"
              ? "缩略预览需要更新 API 服务，请下载原图查看"
              : errorMessage(cause),
          );
        }
      });
    return () => {
      controller.abort();
      if (objectURL) URL.revokeObjectURL(objectURL);
    };
  }, [client, file.id, original]);

  return (
    <section
      className={`image-preview ${enlarged ? "is-enlarged" : ""}`}
      aria-label="图片预览"
      aria-busy={!loaded && !error}
    >
      {error ? (
        <div className="image-preview-message">
          <p role="alert">预览失败：{error}</p>
          <Button variant="secondary" onClick={onRetry}>
            <RotateCw />
            重试预览
          </Button>
        </div>
      ) : (
        <>
          {!loaded && (
            <p className="image-preview-message" role="status">
              {original ? "正在加载原图…" : "正在加载预览…"}
            </p>
          )}
          {url && (
            <div
              className={`image-preview-frame ${enlarged ? "image-lightbox-stage" : ""} ${dragging ? "is-dragging" : ""}`}
              onWheel={(event) => {
                if (!enlarged || !loaded) return;
                event.preventDefault();
                const factor = event.deltaY < 0 ? 1.15 : 1 / 1.15;
                setScale((prev) =>
                  Math.min(
                    8,
                    Math.max(0.5, Number((prev * factor).toFixed(3))),
                  ),
                );
              }}
              onPointerDown={(event) => {
                if (!enlarged || !loaded || event.button !== 0) return;
                event.preventDefault();
                event.currentTarget.setPointerCapture(event.pointerId);
                setDragging(true);
                dragStart.current = {
                  x: event.clientX,
                  y: event.clientY,
                  ox: offset.x,
                  oy: offset.y,
                };
              }}
              onPointerMove={(event) => {
                const start = dragStart.current;
                if (!start) return;
                setOffset({
                  x: start.ox + (event.clientX - start.x),
                  y: start.oy + (event.clientY - start.y),
                });
              }}
              onPointerUp={(event) => {
                if (dragStart.current) {
                  dragStart.current = null;
                  setDragging(false);
                  if (event.currentTarget.hasPointerCapture(event.pointerId)) {
                    event.currentTarget.releasePointerCapture(event.pointerId);
                  }
                }
              }}
              onPointerCancel={() => {
                dragStart.current = null;
                setDragging(false);
              }}
              onDoubleClick={() => {
                if (!enlarged || !loaded) return;
                if (scale !== 1 || offset.x !== 0 || offset.y !== 0) {
                  setScale(1);
                  setOffset({ x: 0, y: 0 });
                } else {
                  setScale(2);
                }
              }}
            >
              <img
                src={url}
                alt={file.name}
                hidden={!loaded}
                draggable={false}
                style={
                  enlarged
                    ? {
                        transform: `translate(${offset.x}px, ${offset.y}px) scale(${scale})`,
                      }
                    : undefined
                }
                className={
                  !enlarged && loaded && onEnlarge ? "is-clickable" : ""
                }
                onClick={() => {
                  if (!enlarged && loaded) onEnlarge?.();
                }}
                onLoad={() => setLoaded(true)}
                onError={() => setError("图片无法解码，请重试或下载查看")}
              />
              {enlarged && loaded && (
                <div className="image-zoom-toolbar">
                  <span>{Math.round(scale * 100)}%</span>
                  {(scale !== 1 || offset.x !== 0 || offset.y !== 0) && (
                    <button
                      type="button"
                      onClick={(event) => {
                        event.stopPropagation();
                        setScale(1);
                        setOffset({ x: 0, y: 0 });
                      }}
                    >
                      重置
                    </button>
                  )}
                </div>
              )}
              {!enlarged && loaded && onEnlarge && (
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
        </>
      )}
    </section>
  );
}
