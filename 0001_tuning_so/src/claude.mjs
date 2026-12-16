import {
    events as parseEvents,
    assistedDecision,
    teamEvidence,
} from "./evidence.mjs";
import { createHash, randomUUID } from "node:crypto";
import {
    existsSync,
    renameSync,
    readFileSync,
    writeFileSync,
    lstatSync,
    mkdirSync,
    realpathSync,
} from "node:fs";
import { join, basename } from "node:path";
import { spawnSync } from "node:child_process";
import { isDeepStrictEqual } from "node:util";
import { check, admin } from "./system.mjs";
import { decision } from "./policy.mjs";

export const models = [
    "deepseek-v4.1-flash",
    "glm-5.4",
    "qwen4-max",
    "kimi-k3.1-pro",
];
const root = join(import.meta.dirname, ".."),
    file = join(root, ".claude", "settings.local.json");
const go = "https://opencode.ai/inference/go/anthropic";
function previous(provider, model) {
    check(["go", "claude"].includes(provider), "Provedor inválido");
    const env = {
        CLAUDE_CODE_EXPERIMENTAL_AGENT_TEAMS: "1",
        CLAUDE_CODE_DISABLE_NONESSENTIAL_TRAFFIC: "1",
    };
    if (provider === "go") {
        check(models.includes(model), "Modelo Go fora da lista.");
        Object.assign(env, {
            ANTHROPIC_MODEL: model,
            ANTHROPIC_DEFAULT_HAIKU_MODEL: models[0],
            ANTHROPIC_DEFAULT_SONNET_MODEL: models[1],
            ANTHROPIC_DEFAULT_OPUS_MODEL: models[2],
            CLAUDE_CODE_SUBAGENT_MODEL: models[3],
            CLAUDE_CODE_DISABLE_ADVISOR_TOOL: "1",
            CLAUDE_CODE_DISABLE_UNKNOWN_MODEL_WINDOW_ENFORCEMENT: "1",
        });
    }
    return {
        env,
        teammateMode: "in-process",
        permissions: {
            defaultMode: "dontAsk",
            allow: [
                "Agent",
                "Skill",
                "mcp__tuning__diagnostico",
                "mcp__tuning__validar",
            ],
            deny: [
                "Bash",
                "PowerShell",
                "Read",
                "Write",
                "Edit",
                "NotebookEdit",
                "WebFetch",
                "WebSearch",
                "AskUserQuestion",
            ],
        },
    };
}

export const teamTools = [
    "Agent",
    "Skill",
    "TeamCreate",
    "TeamDelete",
    "SendMessage",
    "TaskCreate",
    "TaskGet",
    "TaskList",
    "TaskUpdate",
];
export function config(provider = "go", model = models[0]) {
    const settings = previous(provider, model);
    settings.disableWorkflows = false;
    settings.env.CLAUDE_CODE_WORKFLOW_MAX_CONCURRENT_AGENTS = "2";
    settings.permissions.allow = [
        ...teamTools,
        "Workflow(tuning-review)",
        "mcp__tuning__diagnostico",
        "mcp__tuning__validar",
    ];
    return settings;
}

