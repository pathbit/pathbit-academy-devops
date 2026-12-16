import { randomUUID } from "node:crypto";
import {
    existsSync,
    readFileSync,
    writeFileSync,
    renameSync,
    unlinkSync,
} from "node:fs";
import { createInterface } from "node:readline/promises";
import { Writable } from "node:stream";
import { parseArgs, parseEnv, isDeepStrictEqual } from "node:util";
import { setup } from "./claude.mjs";
import {
    apiCredentials,
    apiEndpoint,
    distribute,
    goURL,
    localConfig,
    providerFile,
} from "./provider.mjs";
import { check } from "./system.mjs";

const usage = `node src/tuning.mjs config --opencode [--models "A,B"] --token
node src/tuning.mjs config --url URL [--models "A,B,C,D"] (--apikey | --token)
node src/tuning.mjs config --apikey | --token
node src/tuning.mjs config --models "A,B" | --no-reboot 1
node src/tuning.mjs config --from-env
No OpenCode use --token e cole a chave sem Bearer. Para outras APIs escolha --apikey (ANTHROPIC_API_KEY) ou --token (ANTHROPIC_AUTH_TOKEN).
Sem valor após --token ou --apikey, o terminal pede a credencial sem exibi-la.
Um valor na linha de comando pode ficar no histórico do terminal.
OpenCode usa o preset quando a URL é configurada sem --models.
Informe os modelos do mais inteligente ao menos inteligente.`;

function options(args) {
    const flags = {};
    for (const name of ["opencode", "apikey", "token", "from-env", "help"])
        flags[name] = { type: "boolean" };
    for (const name of ["url", "models", "no-reboot"])
        flags[name] = { type: "string" };
    // parseArgs não aceita valores opcionais. Separe o segredo antes de analisar as opções.
    // Descarte espaços de controle trazidos ao colar uma linha no terminal.
    args = args.map((arg, i) => (i === args.length - 1 ? arg.trimEnd() : arg));
    const normalized = [];
    let supplied;
    for (let i = 0; i < args.length; i++) {
        const arg = args[i];
        if (arg === "" && i === args.length - 1 && supplied !== undefined)
            continue;
        const match = /^(--token|--apikey)(?:=(.*))?$/s.exec(arg);
        if (!match) {
            normalized.push(arg);
            continue;
        }
        normalized.push(match[1]);
        if (match[2] !== undefined) supplied = match[2];
        else if (i + 1 < args.length && !args[i + 1].startsWith("--"))
            supplied = args[++i];
    }
    let parsed;
    try {
        parsed = parseArgs({ args: normalized, options: flags, tokens: true });
    } catch {
        throw Error(usage);
    }
    const { values: v, tokens } = parsed;
    check(
        !(v.apikey && v.token) &&
            (!(v.opencode || v.url) || v.apikey || v.token),
        "Escolha apenas uma opção de credencial, --apikey ou --token.",
    );
    check(
        tokens.length === Object.keys(v).length &&
            !(v.opencode && v.url !== undefined) &&
            (!v["from-env"] || Object.keys(v).length === 1) &&
            (v["no-reboot"] === undefined ||
                ["0", "1"].includes(v["no-reboot"])) &&
            (v.url === undefined || v.url.trim()) &&
            (v.models === undefined || v.models.trim()),
        usage,
    );
    return { ...v, supplied };
}

async function secret(token, host) {
    check(
        process.stdin.isTTY && process.stderr.isTTY,
        "Use um terminal interativo ou config --from-env.",
    );
    const sink = new Writable({
        write(chunk, encoding, done) {
            done();
        },
    });
    const rl = createInterface({
        input: process.stdin,
        output: sink,
        terminal: true,
        historySize: 0,
    });
    const stop = new AbortController();
    const cancel = () => stop.abort();
    rl.once("SIGINT", cancel);
    rl.once("close", cancel);
    try {
        const label = token ? "Digite o token" : "Digite a chave de API";
        process.stderr.write(
            label +
                " para " +
                host +
                " (entrada oculta, confirme com Enter) · ",
        );
        return (await rl.question("", { signal: stop.signal })).trim();
    } catch {
        throw Error("Configuração cancelada.");
    } finally {
        rl.close();
        process.stderr.write("\n");
    }
}

function encode(value) {
    if (/^[a-zA-Z0-9_.,:/+=-]*$/.test(value)) return value;
    for (const quote of ["'", '"', "`"])
        if (!value.includes(quote)) return quote + value + quote;
    throw Error("O valor não cabe em uma linha do arquivo local.");
}

