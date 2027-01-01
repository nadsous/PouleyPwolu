// Services d'IA : clés, accords, limites et appels. Tout se passe ici, dans le navigateur : ni
// une page web ni l'extension ne voit une clé, et aucun appel ne sort sans l'accord demandé ici.
// Un service est décrit par data/services/<nom>.json (voir docs/services-ia.md).
import { ctypes } from "resource://gre/modules/ctypes.sys.mjs";
import { clearTimeout, setTimeout } from "resource://gre/modules/Timer.sys.mjs";
import { amount, answerOf, explain, fill, isLocal, month } from "resource://builtin-addons/pouleypwolu/experiments/services-outils.sys.mjs";

const FILE = () => PathUtils.join(PathUtils.profileDir, "pouley-services.json");
const ROOT = "resource://builtin-addons/pouleypwolu/data/services/";
const MAX_CACHE = 60 * 1024 * 1024;
const failure = (code, message) => Object.assign(new Error(message || code), { code });

// Chiffrement lié à la session Windows (DPAPI) : illisible depuis un autre compte ou un autre PC.
function dpapi(name, bytes) {
  const crypt = ctypes.open("crypt32.dll");
  const kernel = ctypes.open("kernel32.dll");
  try {
    const BLOB = new ctypes.StructType("DATA_BLOB", [{ cbData: ctypes.uint32_t }, { pbData: ctypes.uint8_t.ptr }]);
    const run = crypt.declare(name, ctypes.winapi_abi, ctypes.bool, BLOB.ptr, ctypes.voidptr_t, BLOB.ptr, ctypes.voidptr_t, ctypes.voidptr_t, ctypes.uint32_t, BLOB.ptr);
    const localFree = kernel.declare("LocalFree", ctypes.winapi_abi, ctypes.voidptr_t, ctypes.voidptr_t);
    const blob = (data) => { const buf = ctypes.uint8_t.array(data.length)([...data]); return { buf, blob: new BLOB(data.length, buf.addressOfElement(0)) }; };
    const input = blob(bytes);
    const entropy = blob(new TextEncoder().encode("pouley-services"));
    const out = new BLOB();
    if (!run(input.blob.address(), null, entropy.blob.address(), null, null, 1 /* sans fenêtre */, out.address())) throw failure("key", "Windows n’a pas pu lire la clé.");
    const result = new Uint8Array(ctypes.cast(out.pbData, ctypes.uint8_t.array(out.cbData).ptr).contents);
    localFree(out.pbData);
    return result;
  } finally { crypt.close(); kernel.close(); }
}
const seal = (key) => dpapi("CryptProtectData", new TextEncoder().encode(key)).toBase64();
const unseal = (text) => new TextDecoder().decode(dpapi("CryptUnprotectData", Uint8Array.fromBase64(text)));

let loading = null;
async function load() {
  return (loading ||= (async () => {
    const list = {};
    for (const id of await (await fetch(ROOT + "index.json")).json()) list[id] = { id, ...await (await fetch(ROOT + id + ".json")).json() };
    let saved = {};
    try { saved = await IOUtils.readJSON(FILE()); } catch (e) { if (!DOMException.isInstance(e) || e.name !== "NotFoundError") console.warn("[services]", e.name); }
    return { list, saved: { services: {}, defaults: {}, ...saved } };
  })());
}
let writing = Promise.resolve();
const save = (saved) => (writing = writing.catch(() => {}).then(() => IOUtils.writeJSON(FILE(), saved, { tmpPath: FILE() + ".tmp" })));

const automated = () => Services.prefs.getBoolPref("pouleypwolu.mcp", false);
const entry = (data, id) => {
  if (!Object.hasOwn(data.list, id)) throw failure("unknown");
  const own = (data.saved.services[id] ||= {});
  return { service: data.list[id], own, address: data.list[id].address || own.address || "" };
};
const usedNow = (own) => (own.month === month() ? own.used || 0 : 0);