export function profile(provider, model) {
    const expected = config(provider);
    const path = join(
        root,
        ".claude",
        provider === "go" ? "settingsoc.json" : "settings-claude.json",
    );
    check(
        !lstatSync(path).isSymbolicLink() &&
            realpathSync(path) === path &&
            isDeepStrictEqual(JSON.parse(readFileSync(path, "utf8")), expected),
        "Preset divergente. Confira os modelos, o workflow e as permissões.",
    );
    return config(provider, model);
}
export function configure(o) {
    const dir = join(root, ".claude");
    mkdirSync(dir, { recursive: true, mode: 0o700 });
    check(
        !lstatSync(dir).isSymbolicLink() && realpathSync(dir) === dir,
        "Pasta .claude redirecionada.",
    );
    let existing = null,
        upgrade = false;
    const stat = lstatSync(file, { throwIfNoEntry: false });
    if (stat) {
        check(
            stat.isFile() && stat.nlink === 1 && realpathSync(file) === file,
            "Settings redirecionado.",
        );
        const original = readFileSync(file, "utf8");
        if (
            o.mode === "init" &&
            createHash("sha256")
                .update(original.replaceAll("\r\n", "\n"))
                .digest("hex") ===
                "c1ca8de1c51ec6b2f5ede88cbfc0d50906266f22eb90aff1a413e5a67af91621"
        ) {
            const backup = join(dir, "settings.local.json.v1");
            if (!existsSync(backup))
                writeFileSync(backup, original, { flag: "wx", mode: 0o600 });
            else
                check(
                    readFileSync(backup, "utf8") === original,
                    "Backup v1 divergente.",
                );
            upgrade = true;
        } else {
            try {
                existing = JSON.parse(original);
            } catch {
                throw Error("JSON do settings inválido.");
            }
            check(existing && typeof existing === "object", "Settings vazio.");
        }
    }
    const provider =
        o.provider ||
        process.env.TUNING_PROVIDER ||
        (existing && !existing.env?.ANTHROPIC_MODEL ? "claude" : "go");
    const model =
        o.model ||
        process.env.OPENCODE_MODEL ||
        existing?.env?.ANTHROPIC_MODEL ||
        models[0];
    check(provider !== "claude" || !o.model, "--model exige OpenCode Go.");
    const settings = profile(provider, model);
    if (["workflow", "teams", "validate"].includes(o.mode))
        check(
            !lstatSync(join(dir, "settings.json"), { throwIfNoEntry: false }),
            "Configuração de projeto adicional. Use o clone dedicado sem settings.json compartilhado.",
        );
    function replaceSettings() {
        const tmp = file + "." + randomUUID();
        writeFileSync(tmp, JSON.stringify(settings, null, 2) + "\n", {
            mode: 0o600,
            flag: "wx",
            flush: true,
        });
        renameSync(tmp, file);
    }
    if (upgrade) replaceSettings();
    else if (!existing)
        writeFileSync(file, JSON.stringify(settings, null, 2) + "\n", {
            flag: "wx",
            mode: 0o600,
        });
    else if (!isDeepStrictEqual(existing, settings)) {
        const known = ["claude", "go"].some((p) =>
            models.some(
                (m) =>
                    isDeepStrictEqual(existing, config(p, m)) ||
                    isDeepStrictEqual(existing, previous(p, m)),
            ),
        );
        check(
            known,
            "Settings personalizado ou antigo. Preserve o arquivo fora do clone antes de gerar a nova versão.",
        );
        if (o.mode === "init") {
            // Sobrescreve somente um arquivo idêntico a um dos presets deste módulo.
            replaceSettings();
        }
    }
    return {
        provider,
        model: provider === "go" ? model : "assinatura",
        settings,
    };
}
export function skills(os) {
    check(["linux", "windows", "macos"].includes(os), "SO inválido");
    const content = (name) =>
        readFileSync(
            join(root, ".claude", "skills", name, "SKILL.md"),
            "utf8",
        ).replace(/^---[\s\S]*?---\s*/, "");
    return (
        content("tuning").split("## Equipe interativa")[0] +
        "\n" +
        content("tuning-" + os)
    );
}
export function request(s, choices, cfg, o, folder, source = process.env) {
    const { provider, model, settings } = cfg,
        team = o.mode === "teams",
        flow = o.mode === "workflow",
        solo = !!o.solo;
    const medicao = { ...s };
    delete medicao.perfis;
    delete medicao.instante;
    if (s.so === "windows" && typeof medicao.energia === "string")
        medicao.energia = medicao.energia.slice(0, 8);
    const payload = JSON.stringify({ medicao, candidatos: choices });
    const env = Object.fromEntries(
        Object.entries(source).filter(([k]) =>
            /^(HOME|USERPROFILE|PATH|SYSTEMROOT|SYSTEMDRIVE|LOCALAPPDATA|APPDATA|TEMP|TMP|TMPDIR|WINDIR|PROGRAMFILES|PROGRAMFILES\(X86\)|COMSPEC|LANG|PATHEXT|SHELL|TERM|COLORTERM|USER|LOGNAME|USERNAME)$/i.test(
                k,
            ),
        ),
    );
    Object.assign(env, settings.env);
    if (provider === "go") {
        const token = source.OPENCODE_API_KEY?.trim();
        check(
            token && !/\s/.test(token),
            "Defina OPENCODE_API_KEY no terminal.",
        );
        Object.assign(env, {
            ANTHROPIC_BASE_URL: go,
            ANTHROPIC_AUTH_TOKEN: token,
            CLAUDE_CONFIG_DIR: join(folder, "cli"),
        });
    }
    const system = readFileSync(join(root, "CLAUDE.md"), "utf8");
    const agents = {
        "tuning-performance": {
            description: "Revisor de CPU, memória e paginação",
            tools: [],
            prompt: "Opine em uma frase sobre a evidência de pressão da carga. Use só o resumo entregue.",
        },
        "tuning-rollback": {
            description: "Revisor de reversibilidade",
            tools: [],
            prompt: "Inspecione os candidatos e aponte em uma frase riscos da aplicação ou reversão. Não execute comandos.",
        },
    };
    const mcp = {
        mcpServers: {
            tuning: {
                command: process.execPath,
                args: [join(import.meta.dirname, "bridge.mjs")],
                env: {
                    TUNING_SAMPLE: payload,
                    ANTHROPIC_AUTH_TOKEN: "",
                    OPENCODE_API_KEY: "",
                },
            },
        },
    };
    const tools = solo
        ? ""
        : flow
          ? "Workflow"
          : team
            ? teamTools.join(",")
            : "Agent";
    const mode =
        solo && source.TUNING_PERMISSION_MODE !== "dontAsk"
            ? "bypassPermissions"
            : "dontAsk";
    const args = [
        "--setting-sources",
        team || flow ? "project" : "",
        "--settings",
        JSON.stringify(settings),
        "--tools",
        tools,
        "--permission-mode",
        mode,
        "--strict-mcp-config",
    ];
    if (provider === "go") args.push("--model", model);
    if (flow) {
        check(!solo, "Workflow exige sua ferramenta nativa.");
        args.push(
            "-p",
            "--verbose",
            "--no-session-persistence",
            "--output-format",
            "stream-json",
            "--max-turns",
            "6",
            "--system-prompt",
            "Execute uma única vez o Workflow salvo tuning-review pelo nome com os argumentos fornecidos. Aguarde as duas avaliações. Retorne o resultado sem inventar.",
        );
        return { env, args, input: "/tuning-review " + payload };
    }
    if (!solo)
        args.push(
            "--mcp-config",
            JSON.stringify(mcp),
            "--agents",
            JSON.stringify(agents),
        );
    if (team) {
        args.push(
            "--append-system-prompt",
            "MODO INTERATIVO /tuning. A sessão é uma revisão em equipe, nunca -p. Antes de responder, consulte mcp__tuning__diagnostico e Skill, lance os dois colegas nomeados, cruze pareceres via SendMessage, aguarde ambos e valide a decisão pelo MCP. Mesmo sem candidatos, cumpra essas etapas. O JSON é apenas a entrada do MCP. Informe o resultado em português. Preserve SSH, serviços e arquivos. Códigos da decisão do MCP · " +
                system.slice(
                    system.indexOf("Para lista vazia"),
                    system.indexOf("Prefira uma hipótese"),
                ),
            "/tuning",
        );
        return { env, args };
    }
    if (provider === "go" && solo) args.push("--bare");
    env.CLAUDE_AGENT_SDK_DISABLE_BUILTIN_AGENTS = "1";
    args.push(
        "-p",
        "--no-session-persistence",
        "--max-turns",
        solo ? "3" : "6",
        "--system-prompt",
        system,
        "--output-format",
        solo ? "json" : "stream-json",
    );
    if (!solo) args.push("--verbose");
    const goal = solo
        ? "Analise diretamente os dados abaixo sem ferramentas ou delegação. " +
          payload
        : "Use a ferramenta mcp__tuning__diagnostico. Aguarde o diagnóstico. Se houver candidatos, use Agent com subagent_type tuning-rollback em primeiro plano, aguarde o resultado e consulte tuning-performance se houver disputa entre recursos. Confira a decisão com mcp__tuning__validar. A meta termina assim que entregar o JSON final com aplicar e motivo. Após validar uma vez, encerre.";
    const input =
        '/goal Entregue uma única decisão válida de tuning em JSON. Use somente NOMES de candidatos em aplicar. Para energia elegível, o formato é {"aplicar":["energia"],"motivo":"cpu"}. Nunca inclua o valor do perfil. ' +
        goal +
        "\n" +
        (solo ? skills(s.so).split("## Automação").at(-1) : skills(s.so));
    return { env, args, input };
}
export function ask(s, choices, cfg, o, folder) {
    check(!admin(), "Execute o Claude Code como usuário comum.");
    const { args, env, input } = request(s, choices, cfg, o, folder);
    const team = o.mode === "teams";
    if (team)
        check(
            process.stdin.isTTY && !o.solo,
            "teams requer terminal interativo e não aceita --solo.",
        );
    const r = spawnSync("claude", args, {
        cwd: root,
        env,
        input,
        encoding: "utf8",
        stdio: team ? "inherit" : "pipe",
        timeout: team ? undefined : 240000,
        maxBuffer: 4 * 1024 * 1024,
        windowsHide: !team,
    });
    if (r.error?.code === "ENOENT")
        throw new Error("Instale o executável nativo claude no PATH.");
    check(
        r.status === 0,
        "Falha no Claude Code. Confira login, chave, cota, versão e permissões. Nenhum ajuste autorizado.",
    );
    if (team)
        return {
            plano: {},
            motivo:
                cfg.provider === "go"
                    ? teamEvidence(basename(folder), s.so)
                    : "revisao_interativa_sem_verificacao",
        };
    if (o.mode === "workflow") return workflowResult(r.stdout);
    try {
        const stream = o.solo ? [JSON.parse(r.stdout)] : parseEvents(r.stdout);
        const data = stream.at(-1);
        check(
            !data.is_error &&
                data.subtype === "success" &&
                !data.permission_denials?.length,
            "Resultado incompleto.",
        );
        const result = o.solo
            ? decision(data.result, choices)
            : assistedDecision(stream, choices);
        return {
            ...result,
            turnos: data.num_turns,
            mcp_validado: !o.solo,
            subagentes: data.subagent_stats?.completed ?? null,
            modelos: Object.keys(data.modelUsage || {}).filter((x) =>
                /^[a-zA-Z0-9_.-]{1,90}$/.test(x),
            ),
        };
    } catch {
        throw new Error(
            "Decisão ausente ou inválida. Nenhuma alteração autorizada.",
        );
    }
}

