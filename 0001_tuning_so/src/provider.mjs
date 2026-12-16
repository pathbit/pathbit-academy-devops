import { lstatSync, readFileSync, realpathSync } from "node:fs";
import { join } from "node:path";
import { parseEnv } from "node:util";
import { check } from "./system.mjs";

export const providerFile = join(
    import.meta.dirname,
    "..",
    ".claude",
    "provider.local.env",
);
export const goURL = "https://opencode.ai/inference/go/anthropic";
const endpoints = new Set([goURL, "https://opencode.ai/inference/anthropic"]);

export const roles = ["FABLE", "OPUS", "SONNET", "HAIKU"];
export const aliases = roles.map((r) => "ANTHROPIC_DEFAULT_" + r + "_MODEL");
export function distribute(csv) {
    const ids = csv?.split(",").map((s) => s.trim());
    check(
        ids &&
            ids.length <= 4 &&
            ids.every(
                (id) =>
                    /^[a-zA-Z0-9][a-zA-Z0-9_.:/-]{0,127}$/.test(id) &&
                    !/^(oc_sk_|sk-|sk_)/i.test(id),
            ),
        "Informe de 1 a 4 modelos em --models ou ANTHROPIC_MODELS, separados por vírgula, do mais inteligente ao menos inteligente.",
    );
    return ids.length === 4 ? ids : [ids[0], ids[0], ids.at(-1), ids.at(-1)];
}
export function hasProviderFile() {
    return providerSource() !== process.env;
}
export function localConfig() {
    const stat = lstatSync(providerFile, { throwIfNoEntry: false });
    if (!stat) return {};
    check(
        stat.isFile() &&
            stat.nlink === 1 &&
            stat.size <= 16384 &&
            realpathSync(providerFile) === providerFile,
        "Arquivo local de provedor inválido ou redirecionado.",
    );
    if (process.platform !== "win32")
        check(
            !(stat.mode & 0o077) && stat.uid === process.getuid(),
            "Confira o proprietário e rode chmod 600 .claude/provider.local.env.",
        );
    // A URL e a credencial devem ter a mesma origem. Nunca mescle o arquivo com o terminal.
    const data = parseEnv(
        readFileSync(providerFile, "utf8").replace(/^\uFEFF/, ""),
    );
    check(
        Object.keys(data).every((k) =>
            [
                "ANTHROPIC_API_KEY",
                "ANTHROPIC_AUTH_TOKEN",
                "ANTHROPIC_BASE_URL",
                "ANTHROPIC_MODELS",
                "TUNING_NO_REBOOT",
            ].includes(k),
        ),
        "Variável desconhecida em provider.local.env.",
    );
    return data;
}
export function providerSource() {
    const { TUNING_NO_REBOOT, ...api } = localConfig();
    return Object.values(api).some((s) => s.trim()) ? api : process.env;
}
// O agente remoto do VS Code pode iniciar um terminal sem SSH_TTY.
export function remoteSession(env = process.env) {
    return (
        ["SSH_CONNECTION", "SSH_CLIENT", "SSH_TTY", "VSCODE_AGENT_FOLDER"].some(
            (k) => Boolean(env[k]),
        ) ||
        env.VSCODE_REMOTE_NAME === "ssh-remote" ||
        [env.VSCODE_GIT_ASKPASS_NODE, env.VSCODE_GIT_ASKPASS_MAIN].some(
            (p) =>
                p?.includes(".vscode-server/") ||
                p?.includes(".vscode-server-insiders/"),
        )
    );
}

