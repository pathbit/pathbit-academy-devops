import { spawnSync } from "node:child_process";
import {
    mkdirSync,
    existsSync,
    writeFileSync,
    readFileSync,
    lstatSync,
    realpathSync,
} from "node:fs";
import { randomUUID } from "node:crypto";
import { join } from "node:path";
import { parseArgs, isDeepStrictEqual } from "node:util";
import { check, so } from "./system.mjs";
import { ask, configure } from "./claude.mjs";

import { apiCredentials, goURL, providerSource } from "./provider.mjs";
import { teamEvidence } from "./evidence.mjs";
const root = join(import.meta.dirname, "..");

function suiteFailure(r) {
    if (r.error?.code === "ETIMEDOUT") return "Tempo limite de 240 segundos.";
    if (r.error?.code === "ENOBUFS")
        return "Saída maior que o limite do validador.";
    // Extraia apenas números do TAP. Erros brutos podem conter segredos ou caminhos pessoais.
    const tap = r.stdout ?? "";
    const failed = tap.match(/^# fail ([1-9]\d*)\s*$/m)?.[1];
    if (!failed)
        return (
            "Processo encerrado · " +
            (r.error?.code ?? r.signal ?? r.status) +
            "."
        );
    const lines = [
        ...tap.matchAll(
            /^[ \t]*location: [^\r\n]*tuning\.test\.mjs:(\d+):\d+/gm,
        ),
    ]
        .slice(0, 5)
        .map((m) => m[1]);
    const summary = "Testes com falha · " + failed + ".";
    if (!lines.length) return summary;
    return (
        summary + " Linhas em tests/tuning.test.mjs · " + lines.join(", ") + "."
    );
}

function exec(bin, args) {
    const localEnv = { ...process.env };
    for (const k of Object.keys(localEnv))
        if (/^OPENCODE_|^ANTHROPIC_|^CLAUDE_CODE_OAUTH_TOKEN$/i.test(k))
            delete localEnv[k];
    const r = spawnSync(bin, args, {
        env: localEnv,
        cwd: root,
        encoding: "utf8",
        timeout: 240000,
        windowsHide: true,
        maxBuffer: 8 * 1024 * 1024,
    });
    if (bin === process.execPath && (r.status !== 0 || r.error)) {
        throw Error(
            "Falha na suíte local com Node " +
                process.version +
                ". " +
                suiteFailure(r) +
                " Para ver os detalhes, execute node --test tests/tuning.test.mjs.",
        );
    }
    check(
        r.status === 0 && !r.error,
        "Falhou " + bin + " --version. Confira a instalação e o PATH.",
    );
    return r.stdout;
}
const report = [];
function record(s) {
    report.push(s);
    console.log(s);
}
function main() {
    const { values: v, tokens } = parseArgs({
        tokens: true,
        options: { live: { type: "boolean" }, team: { type: "string" } },
    });
    check(
        tokens.length === Object.keys(v).length && v.team !== "",
        "Opções repetidas ou vazias.",
    );
    check(Number(process.versions.node.split(".")[0]) >= 24, "Use Node 24+.");
    const runs = join(root, ".runs");
    mkdirSync(runs, { recursive: true, mode: 0o700 });
    check(realpathSync(runs) === runs, "Diretório redirecionado.");
    const folder = join(runs, "validacao-" + randomUUID());
    mkdirSync(folder, { mode: 0o700 });
    try {
        record(
            "Teste da instalação · após doctor e antes de plan. Para conferir o último tuning neste terminal, use node src/tuning.mjs validate.",
        );
        record(
            "Node " +
                process.version +
                " · " +
                exec("git", ["--version"]).trim() +
                " · " +
                exec("claude", ["--version"]).trim(),
        );
        const file = join(root, ".claude", "settings.local.json");
        check(
            existsSync(file),
            "Execute node src/tuning.mjs init antes da validação.",
        );
        check(
            !lstatSync(file).isSymbolicLink() && realpathSync(file) === file,
            "Settings redirecionado.",
        );
        const cfg = configure({ mode: v.live ? "doctor" : "validate" });
        check(
            isDeepStrictEqual(
                JSON.parse(readFileSync(file, "utf8")),
                cfg.settings,
            ),
            "Preset não sincronizado. Confira as variáveis e rode init.",
        );
        record(
            "Perfil conferido · " +
                cfg.provider +
                " · " +
                (cfg.model || "modelo do cliente"),
        );
        exec(process.execPath, [
            "--test",
            "--test-reporter=tap",
            "tests/tuning.test.mjs",
        ]);
        record("Suíte local concluída");
        if (v.team)
            record(
                "Agent Teams · " + teamEvidence(v.team, so, { archived: true }),
            );
        else
            record(
                "Agent Teams real não verificado nesta rodada. Use --team ID após teams com API externa.",
            );
        if (!v.live) {
            record(
                "API não consultada. Use --live para testar as integrações.",
            );
            return;
        }
        if (cfg.provider !== "claude") {
            const source = providerSource();
            const { base, opencode, bearer } = apiCredentials(source);
            const route = !opencode
                ? "API externa"
                : base === goURL
                  ? "OpenCode Go"
                  : "OpenCode Console (fora do Go)";
            record(
                route +
                    " · " +
                    (bearer ? "ANTHROPIC_AUTH_TOKEN" : "ANTHROPIC_API_KEY") +
                    " · " +
                    (source === process.env
                        ? "terminal"
                        : ".claude/provider.local.env") +
                    " · subagentes " +
                    cfg.settings.env.CLAUDE_CODE_SUBAGENT_MODEL,
            );
        }
        record("Teste 1/2 · decisão com MCP e subagente");
        const s = {
            so: "linux",
            cpu_pct: 85,
            energia: "balanced",
            tomada: true,
            ram_mib: 16384,
            disponivel_mib: 8192,
            isolado: false,
        };
        const choices = { energia: "performance" };
        ask(s, choices, cfg, { mode: "plan" }, folder);
        record(
            "MCP · diagnóstico, subagente tuning-rollback e decisão conferidos",
        );
        record("Teste 2/2 · workflow com dois revisores");
        const flow = ask(s, choices, cfg, { mode: "workflow" }, folder);
        record(
            "Workflow · " +
                flow.tarefa +
                " · " +
                flow.subagentes +
                " revisores concluídos",
        );
    } catch (e) {
        record("Validação incompleta · " + (e.code || e.message));
        process.exitCode = 1;
    } finally {
        const file = join(folder, "VALIDACAO.md");
        writeFileSync(
            file,
            "# Validação do laboratório\n\n" +
                report.map((x) => "- " + x).join("\n") +
                "\n",
            { flag: "wx", mode: 0o600 },
        );
        console.log(file);
    }
}
try {
    main();
} catch {
    console.error(
        "Validação interrompida. Confira opções, versões e arquivos locais.",
    );
    process.exitCode = 1;
}
