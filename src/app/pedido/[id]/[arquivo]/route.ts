/**
 * GET /pedido/<id>/<arquivo>: a ficha e as artes de um pedido. `?baixar` força o download com o
 * nome original. SVG, PDF e HEIC sempre baixam (nunca abrem como página deste site).
 */
import { lerArquivo, MOSTRA_NA_PAGINA } from "@/lib/pedidos";

export async function GET(req: Request, ctx: RouteContext<"/pedido/[id]/[arquivo]">) {
  const { id, arquivo } = await ctx.params;
  const achado = await lerArquivo(id, arquivo).catch(() => null);
  if (!achado) return new Response("Arquivo não encontrado ou link vencido.", { status: 404 });

  const { arquivo: a, dados } = achado;
  const baixar = new URL(req.url).searchParams.has("baixar") || !MOSTRA_NA_PAGINA.has(a.tipo);
  const nome = encodeURIComponent(a.nome);
  return new Response(new Uint8Array(dados), {
    headers: {
      // A CDN da Hostinger tira o Content-Disposition e o CSP: o que não é imagem comum (SVG, PDF,
      // HEIC) sai como binário, para nunca abrir como página deste site. O nome vem do `download`.
      "Content-Type": MOSTRA_NA_PAGINA.has(a.tipo) ? a.tipo : "application/octet-stream",
      "Content-Length": String(dados.byteLength),
      "Content-Disposition": `${baixar ? "attachment" : "inline"}; filename="${a.salvo}"; filename*=UTF-8''${nome}`,
      "Cache-Control": "private, max-age=3600",
      "Content-Security-Policy": "default-src 'none'; style-src 'unsafe-inline'; sandbox",
      "X-Robots-Tag": "noindex, nofollow",
    },
  });
}
