"use client";

import { useRef, useState } from "react";
import Image from "next/image";
import { CheckIcon, FileIcon, UploadIcon } from "lucide-react";

import { Ampliacao } from "@/components/ampliacao";
import { MEDIDAS, type Cor, type Modelo } from "@/components/arara";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { areaDe, type Area, type InfoArte, type Lado, type Tecnica } from "@/lib/estampa";
import { carregar } from "@/lib/estampa-cliente";
import { cn } from "@/lib/utils";

// Posições do nicho (README-estampa-2.md, 3); as chaves são as de manifest.pecas[].areas[lado].
// "Esquerdo" é o lado de quem veste.
export const NOME: Record<string, string> = {
  "peito-esquerdo": "Peito esquerdo",
  "peito-direito": "Peito direito",
  "centro-peito": "Centro do peito",
  "frente-inteira": "Frente inteira",
  nuca: "Nuca",
  "costas-em-cima": "Costas em cima",
  "costas-inteira": "Costas inteira",
  "manga-esquerda": "Manga esquerda",
  "manga-direita": "Manga direita",
};
export const GRUPOS: [string, string[]][] = [
  ["Frente", ["peito-esquerdo", "peito-direito", "centro-peito", "frente-inteira"]],
  ["Costas", ["nuca", "costas-em-cima", "costas-inteira"]],
  ["Mangas", ["manga-esquerda", "manga-direita"]],
];

// URL local (blob:), só no navegador; pixels: imagens não vetoriais; semPrevia: PDF ou formato que o
// navegador não abre (HEIC no Android, por ex.): vai pelo nome, e a prévia mostra o marcador.
export type Arte = { arquivo: File; url: string; pixels?: [number, number]; semPrevia?: boolean };
// depois: "Envio a arte depois pelo WhatsApp" (pedido de 30/11).
export type Posicao = { chave: string; arte?: Arte; manterFundo?: boolean; depois?: boolean };

export const medidaDe = (chave: string) => {
  const m = MEDIDAS[chave];
  if (!m) return "";
  const [l, a] = m.map((n) => n.toLocaleString("pt-BR"));
  // Frente e costas inteiras vão até o máximo da Whim, uma folha A3 (briefing de 16/11).
  return m[0] === 29.7 && m[1] === 42 ? `até A3 (${l} × ${a} cm)` : `até ≈ ${l} × ${a} cm`;
};
export const temPosicao = (modelo: Modelo, chave: string) => !!(areaDe(modelo, "frente", chave) ?? areaDe(modelo, "costas", chave));
export const ladoDe = (chave: string): Lado => (GRUPOS[1][1].includes(chave) ? "costas" : "frente");
export const pecas = (n: number) => `${n} ${n === 1 ? "peça" : "peças"}`;
export const juntar = (itens: string[]) => (itens.length > 1 ? `${itens.slice(0, -1).join(", ")} e ${itens.at(-1)}` : (itens[0] ?? ""));

/** Posições que saem ao marcar `chave` (as que se sobrepõem a ela). Mangas são independentes. */
export function conflitos(chave: string) {
  const frente = GRUPOS[0][1];
  if (chave === "centro-peito" || chave === "frente-inteira") return frente.filter((k) => k !== chave);
  if (chave.startsWith("peito")) return ["centro-peito", "frente-inteira"];
  if (chave === "costas-em-cima") return ["costas-inteira"];
  if (chave === "costas-inteira") return ["costas-em-cima"];
  return [];
}

const areasDoLado = (modelo: Modelo, lado: Lado) => Object.entries((modelo.areas as object as Record<Lado, Record<string, Area>>)[lado]);

/**
 * Área tocada no ponto (px, py) do quadro 900x1200: a menor que contém o ponto ou, perto
 * das bordas, a mais próxima até `tol` (é o que dá 44 px de alvo às áreas pequenas).
 */
function areaNoPonto(areas: [string, Area][], px: number, py: number, tol: number) {
  let melhor: string | null = null, md = Infinity, ma = Infinity;
  for (const [k, [x, y, w, h, ang = 0]] of areas) {
    const t = (ang * Math.PI) / 180, hw = (w * 900) / 2, hh = (h * 1200) / 2;
    const dx = px - (x * 900 + hw), dy = py - (y * 1200 + hh);
    const lx = dx * Math.cos(t) + dy * Math.sin(t), ly = -dx * Math.sin(t) + dy * Math.cos(t);
    const d = Math.hypot(Math.max(0, Math.abs(lx) - hw), Math.max(0, Math.abs(ly) - hh));
    if (d < md - 0.5 || (d <= md + 0.5 && hw * hh < ma)) [melhor, md, ma] = [k, d, hw * hh];
  }
  return md <= tol ? melhor : null;
}

