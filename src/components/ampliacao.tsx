"use client";

import { useEffect, useRef } from "react";
import { XIcon } from "lucide-react";

/**
 * Ampliação simples de uma imagem (pedido de 30/11: tocar na prévia não pode ser um toque sem efeito).
 * <dialog> nativo em modal: fecha no ×, no Esc e no toque fora da imagem. Sem <dialog> (iOS antes
 * do 15.4), não abre. O conteúdo só existe aberto.
 */
export function Ampliacao({ aberta, onFechar, rotulo, children }: { aberta: boolean; onFechar: () => void; rotulo: string; children: React.ReactNode }) {
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const d = ref.current;
    if (!d?.showModal) return;
    if (aberta && !d.open) d.showModal();
    if (!aberta && d.open) d.close();
  }, [aberta]);

  return (
    <dialog
      ref={ref}
      aria-label={rotulo}
      onClose={onFechar}
      onClick={(e) => e.target === e.currentTarget && onFechar()}
      className="m-auto max-h-[92svh] w-[min(92vw,560px)] overflow-hidden rounded-[22px] border-0 bg-muted p-0 shadow-xl backdrop:bg-primary/60"
    >
      {aberta && (
        <div className="relative">
          {children}
          <button
            type="button"
            onClick={onFechar}
            aria-label="Fechar"
            className="absolute top-2 right-2 grid size-11 place-items-center rounded-full bg-background/90 text-foreground outline-none focus-visible:ring-3 focus-visible:ring-ring/50"
          >
            <XIcon aria-hidden className="size-5" />
          </button>
        </div>
      )}
    </dialog>
  );
}
