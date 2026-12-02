/**
 * POST /api/pedidos (multipart): o Monte sua peça manda a ficha e as artes no clique de
 * "Pedir orçamento no WhatsApp" e recebe o link /pedido/<id> para pôr na mensagem.
 *
 * Campos: `dados` (JSON do pedido, sem dados pessoais), `ficha` (PNG, opcional), `previa`
 * (JPEG, opcional) e `arte-<n>` (o arquivo original da posição n). Resposta: 201 {id}.
 * Qualquer erro devolve {erro}; o site então abre o WhatsApp como antes (sem o link).
 */
import { NextResponse } from "next/server";

import {
  DIAS_GUARDADO,
  extensao,
  limpar,
  novoId,
  salvarPedido,
  somarOcupado,
  tipoDe,
  type ArquivoPedido,
  type Pedido,
  type PosicaoPedido,
} from "@/lib/pedidos";
import { SITE_URL } from "@/lib/site";

const MAX_ARTE = 25 * 1024 * 1024;
const MAX_TOTAL = 80 * 1024 * 1024;
const MAX_POSICOES = 16;
const MAX_DISCO = 5 * 1024 * 1024 * 1024; // 5 GB para todos os pedidos dos últimos 90 dias

// Limite simples por IP: 10 pedidos a cada 10 minutos.
const envios = new Map<string, number[]>();
function demais(ip: string) {
  const agora = Date.now();
  const lista = (envios.get(ip) ?? []).filter((t) => agora - t < 10 * 60 * 1000);
  lista.push(agora);
  envios.set(ip, lista);
  if (envios.size > 5000) envios.clear();
  return lista.length > 10;
}

const erro = (mensagem: string, status: number) => NextResponse.json({ erro: mensagem }, { status });
const texto = (v: unknown, max: number) => (typeof v === "string" ? v.trim().slice(0, max) : "");

/** Só aceita envio do próprio site (um formulário de outro site não grava aqui). */
function doProprioSite(req: Request) {
  const origem = req.headers.get("origin");
  if (!origem) return false;
  try {
    // Atrás do proxy da Hostinger o host pode chegar trocado: vale também o endereço público.
    const hosts = [
      req.headers.get("host"),
      req.headers.get("x-forwarded-host")?.split(",")[0].trim(),
      new URL(SITE_URL).host,
    ];
    return hosts.includes(new URL(origem).host);
  } catch {
    return false;
  }
}

export async function POST(req: Request) {
  if (!doProprioSite(req)) return erro("Origem não permitida.", 403);
  const ip = (req.headers.get("x-forwarded-for") ?? "").split(",")[0].trim() || "local";
  if (demais(ip)) return erro("Muitos pedidos seguidos. Tente de novo em alguns minutos.", 429);
  if (Number(req.headers.get("content-length") ?? 0) > MAX_TOTAL + 1024 * 1024)
    return erro("Arquivos grandes demais.", 413);

  let form: FormData;
  try {
    form = await req.formData();
  } catch {
    return erro("Envio inválido.", 400);
  }

  let dados: Record<string, unknown>;
  try {
    dados = JSON.parse(texto(form.get("dados"), 20000));
  } catch {
    return erro("Dados do pedido inválidos.", 400);
  }
  const posicoesBrutas = Array.isArray(dados.posicoes) ? dados.posicoes.slice(0, MAX_POSICOES) : [];

  const arquivos: { salvo: string; dados: Uint8Array }[] = [];
  let total = 0;
  async function guardar(campo: string, base: string, aceitos?: string[]): Promise<ArquivoPedido | undefined | null> {
    const f = form.get(campo);
    if (!(f instanceof File) || f.size === 0) return undefined;
    const ext = extensao(f.name);
    if (!ext || (aceitos && !aceitos.includes(ext))) return null;
    if (f.size > MAX_ARTE) return null;
    total += f.size;
    if (total > MAX_TOTAL) return null;
    const salvo = `${base}.${ext}`;
    arquivos.push({ salvo, dados: new Uint8Array(await f.arrayBuffer()) });
    // O nome original vai no download (sem barras nem caracteres de controle).
    const nome = f.name.replace(/[\\/\u0000-\u001f\u007f]/g, "_").slice(-140) || salvo;
    return { salvo, nome, tipo: tipoDe(ext), bytes: f.size };
  }

  const posicoes: PosicaoPedido[] = [];
  for (const [i, bruta] of posicoesBrutas.entries()) {
    const p = (bruta ?? {}) as Record<string, unknown>;
    const numero = i + 1;
    const arte = await guardar(`arte-${numero}`, `arte-${numero}`);
    if (arte === null) return erro(`A arte da posição ${numero} não é aceita (formato ou tamanho).`, 400);
    posicoes.push({
      numero,
      nome: texto(p.nome, 60),
      medida: texto(p.medida, 40),
      arte,
      situacao: arte ? "anexada" : p.depois === true ? "depois" : "a enviar",
    });
  }
  const ficha = await guardar("ficha", "ficha", ["png"]);
  const previa = await guardar("previa", "previa", ["jpg", "jpeg"]);
  if (ficha === null || previa === null) return erro("Ficha inválida.", 400);

  const pedido: Pedido = {
    versao: 1,
    criado: new Date().toISOString(),
    peca: texto(dados.peca, 60),
    cor: texto(dados.cor, 80),
    tecido: texto(dados.tecido, 80),
    tecnica: texto(dados.tecnica, 60),
    quantidade: texto(dados.quantidade, 400),
    posicoes,
    ficha,
    previa,
  };
  if (!pedido.peca) return erro("Pedido sem peça.", 400);

  try {
    if ((await limpar()) + total > MAX_DISCO) return erro("Sem espaço para guardar o pedido agora.", 507);
    const id = novoId();
    await salvarPedido(id, pedido, arquivos);
    somarOcupado(total);
    return NextResponse.json({ id, dias: DIAS_GUARDADO }, { status: 201 });
  } catch (e) {
    console.error("[pedidos] não gravou:", e instanceof Error ? e.message : e);
    return erro("Não foi possível guardar o pedido.", 500);
  }
}