// Mude somente as atribuições pedidas. Recuse sintaxe ambígua antes de gravar.
function replaceFields(text, patch, expected) {
    const bom = text.startsWith("\uFEFF") ? "\uFEFF" : "";
    const eol = text.includes("\r\n") ? "\r\n" : "\n";
    const rows = text.slice(bom.length).split(/\r?\n/);
    const seen = new Set();
    for (const [i, line] of rows.entries()) {
        if (/^\s*(?:#|$)/.test(line)) continue;
        const m = line.match(
            /^(\s*(?:export\s+)?([A-Z_]+)\s*=\s*)(?:'[^']*'|"[^"]*"|`[^`]*`|[^#'"`]*?)(\s*(?:#.*)?)$/,
        );
        check(
            m && !seen.has(m[2]),
            "Linha ambígua ou repetida em provider.local.env. Arquivo preservado.",
        );
        seen.add(m[2]);
        if (Object.hasOwn(patch, m[2]))
            rows[i] = m[1] + encode(patch[m[2]]) + m[3];
    }
    for (const [k, v] of Object.entries(patch))
        if (!seen.has(k))
            rows.splice(
                rows.at(-1) === "" ? rows.length - 1 : rows.length,
                0,
                k + "=" + encode(v),
            );
    const result = rows.join(eol);
    check(
        Buffer.byteLength(bom + result) <= 16384 &&
            isDeepStrictEqual({ ...parseEnv(result) }, expected),
        "A conferência do arquivo falhou. Configuração preservada.",
    );
    return bom + result;
}

function masked(value) {
    const secret = value?.trim();
    if (!secret) return "(vazio)";
    if (secret.length <= 10 || !/^[!-~]+$/.test(secret)) return "********";
    return secret.slice(0, 10) + "********";
}

export function showConfig() {
    check(
        existsSync(providerFile),
        "Crie o arquivo local com node src/tuning.mjs setup.",
    );
    const data = localConfig();
    const reboot = data.TUNING_NO_REBOOT ?? "1";
    check(["0", "1"].includes(reboot), "TUNING_NO_REBOOT aceita 0 ou 1.");
    const url = data.ANTHROPIC_BASE_URL?.trim();
    const models = data.ANTHROPIC_MODELS?.trim();
    if (url) apiEndpoint(url);
    if (models) distribute(models);
    const publicValue = (value) => {
        if (!value) return "(vazio)";
        const credentials = [data.ANTHROPIC_API_KEY, data.ANTHROPIC_AUTH_TOKEN];
        return credentials.some(
            (key) => key?.trim() && value.includes(key.trim()),
        )
            ? "(oculto)"
            : value;
    };
    console.log(
        [
            ".claude/provider.local.env",
            "TUNING_NO_REBOOT=" + reboot,
            "ANTHROPIC_BASE_URL=" + publicValue(url),
            "ANTHROPIC_API_KEY=" + masked(data.ANTHROPIC_API_KEY),
            "ANTHROPIC_AUTH_TOKEN=" + masked(data.ANTHROPIC_AUTH_TOKEN),
            "ANTHROPIC_MODELS=" + publicValue(models),
        ].join("\n"),
    );
}

export async function updateConfig(args) {
    const v = options(args);
    if (!args.length || v.help) return console.log(usage);
    if (!existsSync(providerFile)) setup();
    const current = localConfig();
    const before = readFileSync(providerFile, "utf8");
    const patch = {};
    const imported = v["from-env"] ? process.env : null;
    const reboot = imported ? imported.TUNING_NO_REBOOT : v["no-reboot"];
    if (reboot !== undefined) {
        check(["0", "1"].includes(reboot), "TUNING_NO_REBOOT aceita 0 ou 1.");
        patch.TUNING_NO_REBOOT = reboot;
    }
    const rotate = !!(imported || v.apikey || v.token);
    if (rotate || v.models) {
        const url = imported
            ? imported.ANTHROPIC_BASE_URL
            : v.opencode
              ? goURL
              : v.url || current.ANTHROPIC_BASE_URL;
        const { base, opencode, host } = apiEndpoint(url);
        if (rotate) patch.ANTHROPIC_BASE_URL = base;
        // Ao trocar só a credencial, mantenha a lista. Uma nova seleção do Go sem lista restaura o preset.
        const reuse =
            !v.opencode &&
            (!v.url || (!opencode && base === current.ANTHROPIC_BASE_URL));
        const list = imported
            ? imported.ANTHROPIC_MODELS
            : (v.models ?? (reuse ? current.ANTHROPIC_MODELS : undefined));
        if (opencode && !list?.trim()) patch.ANTHROPIC_MODELS = "";
        else {
            distribute(list);
            patch.ANTHROPIC_MODELS = list
                .split(",")
                .map((x) => x.trim())
                .join(",");
        }
        if (rotate) {
            const inputToken = imported
                ? !!imported.ANTHROPIC_AUTH_TOKEN?.trim()
                : !!v.token;
            const token = opencode || inputToken;
            const field = inputToken
                ? "ANTHROPIC_AUTH_TOKEN"
                : "ANTHROPIC_API_KEY";
            const key = imported
                ? imported[field]?.trim()
                : v.supplied?.trim() || (await secret(token, host));
            check(
                key && /^[!-~]+$/.test(key),
                "Credencial vazia ou inválida. Nenhum valor substituído.",
            );
            patch.ANTHROPIC_API_KEY = token ? "" : key;
            patch.ANTHROPIC_AUTH_TOKEN = token ? key : "";
        }
        apiCredentials({ ...current, ...patch });
    }
    const next = replaceFields(before, patch, { ...current, ...patch });
    const tmp = providerFile + "." + randomUUID() + ".tmp";
    let created = false;
    try {
        writeFileSync(tmp, next, { flag: "wx", mode: 0o600, flush: true });
        created = true;
        check(
            isDeepStrictEqual(localConfig(), current) &&
                readFileSync(providerFile, "utf8") === before,
            "Configuração alterada durante a edição. Tente novamente.",
        );
        renameSync(tmp, providerFile);
        created = false;
    } finally {
        if (created) unlinkSync(tmp);
    }
    console.log(
        "Configuração salva em .claude/provider.local.env. Rode node src/tuning.mjs init e node src/tuning.mjs doctor.",
    );
}
