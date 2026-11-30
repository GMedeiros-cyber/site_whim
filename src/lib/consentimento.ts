/**
 * Modo de consentimento v2 do Google (pedido de 30/11). O GTM carrega em toda visita e o Google
 * começa sem cookies ("denied"): sem o "Aceitar", as tags mandam só sinais sem cookie (gcs=G100),
 * e as conversões do Google Ads continuam contadas. O "Aceitar" libera os cookies (G111).
 *
 * SCRIPT_CONSENTIMENTO vai em linha no <head> (layout.tsx), antes de tudo e do GTM: o default e,
 * na volta de quem já escolheu, o update lido do localStorage. Fica aqui, e não em medicao.tsx,
 * porque o layout (servidor) não pode importar valores de um módulo "use client".
 */
export const CHAVE_COOKIES = "whim-cookies";

const SINAIS = ["ad_storage", "analytics_storage", "ad_user_data", "ad_personalization"] as const;
export const consentimento = (estado: "granted" | "denied") => Object.fromEntries(SINAIS.map((s) => [s, estado]));

const json = JSON.stringify;
export const SCRIPT_CONSENTIMENTO = `window.dataLayer=window.dataLayer||[];function gtag(){dataLayer.push(arguments)}gtag("consent","default",${json({ ...consentimento("denied"), functionality_storage: "granted", security_storage: "granted", wait_for_update: 500 })});try{var c=localStorage.getItem(${json(CHAVE_COOKIES)});if(c==="aceito")gtag("consent","update",${json(consentimento("granted"))});else if(c==="necessario")gtag("consent","update",${json(consentimento("denied"))})}catch(e){}`;
