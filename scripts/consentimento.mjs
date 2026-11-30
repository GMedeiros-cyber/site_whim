// Teste do modo de consentimento v2 (pedido de 30/11): GTM sempre, Google em "denied" até o Aceitar,
// Meta Pixel e Clarity só depois do Aceitar, conversão do Google Ads medida nos dois casos.
// Os pings do Google, da Meta e do Clarity são registrados e cancelados aqui (page.route): nenhum
// chega às contas da Whim, então o teste não cria visitas nem conversões falsas. O gtm.js baixa normal.
//
// Uma vez: npm i --no-save playwright-core && npx playwright-core install chromium webkit
// Rodar:    npm run build && npx next start -p 3431
//           node scripts/consentimento.mjs http://localhost:3431 [Chromium,WebKit]
import { chromium, webkit, devices } from "playwright-core";

const [BASE = "http://localhost:3431", NAVS = "Chromium,WebKit"] = process.argv.slice(2);
const ADS = "18591985033";
const espera = (ms) => new Promise((r) => setTimeout(r, ms));
let falhas = 0;
const ok = (nav, caso, item, cond, det = "") => {
  if (!cond) falhas++;
  console.log(`${cond ? "ok   " : "FALHA"} [${nav}] ${caso} · ${item}${det ? `: ${String(det).slice(0, 300)}` : ""}`);
};

// Pings que saem para as ferramentas (registrados e cancelados). Pelo domínio, não pela URL inteira:
// sem consentimento o Google usa outros domínios (pagead2.googlesyndication.com, analytics.google.com).
// Só o gtm.js passa.
const FORA = /(^|\.)(google|googleadservices|googlesyndication|google-analytics|doubleclick|facebook|clarity)\.(com|net|ms|com\.br)$/;
const PING = (u) => FORA.test(u.hostname) && !(u.hostname === "www.googletagmanager.com" && u.pathname === "/gtm.js");
const gcs = (u) => new URL(u).searchParams.get("gcs") ?? "";

async function contexto(browser, nav) {
  const d = { ...devices[nav === "WebKit" ? "iPhone 15" : "Pixel 7"] };
  delete d.defaultBrowserType;
  const ctx = await browser.newContext({ ...d, locale: "pt-BR" });
  const pedidos = [];
  await ctx.route(/wa\.me|api\.whatsapp\.com|\/api\/contatos/, (r) => r.abort());
  await ctx.route(PING, (r) => {
    pedidos.push(r.request().url());
    return r.abort();
  });
  ctx.on("request", (r) => /googletagmanager\.com\/gtm\.js/.test(r.url()) && pedidos.push(r.url()));
  return { ctx, pedidos };
}
const de = (pedidos, re) => pedidos.filter((u) => re.test(u));
// Com consentimento, a conversão vai para googleadservices.com; sem, o Google manda sem cookie pelo
// pagead2.googlesyndication.com (domínio sem cookies) e pelo google.com/pagead/uconversion.
const conversoes = (pedidos) => de(pedidos, new RegExp(`(googleadservices\\.com|googlesyndication\\.com|google\\.com)/pagead/(conversion|1p-conversion|uconversion)/${ADS}/`));
const onde = (us) => [...new Set(us.map((u) => `${new URL(u).host}${new URL(u).pathname.replace(/\/$/, "")} gcs=${gcs(u)}`))].join(" | ");
// A 1ª interação libera o GTM (ou 4 s ociosos). Rolagem por script: o WebKit de celular não tem roda do mouse.
const rolar = (p) => p.evaluate(() => scrollBy(0, 300));
const ga4 = (pedidos) => de(pedidos, /\/g\/collect/);
const terceiros = (pedidos) => de(pedidos, /facebook|clarity\.ms/);
const ate = async (cond, ms = 12000) => {
  for (let t = 0; t < ms; t += 250) {
    if (cond()) return true;
    await espera(250);
  }
  return cond();
};
// Ordem no dataLayer: consent default (e update) antes do gtm.js.
const ordem = (p) => p.evaluate(() => (window.dataLayer ?? []).map((x) => (x && x[0] === "consent" ? `consent ${x[1]} ${x[2]?.ad_storage}` : x?.event ?? "?")).slice(0, 6));

