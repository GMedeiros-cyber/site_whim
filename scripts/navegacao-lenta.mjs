// Navegação no celular com rede lenta e um deploy no meio (pedido de 30/11, item 1: tela "Esta
// página não carregou" no iPhone/Chrome iOS em 4G). WebKit como iPhone 15, Fast 3G simulado
// (562 ms de latência e ~1,5 Mbps por pedido), N navegações seguidas entre /, /monte-sua-peca e
// /privacidade pelo menu, logo, rodapé, chamada final e Voltar. No meio, o servidor troca de build
// (o "deploy"): a página aberta continua com os arquivos do build antigo, que deixam de existir.
//
// Conta: a tela de erro (mesmo se piscar e recarregar), recarregamentos completos, erros da página
// e do console. Nada sai para fora: o que não é do site é abortado (Google, Meta, Clarity, wa.me) e
// o /api/contatos também.
//
// Uma vez:  npm i --no-save playwright-core && npx playwright-core install webkit
// Preparar: dois builds de produção com código diferente, copiados para pastas fora do projeto
//           (npm run build; cp -r .next <A>; muda um texto; npm run build; cp -r .next <B>).
// Rodar:    node scripts/navegacao-lenta.mjs <pasta A> <pasta B> [navegações=20] [porta=3440] [deploy antes do passo N]
//           (sem <B>, ou com "-", não há deploy; a .next do projeto não é tocada: o servidor roda
//           numa pasta temporária com o build da vez e atalhos para node_modules e public)
//           FALHAS=0.2 node scripts/... faz 20% dos arquivos JS pedidos depois da 1ª carga falharem
//           (4G que cai).
import { spawn } from "node:child_process";
import { copyFileSync, cpSync, existsSync, mkdtempSync, rmSync, symlinkSync, unlinkSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";

let webkit, devices;
try {
  ({ webkit, devices } = await import("playwright-core"));
} catch {
  console.error("Falta o Playwright: rode `npm i --no-save playwright-core` e `npx playwright-core install webkit`.");
  process.exit(1);
}

const [A, B] = [process.argv[2], process.argv[3] === "-" ? null : process.argv[3]];
const TOTAL = Number(process.argv[4] ?? 20);
const PORTA = Number(process.argv[5] ?? 3440);
const DEPLOY_ANTES = Number(process.argv[6] ?? 0) || null; // padrão: no meio
const BASE = `http://localhost:${PORTA}`;
const espera = (ms) => new Promise((r) => setTimeout(r, ms));
if (!A || !existsSync(A)) throw new Error("Passe a pasta do build A (cópia de uma .next).");

// ---- servidor: `next start` numa pasta temporária, com a .next do build pedido ----
const SERVIR = mkdtempSync(join(tmpdir(), "whim-servir-"));
for (const f of ["package.json", "next.config.mjs"]) copyFileSync(f, join(SERVIR, f));
for (const d of ["node_modules", "public"]) symlinkSync(resolve(d), join(SERVIR, d), "junction");
let servidor;
async function subir(build) {
  rmSync(join(SERVIR, ".next"), { recursive: true, force: true });
  cpSync(build, join(SERVIR, ".next"), { recursive: true, filter: (f) => !/[\\/]cache([\\/]|$)/.test(f.slice(build.length)) });
  servidor = spawn(process.execPath, [resolve("node_modules/next/dist/bin/next"), "start", "-p", String(PORTA)], {
    cwd: SERVIR,
    stdio: "ignore",
  });
  for (let i = 0; i < 100; i++) {
    try {
      if ((await fetch(BASE + "/privacidade")).ok) return;
    } catch {}
    await espera(200);
  }
  throw new Error("o servidor não subiu");
}
async function derrubar() {
  if (!servidor) return;
  const fim = new Promise((r) => servidor.once("exit", r));
  servidor.kill();
  await fim;
  servidor = null;
}
function limpar() {
  rmSync(join(SERVIR, ".next"), { recursive: true, force: true });
  // Os atalhos saem com unlink (só o atalho; conferido que o alvo fica). Se algum não sair,
  // a pasta temporária fica, para nada apagar o projeto por engano.
  try {
    for (const d of ["node_modules", "public"]) unlinkSync(join(SERVIR, d));
  } catch (e) {
    return console.error(`pasta temporária mantida (${e.code}): ${SERVIR}`);
  }
  rmSync(SERVIR, { recursive: true, force: true });
}

// ---- rede de Fast 3G (por pedido; sem dividir banda entre pedidos paralelos) ----
const LATENCIA = 562;
const BYTES_POR_MS = 184; // ~1,47 Mbps, o Fast 3G do Lighthouse
// 4G que cai: com FALHAS=0.2, 20% dos arquivos JS pedidos depois da 1ª carga falham (sorteio fixo).
const FALHAS = Number(process.env.FALHAS ?? 0);
let sorteio = 7;
const sortear = () => ((sorteio = (sorteio * 16807) % 2147483647) / 2147483647);
let primeiraCarga = true;
const falhou = [];
async function rede(ctx) {
  await ctx.route("**/*", async (route) => {
    const u = new URL(route.request().url());
    const fora = u.origin !== BASE;
    if (fora || u.pathname.startsWith("/api/contatos")) return route.abort();
    if (FALHAS && !primeiraCarga && u.pathname.startsWith("/_next/static/chunks/") && sortear() < FALHAS) {
      falhou.push(u.pathname.split("/").pop());
      await espera(LATENCIA);
      return route.abort("connectionreset");
    }
    const t0 = Date.now();
    let resposta;
    try {
      resposta = await route.fetch({ maxRedirects: 0 });
    } catch {
      return route.abort("connectionrefused");
    }
    const corpo = await resposta.body().catch(() => Buffer.alloc(0));
    await espera(Math.max(0, LATENCIA + corpo.length / BYTES_POR_MS - (Date.now() - t0)));
    await route.fulfill({ response: resposta, body: corpo }).catch(() => {});
  });
}

// ---- passos: [destino, como] (o destino é o pathname) ----
const CICLO = [
  ["/monte-sua-peca", "menu"],
  ["/privacidade", "rodape"],
  ["/", "logo"],
  ["/privacidade", "rodape"],
  ["/monte-sua-peca", "menu"],
  ["/", "logo"],
  ["/monte-sua-peca", "chamada"],
  ["/", "voltar"],
  ["/privacidade", "menu-rodape"],
  ["/", "menu"],
];
const PASSOS = Array.from({ length: TOTAL }, (_, i) => CICLO[i % CICLO.length]);

const iphone = { ...devices["iPhone 15"] };
delete iphone.defaultBrowserType;

await subir(A);
const browser = await webkit.launch();
const ctx = await browser.newContext({ ...iphone, locale: "pt-BR" });
await ctx.addInitScript(() => {
  try {
    sessionStorage.setItem("whim-dica-whatsapp", "1"); // o balão do WhatsApp não cobre os links
    localStorage.setItem("whim-cookies", "necessario"); // o aviso de cookies não cobre o rodapé
  } catch {}
  // Tela de erro, mesmo se piscar e a página recarregar logo depois.
  new MutationObserver(() => {
    const h1 = document.querySelector("h1");
    if (h1 && /não carregou/.test(h1.textContent ?? "") && !window.__viuErro) {
      window.__viuErro = true;
      window.__erroTela?.(location.pathname);
    }
  }).observe(document, { childList: true, subtree: true });
});
await rede(ctx);

const registro = { telasDeErro: [], recargas: 0, erros: [], passos: [] };
await ctx.exposeBinding("__erroTela", (_, pagina) => registro.telasDeErro.push({ passo: registro.passos.length + 1, pagina }));
const p = await ctx.newPage();
p.setDefaultTimeout(45000);
p.on("domcontentloaded", () => registro.recargas++);
p.on("pageerror", (e) => registro.erros.push({ passo: registro.passos.length + 1, erro: `${e.name}: ${e.message}`.slice(0, 300) }));
p.on("console", (m) => {
  if (m.type() === "error") registro.erros.push({ passo: registro.passos.length + 1, console: m.text().slice(0, 300) });
});

const semTransicao = () =>
  p.waitForFunction(() => !document.querySelector(".pinta-tinta")?.hasAttribute("data-ativa") && !document.documentElement.dataset.intro, null, {
    timeout: 45000,
  });

async function tocar(local) {
  await local.scrollIntoViewIfNeeded();
  await local.tap();
}

async function ir(destino, como) {
  await semTransicao();
  if (como === "voltar") return p.goBack({ waitUntil: "commit" });
  if (como === "logo") return tocar(p.getByRole("link", { name: "Whim Confecção e Estamparia, página inicial" }).first());
  if (como === "chamada") return tocar(p.locator("#fim").getByRole("link", { name: /Monte sua peça/ }));
  if (como === "rodape" || como === "menu-rodape")
    return tocar(p.locator("footer").getByRole("link", { name: /Política de privacidade/i }).first());
  // menu do celular
  const nome = { "/": "Início", "/monte-sua-peca": "Monte sua peça" }[destino];
  await p.evaluate(() => scrollTo(0, 0));
  await p.getByRole("button", { name: /Menu/ }).tap();
  await p.locator("#menu-principal").getByRole("link", { name: nome, exact: true }).tap();
}

const inicio = Date.now();
try {
  await p.goto(BASE + "/", { waitUntil: "load" });
  registro.recargas = 0;
  await semTransicao();
  primeiraCarga = false;
  for (const [i, [destino, como]] of PASSOS.entries()) {
    if (B && i + 1 === (DEPLOY_ANTES ?? Math.floor(PASSOS.length / 2) + 1)) {
      // Deploy: a página aberta fica parada no build A; o servidor volta com o B.
      await espera(1500);
      await derrubar();
      await subir(B);
      console.error(`-- deploy antes do passo ${i + 1}`);
    }
    const t = Date.now();
    const recargasAntes = registro.recargas;
    let ok = true;
    let nota = "";
    try {
      await ir(destino, como);
      await p.waitForURL((u) => u.pathname === destino, { timeout: 45000 });
      await semTransicao();
      await p.locator("main#conteudo:visible").waitFor({ state: "visible", timeout: 45000 });
      await espera(1200); // a página termina de montar (erro tardio de componente também conta)
    } catch (e) {
      ok = false;
      nota = String(e.message).split("\n")[0].slice(0, 200);
      await p.screenshot({ path: `navegacao-lenta-falha-${i + 1}.png` }).catch(() => {});
      await p.goto(BASE + destino, { waitUntil: "load" }).catch(() => {});
    }
    const erroNaTela = await p.getByRole("heading", { name: /não carregou/ }).count();
    registro.passos.push({
      passo: i + 1,
      para: destino,
      como,
      ok: ok && !erroNaTela,
      ms: Date.now() - t,
      recarregou: registro.recargas > recargasAntes,
      ...(nota && { nota }),
    });
    console.error(JSON.stringify(registro.passos.at(-1)));
    await p.evaluate(() => (window.__viuErro = false)).catch(() => {});
  }
} finally {
  await browser.close();
  await derrubar();
  limpar();
}

const falhas = registro.passos.filter((s) => !s.ok).length;
console.log(
  JSON.stringify(
    {
      navegacoes: registro.passos.length,
      falhas,
      telasDeErro: registro.telasDeErro,
      recargasCompletas: registro.passos.filter((s) => s.recarregou).map((s) => s.passo),
      erros: registro.erros,
      ...(FALHAS && { arquivosQueFalharam: falhou.length, recargasTotais: registro.recargas }),
      minutos: +((Date.now() - inicio) / 60000).toFixed(1),
    },
    null,
    2
  )
);
console.log(falhas || registro.telasDeErro.length ? "COM FALHA" : "tudo ok");
