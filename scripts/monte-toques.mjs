// Monte sua peça no celular (pedido de 30/11): do passo 1 ao WhatsApp sem nenhum toque sem efeito.
// Cada toque tem de mudar a página (MutationObserver), abrir o seletor de arquivo ou mandar
// contato_whatsapp ao dataLayer. wa.me, /api/contatos e os pings das ferramentas ficam bloqueados.
//
// Uma vez: npm i --no-save playwright-core && npx playwright-core install chromium webkit
// Rodar:    npm run build && npx next start -p 3431
//           node scripts/monte-toques.mjs http://localhost:3431 [Chromium,WebKit] [pasta-dos-prints]
import { chromium, webkit, devices } from "playwright-core";
import { mkdirSync } from "node:fs";

const [BASE = "http://localhost:3431", NAVS = "Chromium,WebKit", PRINTS = ""] = process.argv.slice(2);
if (PRINTS) mkdirSync(PRINTS, { recursive: true });
const espera = (ms) => new Promise((r) => setTimeout(r, ms));
let falhas = 0;
const ok = (nav, item, cond, det = "") => {
  if (!cond) falhas++;
  console.log(`${cond ? "ok   " : "FALHA"} [${nav}] ${item}${det ? `: ${String(det).slice(0, 300)}` : ""}`);
};

// PNG de teste: círculo turquesa com "TESTE", fundo transparente.
const pngDe = (p) => p.evaluate(() => {
  const c = document.createElement("canvas");
  c.width = c.height = 600;
  const g = c.getContext("2d");
  g.fillStyle = "#31C4EA";
  g.beginPath(); g.arc(300, 300, 290, 0, 7); g.fill();
  g.fillStyle = "#373857"; g.font = "bold 150px sans-serif"; g.textAlign = "center"; g.fillText("TESTE", 300, 350);
  return c.toDataURL("image/png").split(",")[1];
});

