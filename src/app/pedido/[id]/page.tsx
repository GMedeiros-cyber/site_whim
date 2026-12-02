/**
 * /pedido/<id>: o pedido feito no Monte sua peça, no formato do site. O link vai na mensagem do
 * WhatsApp; a equipe da Whim vê a ficha e baixa as artes em qualidade original. Não é indexado e
 * some depois de 90 dias (src/lib/pedidos.ts).
 */
import type { Metadata } from "next";
import Image from "next/image";
import Link from "next/link";
import { connection } from "next/server";
import { Suspense } from "react";
import { DownloadIcon, FileIcon } from "lucide-react";

import { Container, Titulo } from "@/components/blocos";
import { buttonVariants } from "@/components/ui/button";
import { lerPedido, MOSTRA_NA_PAGINA, venceEm, type ArquivoPedido, type Pedido } from "@/lib/pedidos";
import { cn } from "@/lib/utils";
import { linkWhatsApp } from "@/lib/whim";

const data = (d: Date) => d.toLocaleDateString("pt-BR", { timeZone: "America/Sao_Paulo" });
const tamanho = (bytes: number) =>
  bytes < 1024 * 1024
    ? `${Math.max(1, Math.round(bytes / 1024))} KB`
    : `${(bytes / 1024 / 1024).toFixed(1).replace(".", ",")} MB`;
const url = (id: string, a: ArquivoPedido, baixar = false) => `/pedido/${id}/${a.salvo}${baixar ? "?baixar" : ""}`;

export async function generateMetadata({ params }: PageProps<"/pedido/[id]">): Promise<Metadata> {
  const { id } = await params;
  const p = await lerPedido(id);
  const titulo = p ? `Pedido: ${p.peca} · ${p.cor}` : "Pedido não encontrado";
  const descricao = p
    ? `Ficha da estampa e artes para o orçamento da Whim. Quantidade: ${p.quantidade}.`
    : "Este link de pedido não existe ou já passou dos 90 dias.";
  return {
    title: `${titulo} | Whim Confecção e Estamparia`,
    description: descricao,
    robots: { index: false, follow: false },
    openGraph: {
      title: titulo,
      description: descricao,
      url: `/pedido/${id}`,
      siteName: "Whim Confecção e Estamparia",
      locale: "pt_BR",
      type: "website",
      ...(p?.previa && { images: [{ url: url(id, p.previa), width: 1200, height: 750, alt: "Ficha da estampa" }] }),
    },
    twitter: { card: "summary_large_image", title: titulo, description: descricao },
  };
}

export default function PaginaPedido({ params }: PageProps<"/pedido/[id]">) {
  return (
    <main id="conteudo" tabIndex={-1} className="flex-1 bg-muted pb-20 outline-none">
      <header className="bg-background">
        <Container className="flex h-[72px] items-center">
          <Link href="/" aria-label="Whim Confecção e Estamparia, página inicial">
            <Image
              src="/brand/whim-logo-horizontal.webp"
              alt=""
              width={103}
              height={36}
              className="h-9 w-auto"
              priority
            />
          </Link>
        </Container>
      </header>
      <Suspense fallback={<Container className="pt-12 text-muted-foreground">Abrindo o pedido…</Container>}>
        {params.then(({ id }) => (
          <Conteudo id={id} />
        ))}
      </Suspense>
    </main>
  );
}