// Ce que l'interface a le droit de savoir : jamais la clé, seulement si elle existe.
function view(service, own, address) {
  const { calls, ...open } = service;
  return { ...open, address, local: !!service.builtin || isLocal(address), hasKey: !!own.key, agreed: !!own.agreed, used: usedNow(own), limit: own.limit || 0,
    model: own.model || service.models?.[0]?.id || "", voice: own.voice || null, can: Object.keys(calls || {}),
    ready: !!service.builtin || (!!address && (!service.key || service.key.optional || !!own.key)) };
}

async function request({ service, own, address }, name, params = {}, { win, signal } = {}) {
  const call = service.calls?.[name];
  if (!call) throw failure("unknown");
  if (!address) throw failure("address");
  const local = isLocal(address);
  const url = new URL(address);
  // Un modèle « cloud » d'Ollama enverrait le texte en ligne sans que rien ne le dise.
  if (service.id === "ollama" && /[:-]cloud$/i.test(params.model || "")) throw failure("missing");
  // En clair, une clé et un texte se liraient sur le réseau : http reste sur cet ordinateur.
  if (!(url.protocol === "https:" || (url.protocol === "http:" && local))) throw failure("address");
  const text = call.counts ? amount(params[call.counts]) : 0;
  const model = Array.isArray(service.models) ? service.models.find((m) => m.id === params.model) || service.models[0] : null;
  const cost = local ? 0 : Math.ceil(text * (model?.rate ?? 1));
  if (model?.max && text > model.max) throw failure("long");
  if (text && !local) {
    if (automated()) throw failure("refused");
    if (!own.agreed) await agree(service, own, url.host, win);
    if (own.limit && usedNow(own) + cost > own.limit) throw failure("limit");
  }
  const headers = { Accept: "*/*" };
  if (service.key && own.key) headers[service.key.header] = (service.key.prefix || "") + unseal(own.key);
  else if (service.key && !service.key.optional) throw failure("key");
  const options = { method: call.method || "GET", headers, credentials: "omit", redirect: "error", cache: "no-store", referrerPolicy: "no-referrer" };
  if (call.body) { headers["Content-Type"] = "application/json"; options.body = JSON.stringify(fill(call.body, params)); }
  const path = call.path.replace(/\{(\w+)\}/g, (_, key) => encodeURIComponent(String(params[key] ?? "")));
  const stop = new AbortController();
  let slow = false;
  const timer = setTimeout(() => { slow = true; stop.abort(); }, (call.timeout || 20) * 1000);
  const cancel = () => stop.abort();
  signal?.addEventListener("abort", cancel);
  try {
    let res;
    try { res = await fetch(address.replace(/\/+$/, "") + path, { ...options, signal: stop.signal }); }
    catch { throw failure(slow ? "slow" : signal?.aborted ? "stopped" : Services.io.offline ? "offline" : "network"); }
    if (!res.ok) throw failure(explain(res.status, await res.text().catch(() => "")));
    const type = res.headers.get("content-type") || "";
    let out;
    try { out = /json/.test(type) ? await res.json() : { bytes: await res.arrayBuffer(), type: type.split(";")[0] }; }
    catch { throw failure(slow ? "slow" : signal?.aborted ? "stopped" : "network"); }
    if (cost) {
      if (own.month !== month()) Object.assign(own, { month: month(), used: 0 });
      own.used += cost;
      await save((await load()).saved);
    }
    return call.answer ? { text: answerOf(out, call.answer) } : out;
  } finally { clearTimeout(timer); signal?.removeEventListener("abort", cancel); }
}

