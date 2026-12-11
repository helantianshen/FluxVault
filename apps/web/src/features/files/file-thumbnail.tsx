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

function Thumbnail({
  file,
  client: overrideClient,
}: {
  file: VaultFile;
  client?: ApiClient;
}) {
  const { client: activeClient } = useAuth();
  const client = overrideClient ?? activeClient;
  const element = useRef<HTMLSpanElement>(null);
  const [url, setURL] = useState("");
  useEffect(() => {
    const controller = new AbortController();
    let objectURL = "";
    const observer = new IntersectionObserver(([entry]) => {
      if (!entry.isIntersecting) return;
      observer.disconnect();
      void client
        .preview(file.id, "thumbnail", controller.signal)
        .then((blob) => {
          if (controller.signal.aborted) return;
          objectURL = URL.createObjectURL(blob);
          setURL(objectURL);
        })
        .catch(() => {
          /* 列表在预览不可用时保留文件图标 */
        });
    });
    if (element.current) observer.observe(element.current);
    return () => {
      observer.disconnect();
      controller.abort();
      if (objectURL) URL.revokeObjectURL(objectURL);
    };
  }, [client, file.id]);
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
