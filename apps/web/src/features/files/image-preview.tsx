import { useEffect, useState } from "react";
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

/** 对就绪文件按内容尝试预览，点击图片放大后可在弹窗内切换查看原图 */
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
          original ? "正在查看原图" : "当前为缩略预览，可切换查看原图"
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
            <div className="image-preview-frame">
              <img
                src={url}
                alt={file.name}
                hidden={!loaded}
                className={
                  !enlarged && loaded && onEnlarge ? "is-clickable" : ""
                }
                onClick={() => {
                  if (!enlarged && loaded) onEnlarge?.();
                }}
                onLoad={() => setLoaded(true)}
                onError={() => setError("图片无法解码，请重试或下载查看")}
              />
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