const escura = (hex: string) => {
  const [r, g, b] = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255);
  return 0.2126 * r + 0.7152 * g + 0.0722 * b < 0.3;
};

type Escolha = { modelo: Modelo; numeros: Map<string, number>; onAlternar: (chave: string, lado: Lado) => void };

/**
 * Onde vai a estampa: Frente embaixo da camiseta da frente e Costas embaixo da das costas, com
 * uma linha vertical entre as duas colunas; Mangas embaixo, ocupando as duas.
 */
export function EscolhaPosicoes({ cor, ...props }: Escolha & { cor: Cor }) {
  const [frente, costas, mangas] = GRUPOS;
  return (
    <div className="max-w-[440px]">
      <div className="grid grid-cols-2 divide-x divide-primary/12">
        {([["frente", frente], ["costas", costas]] as const).map(([lado, grupo], i) => (
          <div key={lado} className={cn("min-w-0", i ? "pl-3" : "pr-3")}>
            <MapaLado lado={lado} cor={cor} {...props} />
            <GrupoPosicoes grupo={grupo} className="mt-2.5 max-[600px]:mt-0" {...props} />
          </div>
        ))}
      </div>
      <GrupoPosicoes grupo={mangas} colunas className="mt-3" {...props} />
    </div>
  );
}

/**
 * Mapa clicável de um lado: a peça na cor escolhida com as áreas tracejadas por cima.
 * Tocar marca/desmarca; marcada fica com contorno turquesa e o número. Cada área é um botão
 * (teclado e leitor de tela); o toque passa pelo mapa, que acha a área pelo ponto.
 */
function MapaLado({ lado, cor, modelo, numeros, onAlternar }: Escolha & { lado: Lado; cor: Cor }) {
  // Maiores primeiro: as pequenas ficam por cima.
  const areas = areasDoLado(modelo, lado).sort(([, a], [, b]) => b[2] * b[3] - a[2] * a[3]);
  return (
    <div
      data-mapa={lado}
      // Celular: sem o mapa (a vitrine presa no alto já mostra a peça); ficam as caixas.
      className="relative cursor-pointer touch-manipulation overflow-hidden rounded-xl bg-muted max-[600px]:hidden"
      onClick={(e) => {
        if (e.detail === 0) return; // teclado: o próprio botão trata
        const r = e.currentTarget.getBoundingClientRect();
        const k = areaNoPonto(areas, ((e.clientX - r.left) / r.width) * 900, ((e.clientY - r.top) / r.height) * 1200, (22 * 900) / r.width);
        if (k) onAlternar(k, lado);
      }}
    >
      <Image
        src={`${modelo.coresPasta}${cor.pasta}/${lado}.webp`}
        alt=""
        width={900}
        height={1200}
        sizes="210px"
        draggable={false}
        className="h-auto w-full select-none"
      />
      {areas.map(([k, a]) => {
        const n = numeros.get(k);
        return (
          <button
            key={k}
            type="button"
            aria-pressed={n !== undefined}
            // Com o número que aparece na área (o nome acessível contém o que se vê).
            aria-label={`${n !== undefined ? `${n}. ` : ""}${k.startsWith("manga") ? `${NOME[k]}, vista ${lado === "frente" ? "de frente" : "das costas"}` : NOME[k]}`}
            onClick={() => onAlternar(k, lado)}
            className={cn(
              "pointer-events-none absolute rounded-[3px] outline-none focus-visible:ring-3 focus-visible:ring-ring",
              n !== undefined
                ? "border-2 border-accent"
                : cn("border border-dashed", escura(cor.hex) ? "border-primary-foreground/75" : "border-primary/55")
            )}
            // Geometria vem do manifesto (posição e ângulo da área), não é estilo.
            style={{ left: `${a[0] * 100}%`, top: `${a[1] * 100}%`, width: `${a[2] * 100}%`, height: `${a[3] * 100}%`, rotate: a[4] ? `${a[4]}deg` : undefined }}
          >
            {n !== undefined && (
              <span
                aria-hidden
                className="absolute top-1/2 left-1/2 grid size-[18px] -translate-1/2 place-items-center rounded-full bg-accent text-[10px] font-bold text-primary"
                style={{ rotate: a[4] ? `${-a[4]}deg` : undefined }}
              >
                {n}
              </span>
            )}
          </button>
        );
      })}
    </div>
  );
}