export function workflowResult(stdout) {
    const events = parseEvents(stdout);
    const init = events.find(
        (e) => e.type === "system" && e.subtype === "init",
    );
    const started = events.filter(
        (e) =>
            e.type === "system" &&
            e.subtype === "task_started" &&
            e.task_type === "local_workflow",
    );
    const task = started[0];
    const results = events.filter((e) => e.type === "result");
    const agents = new Map();
    const notifications = events.filter(
        (e) =>
            e.type === "system" &&
            e.subtype === "task_notification" &&
            e.task_id === task?.task_id,
    );
    check(
        new Set(events.map((e) => e.session_id).filter(Boolean)).size <= 1 &&
            notifications.length === 1 &&
            notifications[0].status === "completed" &&
            events.indexOf(init) < events.indexOf(task) &&
            events.indexOf(task) < events.indexOf(notifications[0]),
        "Sequência de workflow inválida.",
    );
    for (const e of events) {
        if (
            e.type !== "system" ||
            e.task_id !== task?.task_id ||
            !Array.isArray(e.workflow_progress)
        )
            continue;
        check(events.indexOf(e) > events.indexOf(task), "Progresso prematuro.");
        for (const a of e.workflow_progress)
            if (
                a.type === "workflow_agent" &&
                a.agentId &&
                a.state === "done"
            ) {
                check(
                    events.indexOf(e) <= events.indexOf(notifications[0]) &&
                        (!agents.has(a.agentId) ||
                            agents.get(a.agentId) === a.label),
                    "Revisor divergente.",
                );
                agents.set(a.agentId, a.label);
            } else if (a.type === "workflow_agent")
                check(
                    !["failed", "error", "cancelled", "stopped"].includes(
                        a.state,
                    ),
                    "Falha de revisor.",
                );
    }
    check(
        init?.tools?.includes("Workflow") &&
            init.slash_commands?.includes("tuning-review") &&
            agents.size === 2 &&
            ["CPU e memória", "risco e reversão"].every((label) =>
                [...agents.values()].includes(label),
            ) &&
            started.length === 1 &&
            task.workflow_name === "tuning-review" &&
            typeof task.task_id === "string" &&
            /^[a-zA-Z0-9_-]{3,100}$/.test(task.task_id) &&
            events.some(
                (e) =>
                    e.type === "system" &&
                    e.subtype === "task_notification" &&
                    e.task_id === task.task_id &&
                    e.status === "completed",
            ) &&
            results.length > 0 &&
            results.every(
                (r) =>
                    r.subtype === "success" &&
                    !r.is_error &&
                    !r.permission_denials?.length,
            ),
        "Workflow sem conclusão comprovada. Verifique versão do CLI, provedor e políticas.",
    );
    return {
        plano: {},
        motivo: "revisao_workflow",
        workflow: task.workflow_name,
        tarefa: task.task_id,
        estado: "completed",
        subagentes: agents.size,
        turnos: results.reduce((n, r) => n + (r.num_turns || 0), 0),
        parecer: String(results.at(-1)?.result ?? "")
            .replace(/[\u0000-\u001f\u007f-\u009f]/g, " ")
            .replace(/oc_sk_[\w-]+/g, "[omitido]")
            .slice(0, 2000),
        modelos: [
            ...new Set(results.flatMap((e) => Object.keys(e.modelUsage || {}))),
        ],
    };
}
