// Transição de tinta para o Monte sua peça (pedido de 30/11, item 2): grava a navegação no WebKit
// como iPhone 15 e confere UM efeito de tinta por navegação, sem salto de rolagem.
//
// Por navegação conta: quantas vezes a tinta acendeu (data-ativa), quantas animações ela rodou
// (2 por efeito: cobrir e revelar), a rolagem quadro a quadro (um salto é a página mudar de lugar
// com a tela descoberta) e se a rota trocou com a tela coberta.
//
// Uma vez:  npm i --no-save playwright-core && npx playwright-core install webkit
// Rodar:    npm run build && npx next start -p 3441
//           node scripts/tinta-uma-vez.mjs http://localhost:3441 [pasta dos vídeos|-] [lenta|ruim]
let webkit, devices;
try {
  ({ webkit, devices } = await import("playwright-core"));
} catch {
  console.error("Falta o Playwright: rode `npm i --no-save playwright-core` e `npx playwright-core install webkit`.");
  process.exit(1);
}

const BASE = process.argv[2] ?? "http://localhost:3441";
const VIDEOS = process.argv[3] === "-" ? null : process.argv[3];
// "lenta": Fast 3G (562 ms por pedido, ~1,5 Mbps); "ruim": 4G fraco (1,5 s por pedido, ~0,5 Mbps).
const REDE = { lenta: [562, 184], ruim: [1500, 60] }[process.argv[4]] ?? null;
const espera = (ms) => new Promise((r) => setTimeout(r, ms));
const iphone = { ...devices["iPhone 15"] };
delete iphone.defaultBrowserType;

// Sonda: tinta acesa, animações da tinta e rolagem a cada quadro (sobrevive à troca de rota do Next).
function sonda() {
  const s = (window.__tinta = { ativacoes: 0, animacoes: 0, quadros: [] });
  const animar = Element.prototype.animate;
  Element.prototype.animate = function (...a) {
    if (this.classList?.contains("pinta-tinta")) s.animacoes++;
    return animar.apply(this, a);
  };
  new MutationObserver((ms) => {
    for (const m of ms) if (m.target.classList?.contains("pinta-tinta") && m.target.hasAttribute("data-ativa")) s.ativacoes++;
  }).observe(document, { attributes: true, attributeFilter: ["data-ativa"], subtree: true });
  const passo = () => {
    const t = document.querySelector(".pinta-tinta");
    let coberta = false;
    if (t?.hasAttribute("data-ativa")) {
      const r = t.getBoundingClientRect();
      coberta = r.top <= 1 && r.top + r.height * 0.93 >= innerHeight - 1;
    }
    s.quadros.push({ t: Math.round(performance.now()), y: Math.round(scrollY), rota: location.pathname, coberta, ativa: !!t?.hasAttribute("data-ativa") });
    requestAnimationFrame(passo);
  };
  requestAnimationFrame(passo);
}

async function rede(ctx) {
  await ctx.route("**/*", async (route) => {
    const u = new URL(route.request().url());
    if (u.origin !== new URL(BASE).origin || u.pathname.startsWith("/api/contatos")) return route.abort();
    if (!REDE) return route.continue();
    const t0 = Date.now();
    let r;
    try {
      r = await route.fetch({ maxRedirects: 0 });
    } catch {
      return route.abort();
    }
    const corpo = await r.body().catch(() => Buffer.alloc(0));
    await espera(Math.max(0, REDE[0] + corpo.length / REDE[1] - (Date.now() - t0)));
    await route.fulfill({ response: r, body: corpo }).catch(() => {});
  });
}

const livre = (p) =>
  p.waitForFunction(() => !document.querySelector(".pinta-tinta")?.hasAttribute("data-ativa") && !document.documentElement.dataset.intro, null, {
    timeout: 60000,
  });

async function rolarAte(p, seletor) {
  await p.evaluate((s) => {
    const el = document.querySelector(s);
    scrollTo({ top: el.getBoundingClientRect().top + scrollY - 120, behavior: "instant" });
  }, seletor);
  await espera(800);
  await zerar(p);
}

// A barra some ao rolar para baixo: sobe um pouco, como a pessoa faz, para ela voltar.
async function mostrarBarra(p) {
  await p.evaluate(() => scrollBy({ top: -120, behavior: "instant" }));
  await espera(600);
  await zerar(p);
}

// A sonda conta a partir daqui (a rolagem do preparo não é salto).
const zerar = (p) =>
  p.evaluate(() => {
    window.__tinta.ativacoes = 0;
    window.__tinta.animacoes = 0;
    window.__tinta.quadros = [];
  });

