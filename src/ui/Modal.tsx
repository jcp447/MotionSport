import { useEffect, useRef, type ReactNode } from "react";
import { X } from "lucide-react";
import type { Lang } from "../core/types";
export function Modal({
  title,
  lang,
  close,
  children,
  wide = false,
}: {
  title: string;
  lang: Lang;
  close: () => void;
  children: ReactNode;
  wide?: boolean;
}) {
  const node = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const d = node.current!;
    d.showModal();
    return () => d.close();
  }, []);
  return (
    <dialog
      ref={node}
      className={"ms-modal" + (wide ? " wide" : "")}
      aria-label={title}
      onCancel={(e) => {
        e.preventDefault();
        close();
      }}
      onClick={(e) => {
        if (e.target === node.current) close();
      }}
    >
      <div className="dialog-content">
        <div className="dialog-title">
          <h2>{title}</h2>
          <button
            className="icon-btn"
            onClick={close}
            aria-label={lang === "es" ? "Cerrar" : "Close"}
          >
            <X size={20} />
          </button>
        </div>
        {children}
      </div>
    </dialog>
  );
}