for (const [nav, tipo, perfil] of [["Chromium", chromium, "Pixel 7"], ["WebKit", webkit, "iPhone 15"]].filter(([n]) => NAVS.split(",").includes(n))) {
  const browser = await tipo.launch();
  const d = { ...devices[perfil] };
  delete d.defaultBrowserType;
  const ctx = await browser.newContext({ ...d, locale: "pt-BR" });
  // Pelo domínio (sem consentimento o Google usa pagead2.googlesyndication.com, analytics.google.com…); só o gtm.js passa.
  const fora = /(^|\.)(google|googleadservices|googlesyndication|google-analytics|doubleclick|facebook|clarity)\.(com|net|ms|com\.br)$|^(wa\.me|api\.whatsapp\.com)$/;
  await ctx.route((u) => fora.test(u.hostname) || u.pathname.startsWith("/api/contatos"), (r) => r.abort());
  await ctx.addInitScript(() => {
    try { localStorage.setItem("whim-cookies", "necessario"); } catch {}
    window.open = () => null;
  });
  const p = await ctx.newPage();
  p.setDefaultTimeout(15000);
  const erros = [];
  p.on("pageerror", (e) => erros.push(e.message.slice(0, 200)));
  const foto = async (nome) => PRINTS && p.screenshot({ path: `${PRINTS}/${nav.toLowerCase()}-${nome}.jpg`, type: "jpeg", quality: 75, scale: "css" });

  // O elemento está inteiro na tela e é ele que recebe o toque no centro.
  const livre = (loc) => loc.evaluate((el) => {
    const r = el.getBoundingClientRect();
    const topo = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2);
    return r.top >= 0 && r.bottom <= innerHeight && r.left >= 0 && r.right <= innerWidth && !!topo && el.contains(topo);
  });
  // Toque com efeito: mutação no DOM, seletor de arquivo ou evento no dataLayer.
  let semEfeito = [];
  const tocar = async (rot, loc, { arquivo, force } = {}) => {
    // Como a pessoa faria: se o alvo não está livre na tela, rola até ele ficar no meio (entre a vitrine
    // presa no topo e a barra presa embaixo; o scrollIntoViewIfNeeded o deixava embaixo de uma delas).
    if (!(await livre(loc))) await loc.evaluate((el) => el.scrollIntoView({ block: "center", behavior: "instant" }));
    await espera(150);
    await p.evaluate(() => {
      window.__mut = 0;
      window.__obs?.disconnect();
      window.__obs = new MutationObserver((m) => (window.__mut += m.length));
      window.__obs.observe(document.body, { subtree: true, childList: true, attributes: true, characterData: true });
      window.__dl = (window.dataLayer ?? []).length;
    });
    const seletor = p.waitForEvent("filechooser", { timeout: 1500 }).catch(() => null);
    await loc.tap({ force }); // force: o chip futuro tem aria-disabled, e o Playwright não toca nele sem isso
    const fc = arquivo ? await seletor : null;
    if (fc) await fc.setFiles(arquivo);
    await espera(arquivo ? 1500 : 500);
    const efeito = await p.evaluate(() => ({ mut: window.__mut, dl: (window.dataLayer ?? []).length - window.__dl }));
    const teve = efeito.mut > 0 || efeito.dl > 0 || !!fc;
    if (!teve) semEfeito.push(rot);
    return { ...efeito, seletor: !!fc };
  };
  const barra = () => p.locator("[data-barra-acoes]").filter({ visible: true }).first();
  const atual = () => p.evaluate(() => [...document.querySelectorAll('li[data-estado="atual"] p')].map((x) => x.textContent).join(" "));
  // WhatsApp do configurador: na barra presa (decisão de 30/11); o flutuante global some enquanto o
  // configurador está na tela e volta fora dele (Contato, rodapé).
  const zapBarra = () => barra().getByRole("link", { name: "Falar no WhatsApp" });
  const flutuante = p.locator("div.botao-whatsapp > a");
  const dataLayer = () => p.evaluate(() => (window.dataLayer ?? []).filter((x) => x?.event === "contato_whatsapp").map((x) => x.origem));

  await p.goto(BASE + "/monte-sua-peca", { waitUntil: "load" });
  await espera(1200);
  const png = { name: "estampa-teste.png", mimeType: "image/png", buffer: Buffer.from(await pngDe(p), "base64") };

  // Em cada passo: WhatsApp na barra, livre e na cor do Continuar; flutuante escondido; nenhum texto
  // maior que o botão na barra (Voltar · Continuar · WhatsApp dividem a largura).
  const conferirZap = async (passo) => {
    const z = zapBarra();
    const v = (await z.count()) > 0 && (await z.isVisible());
    const cores = v ? [await z.evaluate((a) => getComputedStyle(a).backgroundColor), await barra().getByRole("button").last().evaluate((b) => getComputedStyle(b).backgroundColor)] : [];
    ok(nav, `${passo}: WhatsApp na barra, livre e na cor do botão principal`, v && (await livre(z)) && cores[0] === cores[1], JSON.stringify(cores));
    ok(nav, `${passo}: flutuante global escondido no configurador`, !(await flutuante.isVisible()));
    const vazando = await barra().evaluate((b) => [...b.querySelectorAll("button, a")].filter((x) => x.scrollWidth > x.clientWidth + 1).map((x) => `${x.innerText.trim()} ${x.clientWidth}/${x.scrollWidth}`));
    ok(nav, `${passo}: nenhum texto maior que o botão na barra`, vazando.length === 0, vazando.join(" | "));
  };

  // 1 · Peça
  await conferirZap("Peça");
  await tocar("arara Camiseta", p.locator('[role=group][aria-label="Arara de modelos"]').getByRole("button", { name: "Camiseta" }));
  // chip de passo futuro: aparência desabilitada e aviso perto do botão
  const futuro = p.locator('nav[aria-label="Passos"] li').nth(3).locator("button");
  const f = await futuro.evaluate((b) => ({ dis: b.getAttribute("aria-disabled"), op: getComputedStyle(b).opacity }));
  await tocar("chip futuro (Quantidade)", futuro, { force: true });
  const aviso = await barra().locator("[role=status]").textContent();
  ok(nav, "chip de passo futuro: desabilitado e com aviso perto do botão", f.dis === "true" && Number(f.op) < 1 && /Continuar/.test(aviso), `${JSON.stringify(f)} aviso="${aviso}"`);
  await foto("1-peca-aviso");
  await tocar("Continuar → Cor", barra().getByRole("button", { name: /^Continuar/ }));

  // 2 · Cor
  await conferirZap("Cor");
  await tocar("cor Turquesa", p.getByRole("group", { name: "Cor do tecido" }).getByRole("button", { name: "Turquesa" }));
  const prev = p.getByRole("group", { name: /^Prévia da peça/ });
  await tocar("prévia da peça (ampliar)", prev);
  const dlg = p.locator("dialog[open]");
  ok(nav, "toque na prévia abre a ampliação", await dlg.isVisible(), await dlg.getAttribute("aria-label").catch(() => ""));
  await foto("2-cor-ampliacao");
  await tocar("fechar ampliação", dlg.getByRole("button", { name: "Fechar" }));
  ok(nav, "ampliação fecha", !(await dlg.isVisible()));
  await tocar("Continuar → Estampa", barra().getByRole("button", { name: /^Continuar/ }));

  // chip feito: "Voltar para Cor"
  const chipCor = p.getByRole("button", { name: "Voltar para Cor" });
  ok(nav, 'chip feito é botão "Voltar para Cor"', await chipCor.isVisible());
  await tocar("chip Voltar para Cor", chipCor);
  ok(nav, "chip feito volta para o passo Cor", /cor/i.test(await atual()), await atual());
  await tocar("Salvar (volta ao passo Estampa)", barra().getByRole("button", { name: "Salvar" }));

  // 3 · Estampa: peito esquerdo com arte; costas com "Envio a arte depois"
  ok(nav, "de volta ao passo Estampa", /Onde vai a estampa/.test(await atual()), await atual());
  await conferirZap("Estampa");
  await tocar("posição Peito esquerdo", p.getByText("Peito esquerdo", { exact: true }).filter({ visible: true }).first());
  const area = p.locator("label.border-dashed").filter({ visible: true }).first();
  const input = await p.locator('input[type=file][aria-label="Arte de peito esquerdo"]').evaluate((i) => ({ accept: i.accept, dentro: !!i.closest("label"), display: getComputedStyle(i).display, id: i.id, ids: document.querySelectorAll(`[id="${i.id}"]`).length }));
  ok(nav, 'input da arte: accept "image/*,.pdf", dentro do label, sem display:none, id único', input.accept === "image/*,.pdf" && input.dentro && input.display !== "none" && input.ids === 1, JSON.stringify(input));
  const r = await tocar("área tracejada (abre o seletor)", area, { arquivo: png });
  ok(nav, "toque na área tracejada abre o seletor de arquivo", r.seletor);
  const linha = p.locator('li[data-posicao="peito-esquerdo"]');
  ok(nav, "depois de escolher: miniatura, nome e Trocar", (await linha.getByRole("button", { name: /Ampliar arte/ }).isVisible()) && (await linha.getByText("estampa-teste.png").isVisible()) && (await linha.getByRole("button", { name: /Trocar arte/ }).isVisible()));
  await tocar("miniatura da arte (ampliar)", linha.getByRole("button", { name: /Ampliar arte/ }));
  ok(nav, "toque na miniatura abre a ampliação da arte", await dlg.isVisible());
  await foto("3-arte-ampliada");
  await tocar("fechar ampliação da arte", dlg.getByRole("button", { name: "Fechar" }));
  await tocar("posição Costas em cima", p.getByText("Costas em cima", { exact: true }).filter({ visible: true }).first());
  const costas = p.locator('li[data-posicao="costas-em-cima"]');
  await tocar('"Envio a arte depois pelo WhatsApp"', costas.getByText("Envio a arte depois pelo WhatsApp"));
  ok(nav, '"Envio a arte depois" marcado esconde a área de envio', (await costas.locator("label.border-dashed").count()) === 0 && (await costas.getByText(/na conversa do WhatsApp/).isVisible()));
  await foto("3-estampa");
  await tocar("Continuar → Quantidade", barra().getByRole("button", { name: /^Continuar/ }));

  // 4 · Quantidade: aviso do mínimo perto do botão, depois 50 M
  await conferirZap("Quantidade");
  const status = () => barra().locator("[role=status]").textContent(); // vazio fica display:none (fora do getByRole)
  const minimo = await status();
  ok(nav, "abaixo do mínimo: aviso em texto perto do botão", /Faltam 50 peças/.test(minimo), minimo);
  await tocar("Mais M", p.getByRole("button", { name: "Mais M" }));
  const m = p.getByRole("textbox", { name: "Quantidade M" }).filter({ visible: true }).first();
  await m.fill("50");
  await m.blur();
  await espera(300);
  ok(nav, "com 50 peças o aviso some", (await status()) === "");
  await tocar("Adicionar outro tamanho", p.getByRole("button", { name: "Adicionar outro tamanho" }));
  await tocar("Adicionar (vazio) mostra o motivo", p.getByRole("button", { name: "Adicionar", exact: true }));
  ok(nav, '"Adicionar" vazio explica o que falta', await p.getByText("Escreva o nome do tamanho.").isVisible());
  await foto("4-quantidade");
  await tocar("WhatsApp da barra (Falar no WhatsApp)", zapBarra());
  await tocar("Continuar → Resumo", barra().getByRole("button", { name: /^Continuar/ }));

  // 5 · Resumo → WhatsApp (link bloqueado; o clique manda contato_whatsapp). Aqui o botão principal é o WhatsApp.
  const zap = barra().getByRole("link", { name: /Pedir orçamento no WhatsApp/ });
  ok(nav, "Resumo: Pedir orçamento no WhatsApp visível e livre; flutuante escondido", (await livre(zap)) && !(await flutuante.isVisible()));
  const msg = decodeURIComponent((await zap.getAttribute("href")) ?? "");
  ok(nav, "mensagem: arte do peito e costas a enviar pelo WhatsApp", /Peito esquerdo.*estampa-teste\.png/.test(msg) && /Costas em cima.*envio a arte pelo WhatsApp/i.test(msg), msg.split("\n").filter((l) => /^\s+\d\./.test(l)).join(" | "));
  await foto("5-resumo");
  await tocar("Pedir orçamento no WhatsApp", zap);
  const dl = await dataLayer();
  ok(nav, 'contato_whatsapp com origem "personalizador" e "flutuante"', dl.includes("personalizador") && dl.includes("flutuante"), dl.join(","));
  ok(nav, "nenhum toque sem efeito do passo 1 ao WhatsApp", semEfeito.length === 0, semEfeito.join(" | "));
  ok(nav, "sem erros de JS", erros.length === 0, erros.join(" | "));
  await p.evaluate(() => scrollTo({ top: 1e7, behavior: "instant" }));
  await espera(800);
  ok(nav, "fora do configurador (rodapé) o flutuante volta", await flutuante.isVisible());
  const fim = await p.evaluate(() => {
    const b = document.querySelector("div.botao-whatsapp > a").getBoundingClientRect();
    return [...document.querySelectorAll("footer a, footer button")].filter((e) => { const r = e.getBoundingClientRect(); return r.width > 1 && r.left < b.right && r.right > b.left && r.top < b.bottom && r.bottom > b.top; }).map((e) => e.textContent.trim());
  });
  ok(nav, "flutuante não cobre o rodapé no fim da página", fim.length === 0, fim.join(" | "));
  await foto("6-fim");

  // Barra com Voltar · Continuar · WhatsApp nas larguras de celular: tudo cabe, sem rolagem lateral.
  for (const w of [320, 360, 375, 430]) {
    const c2 = await browser.newContext({ ...d, viewport: { width: w, height: w < 360 ? 568 : 740 }, locale: "pt-BR" });
    await c2.route((u) => fora.test(u.hostname), (r) => r.abort());
    await c2.addInitScript(() => { try { localStorage.setItem("whim-cookies", "necessario"); } catch {} });
    const q = await c2.newPage();
    await q.goto(BASE + "/monte-sua-peca", { waitUntil: "load" });
    await espera(800);
    const problemas = [];
    for (let passo = 0; passo < 4; passo++) {
      const b = q.locator("[data-barra-acoes]").filter({ visible: true }).first();
      const r = await b.evaluate((el) => ({
        vazando: [...el.querySelectorAll("button, a")].filter((x) => x.scrollWidth > x.clientWidth + 1 || x.getBoundingClientRect().right > innerWidth).map((x) => x.innerText.trim() || x.getAttribute("aria-label")),
        lateral: document.documentElement.scrollWidth - innerWidth,
        rotulo: el.querySelector("button:last-of-type")?.innerText.trim(),
      }));
      if (r.vazando.length || r.lateral > 0) problemas.push(`passo ${passo + 1}: ${JSON.stringify(r)}`);
      if (passo === 2) await q.screenshot({ path: PRINTS ? `${PRINTS}/${nav.toLowerCase()}-barra-${w}.jpg` : undefined, type: "jpeg", scale: "css" }).catch(() => {});
      await b.getByRole("button", { name: /^Continuar/ }).click();
      await espera(600);
    }
    ok(nav, `${w} px: barra cabe em todos os passos`, problemas.length === 0, problemas.join(" | "));
    await c2.close();
  }
  await browser.close();
}
console.log(falhas ? `\n${falhas} falha(s)` : "\ntudo ok");
process.exitCode = falhas ? 1 : 0;