export function blocksRestart(...values) {
    // Uma restrição de qualquer origem prevalece. Só um zero explícito libera a pergunta.
    const flags = values.filter((v) => v !== undefined);
    return flags.length === 0 || flags.some((v) => v !== "0");
}
export function restartBlocked() {
    try {
        return blocksRestart(
            process.env.TUNING_NO_REBOOT,
            localConfig().TUNING_NO_REBOOT,
        );
    } catch {
        return true;
    }
}
export function apiEndpoint(value) {
    const raw = value?.trim();
    check(raw, "Informe ANTHROPIC_BASE_URL ou use config --url.");
    const url = URL.parse(raw);
    if (
        url?.hostname === "opencode.ai" &&
        /\/v1(?:\/messages)?\/*$/i.test(url.pathname)
    )
        throw Error(
            "OpenCode · remova /v1 ou /v1/messages. Para Go, use " +
                goURL +
                " ou config --opencode --token. O Claude Code acrescenta /v1/messages.",
        );
    check(
        url &&
            /^https:\/\/[^/]/i.test(raw) &&
            !/[\s\\?#]/.test(raw) &&
            !url.username &&
            !url.password &&
            !/\/v1\/messages\/*$/i.test(url.pathname),
        "Use a URL base HTTPS sem credenciais, parâmetros, fragmentos ou /v1/messages.",
    );
    const base = url.href.replace(/\/+$/, "");
    const opencode = endpoints.has(base);
    check(
        url.hostname !== "opencode.ai" || opencode,
        "Confira a URL base Anthropic indicada pelo OpenCode. Para Go, use " +
            goURL +
            ".",
    );
    return { base, opencode, host: url.host };
}

export function apiCredentials(source) {
    const raw = source.ANTHROPIC_BASE_URL?.trim();
    const token = source.ANTHROPIC_AUTH_TOKEN?.trim();
    const apiKey = source.ANTHROPIC_API_KEY?.trim();
    const key = token || apiKey;
    check(
        raw && key && /^[!-~]+$/.test(key),
        "A API exige ANTHROPIC_BASE_URL e ANTHROPIC_API_KEY ou ANTHROPIC_AUTH_TOKEN.",
    );
    const { base, opencode } = apiEndpoint(raw);
    check(
        opencode || !key.startsWith("oc_sk_"),
        "Uma chave OpenCode exige uma URL oficial.",
    );
    return { base, key, opencode, bearer: opencode || !!token };
}

// Consulta explícita e sem inferência. Nunca encaminhe o token a outro domínio.
export async function goAccess(source, get = fetch) {
    const { base, key } = apiCredentials(source);
    check(
        base === goURL,
        "doctor --go-access exige a URL do OpenCode Go. Confira config e init.",
    );
    let r;
    try {
        r = await get("https://opencode.ai/inference/go/v1/usage", {
            headers: {
                Authorization: "Bearer " + key,
                Accept: "application/json",
            },
            redirect: "manual",
            signal: AbortSignal.timeout(15000),
        });
    } catch {
        throw Error(
            "OpenCode Go · falha de conexão ao consultar o uso. Confira rede, DNS e certificados.",
        );
    }
    if (!r.ok) {
        const hint = {
            401: "Credencial recusada. Confira validade e workspace. Use config --token para trocar a chave.",
            403: "Consulta recusada. Confira acesso ao plano e permissões da conta.",
            429: "Limite atingido. Confira a cota e tente mais tarde.",
        }[r.status];
        throw Error(
            "OpenCode Go · HTTP " +
                r.status +
                " · " +
                (hint ?? "Não foi possível verificar o uso."),
        );
    }
    const data = await r.json().catch(() => null);
    const meters = [
        ["rolling", "5 h"],
        ["weekly", "semana"],
        ["monthly", "mês"],
    ];
    const lines = meters.map(([key, label]) => {
        const m = data?.usage?.[key];
        check(
            ["ok", "rate-limited"].includes(m?.status) &&
                Number.isInteger(m.percent) &&
                m.percent >= 0 &&
                m.percent <= 100,
            "Resposta de uso do OpenCode Go não reconhecida.",
        );
        return (
            label +
            " " +
            m.percent +
            "%" +
            (m.status === "rate-limited" ? " (limite atingido)" : "")
        );
    });
    return (
        "OpenCode Go · consulta aceita · uso " +
        lines.join(" · ") +
        ". O acesso aos modelos é testado com node src/validate.mjs --live."
    );
}