/** A mesma escolha em caixas de marcar, com o nome do grupo (Frente, Costas ou Mangas) em cima. */
function GrupoPosicoes({
  grupo: [nome, chaves],
  colunas,
  className,
  modelo,
  numeros,
  onAlternar,
}: Escolha & { grupo: [string, string[]]; colunas?: boolean; className?: string }) {
  const existem = chaves.filter((k) => temPosicao(modelo, k));
  if (!existem.length) return null;
  return (
    <fieldset className={cn("min-w-0", className)}>
      <legend className="text-[13px] font-semibold">{nome}</legend>
      {/* Mangas em duas colunas, alinhadas com Frente e Costas em cima. */}
      <div className={cn("grid", colunas && "grid-cols-2")}>
        {existem.map((k) => (
          <label key={k} className={cn("flex min-h-11 cursor-pointer items-center gap-2.5 text-[13px] leading-tight", colunas && "odd:pr-3 even:pl-3")}>
            <Checkbox checked={numeros.has(k)} onCheckedChange={() => onAlternar(k, ladoDe(k))} className="size-5 shrink-0" />
            {NOME[k]}
          </label>
        ))}
      </div>
    </fieldset>
  );
}

/** Nome do arquivo cortado no meio: o começo some com "…" e o fim (com a extensão) fica. */
export function NomeArquivo({ nome, className }: { nome: string; className?: string }) {
  const ponto = nome.lastIndexOf(".");
  const corte = Math.max(0, (ponto > 0 ? ponto : nome.length) - 3);
  return (
    <span title={nome} className={cn("flex min-w-0", className)}>
      <span className="truncate">{nome.slice(0, corte)}</span>
      <span className="shrink-0">{nome.slice(corte)}</span>
    </span>
  );
}

// Qualquer imagem ou PDF (pedido de 30/11): com tipos exatos, o Android abria o gerenciador de
// arquivos em vez da galeria. O que não abrir como imagem entra sem prévia.
const ARTE_ACEITA = "image/*,.pdf";
const ARTE_MAX = 10 * 1024 * 1024;
// Abaixo disso (lado maior) a imagem não aguenta impressão nem num peito de 10 cm (~150 dpi).
const PIXELS_MIN = 600;
const PEQUENAS = ["peito-esquerdo", "peito-direito", "nuca", "manga-esquerda", "manga-direita"];

