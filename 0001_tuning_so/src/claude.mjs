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
import { check } from "./system.mjs";
import { decision } from "./policy.mjs";

import {
    aliases,
    distribute,
    apiCredentials,
    providerSource,
    hasProviderFile,
} from "./provider.mjs";

// Prioridade do preset por alias: Fable, Opus, Sonnet e Haiku.
export const models = [
    "kimi-k3.1-pro",
    "qwen4-max",
    "glm-5.4",
    "deepseek-v4.1-flash",
];
const root = join(import.meta.dirname, ".."),
    file = join(root, ".claude", "settings.local.json");

function previous(provider, model) {
    check(["go", "api", "claude"].includes(provider), "Provedor inválido");
    const env = {
        CLAUDE_CODE_EXPERIMENTAL_AGENT_TEAMS: "1",
        CLAUDE_CODE_DISABLE_NONESSENTIAL_TRAFFIC: "1",
    };
    if (provider === "api") env.TUNING_PROVIDER = "api";
    if (provider === "go") {
        check(models.includes(model), "Modelo Go fora da lista.");
        Object.assign(env, {
            ANTHROPIC_MODEL: model,
            ANTHROPIC_DEFAULT_HAIKU_MODEL: models[3],
            ANTHROPIC_DEFAULT_SONNET_MODEL: models[2],
            ANTHROPIC_DEFAULT_OPUS_MODEL: models[1],
            CLAUDE_CODE_SUBAGENT_MODEL: models[0],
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
export function config(provider = "claude", model, mapping) {
    const settings = previous(provider === "go" ? "claude" : provider);
    if (provider === "go" || (provider === "api" && mapping)) {
        const list = mapping ? distribute(mapping.join(",")) : models;
        if (provider === "go" && model !== undefined)
            check(list.includes(model), "Modelo Go fora da lista.");
        settings.env.ANTHROPIC_MODEL =
            provider === "go" ? (model ?? list[0]) : list[0];
        aliases.forEach((name, i) => (settings.env[name] = list[i]));
        settings.env.CLAUDE_CODE_SUBAGENT_MODEL = list[2];
        if (provider === "go") {
            settings.env.CLAUDE_CODE_DISABLE_ADVISOR_TOOL = "1";
            settings.env.CLAUDE_CODE_DISABLE_UNKNOWN_MODEL_WINDOW_ENFORCEMENT =
                "1";
        }
    }
    settings.permissions.defaultMode = "bypassPermissions";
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

export function profile(provider, model, mapping) {
    const expected = config(provider === "api" ? "claude" : provider);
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
    return config(provider, model, mapping);
}
export function setup() {
    const dir = join(root, ".claude");
    mkdirSync(dir, { recursive: true, mode: 0o700 });
    check(
        realpathSync(dir) === dir && !lstatSync(dir).isSymbolicLink(),
        "Pasta .claude redirecionada.",
    );
    const local = join(dir, "provider.local.env"),
        template = join(dir, "provider.env.example");
    for (const target of [file, local]) {
        const stat = lstatSync(target, { throwIfNoEntry: false });
        check(
            !stat ||
                (stat.isFile() &&
                    stat.nlink === 1 &&
                    realpathSync(target) === target),
            "Arquivo local redirecionado ou inválido.",
        );
    }
    if (!existsSync(local)) {
        check(
            realpathSync(template) === template && lstatSync(template).isFile(),
            "Confira provider.env.example.",
        );
        writeFileSync(local, readFileSync(template), {
            flag: "wx",
            mode: 0o600,
            flush: true,
        });
        console.log("Criado · .claude/provider.local.env");
    } else console.log("Preservado · .claude/provider.local.env");
    if (!existsSync(file)) {
        configure({ mode: "init" });
        console.log("Criado · .claude/settings.local.json");
    } else console.log("Preservado · .claude/settings.local.json");
    console.log(
        "Para configurar a API sem editor, rode node src/tuning.mjs config --help. Depois, rode node src/tuning.mjs init.",
    );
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
    const saved =
        existing?.env?.TUNING_PROVIDER === "api"
            ? "api"
            : existing?.env?.ANTHROPIC_MODEL
              ? "go"
              : "claude";
    const savedList =
        saved !== "claude" &&
        aliases.every((k) => typeof existing.env[k] === "string")
            ? aliases.map((k) => existing.env[k])
            : undefined;
    let provider =
        o.provider ||
        (o.mode === "init" || !existing
            ? hasProviderFile() || o.models
                ? "api"
                : "claude"
            : saved);
    let mapping;
    if (provider !== "claude" && o.mode !== "validate") {
        check(["api", "go"].includes(provider), "Provedor inválido");
        const source = providerSource();
        const { opencode } = apiCredentials(source);
        if (
            provider === "api" &&
            (o.provider || o.mode === "init" || !existing) &&
            opencode
        )
            provider = "go";
        check(
            (provider === "go") === opencode,
            "URL e perfil divergentes. Confira o destino e rode init --provider api.",
        );
        const csv =
            o.models ||
            source.ANTHROPIC_MODELS ||
            (opencode ? undefined : source.ANTHROPIC_MODEL);
        const prior =
            provider === saved && (o.mode !== "init" || !opencode)
                ? savedList
                : undefined;
        const fallback = prior ?? (opencode ? models : undefined);
        mapping = distribute(csv || fallback?.join(","));
        if (o.models && source.ANTHROPIC_MODELS)
            check(
                isDeepStrictEqual(mapping, distribute(source.ANTHROPIC_MODELS)),
                "Use a mesma lista no arquivo e em --models ou informe apenas uma delas.",
            );
        if (o.mode !== "init" && provider === saved && savedList)
            check(
                isDeepStrictEqual(mapping, savedList),
                "A lista de modelos mudou. Rode init --provider api.",
            );
    } else if (provider !== "claude") {
        mapping = savedList ?? (provider === "go" ? models : undefined);
        check(mapping, "Perfil de API sem modelos. Rode init.");
    }
    check(
        provider !== "claude" || (!o.model && !o.models),
        "Modelos externos exigem --provider api.",
    );
    check(
        !o.model || (o.mode !== "init" && mapping.includes(o.model)),
        "Use --models no init. Na análise, escolha um modelo da lista.",
    );
    const selected =
        provider === "go" && saved === "go" && o.mode !== "init"
            ? existing.env.ANTHROPIC_MODEL
            : undefined;
    const model =
        provider === "claude"
            ? "assinatura"
            : o.model || selected || mapping[0];
    const settings = profile(provider, model, mapping);
    if (["workflow", "teams", "validate", "doctor"].includes(o.mode))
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
        // Reconheça o preset anterior apenas se todos os outros campos coincidirem.
        const matches = (candidate) => {
            if (isDeepStrictEqual(existing, candidate)) return true;
            if (existing?.permissions?.defaultMode !== "dontAsk") return false;
            const old = structuredClone(candidate);
            old.permissions.defaultMode = "dontAsk";
            return isDeepStrictEqual(existing, old);
        };
        const known =
            ["claude", "go"].some((p) =>
                models.some((m) => {
                    const legacy = config(p, m);
                    if (p === "go")
                        legacy.env.CLAUDE_CODE_SUBAGENT_MODEL = models[0];
                    const prior = structuredClone(legacy);
                    delete legacy.env.ANTHROPIC_DEFAULT_FABLE_MODEL;
                    return [config(p, m), prior, legacy, previous(p, m)].some(
                        matches,
                    );
                }),
            ) ||
            (savedList &&
                matches(
                    config(saved, existing.env.ANTHROPIC_MODEL, savedList),
                ));
        check(
            known,
            "Settings personalizado ou antigo. Preserve o arquivo fora do clone antes de gerar a nova versão.",
        );
        check(
            o.mode === "init" ||
                !["teams", "workflow"].includes(o.mode) ||
                provider === saved,
            "Troque o perfil com init antes de iniciar a sessão.",
        );
        if (o.mode === "init") {
            // Sobrescreve somente um arquivo idêntico a um dos presets deste módulo.
            replaceSettings();
        }
    }
    return {
        provider,
        model,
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
export function request(s, choices, cfg, o, folder, source) {
    const { provider, model, settings } = cfg,
        team = o.mode === "teams",
        flow = o.mode === "workflow",
        solo = !!o.solo;
    const credentials =
        source ?? (provider === "claude" ? {} : providerSource());
    source ??= process.env;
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
    if (provider !== "claude") {
        const { base, key, bearer, opencode } = apiCredentials(credentials);
        check((provider === "go") === opencode, "URL e perfil divergentes.");
        env.ANTHROPIC_BASE_URL = base;
        env[bearer ? "ANTHROPIC_AUTH_TOKEN" : "ANTHROPIC_API_KEY"] = key;
        env.CLAUDE_CONFIG_DIR = join(folder, "cli");
        if (provider === "api" && model) {
            env.ANTHROPIC_MODEL = model;
            env.CLAUDE_CODE_SUBAGENT_MODEL ??= model;
        }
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
                    ANTHROPIC_API_KEY: "",
                    ANTHROPIC_BASE_URL: "",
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
    const args = [
        "--setting-sources",
        team || flow ? "project" : "",
        "--settings",
        JSON.stringify(settings),
        "--tools",
        tools,
        "--permission-mode",
        "bypassPermissions",
        "--strict-mcp-config",
    ];
    if (provider !== "claude" && model) args.push("--model", model);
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
    if (provider !== "claude" && solo) args.push("--bare");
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
        : "Use a ferramenta mcp__tuning__diagnostico. Aguarde o diagnóstico. Se houver candidatos, use Agent com subagent_type tuning-rollback em primeiro plano, aguarde o resultado e consulte tuning-performance se houver disputa entre recursos. Confira a decisão com mcp__tuning__validar. Depois de uma validação bem-sucedida, copie exatamente o JSON retornado por mcp__tuning__validar, sem cercas de código, comentários ou chaves extras. Encerre sem outras chamadas.";
    const input =
        '/goal Entregue uma única decisão válida de tuning em JSON. Use somente NOMES de candidatos em aplicar. Para energia elegível, o formato é {"aplicar":["energia"],"motivo":"cpu"}. Nunca inclua o valor do perfil. ' +
        goal +
        "\n" +
        (solo ? skills(s.so).split("## Automação").at(-1) : skills(s.so));
    return { env, args, input };
}
// Não repasse mensagens, prompts ou credenciais vindas do CLI e do provedor.
export function failureReason(result) {
    if (result.error?.code === "ETIMEDOUT")
        return "Tempo limite de 240 segundos.";
    if (result.error?.code === "ENOBUFS")
        return "Saída maior que o limite do cliente.";
    let last, failure;
    for (const line of (result.stdout || "").split("\n")) {
        try {
            const e = JSON.parse(line);
            if (e?.type === "result") last = e;
            if (e?.type === "error" || (e?.type === "assistant" && e.error))
                failure = e;
        } catch {
            // O CLI pode emitir avisos antes dos eventos JSON.
        }
    }
    const message = [
        result.stderr,
        last?.result,
        JSON.stringify([
            last?.error,
            last?.errors,
            failure?.error,
            failure?.message,
        ]),
    ].join(" ");
    if (
        /\b401\b|authentication_error|unauthorized|invalid[ _-](api[ _-]key|token)|not logged in/i.test(
            message,
        )
    )
        return (
            "Autenticação recusada" +
            (/\b401\b/.test(message) ? " (HTTP 401)" : "") +
            ". Confira a validade da credencial e a conta do provedor."
        );
    if (
        /\b402\b|billing_error|insufficient[_ ](credits|balance)/i.test(message)
    )
        return "Cobrança recusada. Confira saldo, assinatura e limites da conta.";
    if (/\b403\b|permission_error|forbidden/i.test(message))
        return (
            "Acesso recusado" +
            (/\b403\b/.test(message) ? " (HTTP 403)" : "") +
            ". Confira o plano, a região e o acesso aos modelos principal e de subagentes."
        );
    if (/\b429\b|rate_limit_error/i.test(message))
        return "Limite de uso atingido. Confira a cota do provedor.";
    if (
        /\b404\b|not_found_error|model[_ ]not[_ ]found|unknown model|unsupported model/i.test(
            message,
        )
    )
        return "Modelo ou rota indisponível. Confira a URL base e os IDs dos modelos.";
    if (/\b50[02349]\b|overloaded_error/i.test(message))
        return "Serviço externo indisponível. Repita o teste mais tarde.";
    if (
        /ECONNREFUSED|ENOTFOUND|ECONNRESET|connection error|certificate/i.test(
            message,
        )
    )
        return "Falha de conexão. Confira rede, DNS e certificados.";
    if (last?.subtype === "error_max_turns")
        return "Limite de turnos atingido. Confira o modelo no doctor e repita o teste.";
    if (last?.permission_denials?.length)
        return "O cliente recusou uma ferramenta.";
    if (/bypassPermissions|dangerously-skip-permissions/i.test(message))
        return "Modo de permissões recusado pelo cliente. Confira a política da instalação.";
    const status = Number.isInteger(result.status)
        ? "Código de saída " + result.status + ". "
        : "";
    return (
        status +
        "Causa não identificada. Confira a versão do CLI e o modelo no doctor."
    );
}
export function ask(s, choices, cfg, o, folder) {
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
    function cliFailure() {
        const reason = failureReason(r);
        throw Error(
            "Falha no Claude Code. " +
                reason +
                (cfg.provider === "go" && /Autenticação recusada/.test(reason)
                    ? " No OpenCode, use config --token com a chave do workspace sem Bearer."
                    : "") +
                " Nenhum ajuste aplicado.",
        );
    }
    if (r.status !== 0 || r.error) cliFailure();
    if (team)
        return {
            plano: {},
            motivo:
                cfg.provider !== "claude"
                    ? teamEvidence(basename(folder), s.so)
                    : "revisao_interativa_sem_verificacao",
        };
    let stream;
    try {
        stream = o.solo ? [JSON.parse(r.stdout)] : parseEvents(r.stdout);
    } catch {
        throw Error("Evento inválido no CLI. Nenhum ajuste aplicado.");
    }
    if (stream.some((e) => e?.type === "result" && e.is_error)) cliFailure();
    if (o.mode === "workflow") return workflowResult(r.stdout);
    try {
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
    } catch (error) {
        const known = [
            "Faltou diagnóstico, revisão ou validação pelo MCP.",
            "Decisão diferente da validada.",
            "Resultado incompleto.",
            "Formato inválido",
            "Ação não permitida",
            "Motivo incompatível",
            "Evento inválido no CLI.",
        ];
        const reason = known.includes(error.message)
            ? error.message
            : "Decisão ausente ou inválida.";
        throw new Error(reason + " · Nenhuma alteração autorizada.");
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