// Première fois : dire ce qui part, et vers qui. Une seule question à la fois.
let asking = null;
async function agree(service, own, host, win) {
  while (asking) await asking;
  if (own.agreed) return;
  asking = (async () => {
    const { prompt } = Services;
    const flags = prompt.BUTTON_POS_0 * prompt.BUTTON_TITLE_IS_STRING + prompt.BUTTON_POS_1 * prompt.BUTTON_TITLE_CANCEL + prompt.BUTTON_POS_1_DEFAULT;
    const answer = await prompt.asyncConfirmEx(win.browsingContext, prompt.MODAL_TYPE_INTERNAL_WINDOW, `Envoyer du texte à ${service.label} ?`,
      `Le texte que tu choisis de lire ou d’expliquer sera envoyé à ${host}, avec ta clé. Rien d’autre ne part : ni l’adresse de la page, ni ton historique.\n\n` +
      `${service.notice ? service.notice + "\n\n" : ""}Tu peux retirer cet accord dans Paramètres › Services d’IA.`, flags, "Autoriser", null, null, null, false);
    return answer.get("buttonNumClicked") === 0;
  })();
  let yes = false;
  try { yes = await asking; } finally { asking = null; }
  if (!yes) throw failure("refused");
  own.agreed = Date.now();
  await save((await load()).saved);
}

// Passages déjà générés, gardés en mémoire jusqu'à la fermeture de leur onglet.
const heard = new Map(); // onglet → Map(empreinte → réponse)
function remember(tab, print, out) {
  if (!heard.has(tab)) heard.set(tab, new Map());
  heard.get(tab).set(print, out);
  let total = 0;
  for (const m of heard.values()) for (const x of m.values()) total += x.bytes.byteLength;
  for (const m of heard.values()) for (const [k, x] of m) { if (total <= MAX_CACHE) return; if (x !== out) { total -= x.bytes.byteLength; m.delete(k); } }
}

const running = new Map(); // tâche → AbortController
export async function services(task, { id, ...args }, win) {
  const data = await load();
  if (task === "list") return { services: Object.keys(data.list).map((k) => { const e = entry(data, k); return view(e.service, e.own, e.address); }), defaults: data.saved.defaults, automated: automated() };
  if (task === "forget-tab") return void heard.delete(args.tab);
  if (task === "stop") return void running.get(args.job)?.abort();
  if (task === "default") {
    if (!["voix", "texte"].includes(args.use) || !data.list[id]?.uses.includes(args.use)) throw failure("unknown");
    data.saved.defaults[args.use] = id;
    return save(data.saved);
  }
  const e = entry(data, id);
  if (task === "set") {
    if ("address" in args && !e.service.address) {
      let clean = "";
      if (args.address) {
        let url;
        try { url = new URL(args.address); } catch { throw failure("address"); }
        if (!(url.protocol === "https:" || (url.protocol === "http:" && isLocal(url.href))) || url.username || url.password) throw failure("address");
        clean = (url.origin + url.pathname).replace(/\/+$/, "").replace(/\/v1$/, "");
      }
      // Une clé et un accord valent pour une adresse : ils ne suivent pas vers une autre.
      if (clean !== (e.own.address || "")) { delete e.own.key; delete e.own.agreed; delete e.own.voice; delete e.own.model; }
      e.own.address = clean;
    }
    if ("limit" in args) e.own.limit = Math.max(0, Math.min(1e9, Math.round(Number(args.limit)) || 0));
    if (typeof args.model === "string") e.own.model = args.model.slice(0, 200);
    if ("voice" in args) e.own.voice = args.voice ? { id: String(args.voice.id).slice(0, 200), label: String(args.voice.label || args.voice.id).slice(0, 100) } : null;
    if (args.agreed === false) delete e.own.agreed;
    return save(data.saved);
  }
  if (task === "key") {
    if (automated() || !e.service.key) throw failure("refused");
    const key = String(args.key || "").trim();
    if (key && !/^[\x21-\x7e]{8,500}$/.test(key)) throw failure("key");
    if (key) e.own.key = seal(key); else { delete e.own.key; delete e.own.agreed; }
    return save(data.saved);
  }
  if (task === "call") {
    const { name, params = {}, tab, job } = args;
    const print = tab != null && JSON.stringify([id, e.address, name, params.model, params.voice, params.text]);
    const old = print && heard.get(tab)?.get(print);
    if (old) return { ...old, again: true };
    const stop = new AbortController();
    if (job) running.set(job, stop);
    try {
      const out = await request(e, name, params, { win, signal: stop.signal });
      if (print && out.bytes) remember(tab, print, out);
      return out;
    } finally { if (job) running.delete(job); }
  }
  throw failure("unknown");
}
