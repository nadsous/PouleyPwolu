// Ponts de la fenêtre Tor : validation des lignes et options de tor.exe. Module pur, testé par
// scripts/test-ponts.mjs. Les ponts intégrés viennent de pt_config.json (Tor Project).
export const MODES = ["direct", "snowflake", "obfs4", "custom"];
const TRANSPORTS = ["obfs4", "webtunnel", "snowflake", "meek_lite"];
const ADDRESS = /^(\d{1,3}(\.\d{1,3}){3}|\[[\da-f:.]+\]):\d{1,5}$/i;
const PRINT = /^[\da-f]{40}$/i;
const OPTION = /^[\w-]+=[\w.~:/?=&,+%@[\]-]+$/;

// Texte collé → lignes sûres. Chaque mot est vérifié : ni option de Tor ni commande ne passe.
export function parseBridges(text) {
  const lines = String(text ?? "").split(/\r?\n/).map((l) => l.trim().replace(/^Bridge\s+/i, "")).filter(Boolean);
  if (!lines.length) throw new Error("Colle au moins un pont.");
  if (lines.length > 20) throw new Error("20 ponts au plus.");
  return lines.map((line, i) => {
    const words = line.split(/[ \t]+/);
    const transport = TRANSPORTS.includes(words[0]) ? words.shift() : "";
    const [address, ...rest] = words;
    if (rest[0] && PRINT.test(rest[0])) rest.shift();
    if (line.length > 2000 || !ADDRESS.test(address || "") || !rest.every((w) => transport && OPTION.test(w))) {
      throw new Error(`Ligne ${i + 1} : ce pont n’est pas reconnu. Colle-la telle que le Tor Project la donne.`);
    }
    return line.replace(/[ \t]+/g, " ");
  });
}

// Options de tor.exe. Le transport est lancé par son seul nom, depuis le dossier de Tor : Tor
// coupe ce réglage aux espaces, un chemin « Program Files » ne passerait pas.
export function bridgeArgs(mode, custom, config) {
  if (mode === "direct") return [];
  const lines = parseBridges(mode === "custom" ? custom : config?.bridges?.[mode]?.join("\n"));
  const used = new Set(lines.map((l) => l.split(" ")[0]));
  const plugins = [config?.pluggableTransports?.lyrebird, config?.pluggableTransports?.snowflake]
    .map((p) => /^ClientTransportPlugin ([\w,]+) exec \$\{pt_path\}lyrebird\.exe$/.exec(p || "")?.[1])
    .filter((names) => names && names.split(",").some((n) => used.has(n)));
  if (!plugins.length && TRANSPORTS.some((t) => used.has(t))) throw new Error("Ce type de pont n’est pas fourni avec PouleyPwolu.");
  return ["--UseBridges", "1", ...plugins.flatMap((names) => ["--ClientTransportPlugin", `${names} exec lyrebird.exe`]),
    ...lines.flatMap((l) => ["--Bridge", l])];
}
