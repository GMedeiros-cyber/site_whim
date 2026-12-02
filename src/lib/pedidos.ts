/**
 * Pedidos do Monte sua peça guardados no servidor (decisão do Gabriel, 02/12): só a ficha e as
 * artes, sem nome, telefone nem e-mail, por 90 dias. A mensagem do WhatsApp leva o link
 * /pedido/<id>, onde a equipe vê a ficha e baixa as artes em qualidade original.
 *
 * Os arquivos ficam numa pasta fora do site (sobrevive aos deploys): PEDIDOS_DIR ou ~/whim-pedidos.
 * Só no servidor.
 */
import { randomBytes } from "node:crypto";
import { mkdir, readdir, readFile, rm, stat, writeFile } from "node:fs/promises";
import { homedir } from "node:os";
import path from "node:path";

export const DIAS_GUARDADO = 90;
const VALIDADE = DIAS_GUARDADO * 24 * 60 * 60 * 1000;

export const PASTA = process.env.PEDIDOS_DIR || path.join(homedir(), "whim-pedidos");

const ALFABETO = "abcdefghijkmnopqrstuvwxyzABCDEFGHJKLMNPQRSTUVWXYZ23456789"; // sem 0/O, 1/l/I
const ID_VALIDO = /^[a-km-zA-HJ-NP-Z2-9]{14}$/;

/** 14 caracteres de 57 (~81 bits): impossível de adivinhar. */
export function novoId() {
  const bytes = randomBytes(28);
  let id = "";
  for (const b of bytes) {
    if (b >= 228) continue; // 228 = 57 × 4: sem viés
    id += ALFABETO[b % 57];
    if (id.length === 14) return id;
  }
  return novoId();
}

export const idValido = (id: string) => ID_VALIDO.test(id);

export type ArquivoPedido = { salvo: string; nome: string; tipo: string; bytes: number };
export type PosicaoPedido = {
  numero: number;
  nome: string; // "Peito esquerdo"
  medida: string; // "até ≈ 10 × 10 cm"
  arte?: ArquivoPedido;
  situacao: "anexada" | "depois" | "a enviar";
};
export type Pedido = {
  versao: 1;
  criado: string; // ISO
  peca: string;
  cor: string;
  tecido: string;
  tecnica: string;
  quantidade: string; // "P 10, M 20 · Total: 30 peças" ou "a definir (mínimo 30)"
  posicoes: PosicaoPedido[];
  ficha?: ArquivoPedido;
  previa?: ArquivoPedido; // JPEG leve da ficha, para a prévia do link no WhatsApp
};

/** Tipos aceitos: os mesmos do Monte sua peça (image/* e PDF). Inline só os de imagem comum. */
const EXTENSOES: Record<string, string> = {
  png: "image/png",
  jpg: "image/jpeg",
  jpeg: "image/jpeg",
  webp: "image/webp",
  gif: "image/gif",
  avif: "image/avif",
  bmp: "image/bmp",
  tif: "image/tiff",
  tiff: "image/tiff",
  heic: "image/heic",
  heif: "image/heif",
  svg: "image/svg+xml",
  pdf: "application/pdf",
};
export const MOSTRA_NA_PAGINA = new Set(["image/png", "image/jpeg", "image/webp", "image/gif", "image/avif"]);

export function extensao(nome: string) {
  const ext = nome.toLowerCase().split(".").pop() ?? "";
  return ext in EXTENSOES ? ext : null;
}
export const tipoDe = (ext: string) => EXTENSOES[ext] ?? "application/octet-stream";

const pastaDo = (id: string) => path.join(PASTA, id);

export async function salvarPedido(id: string, pedido: Pedido, arquivos: { salvo: string; dados: Uint8Array }[]) {
  const pasta = pastaDo(id);
  await mkdir(pasta, { recursive: true, mode: 0o700 });
  try {
    for (const a of arquivos) await writeFile(path.join(pasta, a.salvo), a.dados, { mode: 0o600 });
    // O pedido.json por último: sem ele, a pasta não vale (um envio pela metade não aparece).
    await writeFile(path.join(pasta, "pedido.json"), JSON.stringify(pedido), { mode: 0o600 });
  } catch (e) {
    await rm(pasta, { recursive: true, force: true });
    throw e;
  }
}

export const venceEm = (p: Pedido) => new Date(new Date(p.criado).getTime() + VALIDADE);

/** O pedido, ou null se não existir ou já tiver passado dos 90 dias. */
export async function lerPedido(id: string): Promise<Pedido | null> {
  if (!idValido(id)) return null;
  try {
    const p = JSON.parse(await readFile(path.join(pastaDo(id), "pedido.json"), "utf8")) as Pedido;
    return venceEm(p).getTime() > Date.now() ? p : null;
  } catch {
    return null;
  }
}

export async function lerArquivo(id: string, salvo: string) {
  const p = await lerPedido(id);
  const a = [p?.ficha, p?.previa, ...(p?.posicoes.map((x) => x.arte) ?? [])].find((x) => x?.salvo === salvo);
  if (!a) return null;
  return { arquivo: a, dados: await readFile(path.join(pastaDo(id), a.salvo)) };
}

/**
 * Apaga as pastas com mais de 90 dias (e as que ficaram pela metade há mais de um dia) e devolve
 * o espaço ocupado pelo resto. Roda no máximo uma vez por hora, a cada pedido novo.
 */
let ultimaLimpeza = 0;
let ocupado = 0;
export async function limpar() {
  if (Date.now() - ultimaLimpeza < 60 * 60 * 1000) return ocupado;
  ultimaLimpeza = Date.now();
  let total = 0;
  const nomes = await readdir(PASTA).catch(() => [] as string[]);
  for (const nome of nomes) {
    if (!idValido(nome)) continue;
    const pasta = pastaDo(nome);
    const info = await stat(pasta).catch(() => null);
    if (!info?.isDirectory()) continue;
    // Sem pedido válido (vencido, ou pela metade) e com mais de um dia: sai.
    if (!(await lerPedido(nome)) && Date.now() - info.mtimeMs > 24 * 60 * 60 * 1000) {
      await rm(pasta, { recursive: true, force: true }).catch(() => {});
      continue;
    }
    for (const f of await readdir(pasta).catch(() => [] as string[]))
      total += (await stat(path.join(pasta, f)).catch(() => null))?.size ?? 0;
  }
  ocupado = total;
  return total;
}
export const somarOcupado = (bytes: number) => {
  ocupado += bytes;
};
