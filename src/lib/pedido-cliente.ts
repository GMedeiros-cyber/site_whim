/**
 * Envio do pedido do Monte sua peça para /api/pedidos (no navegador). Só a ficha e as artes, sem
 * dados pessoais; devolve o id do link /pedido/<id>. XHR para mostrar o progresso no botão.
 */
export type DadosPedido = {
  peca: string;
  cor: string;
  tecido: string;
  tecnica: string;
  quantidade: string;
  posicoes: { nome: string; medida: string; depois: boolean; arte?: File }[];
};

/** JPEG leve (1200 × 750) da ficha: a imagem que o WhatsApp mostra na prévia do link. */
async function previaDaFicha(ficha: Blob) {
  const bmp = await createImageBitmap(ficha);
  const c = document.createElement("canvas");
  c.width = 1200;
  c.height = 750;
  const ctx = c.getContext("2d")!;
  ctx.fillStyle = "#FFFFFF";
  ctx.fillRect(0, 0, c.width, c.height);
  ctx.drawImage(bmp, 0, 0, c.width, c.height);
  bmp.close();
  return new Promise<Blob | null>((ok) => c.toBlob(ok, "image/jpeg", 0.82));
}

export async function enviarPedido(
  d: DadosPedido,
  ficha: Blob | null,
  progresso: (fracao: number) => void
): Promise<string> {
  const form = new FormData();
  form.append(
    "dados",
    JSON.stringify({ ...d, posicoes: d.posicoes.map(({ nome, medida, depois }) => ({ nome, medida, depois })) })
  );
  d.posicoes.forEach((p, i) => p.arte && form.append(`arte-${i + 1}`, p.arte, p.arte.name));
  if (ficha) {
    form.append("ficha", ficha, "ficha.png");
    const previa = await previaDaFicha(ficha).catch(() => null);
    if (previa) form.append("previa", previa, "previa.jpg");
  }

  const bytes = d.posicoes.reduce((s, p) => s + (p.arte?.size ?? 0), ficha?.size ?? 0);
  return new Promise((ok, falha) => {
    const xhr = new XMLHttpRequest();
    xhr.open("POST", "/api/pedidos");
    // 20 s mais o tempo de subir os arquivos a ~60 KB/s (4G fraco), até 3 min.
    xhr.timeout = Math.min(180_000, 20_000 + bytes / 60);
    xhr.responseType = "json";
    xhr.upload.onprogress = (e) => e.lengthComputable && progresso(e.loaded / e.total);
    xhr.onload = () => {
      const id = xhr.response?.id;
      if (xhr.status === 201 && typeof id === "string") ok(id);
      else falha(new Error(xhr.response?.erro ?? `status ${xhr.status}`));
    };
    xhr.onerror = xhr.ontimeout = xhr.onabort = () => falha(new Error("rede"));
    xhr.send(form);
  });
}
