import * as Primitive from "@radix-ui/react-dialog";
import { X } from "lucide-react";
import type { ReactNode } from "react";
export function Dialog({
  open,
  onOpenChange,
  title,
  description,
  children,
  className = "",
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  title: string;
  description: string;
  children: ReactNode;
  className?: string;
}) {
  return (
    <Primitive.Root open={open} onOpenChange={onOpenChange}>
      <Primitive.Portal>
        <Primitive.Overlay className="dialog-overlay" />
        <Primitive.Content
          className={`dialog-content ${className}`}
          onInteractOutside={(event) => {
            // 全屏图片查看器叠在弹窗之上，与其交互不应关闭底层弹窗
            const target = event.target as Element | null;
            if (target?.closest?.(".fv-viewer")) event.preventDefault();
          }}
          onEscapeKeyDown={(event) => {
            if (document.querySelector(".fv-viewer")) event.preventDefault();
          }}
        >
          <div className="dialog-heading">
            <div>
              <Primitive.Title>{title}</Primitive.Title>
              <Primitive.Description>{description}</Primitive.Description>
            </div>
            <Primitive.Close className="icon-button" aria-label="关闭窗口">
              <X />
            </Primitive.Close>
          </div>
          {children}
        </Primitive.Content>
      </Primitive.Portal>
    </Primitive.Root>
  );
}
