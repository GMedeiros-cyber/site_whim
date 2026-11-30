// Roda antes de a página ficar interativa (convenção do Next: src/instrumentation-client.ts).
//
// 4G que oscila (pedido de 30/11): um arquivo JS que falha ao navegar entre as páginas virava
// ChunkLoadError e a tela "Esta página não carregou". Agora o arquivo é pedido de novo até 2
// vezes, com uma pausa curta, antes de virar erro (o webpack libera o pedido que falhou).
// Só existe no build de produção (webpack); no `npm run dev` (Turbopack) não faz nada.
declare const __webpack_require__: { e?: (id: string | number) => Promise<unknown> } | undefined;

const TENTATIVAS = 2;
const PAUSA_MS = 700;

try {
  const req = typeof __webpack_require__ === "undefined" ? undefined : __webpack_require__;
  const carregar = req?.e;
  if (req && typeof carregar === "function") {
    const tentar = (id: string | number, resta: number): Promise<unknown> =>
      carregar(id).catch((erro: unknown) =>
        resta > 0 ? new Promise((r) => setTimeout(r, PAUSA_MS)).then(() => tentar(id, resta - 1)) : Promise.reject(erro)
      );
    req.e = (id) => tentar(id, TENTATIVAS);
  }
} catch {}