/** Uma posição marcada: número, nome, medida, anexo próprio, "usar a mesma arte de" e dicas. */
export function LinhaPosicao({
  numero,
  posicao,
  area,
  info,
  tecnica,
  outras,
  onArte,
  onManterFundo,
  onDepois,
  onVerDTF,
}: {
  numero: number;
  posicao: Posicao;
  area?: Area;
  info?: InfoArte;
  tecnica: Tecnica;
  outras: { numero: number; posicao: Posicao }[]; // linhas com arte, para copiar
  onArte: (arte?: Arte, manterFundo?: boolean) => void;
  onManterFundo: (manter: boolean) => void;
  onDepois: (depois: boolean) => void;
  onVerDTF: () => void;
}) {
  const inputRef = useRef<HTMLInputElement>(null);
  const [erro, setErro] = useState("");
  const [sobre, setSobre] = useState(false);
  const [ampliada, setAmpliada] = useState(false);
  const { chave, arte } = posicao;
  const nome = NOME[chave];
  const manga = chave.startsWith("manga");

  function escolher(f?: File) {
    if (!f) return;
    const pdf = f.type === "application/pdf" || /\.pdf$/i.test(f.name);
    // Tipo vazio (alguns Android): tenta abrir como imagem.
    if (!pdf && f.type && !f.type.startsWith("image/")) return setErro("Use uma imagem (PNG, JPG, SVG…) ou um PDF.");
    if (f.size > ARTE_MAX) return setErro("A arte passa de 10 MB. Mande o arquivo direto pelo WhatsApp.");
    setErro("");
    const url = URL.createObjectURL(f);
    if (pdf) return onArte({ arquivo: f, url, semPrevia: true });
    // O que não abrir como imagem (HEIC no Chrome, arquivo corrompido) entra sem prévia, pelo nome.
    carregar(url).then(
      (img) => onArte({ arquivo: f, url, pixels: f.type === "image/svg+xml" ? undefined : [img.naturalWidth, img.naturalHeight] }),
      () => onArte({ arquivo: f, url, semPrevia: true })
    );
  }
  const input = (
    <input
      ref={inputRef}
      id={`arte-${chave}`}
      type="file"
      accept={ARTE_ACEITA}
      aria-label={`Arte de ${nome.toLowerCase()}`}
      className="sr-only"
      onChange={(e) => {
        escolher(e.target.files?.[0]);
        e.target.value = "";
      }}
    />
  );

  // Traço fino na escala da área (px do quadro de 900): arte encaixada em contain.
  const largura = area && info ? Math.min(area[2] * 900, area[3] * 1200 * info.proporcao) * (manga ? 0.85 : 1) : 0;
  const fino = info !== undefined && info.traco * largura < 2;

  return (
    <li data-posicao={chave} className="grid grid-cols-[26px_minmax(0,1fr)] gap-x-3">
      <span aria-hidden className="grid size-[26px] place-items-center rounded-full bg-accent text-xs font-bold text-primary">
        {numero}
      </span>
      <div className="min-w-0">
        <div className="flex flex-wrap items-baseline justify-between gap-x-2">
          <p className="font-medium">
            <span className="sr-only">{numero}. </span>
            {nome}
          </p>
          <p className="text-xs text-muted-foreground">{medidaDe(chave)}</p>
        </div>

        {arte ? (
          <>
            <div className="mt-2 grid grid-cols-[44px_minmax(0,1fr)] items-center gap-2.5">
              {arte.semPrevia ? (
                <span className="grid size-11 place-items-center rounded-lg bg-muted text-muted-foreground">
                  <FileIcon aria-hidden className="size-5" />
                </span>
              ) : (
                <button
                  type="button"
                  onClick={() => setAmpliada(true)}
                  aria-label={`Ampliar arte de ${nome.toLowerCase()}`}
                  className="size-11 cursor-zoom-in rounded-lg bg-muted outline-none focus-visible:ring-3 focus-visible:ring-ring/50"
                >
                  <Image src={arte.url} alt="" width={44} height={44} unoptimized className="size-11 rounded-lg object-contain" />
                </button>
              )}
              <NomeArquivo nome={arte.arquivo.name} className="text-sm" />
            </div>
            {arte.semPrevia && (
              <p className="mt-2 rounded-[12px] bg-muted px-3 py-2.5 text-[13px]">
                Esse arquivo não aparece na prévia. Anexe ele na conversa do WhatsApp.
              </p>
            )}
            {!arte.semPrevia && (
              <Ampliacao aberta={ampliada} onFechar={() => setAmpliada(false)} rotulo={`Arte de ${nome.toLowerCase()}`}>
                <Image
                  src={arte.url}
                  alt={`Arte de ${nome.toLowerCase()}: ${arte.arquivo.name}`}
                  width={1000}
                  height={1000}
                  unoptimized
                  className="h-auto max-h-[86svh] w-full object-contain p-6"
                />
              </Ampliacao>
            )}
            <div className="mt-2 grid grid-cols-2 gap-2">
              <Button variant="outline" onClick={() => inputRef.current?.click()} aria-label={`Trocar arte de ${nome.toLowerCase()}`} className="min-h-11">
                Trocar
              </Button>
              <Button variant="ghost" onClick={() => onArte(undefined)} aria-label={`Remover arte de ${nome.toLowerCase()}`} className="min-h-11">
                Remover
              </Button>
            </div>
            {input}
          </>
        ) : posicao.depois ? (
          <p className="mt-2 flex min-h-16 items-center gap-2 rounded-[14px] bg-muted px-3 py-2.5 text-[13px]">
            <CheckIcon aria-hidden className="size-4 shrink-0 text-accent" strokeWidth={3} />
            Combinado: você manda a arte na conversa do WhatsApp.
          </p>
        ) : (
          <label
            htmlFor={`arte-${chave}`}
            onDragOver={(e) => {
              e.preventDefault();
              setSobre(true);
            }}
            onDragLeave={() => setSobre(false)}
            onDrop={(e) => {
              e.preventDefault();
              setSobre(false);
              escolher(e.dataTransfer.files[0]);
            }}
            className={cn(
              "mt-2 flex min-h-16 cursor-pointer items-center justify-center gap-2 rounded-[14px] border border-dashed border-primary/25 px-3 py-2.5 text-center text-[13px] text-muted-foreground has-focus-visible:ring-3 has-focus-visible:ring-ring/50",
              sobre && "border-accent bg-accent/10"
            )}
          >
            <UploadIcon aria-hidden className="size-4 shrink-0" />
            <span className="pointer-coarse:hidden">Arraste a arte ou clique para escolher</span>
            <span className="hidden pointer-coarse:inline">Toque para escolher a arte</span>
            <span className="sr-only">de {nome.toLowerCase()}</span>
            {input}
          </label>
        )}
        {erro && (
          <p role="alert" className="mt-1.5 text-[13px] text-destructive">
            {erro}
          </p>
        )}
        {/* Quem não tem o arquivo no celular segue sem travar (pedido de 30/11). */}
        {!arte && (
          <label className="mt-1 flex min-h-11 cursor-pointer items-center gap-2.5 text-[13px]">
            <Checkbox checked={!!posicao.depois} onCheckedChange={(v) => onDepois(!!v)} className="size-5" />
            Envio a arte depois pelo WhatsApp
          </label>
        )}

        {outras.length > 0 && !posicao.depois && (
          <label className="mt-2 flex flex-wrap items-center gap-x-2 gap-y-1 text-[13px] text-muted-foreground">
            Usar a mesma arte de:
            <select
              value=""
              onChange={(e) => {
                const o = outras.find((x) => String(x.numero) === e.target.value);
                if (o?.posicao.arte) onArte(o.posicao.arte, o.posicao.manterFundo);
              }}
              className="h-11 max-w-full min-w-0 rounded-lg border border-input bg-background px-2 text-sm text-foreground outline-none focus-visible:ring-3 focus-visible:ring-ring/50"
            >
              <option value="">Escolher…</option>
              {outras.map((o) => (
                <option key={o.numero} value={o.numero}>
                  {o.numero}. {NOME[o.posicao.chave]}
                </option>
              ))}
            </select>
          </label>
        )}

        {arte && info?.fundo && (
          <div className="mt-1 flex flex-wrap items-center justify-between gap-x-3 text-[13px] text-muted-foreground">
            <span>{posicao.manterFundo ? "Fundo mantido na prévia" : "Fundo removido na prévia"}</span>
            <label className="flex min-h-11 cursor-pointer items-center gap-2 text-foreground">
              <Checkbox checked={!!posicao.manterFundo} onCheckedChange={(v) => onManterFundo(!!v)} className="size-5" />
              Manter o fundo
            </label>
          </div>
        )}

        {arte?.pixels && Math.max(...arte.pixels) < PIXELS_MIN && (
          <p role="status" className="mt-2 rounded-[12px] bg-muted px-3 py-2.5 text-[13px]">
            Imagem pequena ({arte.pixels[0]} × {arte.pixels[1]} px): serve para a prévia. Para imprimir, mande o arquivo original (ou em
            vetor) pelo WhatsApp.
          </p>
        )}
        {manga && <p className="mt-2 text-[13px] text-muted-foreground">Na manga cabe um símbolo ou logo pequeno. Texto longo fica ilegível.</p>}
        {manga && arte && info && info.proporcao > 2.5 && (
          <p role="status" className="mt-1 text-[13px] font-medium">
            Essa arte é larga para a manga. Se tiver, anexe só o símbolo.
          </p>
        )}
        {tecnica === "Silk" && arte && info && (info.cores > 6 || info.degrade) && (
          <div role="status" className="mt-2 rounded-[12px] bg-muted px-3 pt-2.5 text-[13px]">
            Sua arte tem muitas cores ou degradê. No silk cada cor é uma tela; o DTF reproduz melhor.
            <Button variant="link" onClick={onVerDTF} className="h-auto min-h-11 px-0">
              Ver em DTF
            </Button>
          </div>
        )}
        {tecnica === "Bordado" && arte && PEQUENAS.includes(chave) && fino && (
          <p role="status" className="mt-2 rounded-[12px] bg-muted px-3 py-2.5 text-[13px]">
            Detalhes finos podem não aparecer no bordado.
          </p>
        )}
      </div>
    </li>
  );
}