// Cenários: [nome, de onde, o que fazer, rota final]
const CENARIOS = [
  [
    "menu no meio da home",
    "/",
    async (p) => {
      await rolarAte(p, "#processo");
      await mostrarBarra(p);
      await p.getByRole("button", { name: /Menu/ }).tap();
      await p.locator("#menu-principal").getByRole("link", { name: "Monte sua peça", exact: true }).tap();
    },
    "/monte-sua-peca",
  ],
  [
    "chamada final",
    "/",
    async (p) => {
      await rolarAte(p, "#fim");
      await p.locator("#fim").getByRole("link", { name: /Monte sua peça/ }).tap();
    },
    "/monte-sua-peca",
  ],
  [
    "toque duplo na chamada final",
    "/",
    async (p) => {
      await rolarAte(p, "#fim");
      const l = p.locator("#fim").getByRole("link", { name: /Monte sua peça/ });
      const caixa = await l.boundingBox();
      const x = caixa.x + caixa.width / 2;
      const y = caixa.y + caixa.height / 2;
      await p.touchscreen.tap(x, y);
      await espera(450); // a tinta ainda está subindo; o link continua à vista
      await p.touchscreen.tap(x, y);
    },
    "/monte-sua-peca",
  ],
  [
    // No 4G fraco, quem vê a página antiga de volta toca de novo (a tinta não pode tocar outra vez).
    "toca de novo se a página antiga reaparece",
    "/",
    async (p) => {
      await rolarAte(p, "#fim");
      const l = p.locator("#fim").getByRole("link", { name: /Monte sua peça/ });
      await l.tap();
      await espera(150);
      await p.waitForFunction(
        () => !document.querySelector(".pinta-tinta")?.hasAttribute("data-ativa") || location.pathname !== "/",
        null,
        { timeout: 20000, polling: 50 }
      );
      await espera(300);
      if ((await p.evaluate(() => location.pathname)) === "/") await l.tap({ timeout: 3000 }).catch(() => {});
    },
    "/monte-sua-peca",
  ],
  [
    "logo, do Monte para a home",
    "/monte-sua-peca",
    async (p) => {
      await rolarAte(p, "footer");
      await mostrarBarra(p);
      await p.getByRole("link", { name: "Whim Confecção e Estamparia, página inicial" }).first().tap();
    },
    "/",
  ],
];

const browser = await webkit.launch();
const resultado = [];
for (const [nome, de, fazer, para] of CENARIOS) {
  const ctx = await browser.newContext({
    ...iphone,
    locale: "pt-BR",
    ...(VIDEOS && { recordVideo: { dir: VIDEOS, size: { width: iphone.viewport.width, height: iphone.viewport.height } } }),
  });
  await ctx.addInitScript(() => {
    try {
      sessionStorage.setItem("whim-dica-whatsapp", "1");
      localStorage.setItem("whim-cookies", "necessario");
    } catch {}
  });
  await ctx.addInitScript(sonda);
  await rede(ctx);
  const p = await ctx.newPage();
  p.setDefaultTimeout(60000);
  const erros = [];
  p.on("pageerror", (e) => erros.push(`${e.name}: ${e.message}`.slice(0, 200)));
  let recargas = 0;
  p.on("domcontentloaded", () => recargas++);
  await p.goto(BASE + de, { waitUntil: "load" });
  await livre(p);
  await espera(1500);
  recargas = 0;
  await zerar(p);
  await fazer(p);
  await p.waitForURL((u) => u.pathname === para, { timeout: 60000 });
  await espera(500);
  await livre(p);
  await espera(2500); // depois de revelar: a página não pode pular sozinha
  const s = await p.evaluate(() => window.__tinta).catch(() => null);
  if (!s) {
    resultado.push({ cenario: nome, ok: false, nota: "a página recarregou inteira (sonda perdida)" });
    await ctx.close();
    continue;
  }
  // Salto: a rolagem muda entre dois quadros com a tela descoberta (só deveria mudar coberta).
  const saltos = [];
  let trocaCoberta = null;
  for (let i = 1; i < s.quadros.length; i++) {
    const [a, b] = [s.quadros[i - 1], s.quadros[i]];
    if (a.y !== b.y && !a.coberta && !b.coberta) saltos.push({ ms: b.t - s.quadros[0].t, de: a.y, para: b.y, ativa: b.ativa });
    if (a.rota !== b.rota) trocaCoberta = b.coberta || a.coberta;
  }
  const ok = s.ativacoes === 1 && s.animacoes === 2 && saltos.length === 0 && trocaCoberta === true && !erros.length && !recargas;
  resultado.push({
    cenario: nome,
    ok,
    efeitos: s.ativacoes,
    animacoes: s.animacoes,
    rotaTrocouCoberta: trocaCoberta,
    saltos: saltos.slice(0, 6),
    recargas,
    erros,
    video: VIDEOS ? await p.video()?.path() : undefined,
  });
  await ctx.close();
}
await browser.close();
console.log(JSON.stringify(resultado, null, 2));
console.log(resultado.every((r) => r.ok) ? "tudo ok" : "COM FALHA");
