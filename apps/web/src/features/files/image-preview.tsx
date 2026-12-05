import { useEffect, useState } from "react";
import { RotateCw } from "lucide-react";
import { Button } from "../../components/ui/button";
import { useAuth } from "../auth/auth";
import { errorMessage } from "../../lib/utils";
import type { VaultFile } from "../../api/types";
import { ApiError } from "../../api/client";

const imageTypes = new Set([
  "image/jpeg",
  "image/png",
  "image/gif",
  "image/webp",
  "image/avif",
  "image/bmp",
]);

/** 对就绪文件按内容尝试预览，不以声明的 MIME 排除格式识别 */
export function ImagePreview({ file }: { file: VaultFile }) {
  const [attempt, setAttempt] = useState(0);
  const [original, setOriginal] = useState(false);
  if (file.state !== "ready") return null;
  return (
    <>
      <PreviewContent
        key={`${file.id}:${file.updated_at}:${original}:${attempt}`}
        file={file}
        original={original}
        onRetry={() => setAttempt((value) => value + 1)}
      />
      <Button
        type="button"
        variant="ghost"
        onClick={() => setOriginal(!original)}
      >
        {original ? "返回缩略预览" : "查看原图"}
      </Button>
    </>
  );
}

/** 使用鉴权正文创建临时图片地址，离开详情时取消请求并释放正文 */
function PreviewContent({
  file,
  original,
  onRetry,
}: {
  file: VaultFile;
  original: boolean;
  onRetry: () => void;
}) {
  const { client } = useAuth();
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
      className="image-preview"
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
            <img
              src={url}
              alt={file.name}
              hidden={!loaded}
              onLoad={() => setLoaded(true)}
              onError={() => setError("图片无法解码，请重试或下载查看")}
            />
          )}
        </>
      )}
    </section>
  );
}