async function Conteudo({ id }: { id: string }) {
  await connection();
  const p = await lerPedido(id);
  if (!p) return <NaoAchado />;
  const artes = p.posicoes.filter((x) => x.arte);

  return (
    <Container className="pt-10 sm:pt-14">
      <p className="text-sm text-muted-foreground">
        Montado no site em {data(new Date(p.criado))} · link válido até {data(venceEm(p))}
      </p>
      <Titulo as="h1" className="mt-2">
        {p.peca} · {p.cor}
      </Titulo>

      <div className="mt-8 grid gap-6 lg:grid-cols-[minmax(0,1.6fr)_minmax(0,1fr)] lg:items-start">
        <section aria-labelledby="ficha" className="rounded-2xl bg-background p-4 sm:p-5">
          <h2 id="ficha" className="text-base font-semibold">
            Ficha da estampa
          </h2>
          {p.ficha ? (
            <>
              {/* Tocar abre a ficha inteira (no celular, para ampliar com os dedos). */}
              <a href={url(id, p.ficha)} target="_blank" rel="noopener noreferrer" className="mt-3 block rounded-lg">
                {/* eslint-disable-next-line @next/next/no-img-element -- arquivo do pedido, servido pela rota ao lado */}
                <img
                  src={url(id, p.ficha)}
                  alt={`Ficha da estampa: ${p.peca}, ${p.cor}, ${p.tecido}, ${p.tecnica} (abre em tamanho real)`}
                  width={1600}
                  height={1000}
                  className="h-auto w-full rounded-lg border border-primary/10"
                />
              </a>
              <a
                href={url(id, p.ficha, true)}
                download={`ficha-whim-${p.peca.toLowerCase()}.png`}
                className={cn(buttonVariants({ variant: "outline", size: "xl" }), "mt-3 w-full sm:w-auto")}
              >
                <DownloadIcon data-icon="inline-start" /> Baixar ficha
              </a>
            </>
          ) : (
            <p className="mt-3 rounded-lg bg-muted p-3 text-sm text-muted-foreground">
              O navegador de quem montou o pedido não gerou a ficha. Os dados e as artes estão ao lado.
            </p>
          )}
        </section>

        <div className="grid gap-6">
          <section aria-labelledby="dados" className="rounded-2xl bg-background p-4 sm:p-5">
            <h2 id="dados" className="text-base font-semibold">
              Pedido
            </h2>
            <dl className="mt-3 grid grid-cols-[auto_minmax(0,1fr)] gap-x-4 gap-y-2 text-sm">
              {(
                [
                  ["Peça", p.peca],
                  ["Cor", p.cor],
                  ["Tecido", p.tecido],
                  ["Técnica", p.tecnica],
                  ["Quantidade", p.quantidade],
                ] as const
              ).map(([rotulo, valor]) => (
                <div key={rotulo} className="contents">
                  <dt className="text-muted-foreground">{rotulo}</dt>
                  <dd className="wrap-anywhere">{valor || "a definir"}</dd>
                </div>
              ))}
            </dl>
          </section>

          <section aria-labelledby="artes" className="rounded-2xl bg-background p-4 sm:p-5">
            <h2 id="artes" className="text-base font-semibold">
              Estampas
            </h2>
            {p.posicoes.length ? (
              <ol className="mt-3 grid gap-2.5">
                {p.posicoes.map((x) => (
                  <Posicao key={x.numero} id={id} posicao={x} />
                ))}
              </ol>
            ) : (
              <p className="mt-3 text-sm text-muted-foreground">Nenhuma posição marcada: a definir na conversa.</p>
            )}
            {artes.length > 1 && (
              <p className="mt-3 text-[13px] text-muted-foreground">Cada arte baixa com o nome original do arquivo.</p>
            )}
          </section>
        </div>
      </div>
    </Container>
  );
}

function Posicao({ id, posicao: x }: { id: string; posicao: Pedido["posicoes"][number] }) {
  return (
    <li className="flex items-center gap-3 rounded-xl bg-muted p-2.5">
      <span className="grid size-8 shrink-0 place-items-center rounded-full bg-accent text-sm font-bold text-primary">
        {x.numero}
      </span>
      {x.arte &&
        (MOSTRA_NA_PAGINA.has(x.arte.tipo) ? (
          // eslint-disable-next-line @next/next/no-img-element -- arquivo do pedido
          <img
            src={url(id, x.arte)}
            alt=""
            width={48}
            height={48}
            className="size-12 shrink-0 rounded-lg bg-background object-contain p-1"
          />
        ) : (
          <span className="grid size-12 shrink-0 place-items-center rounded-lg bg-background text-muted-foreground">
            <FileIcon aria-hidden className="size-5" />
          </span>
        ))}
      <div className="min-w-0 flex-1 text-sm">
        <p className="font-medium">{x.nome}</p>
        <p className="text-muted-foreground">
          {x.medida}
          {x.arte ? (
            <>
              {" · "}
              <span className="wrap-anywhere">{x.arte.nome}</span> ({tamanho(x.arte.bytes)})
            </>
          ) : x.situacao === "depois" ? (
            " · a arte vem pelo WhatsApp"
          ) : (
            " · arte a enviar"
          )}
        </p>
      </div>
      {x.arte && (
        <a
          href={url(id, x.arte, true)}
          download={x.arte.nome}
          aria-label={`Baixar a arte de ${x.nome}`}
          className={cn(buttonVariants({ variant: "outline", size: "xl" }), "w-12 shrink-0 px-0")}
        >
          <DownloadIcon aria-hidden />
        </a>
      )}
    </li>
  );
}

function NaoAchado() {
  return (
    <Container className="pt-12 sm:pt-16">
      <Titulo as="h1">Pedido não encontrado</Titulo>
      <p className="mt-4 max-w-[52ch] text-base leading-relaxed text-muted-foreground">
        O link está incompleto ou já passou dos 90 dias em que o pedido fica guardado. Monte a peça de novo ou fale com
        a equipe da Whim.
      </p>
      <div className="mt-8 flex flex-col gap-2.5 sm:flex-row">
        <Link href="/monte-sua-peca" className={cn(buttonVariants({ size: "xl" }), "w-full sm:w-auto")}>
          Monte sua peça
        </Link>
        <a
          href={linkWhatsApp("Olá, Whim! Abri um link de pedido do site que não funcionou.")}
          target="_blank"
          rel="noopener noreferrer"
          className={cn(buttonVariants({ variant: "outline", size: "xl" }), "w-full sm:w-auto")}
        >
          Falar no WhatsApp
        </a>
      </div>
    </Container>
  );
}