for (const [nav, tipo] of [["Chromium", chromium], ["WebKit", webkit]].filter(([n]) => NAVS.split(",").includes(n))) {
  const browser = await tipo.launch();

  // 1 · Aviso aberto (sem escolha): GTM carrega, Google em G100, conversão cookieless, nada da Meta/Clarity.
  {
    const { ctx, pedidos } = await contexto(browser, nav);
    const p = await ctx.newPage();
    await p.goto(BASE + "/");
    const aviso = p.getByRole("region", { name: "Aviso de cookies" });
    ok(nav, "aviso aberto", "aviso de cookies na tela", await aviso.waitFor({ timeout: 8000 }).then(() => true, () => false));
    ok(nav, "aviso aberto", "consent default antes do gtm.js", true, JSON.stringify(await ordem(p)));
    await rolar(p);
    ok(nav, "aviso aberto", "pede o gtm.js", await ate(() => de(pedidos, /gtm\.js/).length > 0), de(pedidos, /gtm\.js/)[0]);
    await ate(() => ga4(pedidos).length > 0);
    const g = ga4(pedidos).map(gcs);
    ok(nav, "aviso aberto", "pings do Google com gcs=G100", g.length > 0 && g.every((x) => x === "G100"), g.join(","));
    await p.evaluate(() => window.dataLayer.push({ event: "contato_whatsapp", origem: "teste" }));
    await ate(() => conversoes(pedidos).length > 0, 8000);
    const c = conversoes(pedidos);
    ok(nav, "aviso aberto", `contato_whatsapp → conversão ${ADS} (cookieless)`, c.length > 0 && c.every((u) => gcs(u) === "G100"), onde(c));
    ok(nav, "aviso aberto", "Meta Pixel e Clarity não carregam", terceiros(pedidos).length === 0, terceiros(pedidos).join(" | "));
    ok(nav, "aviso aberto", "sem cookies de anúncio/analytics", !(await ctx.cookies()).some((k) => /^(_ga|_gcl|_fbp|_clck)/.test(k.name)), (await ctx.cookies()).map((k) => k.name).join(","));

    // 2 · Aceitar: update granted, G111, Meta e Clarity entram.
    const antes = pedidos.length;
    await aviso.getByRole("button", { name: "Aceitar" }).click();
    ok(nav, "aceitar", "whim-cookies = aceito", (await p.evaluate(() => localStorage.getItem("whim-cookies"))) === "aceito");
    await p.evaluate(() => window.dataLayer.push({ event: "contato_whatsapp", origem: "teste" }));
    await ate(() => conversoes(pedidos.slice(antes)).length > 0, 8000);
    const c2 = conversoes(pedidos.slice(antes));
    ok(nav, "aceitar", `contato_whatsapp → conversão ${ADS} com gcs=G111`, c2.length > 0 && c2.every((u) => gcs(u) === "G111"), onde(c2));
    const g2 = ga4(pedidos.slice(antes)).map(gcs);
    ok(nav, "aceitar", "pings do Google depois do Aceitar com gcs=G111", g2.length > 0 && g2.every((x) => x === "G111"), g2.join(","));
    await ate(() => terceiros(pedidos).length >= 2, 8000);
    ok(nav, "aceitar", "Meta Pixel e Clarity carregam depois do Aceitar", de(pedidos, /facebook/).length > 0 && de(pedidos, /clarity/).length > 0, terceiros(pedidos).map((u) => new URL(u).host).join(","));

    // 3 · Volta com "aceito": update granted antes do gtm.js, 1º ping já G111.
    const p2 = await ctx.newPage();
    const ini = pedidos.length;
    await p2.goto(BASE + "/privacidade");
    await rolar(p2);
    const pv = () => ga4(pedidos.slice(ini)).filter((u) => new URL(u).searchParams.get("en") === "page_view");
    await ate(() => pv().length > 0, 25000);
    const o = await ordem(p2);
    ok(nav, "volta aceito", "consent default e update granted antes do gtm.js", o[0] === "consent default denied" && o[1] === "consent update granted" && o.indexOf("gtm.js") > 1, o.join(" → "));
    const g3 = pv().map(gcs);
    ok(nav, "volta aceito", "page_view já com gcs=G111", g3.length > 0 && g3.every((x) => x === "G111"), g3.join(","));
    ok(nav, "volta aceito", "sem aviso de cookies", !(await p2.getByRole("region", { name: "Aviso de cookies" }).isVisible()));
    await ctx.close();
  }

  // 4 · Só o necessário: tudo denied, nada da Meta/Clarity, também na volta.
  {
    const { ctx, pedidos } = await contexto(browser, nav);
    const p = await ctx.newPage();
    await p.goto(BASE + "/monte-sua-peca");
    await p.getByRole("region", { name: "Aviso de cookies" }).getByRole("button", { name: "Só o necessário" }).click();
    await rolar(p);
    await ate(() => ga4(pedidos).length > 0);
    await p.evaluate(() => window.dataLayer.push({ event: "contato_whatsapp", origem: "teste" }));
    await ate(() => conversoes(pedidos).length > 0, 8000);
    const todos = [...ga4(pedidos), ...conversoes(pedidos)].map(gcs);
    ok(nav, "só o necessário", "GTM carrega e tudo segue G100 (conversão cookieless)", de(pedidos, /gtm\.js/).length > 0 && conversoes(pedidos).length > 0 && todos.every((x) => x === "G100"), onde(conversoes(pedidos)));
    const ini = pedidos.length;
    await p.reload();
    await rolar(p);
    await p.waitForFunction(() => (window.dataLayer ?? []).some((x) => x?.event === "gtm.js"), null, { timeout: 25000, polling: 250 });
    await ate(() => ga4(pedidos.slice(ini)).length > 0);
    const o = await ordem(p);
    ok(nav, "só o necessário · volta", "consent default (e update) denied antes do gtm.js", o[0] === "consent default denied" && o.indexOf("gtm.js") > 0 && !o.includes("consent update granted"), o.join(" → "));
    ok(nav, "só o necessário · volta", "pings seguem G100", ga4(pedidos.slice(ini)).every((u) => gcs(u) === "G100") && ga4(pedidos.slice(ini)).length > 0, ga4(pedidos.slice(ini)).map(gcs).join(","));
    await espera(4500);
    ok(nav, "só o necessário", "Meta Pixel e Clarity nunca carregam", terceiros(pedidos).length === 0, terceiros(pedidos).join(" | "));
    ok(nav, "só o necessário", "sem cookies de anúncio/analytics", !(await ctx.cookies()).some((k) => /^(_ga|_gcl|_fbp|_clck)/.test(k.name)), (await ctx.cookies()).map((k) => k.name).join(","));
    await ctx.close();
  }
  await browser.close();
}
console.log(falhas ? `\n${falhas} falha(s)` : "\ntudo ok");
process.exitCode = falhas ? 1 : 0;
