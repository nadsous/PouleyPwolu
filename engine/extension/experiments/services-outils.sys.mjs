// Services d'IA : les règles sans navigateur, testées par scripts/test-services.mjs.

// Cette machine seulement.
export function isLocal(address) {
  try { return /^(localhost|.+\.localhost|127(\.\d{1,3}){3}|\[::1\])$/i.test(new URL(address).hostname); } catch { return false; }
}
export const month = (now = new Date()) => `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, "0")}`;

// « {text} » seul garde la nature de la valeur (texte, liste) ; une valeur absente retire le champ.
export function fill(body, params) {
  if (typeof body === "string") {
    const whole = body.match(/^\{(\w+)\}$/);
    return whole ? params[whole[1]] : body;
  }
  if (Array.isArray(body)) return body.map((x) => fill(x, params));
  if (!body || typeof body !== "object") return body;
  return Object.fromEntries(Object.entries(body).map(([k, v]) => [k, fill(v, params)]).filter(([, v]) => v !== undefined && v !== ""));
}

// Caractères envoyés : un texte, ou les messages d'une conversation.
export const amount = (x) => (typeof x === "string" ? [...x].length : Array.isArray(x) ? x.reduce((n, m) => n + amount(m.content), 0) : 0);

export function answerOf(json, path) {
  const text = path.split(".").reduce((v, k) => v?.[k], json);
  return typeof text === "string" ? text.trim().slice(0, 32000) : "";
}

// Pourquoi un service a refusé, sans jamais recopier sa réponse : elle peut contenir la clé.
export function explain(status, body = "") {
  if (status === 402 || /insufficient_(credits|quota)|quota_exceeded|payment_required/.test(body)) return "quota";
  if (status === 401 || status === 403) return "key";
  if (status === 429) return "busy";
  if (status === 404) return "missing";
  return status >= 500 ? "server" : "invalid";
}
