import test from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { join } from "node:path";
import { readFileSync } from "node:fs";
import {
    options,
    decision,
    valid,
    context,
    apply,
    restore,
    budget,
} from "../src/policy.mjs";
import { request, config, models, skills } from "../src/claude.mjs";
import {
    balanced,
    fast,
    saver,
    cpuIndex,
    macHighPower,
} from "../src/system.mjs";
const linux = {
    so: "linux",
    cpu_pct: 76,
    cpu_logicas: 12,
    tomada: true,
    ram_mib: 16384,
    disponivel_mib: 8192,
    energia: "balanced",
    perfis: ["power-saver", "balanced", "performance"],
    swap_mib: 500,
    swap_total_mib: 2048,
    swappiness: 60,
    comprimida: false,
    isolado: false,
    psi_cpu: 8,
    psi_ram: 1,
    psi_io: 3,
    suja_mib: 80,
    dirty_bg: 10,
    dirty_ratio: 20,
    dirty_bytes: 0,
    autogrupo: 0,
    cache_vfs: 120,
    vfs_denom: 100,
    swap_in_pag_s: 12,
    swap_out_pag_s: 4,
    mapas: 65530,
    backlog: 128,
};
const mac = {
    ...linux,
    so: "macos",
    pressao_vm: 1,
    energia: 1,
    chave: "powermode",
    maxfiles: 100000,
    arquivos_abertos: 90000,
    maxfiles_proc: 50000,
};
const win = {
    ...linux,
    so: "windows",
    energia: balanced,
    perfis: [balanced, fast, saver],
    commit_mib: 5000,
    limite_commit_mib: 16000,
    cpu_max_ac: 95,
    tcp_janela: "Restricted",
};
const deep = { deep: true, backlog: 512, maps: 262144 };
function mock(s, fail) {
    const state = { ...s },
        events = [];
    let journal;
    const io = {
        measure: async () => ({ ...state }),
        save: (rows) => {
            journal = structuredClone(rows);
        },
        change(k, v) {
            assert.ok(journal[k]);
            events.push(k);
            if (k === fail) throw Error("falha simulada");
            state[k] = v;
        },
    };
    return { io, state, events, rows: () => journal };
}
test("Linux · limites", () =>
    assert.deepEqual(options(linux, deep), {
        energia: "performance",
        autogrupo: 1,
        dirty_bg: 8,
        cache_vfs: 110,
        swappiness: 50,
        mapas: 262144,
    }));
test("Linux · bloqueios", () => {
    for (const delta of [
        { isolado: true },
        { tomada: false },
        { tomada: null },
        { disponivel_mib: 100 },
        { psi_ram: 11 },
    ])
        assert.deepEqual(options({ ...linux, ...delta }, deep), {});
});
test("Linux · writeback em bytes preservado", () =>
    assert.equal(
        options({ ...linux, dirty_bytes: 100 }, deep).dirty_bg,
        undefined,
    ));
test("Linux · escala VFS", () =>
    assert.equal(
        options({ ...linux, vfs_denom: 200 }, deep).cache_vfs,
        undefined,
    ));
test("Swap · sem leituras", () =>
    assert.equal(
        options({ ...linux, swap_in_pag_s: 0 }, deep).swappiness,
        undefined,
    ));
test("Swap · zram", () => {
    const a = options(
        { ...linux, somente_zram: true, page_cluster: 3, comprimida: true },
        deep,
    );
    assert.equal(a.page_cluster, 0);
    assert.equal(a.swappiness, undefined);
});
test("Swap · zswap não admite alvo manual", () =>
    assert.deepEqual(
        options({ ...linux, comprimida: true }, { swappiness: 50 }),
        {},
    ));
test("Swap · passo limitado", () =>
    assert.deepEqual(options(linux, { swappiness: 10 }), {}));
test("Filtro isolado", () =>
    assert.deepEqual(options(linux, { ...deep, only: "cache_vfs" }), {
        cache_vfs: 110,
    }));
test("macOS · teto e tomada", () =>
    assert.deepEqual(options(mac, deep), {
        maxfiles: 125000,
        energia: 0,
    }));
test("macOS · pressão", () =>
    assert.deepEqual(options({ ...mac, pressao_vm: 2 }, deep), {}));
test("Windows · teto no plano atual", () =>
    assert.deepEqual(
        options(win, { deep: true, performance: true, only: "cpu_max_ac" }),
        { cpu_max_ac: 100 },
    ));
test("Windows · sem escrita dupla", () =>
    assert.deepEqual(options(win, { deep: true, performance: true }), {
        energia: fast,
    }));
test("Windows · TCP excluído", () =>
    assert.deepEqual(options(win, { deep: true, tcpNormal: true }), {
        energia: fast,
    }));
test("Windows · compressão", () =>
    assert.deepEqual(
        options(
            {
                ...win,
                compressao: false,
                commit_mib: 15000,
                cpu_pct: 25,
                paginas_lidas_s: 2,
            },
            deep,
        ),
        { compressao: true },
    ));
test("Windows · parsing de powercfg", () =>
    assert.equal(
        cpuIndex("0x00000000 0x00000064 0x00000001 0x0000005f 0x00000032"),
        95,
    ));
test("Windows · plano trocado", () =>
    assert.throws(() =>
        context(win, "cpu_max_ac", { antes: 95, alvo: 100, plano: fast }),
    ));
test("JSON · trabalha só com os IDs elegíveis", () =>
    assert.deepEqual(
        decision(
            '{"aplicar":["dirty_bg"],"motivo":"ajuste"}',
            options(linux, deep),
        ).plano,
        { dirty_bg: 8 },
    ));
test("JSON · rejeita chaves repetidas e texto livre", () => {
    for (const entry of [
        "ls",
        "{}",
        '{"aplicar":[],"aplicar":[],"motivo":"memoria"}',
        '{"aplicar":["reboot"],"motivo":"ajuste"}',
        '{"aplicar":["__proto__"],"motivo":"ajuste"}',
        '{"aplicar":["energia","energia"],"motivo":"cpu"}',
        '{"aplicar":[],"motivo":"cpu"}',
        '{"aplicar":[],"motivo":"memoria","cmd":"x"}',
    ])
        assert.throws(() => decision(entry, { energia: 0 }));
});
test("Diário adulterado", () => {
    for (const [key, x, y] of [
        ["dirty_bg", 10, 0],
        ["mapas", 65536, 99999999],
        ["swappiness", 999, 55],
        ["kernel.panic", 0, 1],
    ])
        assert.equal(valid("linux", key, { antes: x, alvo: y }), false);
});
for (const [s, o] of [
    [linux, deep],
    [win, { ...deep, tcpNormal: true, performance: true }],
    [mac, deep],
]) {
    test("Gravação e rollback inverso idempotente · " + s.so, async () => {
        const m = mock(s),
            plan = options(s, o);
        await apply(s, plan, o, m.io);
        assert.deepEqual(m.state, { ...s, ...plan });
        assert.deepEqual(await restore(m.rows(), m.io), []);
        await restore(m.rows(), m.io);
        assert.deepEqual(m.state, s);
        assert.deepEqual(m.events, [
            ...Object.keys(plan),
            ...Object.keys(plan).reverse(),
        ]);
    });
}
test("Falha na segunda alteração", async () => {
    const m = mock(linux, "dirty_bg");
    await assert.rejects(apply(linux, options(linux, deep), deep, m.io));
    assert.deepEqual(await restore(m.rows(), m.io), []);
    assert.deepEqual(m.state, linux);
});
test("Preservar valor de terceiro", async () => {
    const m = mock(linux);
    await apply(linux, { dirty_bg: 8 }, deep, m.io);
    m.state.dirty_bg = 7;
    assert.deepEqual(await restore(m.rows(), m.io), ["dirty_bg"]);
    assert.equal(m.state.dirty_bg, 7);
});
test("Releitura antes de gravar", async () => {
    const m = mock(linux);
    m.state.swap_in_pag_s = 0;
    await assert.rejects(apply(linux, { swappiness: 50 }, deep, m.io));
    assert.deepEqual(m.events, []);
});
test("Orçamento de jobs e memória", () => {
    const s = { ...linux, swap_out_pag_s: 0 };
    const b = budget(s, 1536, { CARGO_BUILD_JOBS: "3" });
    assert.equal(b.tarefas, 4);
    assert.equal(b.env.GOMEMLIMIT, "4608MiB");
    assert.equal(b.env.CARGO_BUILD_JOBS, undefined);
    assert.equal(budget(linux, 1536, {}).tarefas, 2);
});
const goURL = "https://opencode.ai/inference/go/anthropic";
test("Perfis OpenCode sem chave persistente", () => {
    for (const model of models) {
        const settings = config("go", model);
        assert.equal(settings.env.ANTHROPIC_MODEL, model);
        assert.equal(settings.env.CLAUDE_CODE_EXPERIMENTAL_AGENT_TEAMS, "1");
        assert.ok(!JSON.stringify(settings).includes("AUTH_TOKEN"));
    }
});
test("Assinatura própria não herda gateway", () => {
    const { env, args } = request(
        linux,
        {},
        { provider: "claude", settings: config("claude") },
        { mode: "plan" },
        ".",
        {
            ANTHROPIC_AUTH_TOKEN: "x",
            ANTHROPIC_API_KEY: "x",
            ANTHROPIC_BASE_URL: "x",
        },
    );
    assert.equal(env.ANTHROPIC_API_KEY, undefined);
    assert.equal(env.ANTHROPIC_AUTH_TOKEN, undefined);
    assert.equal(env.ANTHROPIC_BASE_URL, undefined);
    assert.ok(!args.includes("--bare"));
});
test("Go · credencial só no processo", () => {
    const { env, args, input } = request(
        linux,
        {},
        { provider: "go", model: models[0], settings: config("go") },
        { mode: "plan" },
        ".",
        { ANTHROPIC_BASE_URL: goURL, ANTHROPIC_API_KEY: "token-de-teste" },
    );
    assert.equal(env.ANTHROPIC_AUTH_TOKEN, "token-de-teste");
    assert.ok(!JSON.stringify(args).includes("token-de-teste"));
    assert.ok(args.includes("--strict-mcp-config"));
    assert.ok(input.startsWith("/goal"));
    assert.equal(args[args.indexOf("--tools") + 1], "Agent");
});
test("Teams é interativo", () => {
    const { args } = request(
        mac,
        {},
        { provider: "claude", settings: config("claude") },
        { mode: "teams" },
        ".",
        {},
    );
    assert.ok(!args.includes("-p"));
    assert.ok(args.includes("/tuning"));
    const prompt = args[args.indexOf("--append-system-prompt") + 1];
    assert.match(prompt, /sem_evidencia/);
    const interactive = readFileSync(
        join(import.meta.dirname, "../.claude/skills/tuning/SKILL.md"),
        "utf8",
    );
    assert.match(interactive, /os-cpu/);
    assert.match(interactive, /os-retorno/);
    assert.match(interactive, /SendMessage/);
    assert.doesNotMatch(skills("windows"), /SendMessage/);
    assert.ok(args.includes("bypassPermissions"));
});
test("Modo solo com bypass e sem ferramentas", () => {
    const { args } = request(
        mac,
        {},
        { provider: "go", model: models[0], settings: config("go") },
        { mode: "plan", solo: true },
        ".",
        { ANTHROPIC_BASE_URL: goURL, ANTHROPIC_API_KEY: "dummy" },
    );
    assert.equal(args[args.indexOf("--tools") + 1], "");
    assert.ok(args.includes("bypassPermissions"));
    assert.ok(!args.includes("--mcp-config"));
});
test("Despacho das três skills", () => {
    for (const key of ["linux", "windows", "macos"])
        assert.ok(
            skills(key)
                .toLowerCase()
                .includes("análise " + key),
        );
    assert.throws(() => skills("../"));
});
test("MCP · catálogo fechado e rejeição de comandos", () => {
    const result = spawnSync(
        process.execPath,
        [join(import.meta.dirname, "../src/bridge.mjs")],
        {
            env: { ...process.env, TUNING_SAMPLE: '{"candidatos":{}}' },
            input: '{"id":1,"method":"tools/list"}\n{"id":2,"method":"tools/call","params":{"name":"reboot"}}\n',
            encoding: "utf8",
        },
    );
    const [items, invalid] = result.stdout
        .trim()
        .split("\n")
        .map((x) => JSON.parse(x));
    assert.deepEqual(
        items.result.tools.map((t) => t.name),
        ["diagnostico", "validar"],
    );
    assert.ok(
        items.result.tools[1].inputSchema.properties.motivo.enum.includes(
            "sem_evidencia",
        ),
    );
    assert.ok(invalid.error);
});
test("Shell e PowerShell iniciam Node", () => {
    for (const ext of ["sh", "ps1"])
        assert.ok(
            readFileSync(
                join(import.meta.dirname, "../tuning." + ext),
                "utf8",
            ).includes("tuning.mjs"),
        );
});

test("SSH e rede fora da lista de aplicação e rollback", async () => {
    for (const s of [linux, mac, win]) {
        for (const key of [
            "backlog",
            "tcp_janela",
            "ssh",
            "sshd",
            "dns",
            "firewall",
            "~/.ssh/config",
            "proxy",
            "vpn",
            "git",
        ]) {
            const entry =
                key === "tcp_janela"
                    ? { antes: "Restricted", alvo: "Normal" }
                    : { antes: 128, alvo: 512 };
            assert.equal(valid(s.so, key, entry), false);
            assert.throws(() =>
                decision(JSON.stringify({ aplicar: [key], motivo: "ajuste" }), {
                    [key]: entry.alvo,
                }),
            );
            const m = mock(s);
            await assert.rejects(apply(s, { [key]: entry.alvo }, deep, m.io));
            assert.deepEqual(await restore({ [key]: entry }, m.io), [key]);
            assert.deepEqual(m.events, []);
        }
    }
});
test("Reconhece SSH e terminais do VS Code Server mesmo sem TTY", async () => {
    const { remoteSession } = await import("../src/provider.mjs");
    assert.equal(
        remoteSession({ TERM_PROGRAM: "vscode", SSH_CLIENT: "" }),
        false,
    );
    for (const key of [
        "SSH_CONNECTION",
        "SSH_CLIENT",
        "SSH_TTY",
        "VSCODE_AGENT_FOLDER",
    ])
        assert.equal(remoteSession({ [key]: "remoto" }), true);
    assert.ok(remoteSession({ VSCODE_REMOTE_NAME: "ssh-remote" }));
    assert.ok(
        remoteSession({
            VSCODE_GIT_ASKPASS_NODE: "/home/test/.vscode-server/bin/node",
        }),
    );
});
for (const [state, env, key, target, extra] of [
    [
        linux,
        { SSH_CONNECTION: "sessao-privada" },
        "mapas",
        131072,
        ["--maps", "131072"],
    ],
    [mac, { VSCODE_REMOTE_NAME: "ssh-remote" }, "maxfiles", 125000, []],
    [win, { SSH_TTY: "sessao-privada" }, "energia", fast, []],
]) {
    test(
        "Sessão remota simulada · apply, audit, validate e rollback · " +
            state.so,
        (t) => {
            const m = simulatedHost(t, state, env);
            const value = () => JSON.parse(m.read("mock.json"))[key];
            const r = m.cli(
                "apply",
                "--local",
                "--only",
                key,
                "--seconds",
                "0",
                ...extra,
            );
            assert.equal(r.status, 0, r.stdout + r.stderr);
            assert.equal(value(), target);
            const id = runId(r);
            const a = m.cli("audit", "--seconds", "0");
            assert.equal(a.status, 0, a.stdout + a.stderr);
            for (const result of [r, a]) {
                const base = ".runs/" + runId(result) + "/RELATORIO.";
                for (const text of [
                    result.stdout,
                    m.read(base + "md"),
                    m.read(base + "html"),
                ]) {
                    assert.match(
                        text,
                        /Sessão remota · apply e rollback permitidos · sem reinício/,
                    );
                    assert.doesNotMatch(text, /sessao-privada/);
                    const validate = text.indexOf(
                        "node src/tuning.mjs validate " + id,
                    );
                    assert.ok(validate >= 0);
                    if (result === r) {
                        const audit = text.indexOf(
                            "node src/tuning.mjs audit --seconds 0",
                        );
                        assert.ok(audit >= 0 && audit < validate);
                    } else assert.ok(!text.includes("validate " + runId(a)));
                }
            }
            const validation = m.cli("validate");
            assert.equal(validation.status, 0);
            const command = validation.stdout.trimEnd().split(/\r?\n/).at(-1);
            assert.equal(command, "node src/tuning.mjs rollback " + id);
            assert.equal(value(), target);
            const rollback = m.cli(...command.split(" ").slice(2));
            assert.equal(rollback.status, 0, rollback.stdout);
            assert.match(rollback.stdout, /Rollback conferido/);
            assert.match(
                rollback.stdout,
                /Restaurados 1 · já no valor original 0 · pendentes 0/,
            );
            assert.equal(value(), state[key]);
            assert.ok(!existsSync(join(m.cwd, "unexpected")));
        },
    );
}
test("Rollback remoto · preserva alteração externa e confirma o restante", (t) => {
    const m = simulatedHost(t, mac, { SSH_CLIENT: "remoto" });
    const apply = m.cli("apply", "--local", "--seconds", "0");
    assert.equal(apply.status, 0, apply.stdout);
    const id = runId(apply);
    const current = () => JSON.parse(m.read("mock.json"));
    assert.equal(current().maxfiles, 125000);
    assert.equal(current().energia, 0);
    m.write("mock.json", JSON.stringify({ ...current(), maxfiles: 135000 }));
    const r = m.cli("rollback", id);
    assert.equal(r.status, 1, r.stdout);
    assert.equal(current().maxfiles, 135000);
    assert.equal(current().energia, 1);
    const dir = ".runs/" + runId(r) + "/";
    for (const text of [
        r.stdout,
        m.read(dir + "RELATORIO.md"),
        m.read(dir + "RELATORIO.html"),
    ]) {
        assert.ok(text.includes(id));
        assert.match(
            text,
            /Restaurados 1 · já no valor original 0 · pendentes 1/,
        );
        assert.match(text, /Pendente · valor diferente do original e do alvo/);
    }
    assert.match(
        m.read(dir + "RELATORIO.md"),
        /\| maxfiles \| 100000 \| 125000 \| 135000 \| Pendente/,
    );
    m.write("mock.json", JSON.stringify({ ...current(), maxfiles: 125000 }));
    const retry = m.cli("rollback", id);
    assert.equal(retry.status, 0, retry.stdout);
    assert.match(
        retry.stdout,
        /Restaurados 1 · já no valor original 1 · pendentes 0/,
    );
    assert.equal(current().maxfiles, 100000);
    const again = m.cli("rollback", id);
    assert.equal(again.status, 0);
    assert.match(
        again.stdout,
        /Restaurados 0 · já no valor original 2 · pendentes 0/,
    );
});
test("Rollback · detecta mudança após uma restauração individual confirmada", (t) => {
    const m = simulatedHost(t, mac, { SSH_TTY: "tty" });
    const id = runId(m.cli("apply", "--local", "--seconds", "0"));
    m.write(
        "src/system.mjs",
        m
            .read("src/system.mjs")
            .replace("s[k]=v;", 's[k]=v;if(k==="energia")s.maxfiles=125000;'),
    );
    const r = m.cli("rollback", id);
    assert.equal(r.status, 1, r.stdout);
    assert.match(r.stdout, /maxfiles · Pendente · alvo do apply ainda ativo/);
    assert.match(r.stdout, /energia · Restaurado/);
    assert.ok(!existsSync(join(m.cwd, ".runs/escrita.lock")));
});
test("Rollback · sem coleta final não declara sucesso", (t) => {
    const m = simulatedHost(t);
    const id = runId(m.apply());
    m.write(
        "src/system.mjs",
        m
            .read("src/system.mjs")
            .replace(
                "sample=snapshot;",
                'sample=()=>{if(snapshot().energia===balanced)throw Error("coleta indisponível");return snapshot()};',
            ),
    );
    const r = m.cli("rollback", id);
    assert.equal(r.status, 1, r.stdout);
    assert.equal(m.state(), balanced);
    assert.match(r.stdout, /Pendente · leitura final indisponível/);
    assert.doesNotMatch(r.stdout, /Rollback conferido/);
});
test("Audit independente orienta a usar o ID do apply", (t) => {
    const m = simulatedHost(t, linux, { SSH_CLIENT: "conexao" });
    const a = m.cli("audit", "--seconds", "0");
    assert.equal(a.status, 0);
    assert.match(a.stdout, /node src\/tuning\.mjs validate ID/);
    assert.ok(!a.stdout.includes("validate " + runId(a)));
});
test(
    "Queda de terminal após gravar restaura o valor e libera a trava",
    { skip: process.platform === "win32" },
    (t) => {
        const m = simulatedHost(t, win, { SSH_CLIENT: "conexao" });
        m.write(
            "src/system.mjs",
            m
                .read("src/system.mjs")
                .replace(
                    "s[k]=v;",
                    's[k]=v;if(v===fast)process.emit("SIGHUP");',
                ),
        );
        const r = m.apply();
        assert.equal(r.status, 1);
        assert.match(r.stdout, /estado anterior conferido/);
        assert.doesNotMatch(r.stdout, /Próximos passos/);
        assert.equal(m.state(), balanced);
        assert.ok(!existsSync(join(m.cwd, ".runs/escrita.lock")));
    },
);
test("Reconexão SSH isola a referência automática e permite reverter por ID", (t) => {
    const m = simulatedHost(t, win, {
        SSH_CONNECTION: "origem",
        WT_SESSION: "mesmo-terminal",
        TMUX_PANE: "",
        ITERM_SESSION_ID: "",
        TERM_SESSION_ID: "",
    });
    const r = m.apply();
    assert.equal(r.status, 0, r.stdout);
    const id = runId(r);
    const reconnect = (...args) =>
        spawnSync(process.execPath, ["src/tuning.mjs", ...args], {
            cwd: m.cwd,
            encoding: "utf8",
            env: {
                ...process.env,
                SSH_CONNECTION: "outra",
                WT_SESSION: "mesmo-terminal",
                TMUX_PANE: "",
                ITERM_SESSION_ID: "",
                TERM_SESSION_ID: "",
                TUNING_NO_REBOOT: "1",
            },
        });
    assert.equal(reconnect("validate").status, 1);
    assert.equal(reconnect("validate", id).status, 0);
    if (process.platform !== "win32")
        m.write(
            "src/system.mjs",
            m
                .read("src/system.mjs")
                .replace("s[k]=v;", 's[k]=v;process.emit("SIGHUP");'),
        );
    const undo = reconnect("rollback", id);
    assert.equal(undo.status, 0, undo.stdout);
    assert.equal(m.state(), balanced);
    assert.ok(!existsSync(join(m.cwd, ".runs/escrita.lock")));
});
test("Lista fechada de sysctls de memória e CPU", async () => {
    const { sysctls } = await import("../src/system.mjs");
    assert.deepEqual(
        Object.values(sysctls).flatMap(Object.values).sort(),
        [
            "kern.maxfiles",
            "kernel.sched_autogroup_enabled",
            "vm.dirty_background_ratio",
            "vm.max_map_count",
            "vm.page-cluster",
            "vm.swappiness",
            "vm.vfs_cache_pressure",
        ].sort(),
    );
});

import { profile, workflowResult, teamTools } from "../src/claude.mjs";
import { calls, events, checkTeam } from "../src/evidence.mjs";
for (const p of ["go", "api", "claude"]) {
    test("Perfil publicado e limites de acesso · " + p, () => {
        const s = profile(p);
        assert.equal(s.disableWorkflows, false);
        assert.equal(s.env.CLAUDE_CODE_WORKFLOW_MAX_CONCURRENT_AGENTS, "2");
        assert.equal(s.permissions.defaultMode, "bypassPermissions");
        for (const t of [
            ...teamTools,
            "Workflow(tuning-review)",
            "mcp__tuning__validar",
            "mcp__tuning__diagnostico",
        ])
            assert.ok(s.permissions.allow.includes(t));
        for (const tool of [
            "Bash",
            "Read",
            "Write",
            "Edit",
            "PowerShell",
            "WebFetch",
        ])
            assert.ok(s.permissions.deny.includes(tool));
        assert.ok(!s.permissions.allow.includes("Workflow"));
        assert.doesNotMatch(JSON.stringify(s), /API_KEY|AUTH_TOKEN|oc_sk_/);
    });
}
test("Workflow usa somente a ferramenta nativa e dados agregados", () => {
    const { args, input } = request(
        win,
        {},
        { provider: "go", model: models[0], settings: profile("go") },
        { mode: "workflow" },
        ".",
        { ANTHROPIC_BASE_URL: goURL, ANTHROPIC_API_KEY: "fake" },
    );
    assert.equal(args[args.indexOf("--tools") + 1], "Workflow");
    assert.ok(
        args.includes("--strict-mcp-config") && !args.includes("--mcp-config"),
    );
    assert.match(input, /^\/tuning-review /);
    assert.ok(!input.includes("perfis"));
    const code = readFileSync(
        join(import.meta.dirname, "../.claude/workflows/tuning-review.js"),
        "utf8",
    );
    assert.match(code, /^export const meta/);
    assert.doesNotMatch(code, /\b(?:process|require|import|fetch|eval)\b/);
});
const wf = [
    {
        type: "system",
        subtype: "init",
        tools: ["Workflow"],
        slash_commands: ["tuning-review"],
    },
    {
        type: "system",
        subtype: "task_started",
        task_type: "local_workflow",
        workflow_name: "tuning-review",
        task_id: "w123",
    },
    {
        type: "system",
        subtype: "task_progress",
        task_id: "w123",
        workflow_progress: ["CPU e memória", "risco e reversão"].map(
            (label, i) => ({
                label,
                state: "done",
                type: "workflow_agent",
                agentId: "a" + i,
            }),
        ),
    },
    {
        type: "system",
        subtype: "task_notification",
        task_id: "w123",
        status: "completed",
    },
    {
        type: "result",
        subtype: "success",
        result: "concluído",
        is_error: false,
    },
];
const stream = (rows) => rows.map((e) => JSON.stringify(e)).join("\n");
test("Workflow exige dois revisores e retorno sem escrita", () => {
    const result = workflowResult(stream(wf));
    assert.deepEqual(result.plano, {});
    assert.equal(result.subagentes, 2);
});
test("Texto, tarefas divergentes, execução parcial e acesso negado não aprovam", () => {
    for (const rows of [
        [wf[4]],
        wf.filter((_, i) => i !== 2),
        wf.map((e) => (e.status ? { ...e, task_id: "outro" } : e)),
        wf.map((e) => (e.status ? { ...e, status: "failed" } : e)),
        [...wf, { ...wf[4], permission_denials: [{}] }],
    ])
        assert.throws(() => workflowResult(stream(rows)));
    assert.throws(() => events("não é JSON"));
});
function pair(name, id, input = {}) {
    return [
        {
            type: "assistant",
            message: { content: [{ type: "tool_use", id, name, input }] },
        },
        {
            type: "user",
            message: { content: [{ type: "tool_result", tool_use_id: id }] },
        },
    ];
}
test("Deduplica eventos e ignora ferramenta sem confirmação", () => {
    const [a, b] = pair("Agent", "a");
    assert.equal(calls([a, a, b, b]).length, 1);
    assert.equal(calls([a]).length, 0);
    b.message.content[0].is_error = true;
    assert.equal(calls([a, b]).length, 0);
});
test("Equipe precisa de mensagens nos dois sentidos e confirmação", () => {
    const lead = [
        ...pair("Skill", "s", { skill: "tuning-windows" }),
        ...pair("mcp__tuning__diagnostico", "d"),
        ...pair("mcp__tuning__validar", "v"),
    ];
    const peers = ["os-cpu", "os-retorno"].map((name, i) => {
        const id = "a" + name + "-1234";
        lead.push(
            ...pair("Agent", name, {
                name,
                subagent_type: i ? "tuning-rollback" : "tuning-performance",
            }),
            ...pair("SendMessage", id, { to: id }),
        );
        return {
            id,
            events: [
                ...pair("SendMessage", "a", { to: "team-lead" }),
                ...pair("SendMessage", "b", { to: "team-lead" }),
            ],
        };
    });
    assert.match(checkTeam(lead, peers, "windows"), /os-cpu e os-retorno/);
    assert.throws(() => checkTeam(lead, peers, "windows", "zz"));
    assert.throws(() => checkTeam(lead, [], "windows"));
    peers[0].events.pop();
    assert.throws(() => checkTeam(lead, peers, "windows"));
});

import { assistedDecision } from "../src/evidence.mjs";
import { journal, validateJournal, canRestart } from "../src/journal.mjs";
import {
    cpSync,
    mkdtempSync,
    mkdirSync,
    writeFileSync,
    rmSync,
    linkSync,
    existsSync,
} from "node:fs";
import { tmpdir } from "node:os";
const answer = { aplicar: ["energia"], motivo: "cpu" },
    choices = { energia: fast };
const good = [
    ...pair("mcp__tuning__diagnostico", "d"),
    ...pair("Agent", "a", { subagent_type: "tuning-rollback" }),
    ...pair("mcp__tuning__validar", "v", answer),
    {
        type: "result",
        subtype: "success",
        is_error: false,
        permission_denials: [],
        subagent_stats: { completed: 1, failed: 0 },
        result: JSON.stringify(answer),
    },
];
test("Decisão assistida exige MCP e revisor concluído", () => {
    assert.deepEqual(assistedDecision(good, choices).plano, choices);
    for (let i = 0; i < good.length; i++)
        assert.throws(() => assistedDecision(good.toSpliced(i, 1), choices));
});
test("Resposta vazia sem candidatos ainda exige validação", () => {
    const a = { aplicar: [], motivo: "sem_evidencia" };
    const rows = [
        ...good.slice(0, 2),
        ...pair("mcp__tuning__validar", "v", a),
        { ...good.at(-1), result: JSON.stringify(a) },
    ];
    assert.deepEqual(assistedDecision(rows, {}).plano, {});
    assert.throws(() => assistedDecision(rows, choices));
});
test("Bloqueia divergência, recusa, falha parcial e resultado duplicado", () => {
    for (const diff of [
        { result: '{"aplicar":[],"motivo":"memoria"}' },
        { permission_denials: [{}] },
        { is_error: true },
        { subagent_stats: { completed: 1, failed: 1 } },
    ])
        assert.throws(() =>
            assistedDecision(
                [...good.slice(0, -1), { ...good.at(-1), ...diff }],
                choices,
            ),
        );
    assert.throws(() => assistedDecision([...good, good.at(-1)], choices));
});
test("Não combina dois IDs de sessão, erro ou ID de ferramenta reutilizado", () => {
    assert.throws(() => calls([...good, ...pair("Skill", "a")]));
    assert.throws(() =>
        calls(good.map((e, i) => ({ ...e, session_id: String(i) }))),
    );
    for (const flag of [true, 1, "false", null]) {
        const err = structuredClone(good[1]);
        err.message.content[0].is_error = flag;
        assert.throws(() =>
            assistedDecision(good.toSpliced(2, 0, err), choices),
        );
    }
});
test("Workflow recusa progresso prematuro, falha e sessões misturadas", () => {
    for (const rows of [
        [wf[0], wf[2], wf[1], ...wf.slice(3)],
        wf.toSpliced(3, 0, { ...wf[3], status: "failed" }),
        wf.map((e, i) => ({ ...e, session_id: String(i) })),
    ])
        assert.throws(() => workflowResult(stream(rows)));
});
test("Métricas incoerentes não liberam o ajuste", () => {
    for (const diff of [
        { commit_mib: null },
        { limite_commit_mib: Infinity },
        { disponivel_mib: null },
        { cpu_pct: 101 },
        { cpu_pct: null },
        { ram_mib: 0 },
        { disponivel_mib: 999999 },
    ])
        assert.deepEqual(
            options({ ...win, ...diff }, { deep: true, performance: true }),
            {},
        );
    assert.deepEqual(options({ ...linux, psi_ram: null }, deep), {});
    for (const n of [null, 100001])
        assert.equal(
            options({ ...mac, maxfiles_proc: n }, deep).maxfiles,
            undefined,
        );
    assert.equal(budget({ ...win, commit_mib: null }).orcamento_mib, 0);
});
test("Diário vinculado à execução, plano, medição, SO e host", () => {
    const review = {
        run: "r1",
        modo: "apply",
        plano: choices,
        candidatos: choices,
    };
    const rows = { energia: { antes: balanced, alvo: fast } };
    const j = journal("r1", "h", win, review, rows);
    const read = (
        doc = j,
        r = "r1",
        h = "h",
        os = "windows",
        b = win,
        p = review,
    ) => validateJournal(doc, r, h, os, b, p);
    assert.deepEqual(read(), rows);
    for (const args of [
        [{}],
        [j, "r2"],
        [j, "r1", "h2"],
        [j, "r1", "h", "linux"],
        [{ ...j, itens: {} }],
        [{ ...j, version: undefined }],
        [j, "r1", "h", "windows", { ...win, cpu_pct: 99 }],
        [j, "r1", "h", "windows", win, { ...review, modo: "plan" }],
    ])
        assert.throws(() => read(...args));
    const old = { so: "windows", host: "h", itens: rows },
        p = { plano: choices, candidatos: choices };
    assert.deepEqual(read(old, "r1", "h", "windows", win, p), rows);
    assert.throws(() =>
        read(old, "r1", "h", "windows", { ...win, energia: saver }, p),
    );
});
test("Mesmo com soma recalculada, não troca o plano de CPU", () => {
    const p = {
        run: "r",
        modo: "apply",
        plano: { cpu_max_ac: 100 },
        candidatos: { cpu_max_ac: 100 },
    };
    const doc = journal("r", "h", win, p, {
        cpu_max_ac: { antes: 95, alvo: 100, plano: fast },
    });
    assert.throws(() => validateJournal(doc, "r", "h", "windows", win, p));
});
test("Reinício só fica disponível com trava própria e alteração concluída em console", () => {
    const ok = {
        ok: true,
        mode: "apply",
        remote: false,
        tty: true,
        owns: true,
        changes: 1,
        disabled: false,
    };
    assert.ok(canRestart(ok));
    for (const diff of [
        { owns: false },
        { disabled: true },
        { disabled: undefined },
        { mode: "rollback" },
        { ok: false },
        { changes: 0 },
        { remote: true },
        { tty: false },
        { isolated: true },
        { interrupted: true },
    ])
        assert.ok(!canRestart({ ...ok, ...diff }));
});
test("Falha depois da escrita e reversão parcial permitem repetir apenas o pendente", async () => {
    const state = { ...linux };
    let rows;
    const io = {
        measure: async () => ({ ...state }),
        save: (r) => (rows = structuredClone(r)),
        change: (k, v) => {
            state[k] = v;
            if (k === "dirty_bg") throw Error("falha");
        },
    };
    await assert.rejects(apply(linux, { autogrupo: 1, dirty_bg: 8 }, deep, io));
    io.change = (k, v) => {
        if (k === "dirty_bg") throw Error("falha");
        state[k] = v;
    };
    assert.deepEqual(await restore(rows, io), ["dirty_bg"]);
    assert.equal(state.autogrupo, 0);
    io.change = (k, v) => {
        state[k] = v;
    };
    assert.deepEqual(await restore(rows, io), []);
    assert.deepEqual(state, linux);
});
function fixture(t, overrides = {}) {
    const cwd = mkdtempSync(join(tmpdir(), "os tuning-"));
    t.after(() => rmSync(cwd, { recursive: true, force: true }));
    cpSync(join(import.meta.dirname, "../src"), join(cwd, "src"), {
        recursive: true,
    });
    mkdirSync(join(cwd, ".claude"));
    for (const file of [
        "settingsoc.json",
        "settings-claude.json",
        "provider.env.example",
    ])
        cpSync(
            join(import.meta.dirname, "../.claude", file),
            join(cwd, ".claude", file),
        );
    return {
        cwd,
        cli: (...args) =>
            spawnSync(process.execPath, ["src/tuning.mjs", ...args], {
                cwd,
                encoding: "utf8",
                env: {
                    ...process.env,
                    TUNING_NO_REBOOT: "1",
                    ANTHROPIC_BASE_URL: "",
                    ANTHROPIC_API_KEY: "",
                    ANTHROPIC_MODEL: "",
                    ANTHROPIC_AUTH_TOKEN: "",
                    ANTHROPIC_MODELS: "",
                    ...overrides,
                },
            }),
    };
}
test("Filtros vazios ou repetidos, provedor trocado e ID inválido param antes de medir", (t) => {
    const { cwd, cli } = fixture(t);
    for (const args of [
        ["plan", "--local", "--only="],
        ["plan", "--only", "energia", "--only", "energia"],
        ["init", "--model="],
        ["init", "--provider", "claude", "--model", models[0]],
        ["verify", "../outro"],
        ["plan", "--seconds", "1.5"],
        ["plan", "--solo", "--local"],
    ])
        assert.equal(cli(...args).status, 1);
    assert.equal(existsSync(join(cwd, ".runs")), false);
});
test("Settings personalizado, ilegível e hard link preservados", (t) => {
    const { cwd, cli } = fixture(t);
    const file = join(cwd, ".claude", "settings.local.json");
    for (const s of ['{"custom":true}', "null", "{chave-nao-exibir"]) {
        writeFileSync(file, s);
        const r = cli("init");
        assert.equal(r.status, 1);
        assert.equal(readFileSync(file, "utf8"), s);
        assert.doesNotMatch(r.stderr, /chave-nao-exibir/);
    }
    writeFileSync(file, JSON.stringify(config("go")));
    linkSync(file, join(cwd, "guardado"));
    assert.equal(cli("init", "--provider", "claude").status, 1);
    assert.deepEqual(JSON.parse(readFileSync(file)), config("go"));
});
test("MCP rejeita argumentos fora do esquema e IDs vazios", () => {
    const input = [[], null, "", { extra: "valor" }, {}]
        .map((args, i) =>
            JSON.stringify({
                method: "tools/call",
                id: i === 4 ? "" : i,
                params: { name: "diagnostico", arguments: args },
            }),
        )
        .join("\n");
    const r = spawnSync(
        process.execPath,
        [join(import.meta.dirname, "../src/bridge.mjs")],
        {
            encoding: "utf8",
            env: { ...process.env, TUNING_SAMPLE: '{"candidatos":{}}' },
            input,
        },
    );
    assert.equal(events(r.stdout).filter((e) => e.error).length, 5);
});

// Apenas os processos que usam system.mjs simulado representam um console local.
// A sessão real pode vir de SSH ou do terminal integrado do VS Code.
const simulatedConsole = { SSH_CONNECTION: "", SSH_CLIENT: "", SSH_TTY: "" };
function simulatedHost(t, state = win, env = {}) {
    const { cwd, cli } = fixture(t, { ...simulatedConsole, ...env });
    const read = (p) => readFileSync(join(cwd, p), "utf8");
    const write = (p, s) => writeFileSync(join(cwd, p), s);
    write("mock.json", JSON.stringify(state));
    write(
        "src/probe.mjs",
        `
import { existsSync,readFileSync,writeFileSync } from "node:fs";
export async function probe(guard){
 guard();
 const path="series.json";
 const queue=existsSync(path)?JSON.parse(readFileSync(path)):[[100,100]];
 const pair=queue.length ? queue.shift() : [100,100];
 writeFileSync(path,JSON.stringify(queue));
 if (!pair) return {cpu:[],ram:[]};
 const [cpu,ram,drift]=pair;
 if(drift)writeFileSync("mock.json",JSON.stringify({...JSON.parse(readFileSync("mock.json")),...drift}));
 return {cpu:Array(7).fill(cpu),ram:Array(7).fill(ram)};
}`,
    );
    write(
        "src/system.mjs",
        `
import {readFileSync,writeFileSync,existsSync} from "node:fs";
export const so="${state.so}",balanced="${balanced}",saver="${saver}",fast="${fast}",sysctls={windows:{},linux:{mapas:"vm.max_map_count"},macos:{maxfiles:"kern.maxfiles"}};
export function check(ok,m){if(!ok)throw Error(m)}
export const shell=()=>1,snapshot=()=>JSON.parse(readFileSync("mock.json")),sample=snapshot;
export function restart(){writeFileSync("unexpected","restart")}
export function change(k,v){
 const s=snapshot();s[k]=v;writeFileSync("mock.json",JSON.stringify(s));
 if(existsSync("fail")&&v===fast)throw Error("falha injetada");
}
`,
    );
    const apply = () =>
        cli(
            "apply",
            "--deep",
            "--only",
            "energia",
            "--local",
            "--seconds",
            "0",
        );
    return {
        cwd,
        cli,
        read,
        write,
        apply,
        state: () => JSON.parse(read("mock.json")).energia,
    };
}
function runId(r) {
    return r.stdout.match(/\d{8}T\d{6}Z-[0-9a-f]{8}/)[0];
}
test("CLI isolada · falha após gravar dispara reversão e relatório", (t) => {
    const m = simulatedHost(t);
    m.write("fail", "1");
    const r = m.apply();
    assert.equal(r.status, 1);
    assert.equal(m.state(), balanced);
    assert.match(
        m.read(".runs/" + runId(r) + "/RELATORIO.md"),
        /estado anterior conferido/,
    );
    assert.ok(!existsSync(join(m.cwd, "unexpected")));
});
test("CLI isolada · concorrência preserva a trava de outro processo", (t) => {
    const m = simulatedHost(t);
    mkdirSync(join(m.cwd, ".runs"));
    m.write(".runs/escrita.lock", "ocupado");
    assert.equal(m.apply().status, 1);
    assert.equal(m.read(".runs/escrita.lock"), "ocupado");
    assert.equal(m.state(), balanced);
});
test("CLI isolada · ciclo completo, troca de diário, JSON truncado e rollback repetido", (t) => {
    const m = simulatedHost(t),
        a = runId(m.apply());
    assert.equal(m.state(), fast);
    assert.equal(m.cli("verify", a).status, 0);
    assert.equal(m.cli("rollback", a).status, 0);
    assert.equal(m.state(), balanced);
    const b = runId(m.apply()),
        path = (id) => ".runs/" + id + "/rollback.json",
        copy = m.read(path(b));
    for (const invalid of [m.read(path(a)), "{"]) {
        m.write(path(b), invalid);
        assert.equal(m.cli("rollback", b).status, 1);
        assert.equal(m.state(), fast);
    }
    m.write(path(b), copy);
    for (let i = 0; i < 2; i++) assert.equal(m.cli("rollback", b).status, 0);
    assert.equal(m.state(), balanced);
    assert.ok(!existsSync(join(m.cwd, "unexpected")));
});
test("CLI isolada · settings adicional bloqueia carregamento de projeto", (t) => {
    const m = simulatedHost(t);
    m.write(".claude/settings.json", "{}");
    const r = m.cli("workflow", "--seconds", "0");
    assert.equal(r.status, 1);
    assert.match(r.stdout, /adicional/);
});

test("MCP · o lançador e o processo filho usam o mesmo contrato de medição", () => {
    const { args } = request(
        win,
        choices,
        { provider: "go", model: models[0], settings: config("go") },
        { mode: "plan" },
        tmpdir(),
        { ANTHROPIC_BASE_URL: goURL, ANTHROPIC_API_KEY: "synthetic" },
    );
    const server = JSON.parse(args[args.indexOf("--mcp-config") + 1]).mcpServers
        .tuning;
    const input = [
        {
            id: 1,
            method: "initialize",
            params: { protocolVersion: "2025-06-18" },
        },
        {
            id: 2,
            method: "tools/call",
            params: { name: "diagnostico", arguments: {} },
        },
        {
            id: 3,
            method: "tools/call",
            params: { name: "validar", arguments: answer },
        },
    ]
        .map((m) => JSON.stringify(m))
        .join("\n");
    const child = spawnSync(server.command, server.args, {
        env: { ...process.env, ...server.env },
        input,
        encoding: "utf8",
    });
    assert.equal(child.status, 0);
    const [init, info, result] = events(child.stdout);
    assert.equal(init.result.serverInfo.name, "os-tuning");
    assert.deepEqual(
        JSON.parse(info.result.content[0].text).candidatos,
        choices,
    );
    assert.deepEqual(JSON.parse(result.result.content[0].text), answer);
    assert.deepEqual(
        decision(result.result.content[0].text, choices).plano,
        choices,
    );
});

const external = {
    ANTHROPIC_BASE_URL: "https://gateway.example.org/anthropic/",
    ANTHROPIC_API_KEY: "chave-ficticia-do-laboratorio",
    ANTHROPIC_MODELS: "X,Y",
};
test("init usa a assinatura, mesmo com credenciais externas no terminal", (t) => {
    const { cwd, cli } = fixture(t, external);
    const file = join(cwd, ".claude", "settings.local.json");
    for (const kind of ["claude", "api", "claude"]) {
        const r =
            kind === "api" ? cli("init", "--provider", "api") : cli("init");
        assert.equal(r.status, 0, r.stderr);
        assert.deepEqual(
            JSON.parse(readFileSync(file)),
            kind === "api"
                ? config(kind, undefined, ["X", "X", "Y", "Y"])
                : config(kind),
        );
        assert.doesNotMatch(
            r.stdout + r.stderr + readFileSync(file, "utf8"),
            /chave-ficticia|gateway\.example/,
        );
    }
    assert.deepEqual(config(), config("claude"));
});
test("init reconhece o exemplo Go e permite voltar à assinatura", (t) => {
    const { cwd, cli } = fixture(t, {
        ...external,
        ANTHROPIC_BASE_URL: goURL + "/",
        ANTHROPIC_MODELS: "",
    });
    const local = () =>
        JSON.parse(readFileSync(join(cwd, ".claude", "settings.local.json")));
    assert.equal(cli("init", "--provider", "api").status, 0);
    assert.deepEqual(local(), profile("go"));
    assert.equal(cli("init").status, 0);
    assert.deepEqual(local(), profile("claude"));
});
test("API compatível usa a chave do provedor sem contaminar prompt, parâmetros ou MCP", () => {
    for (const mode of ["plan", "teams", "workflow"]) {
        const { env, args, input } = request(
            linux,
            {},
            {
                provider: "api",
                model: "outro-modelo",
                settings: profile("api"),
            },
            { mode },
            ".",
            external,
        );
        assert.equal(
            env.ANTHROPIC_BASE_URL,
            "https://gateway.example.org/anthropic",
        );
        assert.equal(env.ANTHROPIC_API_KEY, external.ANTHROPIC_API_KEY);
        assert.equal(env.ANTHROPIC_AUTH_TOKEN, undefined);
        assert.equal(env.ANTHROPIC_MODEL, "outro-modelo");
        assert.equal(env.ANTHROPIC_DEFAULT_OPUS_MODEL, undefined);
        assert.doesNotMatch(
            JSON.stringify({ args, input }),
            /chave-ficticia|gateway\.example/,
        );
        if (mode !== "workflow") {
            const mcp = JSON.parse(args[args.indexOf("--mcp-config") + 1])
                .mcpServers.tuning.env;
            for (const k of [
                "ANTHROPIC_BASE_URL",
                "ANTHROPIC_API_KEY",
                "ANTHROPIC_AUTH_TOKEN",
            ])
                assert.equal(mcp[k], "");
        }
    }
});
test("OpenCode usa um único token e não envia a chave a uma URL diferente no perfil Go", () => {
    const call = (provider, url) =>
        request(
            linux,
            {},
            { provider, model: models[0], settings: config(provider) },
            { mode: "plan" },
            ".",
            { ...external, ANTHROPIC_BASE_URL: url },
        );
    for (const [p, url] of [
        ["go", goURL],
        ["go", "https://opencode.ai/inference/anthropic"],
    ]) {
        const { env } = call(p, url);
        assert.equal(env.ANTHROPIC_AUTH_TOKEN, external.ANTHROPIC_API_KEY);
        assert.equal(env.ANTHROPIC_API_KEY, undefined);
    }
    assert.throws(() =>
        call("go", "https://opencode.ai.example.org/inference/go/anthropic"),
    );
    assert.throws(() =>
        call("go", "https://opencode.ai/inference/go/anthropic/invalid"),
    );
});
test("API incompleta ou URL insegura falha antes de trocar o perfil", (t) => {
    for (const url of [
        "",
        "http://example.org",
        "https://a:b@example.org",
        "https://example.org?q=x",
        "https://example.org/#frag",
        "https://example.org/v1/messages",
        "invalida",
    ]) {
        const { cwd, cli } = fixture(t, {
            ...external,
            ANTHROPIC_BASE_URL: url,
        });
        const r = cli("init", "--provider", "api");
        assert.equal(r.status, 1);
        assert.doesNotMatch(r.stdout + r.stderr, /chave-ficticia|a:b@/);
        assert.ok(!existsSync(join(cwd, ".claude", "settings.local.json")));
    }
    const { cli } = fixture(t, { ANTHROPIC_BASE_URL: goURL });
    assert.equal(cli("init", "--provider", "api").status, 1);
});

import { aliases, distribute, apiCredentials } from "../src/provider.mjs";
for (const [csv, expected] of [
    ["max, pro, mid, lite", ["max", "pro", "mid", "lite"]],
    ["max, mid, lite", ["max", "max", "lite", "lite"]],
    ["max,lite", ["max", "max", "lite", "lite"]],
    ["unico", ["unico", "unico", "unico", "unico"]],
]) {
    test("Modelos e aliases no init · " + csv, (t) => {
        const { cwd, cli } = fixture(t, { ...external, ANTHROPIC_MODELS: "" });
        const init = cli("init", "--provider", "api", "--models", csv);
        assert.equal(init.status, 0, init.stderr);
        const { env } = JSON.parse(
            readFileSync(join(cwd, ".claude", "settings.local.json")),
        );
        assert.deepEqual(
            aliases.map((k) => env[k]),
            expected,
        );
        assert.equal(env.ANTHROPIC_MODEL, expected[0]);
        assert.equal(env.CLAUDE_CODE_SUBAGENT_MODEL, expected[2]);
        assert.equal(existsSync(join(cwd, ".runs")), false);
    });
}
test("Listas inválidas, token e destinatário", () => {
    for (const x of [
        "",
        ",x",
        "x,",
        "a,b,c,d,e",
        "a,,b",
        "a b",
        "--flag",
        "sk-teste",
    ])
        assert.throws(() => distribute(x));
    assert.throws(() =>
        apiCredentials({ ...external, ANTHROPIC_API_KEY: "oc_sk_exemplo" }),
    );
    const result = apiCredentials({
        ...external,
        ANTHROPIC_AUTH_TOKEN: "prioridade",
    });
    assert.equal(result.key, "prioridade");
    assert.equal(result.bearer, true);
});
test("Arquivo local isolado aceita token sem chave e conserva a assinatura", (t) => {
    const { cwd, cli } = fixture(t, external);
    const f = join(cwd, ".claude", "provider.local.env");
    const settings = join(cwd, ".claude", "settings.local.json");
    writeFileSync(
        f,
        "ANTHROPIC_BASE_URL=https://api.example.org\nANTHROPIC_MODELS=one\n",
        { mode: 0o600 },
    );
    assert.equal(cli("init").status, 1);
    writeFileSync(
        f,
        readFileSync(f, "utf8") + "ANTHROPIC_AUTH_TOKEN=segredo-simulado\n",
    );
    const init = cli("init");
    assert.equal(init.status, 0, init.stderr);
    assert.doesNotMatch(
        init.stdout + init.stderr + readFileSync(settings, "utf8"),
        /segredo-simulado|api\.example/,
    );
    assert.equal(
        JSON.parse(readFileSync(settings)).env.ANTHROPIC_DEFAULT_FABLE_MODEL,
        "one",
    );
    assert.equal(cli("init", "--provider", "claude").status, 0);
    assert.deepEqual(JSON.parse(readFileSync(settings)), profile("claude"));
});

test("Pré-voo local só consulta versões, preserva settings e rejeita trava", (t) => {
    const { cwd, cli } = fixture(t);
    const copy = (f) =>
        cpSync(join(import.meta.dirname, "..", f), join(cwd, f), {
            recursive: true,
        });
    for (const name of ["CLAUDE.md", ".claude/skills", ".claude/workflows"])
        copy(name);
    assert.equal(cli("init").status, 0);
    const file = join(cwd, ".claude", "settings.local.json"),
        before = readFileSync(file);
    const mock = join(cwd, "probe.mjs");
    writeFileSync(
        mock,
        `
        import child from "node:child_process";
        import {syncBuiltinESMExports} from "node:module";
        child.spawnSync=(bin,args,{env})=>{
            if(!["git","claude"].includes(bin)||args.join(" ")!=="--version"||env.ANTHROPIC_AUTH_TOKEN||env.ANTHROPIC_API_KEY) throw Error("execução inesperada");
            return {status:0,stdout:"2.1.339"}
        };
        syncBuiltinESMExports();
        await import("./src/tuning.mjs")
    `,
    );
    const doctor = () =>
        spawnSync(process.execPath, ["probe.mjs", "doctor", "--local"], {
            cwd,
            encoding: "utf8",
            env: {
                ...process.env,
                SSH_CLIENT: "remoto",
                ANTHROPIC_AUTH_TOKEN: "synthetic",
                ANTHROPIC_API_KEY: "synthetic",
            },
        });
    const ok = doctor();
    assert.equal(ok.status, 0, ok.stderr);
    assert.match(ok.stdout, /Nenhuma inferência/);
    assert.match(ok.stdout, /Sessão remota · apply e rollback permitidos/);
    assert.deepEqual(before, readFileSync(file));
    assert.ok(!existsSync(join(cwd, ".runs")));
    mkdirSync(join(cwd, ".runs"));
    writeFileSync(join(cwd, ".runs", "escrita.lock"), "teste");
    const locked = doctor();
    assert.equal(locked.status, 1);
    assert.match(locked.stderr, /escrita.lock/);
});
test("API genérica sem modelo não inicia e o preset Go anterior pode ser migrado", (t) => {
    const { cwd, cli } = fixture(t, { ...external, ANTHROPIC_MODELS: "" });
    assert.equal(cli("init", "--provider", "api").status, 1);
    const old = config("go", "deepseek-v4.1-flash");
    old.env.CLAUDE_CODE_SUBAGENT_MODEL = "kimi-k3.1-pro";
    delete old.env.ANTHROPIC_DEFAULT_FABLE_MODEL;
    const f = join(cwd, ".claude", "settings.local.json");
    writeFileSync(f, JSON.stringify(old));
    assert.equal(cli("init", "--provider", "claude").status, 0);
    assert.deepEqual(JSON.parse(readFileSync(f)), profile("claude"));
});

import { statSync } from "node:fs";
test("setup cria os dois arquivos, mantém a assinatura e preserva edições", (t) => {
    const { cwd, cli } = fixture(t);
    const p = join(cwd, ".claude", "provider.local.env"),
        s = join(cwd, ".claude", "settings.local.json");
    assert.equal(cli("setup").status, 0);
    assert.deepEqual(JSON.parse(readFileSync(s)), profile("claude"));
    if (process.platform !== "win32")
        for (const f of [p, s]) assert.equal(statSync(f).mode & 0o077, 0);
    assert.equal(cli("init").status, 0);
    assert.deepEqual(JSON.parse(readFileSync(s)), profile("claude"));
    const data =
        "ANTHROPIC_AUTH_TOKEN=valor-oculto\nANTHROPIC_BASE_URL=" + goURL;
    writeFileSync(p, data);
    writeFileSync(s, '{"custom":true}');
    const r = cli("setup");
    assert.equal(r.status, 0);
    assert.doesNotMatch(r.stdout + r.stderr, /valor-oculto/);
    assert.equal(readFileSync(s, "utf8"), '{"custom":true}');
    assert.equal(readFileSync(p, "utf8"), data);
    assert.ok(!existsSync(join(cwd, ".runs")));
});
test("setup cria somente o arquivo ausente e recusa links ou opções", (t) => {
    const { cwd, cli } = fixture(t);
    const p = join(cwd, ".claude", "provider.local.env"),
        s = join(cwd, ".claude", "settings.local.json");
    assert.equal(cli("setup", "--seconds", "1").status, 1);
    assert.ok(!existsSync(p));
    const data =
        "ANTHROPIC_AUTH_TOKEN=valor-oculto\nANTHROPIC_BASE_URL=" + goURL;
    writeFileSync(p, data, { mode: 0o600 });
    assert.equal(cli("setup").status, 0);
    assert.deepEqual(JSON.parse(readFileSync(s)), profile("go"));
    assert.equal(readFileSync(p, "utf8"), data);
    linkSync(p, join(cwd, "copia"));
    assert.equal(cli("setup").status, 1);
    assert.equal(readFileSync(p, "utf8"), data);
});
test("OpenCode ordena os aliases e começa pelo primeiro após migrar", (t) => {
    const { cwd, cli } = fixture(t, {
        ...external,
        ANTHROPIC_BASE_URL: goURL,
        ANTHROPIC_MODELS: "",
    });
    const f = join(cwd, ".claude", "settings.local.json");
    const old = config("go", "deepseek-v4.1-flash");
    old.env.CLAUDE_CODE_SUBAGENT_MODEL = "kimi-k3.1-pro";
    writeFileSync(f, JSON.stringify(old));
    assert.equal(cli("init", "--provider", "api").status, 0);
    const { env } = JSON.parse(readFileSync(f));
    assert.deepEqual(
        aliases.map((k) => env[k]),
        ["kimi-k3.1-pro", "qwen4-max", "glm-5.4", "deepseek-v4.1-flash"],
    );
    assert.equal(env.ANTHROPIC_MODEL, env.ANTHROPIC_DEFAULT_FABLE_MODEL);
    assert.equal(
        env.CLAUDE_CODE_SUBAGENT_MODEL,
        env.ANTHROPIC_DEFAULT_SONNET_MODEL,
    );
});

import { blocksRestart } from "../src/provider.mjs";
test("Reinício bloqueado por omissão, erro e conflito entre terminal e arquivo", () => {
    for (const [env, file] of [
        [undefined, undefined],
        ["1"],
        [undefined, "1"],
        ["1", "0"],
        ["0", "1"],
        ["0", ""],
        ["0", "n"],
        ["false"],
        [" 0"],
        ["00"],
    ])
        assert.equal(blocksRestart(env, file), true);
    for (const values of [["0"], [undefined, "0"], ["0", "0"]])
        assert.equal(blocksRestart(...values), false);
});
test("O arquivo de setup bloqueia reinício e permite definir API antes do init", (t) => {
    const { cwd, cli } = fixture(t);
    assert.equal(cli("setup").status, 0);
    const p = join(cwd, ".claude", "provider.local.env");
    const original = readFileSync(p, "utf8");
    assert.match(original, /^TUNING_NO_REBOOT=1$/m);
    const verify = (env) =>
        spawnSync(
            process.execPath,
            [
                "--input-type=module",
                "-e",
                'import {restartBlocked} from "./src/provider.mjs"; console.log(restartBlocked())',
            ],
            { cwd, encoding: "utf8", env },
        ).stdout.trim();
    const env = { ...process.env };
    delete env.TUNING_NO_REBOOT;
    assert.equal(verify(env), "true");
    writeFileSync(
        p,
        original
            .replace("TUNING_NO_REBOOT=1", "TUNING_NO_REBOOT=0")
            .replace("ANTHROPIC_BASE_URL=", "ANTHROPIC_BASE_URL=" + goURL)
            .replace("ANTHROPIC_API_KEY=", "ANTHROPIC_API_KEY=simulada"),
    );
    assert.equal(verify(env), "false");
    assert.equal(verify({ ...env, TUNING_NO_REBOOT: "1" }), "true");
    assert.equal(cli("init").status, 0);
    assert.deepEqual(
        JSON.parse(readFileSync(join(cwd, ".claude", "settings.local.json"))),
        profile("go"),
    );
});

test("Guias mostram init, doctor, plan, apply, audit e validate na mesma ordem", () => {
    const root = join(import.meta.dirname, "..");
    const commands = [
        "init",
        "doctor",
        "plan --seconds 30",
        "apply --seconds 30",
        "audit --seconds 30",
        "validate",
    ];
    const guides = ["README.md", "article/ARTICLE.md", "CLAUDE-CODE.md"];
    if (
        existsSync(join(root, "../README.md")) &&
        existsSync(join(root, "../AGENTS.md"))
    )
        guides.push("../README.md");
    for (const f of guides) {
        const guide = readFileSync(join(root, f), "utf8");
        const table = guide
            .split("| Ordem | Comando no terminal | O que acontece |")[1]
            ?.split("\n\n")[0];
        assert.ok(table, f);
        assert.deepEqual(
            [...table.matchAll(/`node src\/tuning\.mjs ([^`]+)`/g)].map(
                (m) => m[1],
            ),
            commands,
            f,
        );
        assert.ok(
            table.indexOf("tuning.mjs doctor") <
                table.indexOf("node src/validate.mjs") &&
                table.indexOf("node src/validate.mjs") <
                    table.indexOf("tuning.mjs plan"),
            f,
        );
        assert.ok(
            guide.includes("RELATORIO.html") && guide.includes("RELATORIO.md"),
            f,
        );
        assert.match(guide, /por SSH/);
        assert.match(guide, /node src\/tuning\.mjs benchmark/);
        assert.match(guide, /rollback automático/);
        assert.match(guide, /node src\/tuning\.mjs recover/);
        if (f !== "../README.md")
            assert.match(
                guide,
                /node src\/tuning\.mjs apply --seconds 30 --workloads all/,
            );
        if (f === "../README.md") continue;
        assert.match(guide, /Como executar por SSH ou VS Code Remote SSH/);
        assert.doesNotMatch(
            guide,
            /Use o console local|bloqueia `apply` e `rollback`/,
        );
        const prep = guide.slice(
            guide.indexOf("### Antes da primeira execução"),
            guide.indexOf("### 1. Inicialize"),
        );
        const steps = guide.slice(
            guide.indexOf("### 1. Inicialize"),
            guide.indexOf("## Referência e opções avançadas"),
        );
        assert.deepEqual(
            [...prep.matchAll(/^node src\/tuning\.mjs (.+)$/gm)]
                .map((m) => m[1])
                .filter((v, i, a) => a.indexOf(v) === i),
            ["setup", "config --opencode --token", "env"],
            f,
        );
        assert.deepEqual(
            [
                ...steps
                    .split("#### Como desfazer")[0]
                    .matchAll(/^node src\/tuning\.mjs (.+)$/gm),
            ].map((m) => m[1]),
            commands,
            f,
        );
        assert.doesNotMatch(steps, /doctor --local/m);
        assert.equal(
            (steps.match(/^node src\/validate\.mjs$/gm) || []).length,
            1,
        );
        assert.ok(
            steps.indexOf("tuning.mjs doctor") <
                steps.indexOf("node src/validate.mjs") &&
                steps.indexOf("node src/validate.mjs") <
                    steps.indexOf("tuning.mjs plan"),
            f,
        );
        assert.ok(
            steps.includes("node src/validate.mjs") &&
                steps.includes("VALIDACAO.md") &&
                steps.includes("RELATORIO.md"),
            f,
        );
        assert.ok(prep.includes("TUNING_NO_REBOOT=1"));
        for (const option of ["--apikey", "--token", "--from-env"])
            assert.ok(guide.includes("config " + option), f);
        assert.ok(guide.includes("ANTHROPIC_AUTH_TOKEN=abcdefghij********"), f);
    }
});

test("Roteiro em host simulado preserva o ID do apply após o audit", (t) => {
    const m = simulatedHost(t);
    for (const f of ["CLAUDE.md", ".claude/skills", ".claude/workflows"])
        cpSync(join(import.meta.dirname, "..", f), join(m.cwd, f), {
            recursive: true,
        });
    assert.equal(m.cli("setup").status, 0);
    assert.equal(
        m.cli("config", "--opencode", "--token", "credencial-ficticia").status,
        0,
    );
    assert.equal(m.cli("init").status, 0);
    m.write(
        "probe.mjs",
        `
        import child from "node:child_process";
        import {syncBuiltinESMExports} from "node:module";
        child.spawnSync=(bin,args)=>{
            if(!["git","claude"].includes(bin) || args.join(" ")!=="--version")throw Error("execução inesperada");
            return {status:0,stdout:"2.1.339"};
        };
        syncBuiltinESMExports();
        await import("./src/tuning.mjs");
    `,
    );
    const diagnostic = spawnSync(process.execPath, ["probe.mjs", "doctor"], {
        cwd: m.cwd,
        encoding: "utf8",
    });
    assert.equal(diagnostic.status, 0, diagnostic.stderr);
    const simulation = m.cli("plan", "--local", "--seconds", "0");
    assert.equal(simulation.status, 0, simulation.stderr);
    assert.equal(m.state(), balanced);
    assert.equal(m.cli("validate").status, 1);
    const applied = m.apply();
    assert.equal(applied.status, 0, applied.stderr);
    const id = runId(applied);
    const audit = m.cli("audit", "--seconds", "0");
    assert.equal(audit.status, 0);
    assert.notEqual(id, runId(audit));
    assert.equal(m.state(), fast);
    const result = m.cli("validate");
    assert.ok(result.stdout.includes("Aplicação selecionada · " + id));
    assert.equal(result.status, 0);
    assert.match(result.stdout, /Confirmados 1 de 1/);
    assert.equal(m.cli("validate", runId(audit)).status, 1);
    assert.equal(m.state(), fast);
    assert.equal(m.cli("rollback", id).status, 0);
    assert.equal(m.state(), balanced);
});

test("env mostra somente o arquivo do projeto e mascara cada segredo separadamente", (t) => {
    const { cwd, cli } = fixture(t, {
        ...external,
        ANTHROPIC_AUTH_TOKEN: "token-externo",
        OUTRA_CHAVE: "outro-segredo",
    });
    const file = join(cwd, ".claude", "provider.local.env");
    assert.equal(cli("env").status, 1);
    assert.ok(!existsSync(file));
    assert.equal(cli("setup").status, 0);
    const blank = cli("env");
    assert.equal(blank.status, 0);
    assert.match(blank.stdout, /ANTHROPIC_API_KEY=\(vazio\)/);
    assert.doesNotMatch(
        blank.stdout,
        /token-externo|chave-ficticia|outro-segredo|gateway/,
    );
    const data = [
        "TUNING_NO_REBOOT=0",
        "ANTHROPIC_API_KEY=abcdefghij-ocultar-chave",
        "ANTHROPIC_AUTH_TOKEN=1234567890-ocultar-token",
        "ANTHROPIC_BASE_URL=https://example.org/api",
        "ANTHROPIC_MODELS=A,B",
        "# comentario-privado",
    ].join("\r\n");
    writeFileSync(file, data);
    const r = cli("env");
    assert.equal(r.status, 0, r.stderr);
    assert.deepEqual(r.stdout.trim().split(/\r?\n/), [
        ".claude/provider.local.env",
        "TUNING_NO_REBOOT=0",
        "ANTHROPIC_BASE_URL=https://example.org/api",
        "ANTHROPIC_API_KEY=abcdefghij********",
        "ANTHROPIC_AUTH_TOKEN=1234567890********",
        "ANTHROPIC_MODELS=A,B",
    ]);
    assert.equal(r.stderr, "");
    assert.equal(readFileSync(file, "utf8"), data);
    assert.ok(!existsSync(join(cwd, ".runs")));
    assert.equal(cli("env", "--deep").status, 1);
    assert.equal(cli("env", "--show").status, 1);
});
test("env protege credenciais curtas, valores inválidos e redirecionamento", (t) => {
    const { cwd, cli } = fixture(t);
    const file = join(cwd, ".claude", "provider.local.env");
    writeFileSync(
        file,
        "ANTHROPIC_API_KEY=abcdefghij\nANTHROPIC_AUTH_TOKEN=curta\n",
        { mode: 0o600 },
    );
    const r = cli("env");
    assert.equal(r.status, 0);
    assert.doesNotMatch(r.stdout + r.stderr, /curta|abcdefghij/);
    assert.match(r.stdout, /TUNING_NO_REBOOT=1/);
    for (const line of [
        "ANTHROPIC_BASE_URL=https://example.org/?key=nao-exibir",
        "ANTHROPIC_MODELS=nao-exibir,\x1b",
        "OUTRA=nao-exibir",
    ]) {
        writeFileSync(file, line);
        const invalid = cli("env");
        assert.equal(invalid.status, 1);
        assert.doesNotMatch(invalid.stdout + invalid.stderr, /nao-exibir/);
    }
    writeFileSync(file, "ANTHROPIC_API_KEY=nao-exibir");
    linkSync(file, join(cwd, "copia-env"));
    assert.equal(cli("env").status, 1);
});

test("validate compara com o apply, registra divergências e preserva a máquina", (t) => {
    const m = simulatedHost(t);
    const applied = m.apply(),
        id = runId(applied);
    assert.ok(applied.stdout.includes("node src/tuning.mjs validate " + id));
    const report = (r) => m.read(".runs/" + runId(r) + "/RELATORIO.md");
    const original = report(applied);
    const valid = m.cli("validate", id);
    assert.equal(valid.status, 0, valid.stdout + valid.stderr);
    assert.ok(report(valid).includes("Aplicação original · " + id));
    assert.ok(
        report(valid).includes(
            "| energia | " +
                balanced +
                " | " +
                fast +
                " | " +
                fast +
                " | Confirmado |",
        ),
    );
    const undo = "node src/tuning.mjs rollback " + id;
    assert.ok(valid.stdout.trimEnd().endsWith(undo));
    assert.ok(report(valid).includes(undo));
    assert.ok(
        m.read(".runs/" + runId(valid) + "/RELATORIO.html").includes(undo),
    );
    assert.equal(m.state(), fast);
    m.write("mock.json", JSON.stringify(win));
    const drift = m.cli("validate", id);
    assert.equal(drift.status, 1);
    assert.match(report(drift), /Divergente/);
    assert.ok(drift.stdout.trimEnd().endsWith(undo));
    assert.equal(m.state(), balanced);
    assert.equal(report(applied), original);
    assert.equal(m.cli("validate").status, 1);
    assert.equal(m.cli("validate", "../outro").status, 1);
    assert.ok(!existsSync(join(m.cwd, "unexpected")));
});
test("validate distingue plano vazio, diário parcial e execução alheia", (t) => {
    const m = simulatedHost(t);
    const id = runId(m.apply()),
        dir = ".runs/" + id + "/";
    const doc = JSON.parse(m.read(dir + "rollback.json"));
    const before = JSON.parse(m.read(dir + "antes.json")),
        review = JSON.parse(m.read(dir + "plano.json"));
    m.write(
        dir + "rollback.json",
        JSON.stringify(journal(id, doc.host, before, review, {})),
    );
    const pending = m.cli("validate", id);
    assert.equal(pending.status, 1);
    assert.match(pending.stdout, /pendentes sem registro 1/);
    assert.doesNotMatch(pending.stdout, /tuning\.mjs rollback/);
    const partial = m.cli("rollback", id);
    assert.equal(partial.status, 1);
    assert.match(partial.stdout, /Pendente · sem registro no diário/);
    assert.equal(m.state(), fast);
    const empty = runId(m.apply()),
        checked = m.cli("validate");
    assert.ok(checked.stdout.includes("Aplicação selecionada · " + empty));
    assert.equal(checked.status, 0, checked.stdout);
    assert.match(checked.stdout, /Nada a validar/);
    assert.doesNotMatch(checked.stdout, /tuning\.mjs rollback/);
    const emptyUndo = m.cli("rollback", empty);
    assert.equal(emptyUndo.status, 0);
    assert.match(emptyUndo.stdout, /Nada a restaurar/);
    assert.equal(m.cli("validate", runId(m.cli("audit"))).status, 1);
    assert.equal(m.state(), fast);
});

import { parseEnv } from "node:util";
test("config importa as variáveis sem editor, preserva comentários, CRLF e segredos na troca de modelos", (t) => {
    const key = "teste#local$123=seguro";
    const { cli, cwd } = fixture(t, { ...external, ANTHROPIC_API_KEY: key });
    const file = join(cwd, ".claude", "provider.local.env");
    writeFileSync(
        file,
        "\uFEFF# minha configuração\r\nTUNING_NO_REBOOT=1 # padrão\r\nANTHROPIC_API_KEY=\r\n",
        { mode: 0o600 },
    );
    const run = (...opts) => {
        const r = cli("config", ...opts);
        assert.doesNotMatch(r.stdout + r.stderr, /teste#local/);
        assert.equal(r.status, 0, r.stderr);
        const raw = readFileSync(file, "utf8");
        assert.ok(raw.startsWith("\uFEFF# minha configuração\r\n"));
        assert.doesNotMatch(raw, /(?<!\r)\n/);
        assert.match(raw, /# padrão/);
        return parseEnv(raw.slice(1));
    };
    const first = run("--from-env");
    assert.equal(first.ANTHROPIC_API_KEY, key);
    assert.equal(
        first.ANTHROPIC_BASE_URL,
        "https://gateway.example.org/anthropic",
    );
    assert.equal(first.ANTHROPIC_MODELS, "X,Y");
    const next = run("--models", "mais, menos");
    assert.deepEqual({ ...next }, { ...first, ANTHROPIC_MODELS: "mais,menos" });
    const last = run("--no-reboot", "0");
    assert.deepEqual({ ...last }, { ...next, TUNING_NO_REBOOT: "0" });
    assert.equal(cli("init").status, 0);
    const settings = readFileSync(
        join(cwd, ".claude", "settings.local.json"),
        "utf8",
    );
    assert.doesNotMatch(settings, /teste#local/);
    assert.equal(
        JSON.parse(settings).env.ANTHROPIC_DEFAULT_FABLE_MODEL,
        "mais",
    );
    if (process.platform !== "win32")
        assert.equal(statSync(file).mode & 0o077, 0);
});
test("config importa token, detecta OpenCode e retira a chave do destino anterior", (t) => {
    const { cli, cwd } = fixture(t, {
        ANTHROPIC_BASE_URL: goURL,
        ANTHROPIC_AUTH_TOKEN: "token-ficticio",
    });
    const file = join(cwd, ".claude", "provider.local.env");
    writeFileSync(
        file,
        "ANTHROPIC_BASE_URL=https://example.org\nANTHROPIC_API_KEY=antiga\nANTHROPIC_MODELS=X,Y\n",
        { mode: 0o600 },
    );
    const r = cli("config", "--from-env");
    assert.equal(r.status, 0, r.stderr);
    assert.doesNotMatch(r.stdout + r.stderr, /token-ficticio|antiga/);
    const env = parseEnv(readFileSync(file, "utf8"));
    assert.equal(env.ANTHROPIC_AUTH_TOKEN, "token-ficticio");
    assert.equal(env.ANTHROPIC_API_KEY, "");
    assert.equal(env.ANTHROPIC_MODELS, "");
    assert.equal(cli("init").status, 0);
    assert.deepEqual(
        JSON.parse(readFileSync(join(cwd, ".claude", "settings.local.json"))),
        profile("go"),
    );
    assert.equal(existsSync(join(cwd, ".runs")), false);
});
test("config recusa credenciais repetidas, entradas ambíguas e troca de destino sem nova credencial", (t) => {
    const { cli, cwd } = fixture(t);
    const file = join(cwd, ".claude", "provider.local.env");
    const data =
        "ANTHROPIC_BASE_URL=https://example.org\nANTHROPIC_API_KEY=anterior\nANTHROPIC_MODELS=modelo\n";
    writeFileSync(file, data, { mode: 0o600 });
    for (const opts of [
        ["--apikey=nao-imprimir", "--apikey"],
        ["--apikey", "nao-imprimir", "--token"],
        ["--token=nao-imprimir", "--token"],
        ["--token", "nao-imprimir", "--from-env"],
        ["--apikey", "--token"],
        ["--no-reboot", "yes"],
        ["--no-reboot", "0", "--no-reboot", "1"],
        ["--url", "https://new.example.org", "--models", "X"],
        ["--opencode"],
        ["--from-env"],
        ["--models", "a,,b"],
        ["--url", "https://new.example.org", "--models", "X", "--token"],
        ["--opencode", "--apikey"],
        ["--url", "http://example.org", "--apikey"],
    ]) {
        const r = cli("config", ...opts);
        assert.equal(r.status, 1);
        assert.doesNotMatch(r.stdout + r.stderr, /nao-imprimir|anterior/);
        assert.equal(readFileSync(file, "utf8"), data);
    }
    const duplicate = data + "ANTHROPIC_API_KEY=dup\n";
    writeFileSync(file, duplicate);
    assert.equal(cli("config", "--no-reboot", "1").status, 1);
    assert.equal(readFileSync(file, "utf8"), duplicate);
    linkSync(file, join(cwd, "copia-env"));
    assert.equal(cli("config", "--no-reboot", "1").status, 1);
});

test("config alterna --apikey e --token sem eco e conserva o destino e os modelos", (t) => {
    const { cwd, cli } = fixture(t);
    const file = join(cwd, ".claude", "provider.local.env");
    // Simula o terminal apenas no processo de teste. A entrada vem do pipe.
    writeFileSync(
        join(cwd, "tty.mjs"),
        "process.stdin.isTTY = process.stderr.isTTY = true;",
    );
    const configure = (value, ...args) => {
        const r = spawnSync(
            process.execPath,
            ["--import", "./tty.mjs", "src/tuning.mjs", "configure", ...args],
            {
                cwd,
                encoding: "utf8",
                input: value + "\n",
                timeout: 10000,
            },
        );
        assert.equal(r.status, 0, r.stderr);
        assert.ok(!(r.stdout + r.stderr).includes(value));
        const saved = { ...parseEnv(readFileSync(file, "utf8")) };
        const label =
            args.includes("--token") || saved.ANTHROPIC_BASE_URL === goURL
                ? "Digite o token"
                : "Digite a chave de API";
        const host = new URL(saved.ANTHROPIC_BASE_URL).host;
        assert.equal(
            r.stderr.trim(),
            label + " para " + host + " (entrada oculta, confirme com Enter) ·",
        );
        return saved;
    };
    const url = "https://gateway.example.org/anthropic";
    const key = configure(
        "chave#teste",
        "--url",
        url,
        "--models",
        "A,B",
        "--apikey",
    );
    assert.equal(key.ANTHROPIC_BASE_URL, url);
    assert.equal(key.ANTHROPIC_MODELS, "A,B");
    assert.equal(key.ANTHROPIC_API_KEY, "chave#teste");
    assert.equal(key.ANTHROPIC_AUTH_TOKEN, "");
    const token = configure("token$teste", "--token");
    assert.deepEqual(token, {
        ...key,
        ANTHROPIC_API_KEY: "",
        ANTHROPIC_AUTH_TOKEN: "token$teste",
    });
    assert.deepEqual(configure("chave#teste", "--apikey"), key);
    const next = configure(
        "outro-token",
        "--url",
        "https://api.exemplo.org:8443/v2/anthropic",
        "--models",
        "X",
        "--token",
    );
    assert.equal(
        next.ANTHROPIC_BASE_URL,
        "https://api.exemplo.org:8443/v2/anthropic",
    );
    assert.deepEqual(configure("outro-token", "--token"), next);
    const custom = configure(
        "segredo-oculto",
        "--no-reboot",
        "1",
        "--url",
        goURL,
        "--models",
        "qwen4-max,deepseek-v4.1-flash",
        "--token",
    );
    assert.equal(custom.ANTHROPIC_AUTH_TOKEN, "segredo-oculto");
    assert.equal(custom.ANTHROPIC_MODELS, "qwen4-max,deepseek-v4.1-flash");
    assert.equal(custom.ANTHROPIC_API_KEY, "");
    const go = configure("teste-go", "--opencode", "--token");
    assert.equal(go.ANTHROPIC_BASE_URL, goURL);
    assert.equal(go.ANTHROPIC_API_KEY, "");
    assert.equal(go.ANTHROPIC_AUTH_TOKEN, "teste-go");
    assert.deepEqual(configure("teste-go", "--opencode", "--apikey"), go);
    for (const opts of [
        ["--token", "--apikey"],
        ["--opencode"],
        ["--url", url],
    ]) {
        const invalid = cli("config", ...opts);
        assert.equal(invalid.status, 1);
        assert.match(invalid.stderr, /apenas uma opção/);
    }
});

test("config grava o perfil e o lançador relê a credencial do arquivo a cada execução", (t) => {
    const { cwd, cli } = fixture(t, {
        ...external,
        ANTHROPIC_AUTH_TOKEN: "terminal",
    });
    cpSync(join(import.meta.dirname, "../CLAUDE.md"), join(cwd, "CLAUDE.md"));
    const local = {
        ANTHROPIC_BASE_URL: "https://api.example.org",
        ANTHROPIC_MODELS: "maior,menor",
    };
    const launch = (credential) => {
        const result = spawnSync(
            process.execPath,
            ["src/tuning.mjs", "config", "--from-env"],
            {
                cwd,
                encoding: "utf8",
                env: {
                    ...process.env,
                    TUNING_NO_REBOOT: "1",
                    ...local,
                    ANTHROPIC_API_KEY: "",
                    ANTHROPIC_AUTH_TOKEN: "",
                    ...credential,
                },
            },
        );
        assert.equal(result.status, 0, result.stderr);
    };
    const checkLaunch = (credential) => {
        const testRun = spawnSync(
            process.execPath,
            [
                "--input-type=module",
                "-e",
                `
            import assert from "node:assert/strict";
            import {configure, request} from "./src/claude.mjs";
            const options = {mode:"teams"};
            const config = configure(options);
            const {env, args} = request({so:"linux"}, [], config, options, ".");
            assert.equal(env.ANTHROPIC_BASE_URL, "https://api.example.org");
            assert.equal(env.ANTHROPIC_MODEL, "maior");
            const expected = JSON.parse(process.env.TEST_EXPECTED);
            for (const k of ["ANTHROPIC_API_KEY","ANTHROPIC_AUTH_TOKEN"])
                assert.equal(env[k], expected[k]);
            assert.ok(!JSON.stringify(args).includes(Object.values(expected)[0]));
        `,
            ],
            {
                cwd,
                encoding: "utf8",
                env: {
                    ...process.env,
                    ...external,
                    ANTHROPIC_AUTH_TOKEN: "terminal",
                    TEST_EXPECTED: JSON.stringify(credential),
                },
            },
        );
        assert.equal(testRun.status, 0, testRun.stderr);
    };
    const key = { ANTHROPIC_API_KEY: "chave-do-arquivo" };
    launch(key);
    assert.equal(cli("init").status, 0);
    checkLaunch(key);
    const token = { ANTHROPIC_AUTH_TOKEN: "token-do-arquivo" };
    launch(token);
    checkLaunch(token);
});

test("config OpenCode grava o token informado e usa os modelos escolhidos do init até a execução", (t) => {
    const { cwd, cli } = fixture(t);
    cpSync(join(import.meta.dirname, "../CLAUDE.md"), join(cwd, "CLAUDE.md"));
    cpSync(
        join(import.meta.dirname, "../.claude/skills"),
        join(cwd, ".claude/skills"),
        { recursive: true },
    );
    const file = join(cwd, ".claude", "provider.local.env");
    const env = () => parseEnv(readFileSync(file, "utf8"));
    const settings = () =>
        JSON.parse(readFileSync(join(cwd, ".claude", "settings.local.json")));
    const [first, last] = ["qwen4-max", "deepseek-v4.1-flash"];
    const list = [first, first, last, last];
    const config = (...opts) => {
        const r = cli("config", ...opts);
        assert.equal(r.status, 0, r.stderr);
        assert.doesNotMatch(
            r.stderr + r.stdout,
            /segredo|Digite o token|Digite a chave/,
        );
        assert.ok(!existsSync(join(cwd, ".env")));
    };
    config(
        "--no-reboot",
        "1",
        "--url",
        goURL,
        "--models",
        first + "," + last,
        "--token",
        "segredo-ficticio#xyz$",
        "\v",
    );
    assert.equal(env().ANTHROPIC_AUTH_TOKEN, "segredo-ficticio#xyz$");
    assert.equal(env().ANTHROPIC_API_KEY, "");
    assert.equal(env().ANTHROPIC_MODELS, first + "," + last);
    assert.equal(env().TUNING_NO_REBOOT, "1");
    assert.equal(cli("init").status, 0);
    assert.deepEqual(settings(), profile("go", first, list));
    assert.doesNotMatch(JSON.stringify(settings()), /segredo/);
    assert.equal(settings().env.CLAUDE_CODE_SUBAGENT_MODEL, last);
    config("--token=segredo-novo");
    assert.equal(env().ANTHROPIC_MODELS, first + "," + last);
    const launch = spawnSync(
        process.execPath,
        [
            "--input-type=module",
            "-e",
            `
        import assert from "node:assert/strict";
        import {configure, request} from "./src/claude.mjs";
        const cfg=configure({mode:"doctor"});
        assert.equal(cfg.model,"qwen4-max");
        assert.deepEqual(configure({mode:"validate"}).settings,cfg.settings);
        for(const mode of ["teams","workflow","plan","apply"]){
            const opt={mode};
            const {env,args}=request({so:"linux"},[],configure(opt),opt,".");
            assert.equal(env.ANTHROPIC_AUTH_TOKEN,"segredo-novo");
            assert.equal(env.ANTHROPIC_API_KEY,undefined);
            assert.equal(env.CLAUDE_CODE_SUBAGENT_MODEL,"deepseek-v4.1-flash");
            assert.equal(args[args.indexOf("--model")+1],"qwen4-max");
        }
        assert.equal(configure({mode:"plan",model:"deepseek-v4.1-flash"}).model,"deepseek-v4.1-flash");
        assert.throws(()=>configure({mode:"plan",model:"kimi-k3.1-pro"}));
    `,
        ],
        { cwd, encoding: "utf8" },
    );
    assert.equal(launch.status, 0, launch.stderr);
    config("--models", "outro-modelo");
    assert.equal(cli("init").status, 0);
    assert.deepEqual(
        aliases.map((k) => settings().env[k]),
        Array(4).fill("outro-modelo"),
    );
    config("--opencode", "--apikey", "segredo-chave");
    assert.equal(env().ANTHROPIC_AUTH_TOKEN, "segredo-chave");
    assert.equal(env().ANTHROPIC_API_KEY, "");
    assert.equal(env().ANTHROPIC_MODELS, "");
    assert.equal(cli("init").status, 0);
    assert.deepEqual(settings(), profile("go"));
    config("--opencode", "--token", "segredo-final", "--models", "a,b,c,d");
    assert.equal(cli("init").status, 0);
    assert.deepEqual(
        aliases.map((k) => settings().env[k]),
        ["a", "b", "c", "d"],
    );
    config("--url", goURL, "--token", "segredo-final");
    assert.equal(cli("init").status, 0);
    assert.deepEqual(settings(), profile("go"));
    assert.equal(cli("init", "--provider", "claude").status, 0);
    assert.deepEqual(settings(), profile("claude"));
});
test("config importa a lista do OpenCode e mantém os arquivos se a atualização for inválida", (t) => {
    const { cwd, cli } = fixture(t, { ...external, ANTHROPIC_BASE_URL: goURL });
    assert.equal(cli("config", "--from-env").status, 0);
    assert.equal(cli("init").status, 0);
    const settings = join(cwd, ".claude", "settings.local.json"),
        file = join(cwd, ".claude", "provider.local.env");
    const raw = readFileSync(file, "utf8"),
        generated = readFileSync(settings, "utf8");
    assert.deepEqual(
        JSON.parse(generated),
        profile("go", "X", ["X", "X", "Y", "Y"]),
    );
    for (const opts of [
        ["--opencode", "--models", "X,,Y", "--token", "segredo"],
        ["--token", "segredo com espaço"],
        ["--token", "segredo", "--apikey", "xyz"],
    ]) {
        const r = cli("config", ...opts);
        assert.equal(r.status, 1);
        assert.doesNotMatch(r.stdout + r.stderr, /segredo/);
        assert.equal(readFileSync(file, "utf8"), raw);
        assert.equal(readFileSync(settings, "utf8"), generated);
    }
    const custom = JSON.parse(generated);
    custom.permissions.allow.push("Edit");
    writeFileSync(settings, JSON.stringify(custom));
    assert.equal(cli("init", "--provider", "claude").status, 1);
    assert.deepEqual(JSON.parse(readFileSync(settings)), custom);
});

import { readdirSync } from "node:fs";
test("validate sem ID isola os terminais, aceita ID explícito e não muda a referência ao auditar", (t) => {
    const m = simulatedHost(t);
    const cli = (terminal, ...args) =>
        spawnSync(process.execPath, ["src/tuning.mjs", ...args], {
            cwd: m.cwd,
            encoding: "utf8",
            env: {
                ...process.env,
                TUNING_NO_REBOOT: "1",
                ...simulatedConsole,
                TMUX_PANE: "",
                ITERM_SESSION_ID: "",
                TERM_SESSION_ID: "",
                WT_SESSION: terminal,
            },
        });
    const a = "sessao-de-teste-a",
        b = "sessao-de-teste-b";
    const run = (terminal) =>
        cli(
            terminal,
            "apply",
            "--local",
            "--only",
            "energia",
            "--seconds",
            "0",
        );
    const first = run(a);
    assert.equal(first.status, 0, first.stdout + first.stderr);
    const id = runId(first);
    const missing = cli(b, "validate");
    assert.equal(missing.status, 1);
    assert.match(missing.stderr, /Nenhum apply registrado nesta sessão/);
    assert.equal(cli(b, "validate", id).status, 0);
    assert.equal(cli(b, "validate").status, 1);
    const other = runId(run(b));
    assert.notEqual(id, other);
    assert.equal(cli(a, "audit").status, 0);
    for (const [terminal, expected] of [
        [a, id],
        [b, other],
        [a, id],
    ]) {
        const r = cli(terminal, "validate");
        assert.equal(r.status, 0, r.stdout + r.stderr);
        assert.ok(r.stdout.includes("Aplicação selecionada · " + expected));
        assert.ok(
            m
                .read(".runs/" + runId(r) + "/RELATORIO.md")
                .includes("Aplicação original · " + expected),
        );
        assert.ok(
            !m.read(".runs/" + expected + "/plano.json").includes(terminal),
        );
    }
    assert.equal(cli(a, "rollback").status, 1);
    const refs = readdirSync(join(m.cwd, ".runs")).filter((f) =>
        f.startsWith("terminal-"),
    );
    assert.equal(refs.length, 2);
    const ref =
        ".runs/" +
        refs.find((f) => JSON.parse(m.read(".runs/" + f)).run === id);
    m.write(ref, JSON.stringify({ run: other }));
    const wrong = cli(a, "validate");
    assert.equal(wrong.status, 1);
    assert.match(wrong.stdout, /outra sessão/);
    m.write(ref, JSON.stringify({ run: "../pasta" }));
    assert.equal(cli(a, "validate").status, 1);
    assert.equal(cli(a, "validate", id).status, 0);
    assert.equal(m.state(), fast);
});
test("validate não pula histórico incompleto e respeita a trava", (t) => {
    const m = simulatedHost(t);
    const missing = m.cli("validate");
    assert.equal(missing.status, 1);
    assert.match(missing.stderr, /validate ID/);
    const id = runId(m.apply());
    const latest = runId(m.apply());
    m.write(".runs/" + latest + "/rollback.json", "{");
    const invalid = m.cli("validate");
    assert.equal(invalid.status, 1);
    assert.ok(invalid.stdout.includes("Aplicação selecionada · " + latest));
    assert.match(invalid.stdout, /incompleto ou ilegível/);
    assert.equal(m.cli("validate", id).status, 0);
    m.write(".runs/escrita.lock", "ocupado");
    const locked = m.cli("validate");
    assert.equal(locked.status, 1);
    assert.match(locked.stderr, /escrita.lock/);
    assert.equal(m.read(".runs/escrita.lock"), "ocupado");
    assert.equal(m.state(), fast);
});
test("Desempenho · maior perfil disponível, sem forçar plano desconhecido ou bateria", () => {
    for (const [s, alvo] of [
        [linux, "performance"],
        [win, fast],
        [{ ...mac, alta_potencia: true }, 2],
    ]) {
        assert.deepEqual(options(s), { energia: alvo });
        assert.deepEqual(options(s), options(s, { performance: true }));
        assert.deepEqual(options(s, { performance: false }), {});
        for (const diff of [
            { tomada: false },
            { tomada: null },
            { cpu_pct: 49 },
            { energia: alvo },
            { energia: null },
        ])
            assert.deepEqual(options({ ...s, ...diff }), {});
    }
    assert.deepEqual(
        options({
            ...linux,
            energia: "power-saver",
            perfis: ["balanced", "power-saver"],
        }),
        { energia: "balanced" },
    );
    assert.deepEqual(
        options({ ...win, energia: saver, perfis: [balanced, saver] }),
        { energia: balanced },
    );
    assert.deepEqual(options({ ...win, perfis: [] }, deep), {});
    assert.deepEqual(options({ ...win, energia: fast }, deep), {
        cpu_max_ac: 100,
    });
    assert.deepEqual(
        options({ ...win, energia: fast, cpu_max_ac: 100 }, deep),
        {},
    );
    assert.deepEqual(
        options({ ...win, energia: fast }, { deep: true, performance: false }),
        {},
    );
    assert.deepEqual(options(linux, { swappiness: 50 }), { swappiness: 50 });
});
test("Desempenho · macOS exige suporte em AC e revalida antes da escrita", async () => {
    assert.equal(
        macHighPower(
            "Capabilities for AC Power:\n lowpowermode\n highpowermode",
        ),
        true,
    );
    for (const cap of [
        null,
        "",
        "Capabilities for Battery Power:\n highpowermode",
        "Capabilities for AC Power:\n lowpowermode\nCapabilities for Battery Power:\n highpowermode",
    ])
        assert.equal(macHighPower(cap), false);
    assert.equal(
        valid("macos", "energia", { antes: 0, alvo: 2, chave: "lowpowermode" }),
        false,
    );
    assert.deepEqual(options({ ...mac, energia: 0 }), {});
    assert.deepEqual(
        options({ ...mac, chave: "lowpowermode", alta_potencia: true }),
        { energia: 0 },
    );
    for (const energia of [0, 1]) {
        const s = { ...mac, energia, alta_potencia: true },
            m = mock(s);
        await apply(s, { energia: 2 }, {}, m.io);
        assert.equal(m.state.energia, 2);
        assert.deepEqual(await restore(m.rows(), m.io), []);
        assert.deepEqual(m.state, s);
        m.state.alta_potencia = false;
        await assert.rejects(apply(s, { energia: 2 }, {}, m.io));
        assert.equal(m.state.energia, energia);
    }
});
test("Desempenho · CLI profunda por padrão, simulação, teto, validação e rollback", (t) => {
    const m = simulatedHost(t);
    m.write("mock.json", JSON.stringify({ ...win, perfis: [balanced] }));
    const cpu = () => JSON.parse(m.read("mock.json")).cpu_max_ac;
    const run = (mode, ...args) =>
        m.cli(mode, "--local", "--seconds", "0", ...args);
    for (const args of [
        ["--basic", "--deep"],
        ["--performance", "--no-performance"],
    ])
        assert.equal(run("plan", ...args).status, 1);
    assert.equal(m.cli("audit", "--no-performance").status, 1);
    for (const args of [
        [],
        ["--deep", "--performance"],
        ["--basic"],
        ["--no-performance"],
    ]) {
        const p = run("plan", ...args);
        assert.equal(p.status, 0, p.stderr);
        assert.deepEqual(
            JSON.parse(m.read(".runs/" + runId(p) + "/plano.json")).plano,
            args.length === 1 ? {} : { cpu_max_ac: 100 },
        );
        assert.equal(cpu(), 95);
    }
    const a = run("apply");
    assert.equal(a.status, 0, a.stderr);
    assert.equal(cpu(), 100);
    assert.equal(m.cli("validate").status, 0);
    assert.equal(m.cli("rollback", runId(a)).status, 0);
    assert.equal(cpu(), 95);
    assert.equal(existsSync(join(m.cwd, "unexpected")), false);
});

import { comparison, htmlReport } from "../src/report.mjs";
test("Relatório · diferenças, base zero, queda e intervalos incompletos", () => {
    const base = { cpu_pct: 80, sha256_mib_s: 200, swap_mib: 20 };
    const a = comparison(
        base,
        { cpu_pct: 75, sha256_mib_s: 225, swap_mib: 0 },
        "validate",
        true,
    );
    assert.match(a.summary, /\+12,5%/);
    assert.equal(a.rows[1][3], "-5 p.p.");
    assert.equal(a.rows[2][3], "-20 MiB");
    assert.match(
        comparison(base, { sha256_mib_s: 150 }, "audit").summary,
        /-25%/,
    );
    assert.match(comparison(base, base, "apply", false).note, /Nenhum ajuste/);
    for (const x of [undefined, 0, null, NaN, -1, Infinity]) {
        const c = comparison({ sha256_mib_s: x }, base, "validate", false);
        assert.doesNotMatch(JSON.stringify(c), /NaN|Infinity|\+100%/);
        assert.match(c.summary, /Sem duas leituras/);
    }
});
test("Relatório · HTML local escapa dados externos e dispensa scripts", () => {
    const html = htmlReport(
        "# <img src=x>\n## Título\n    <script>alert(1)</script>\n| Indicador | Atual |\n|---|---|\n| CPU | <iframe src=x> |",
    );
    assert.doesNotMatch(html, /<script|<img|<iframe|<link|<form|<object/i);
    assert.match(html, /&lt;script&gt;/);
    assert.match(html, /default-src 'none'/);
    assert.match(html, /<td data-label="Atual">&lt;iframe src=x&gt;<\/td>/);
});
test("Relatório · validate recupera as janelas do apply e separa o audit", (t) => {
    const m = simulatedHost(t);
    m.write("mock.json", JSON.stringify({ ...win, sha256_mib_s: 200 }));
    m.write(
        "src/system.mjs",
        m
            .read("src/system.mjs")
            .replace("s[k]=v;", "s[k]=v;s.sha256_mib_s=225;"),
    );
    const applied = m.apply(),
        id = runId(applied);
    const current = JSON.parse(m.read("mock.json"));
    m.write("mock.json", JSON.stringify({ ...current, sha256_mib_s: 180 }));
    const audit = m.cli("audit", "--seconds", "0");
    const validate = m.cli("validate");
    assert.match(validate.stdout, /\+12,5%/);
    assert.match(audit.stdout, /SHA-256 · 0%/);
    for (const [result, marker] of [
        [applied, "Resultado da aplicação"],
        [audit, "Variação durante a auditoria"],
        [validate, "Resultado medido durante o apply"],
    ]) {
        assert.equal(result.status, 0, result.stderr);
        for (const ext of ["md", "html"]) {
            const path = ".runs/" + runId(result) + "/RELATORIO." + ext;
            assert.ok(result.stdout.includes("RELATORIO." + ext));
            const report = m.read(path);
            assert.ok(report.includes(marker));
            if (result !== audit) {
                assert.match(report, /\+12,5%/);
                assert.ok(report.includes("rollback " + id));
            }
        }
    }
    const path = ".runs/" + id + "/depois.json";
    m.write(
        path,
        JSON.stringify({ ...JSON.parse(m.read(path)), sha256_mib_s: 999 }),
    );
    const invalid = m.cli("validate");
    assert.equal(invalid.status, 0, invalid.stderr);
    assert.match(invalid.stdout, /Comparação indisponível/);
    m.write(path, "{");
    assert.match(m.cli("validate").stdout, /Comparação indisponível/);
    assert.equal(m.cli("rollback", id).status, 0);
    assert.equal(m.state(), balanced);
});

test("Permissões · o lançador usa bypass em todos os modos e limita as ferramentas", () => {
    for (const mode of ["plan", "apply", "teams", "workflow"]) {
        for (const provider of ["claude", "go"]) {
            const { args } = request(
                win,
                {},
                {
                    provider,
                    settings: profile(provider),
                    model: provider === "go" ? models[0] : undefined,
                },
                { mode },
                ".",
                { ANTHROPIC_BASE_URL: goURL, ANTHROPIC_AUTH_TOKEN: "fake" },
            );
            assert.equal(
                args[args.indexOf("--permission-mode") + 1],
                "bypassPermissions",
            );
            assert.ok(args.includes("--strict-mcp-config"));
            assert.equal(
                args[args.indexOf("--tools") + 1],
                mode === "teams"
                    ? teamTools.join(",")
                    : mode === "workflow"
                      ? "Workflow"
                      : "Agent",
            );
        }
    }
});
test("Permissões · init migra apenas presets antigos que permanecem íntegros", (t) => {
    const { cli, cwd } = fixture(t);
    const file = join(cwd, ".claude", "settings.local.json");
    const old = config("claude");
    old.permissions.defaultMode = "dontAsk";
    writeFileSync(file, JSON.stringify(old));
    assert.equal(cli("init").status, 0);
    assert.deepEqual(JSON.parse(readFileSync(file)), profile("claude"));
    old.permissions.allow.push("Bash");
    writeFileSync(file, JSON.stringify(old));
    assert.equal(cli("init").status, 1);
    assert.deepEqual(JSON.parse(readFileSync(file)), old);
});

import { failureReason } from "../src/claude.mjs";
test("Diagnóstico · classifica falhas sem revelar a saída do provedor", () => {
    const privateData = "segredo-de-teste";
    for (const [input, expected] of [
        [{ error: { code: "ETIMEDOUT" } }, /240/],
        [
            {
                stdout: JSON.stringify({
                    type: "result",
                    subtype: "error_max_turns",
                    result: privateData,
                }),
            },
            /turnos/,
        ],
        [{ stderr: "429 " + privateData }, /cota/],
        [
            {
                stdout: JSON.stringify({
                    type: "result",
                    errors: ["401 " + privateData],
                }),
            },
            /Autenticação/,
        ],
        [{ stderr: "bypassPermissions " + privateData }, /permissões/],
        [{ stdout: privateData, status: 3 }, /saída 3/],
    ]) {
        const message = failureReason(input);
        assert.match(message, expected);
        assert.ok(!message.includes(privateData));
    }
});

test("OpenCode · explica o sufixo da URL e preserva a rota do plano", () => {
    for (const suffix of ["/v1", "/v1/", "/v1/messages"])
        assert.throws(
            () =>
                apiCredentials({
                    ANTHROPIC_BASE_URL: goURL + suffix,
                    ANTHROPIC_AUTH_TOKEN: "teste",
                }),
            /remova .*config --opencode --token/,
        );
    for (const base of [goURL, "https://opencode.ai/inference/anthropic"]) {
        const auth = apiCredentials({
            ANTHROPIC_BASE_URL: base,
            ANTHROPIC_AUTH_TOKEN: "teste",
        });
        assert.equal(auth.base, base);
        assert.ok(auth.bearer);
    }
});
test("Claude Code · separa falhas do provedor de uma decisão sem autorização local", () => {
    const data = "segredo-do-provedor";
    for (const [text, pattern] of [
        ["API Error: 401", /HTTP 401/],
        ["authentication_error", /Autenticação/],
        ["Invalid API key", /Autenticação/],
        ["403 Forbidden", /HTTP 403/],
        ["402 billing_error", /saldo/],
        ["404", /Modelo ou rota/],
        ["model_not_found", /Modelo ou rota/],
        ["429", /cota/],
        ["503", /indisponível/],
        ["ECONNRESET", /conexão/],
    ]) {
        const stdout =
            "warning\n" +
            JSON.stringify({
                type: "assistant",
                error: "api_error",
                message: {
                    content: [{ type: "text", text: text + " " + data }],
                },
            }) +
            "\n" +
            JSON.stringify({
                type: "result",
                is_error: true,
                subtype: "error_during_execution",
            });
        const reason = failureReason({ stdout });
        assert.match(reason, pattern);
        assert.ok(!reason.includes(data));
    }
    assert.doesNotMatch(
        failureReason({ stderr: "Nenhum ajuste autorizado." }),
        /401|Autenticação/,
    );
});

import { goAccess } from "../src/provider.mjs";
test("doctor --go-access · só consulta a rota oficial, sem seguir redirecionamentos", async () => {
    const source = {
        ANTHROPIC_BASE_URL: goURL,
        ANTHROPIC_AUTH_TOKEN: "privado",
    };
    let calls = 0;
    const get = async (url, opts) => {
        calls++;
        assert.equal(url, "https://opencode.ai/inference/go/v1/usage");
        assert.equal(opts.redirect, "manual");
        assert.equal(opts.headers.Authorization, "Bearer privado");
        assert.equal(opts.body, undefined);
        const ok = { status: "ok", percent: 10 };
        return Response.json({
            usage: {
                rolling: ok,
                weekly: ok,
                monthly: { status: "rate-limited", percent: 100 },
            },
            extra: "privado",
        });
    };
    await assert.rejects(goAccess(external, get), /exige a URL/);
    await assert.rejects(
        goAccess(
            {
                ...source,
                ANTHROPIC_BASE_URL: "https://opencode.ai/inference/anthropic",
            },
            get,
        ),
        /exige a URL/,
    );
    const msg = await goAccess(source, get);
    assert.match(msg, /mês 100% .*limite atingido/);
    assert.doesNotMatch(msg, /privado/);
    assert.equal(calls, 1);
    for (const status of [302, 401, 403, 429, 503]) {
        await assert.rejects(
            goAccess(source, async () => new Response("privado", { status })),
            (e) =>
                e.message.includes("HTTP " + status) &&
                !e.message.includes("privado"),
        );
    }
    await assert.rejects(
        goAccess(source, async () => new Response("privado")),
        /não reconhecida/,
    );
    await assert.rejects(
        goAccess(source, async () => {
            throw Error("privado");
        }),
        /falha de conexão/,
    );
});
test("doctor --go-access · opções locais e outros comandos não consultam a API", (t) => {
    const { cli } = fixture(t);
    for (const args of [
        ["doctor", "--local"],
        ["apply"],
        ["init"],
        ["validate"],
    ]) {
        const r = cli(...args, "--go-access");
        assert.notEqual(r.status, 0);
        assert.match(r.stderr, /Use doctor --go-access/);
    }
});

test("Equipe · entregas automáticas devem coincidir com os turnos de cada colega", () => {
    const leader = [
        ...pair("Skill", "s", { skill: "tuning-windows" }),
        ...pair("mcp__tuning__diagnostico", "d"),
    ];
    function delivery(from, text, isSidechain) {
        return {
            type: "user",
            rowSource: "recorded",
            isSidechain,
            message: {
                content:
                    '<teammate-message teammate_id="' +
                    from +
                    '">' +
                    text +
                    "</teammate-message>",
            },
        };
    }
    const peers = ["os-cpu", "os-retorno"].map((name, i) => {
        const id = "a" + name + "-123",
            message = "Confira o outro parecer " + i;
        const reply = (text) => ({
            agentId: id,
            isSidechain: true,
            type: "assistant",
            message: {
                stop_reason: "end_turn",
                content: [{ type: "text", text }],
            },
        });
        const notice = (result) =>
            delivery(
                name,
                JSON.stringify({
                    type: "idle_notification",
                    from: name,
                    idleReason: "available",
                    result,
                }),
                false,
            );
        const first = name + " parecer",
            second = name + " confirmação";
        leader.push(
            ...pair("Agent", name, {
                name,
                subagent_type: i ? "tuning-rollback" : "tuning-performance",
            }),
            notice(first),
            ...pair("SendMessage", id, { to: id, message }),
            notice(second),
        );
        return {
            id,
            events: [
                reply(first),
                { agentId: id, ...delivery("team-lead", message, true) },
                reply(second),
            ],
        };
    });
    leader.push(...pair("mcp__tuning__validar", "v"));
    assert.match(checkTeam(leader, peers, "windows"), /os-cpu/);
    for (const change of [
        (l, p) => p[1].events.pop(),
        (l, p) => p[0].events.reverse(),
        (l, p) => (p[0].events[1].message.content = "outro"),
        (l, p) => (p[1].events[0].agentId = p[0].id),
        (l, p) => (p[1].events[2].message.content[0].text = "outra"),
        (l, p) => (p[1].events[0].message.stop_reason = "max_tokens"),
        (l) => (l[6].rowSource = "manual"),
        (l) =>
            (l[6].message.content = l[6].message.content.replace(
                "os-cpu",
                "os-retorno",
            )),
        (l) => l.push(...l.splice(9, 1)),
    ]) {
        const [l, p] = structuredClone([leader, peers]);
        change(l, p);
        assert.throws(() => checkTeam(l, p, "windows"), /Faltam/);
    }
});

test("validate.mjs · falha na suíte indica a linha sem expor a saída bruta nem chamar o modelo", (t) => {
    const { cwd, cli } = fixture(t);
    assert.equal(cli("setup").status, 0);
    mkdirSync(join(cwd, "tests"));
    writeFileSync(
        join(cwd, "tests/tuning.test.mjs"),
        `import test from "node:test";
test("nome-privado", () => {throw Error("detalhe-privado")});
`,
    );
    writeFileSync(
        join(cwd, "probe.mjs"),
        `
        import child from "node:child_process";
        import {syncBuiltinESMExports} from "node:module";
        const spawn = child.spawnSync;
        child.spawnSync=(bin,args,opts)=>{
            if (bin === process.execPath && args[0] === "--test") return spawn(bin,args,opts);
            if (["git","claude"].includes(bin) && args.join(" ") === "--version") return {status:0,stdout:"teste"};
            throw Error("execução inesperada");
        };
        syncBuiltinESMExports();
        await import("./src/validate.mjs");
    `,
    );
    const env = { ...process.env, SSH_CONNECTION: "teste" };
    delete env.NODE_TEST_CONTEXT;
    const r = spawnSync(process.execPath, ["probe.mjs", "--live"], {
        cwd,
        encoding: "utf8",
        env,
    });
    assert.equal(r.status, 1);
    const folder = join(cwd, ".runs", readdirSync(join(cwd, ".runs"))[0]);
    for (const output of [
        r.stdout,
        readFileSync(join(folder, "VALIDACAO.md"), "utf8"),
    ]) {
        assert.match(
            output,
            /Testes com falha · 1\. Linhas em tests\/tuning\.test\.mjs · 2\./,
        );
        assert.match(output, /node --test tests\/tuning\.test\.mjs/);
        assert.doesNotMatch(output, /nome-privado|detalhe-privado|Teste 1\/2/);
    }
});

import { benchmarkLines, decision as assessBenchmark } from "../src/benchmark.mjs";
test("Benchmark · distingue ganho após o ajuste de queda após rollback", () => {
    const sample = (rate) => ({ compile: Array(7).fill(rate) });
    const report = benchmarkLines({
        before: sample(100),
        after: sample(119),
        restored: sample(57),
    }).join("\n");
    assert.match(report, /Após o ajuste, nenhuma mediana.*5%/);
    assert.match(report, /Após rollback, queda de pelo menos 5%.*Compilação/);
});
test("Benchmark · a mediana descarta extremos e a confirmação exige a mesma métrica", () => {
    const before = { cpu: Array(7).fill(100), ram: Array(7).fill(100) };
    const after = { ...before, cpu: [100, 1, 95, 96, 95, 94, 99] };
    assert.ok(assessBenchmark({ before, after }).retry);
    assert.deepEqual(
        assessBenchmark({ before, after, repeat: after }).confirmed,
        ["cpu"],
    );
    assert.deepEqual(
        assessBenchmark({
            before,
            after,
            repeat: { ...before, ram: after.cpu },
        }).confirmed,
        [],
    );
    assert.equal(
        assessBenchmark({
            before,
            after: { ...before, cpu: [1, 1, 1, 96, 97, 98, 99] },
        }).retry,
        false,
    );
});

for (const [state, key, extra] of [
    [linux, "mapas", ["--maps", "131072"]],
    [mac, "maxfiles", []],
    [win, "energia", []],
]) {
    test(
        "Benchmark · regressão de RAM reverte e confere via SSH · " + state.so,
        (t) => {
            const m = simulatedHost(t, state, { SSH_CONNECTION: "terminal" });
            m.write(
                "series.json",
                JSON.stringify([
                    [100, 100],
                    [130, 95],
                    [132, 94],
                    [99, 101],
                ]),
            );
            const r = m.cli(
                "apply",
                "--benchmark",
                "--auto-rollback",
                "--local",
                "--only",
                key,
                "--seconds",
                "0",
                ...extra,
            );
            assert.equal(r.status, 2, r.stdout + r.stderr);
            assert.equal(JSON.parse(m.read("mock.json"))[key], state[key]);
            const folder = ".runs/" + runId(r) + "/";
            for (const text of [
                r.stdout,
                m.read(folder + "RELATORIO.md"),
                m.read(folder + "RELATORIO.html"),
            ]) {
                assert.match(text, /Perda confirmada em RAM/);
                assert.match(text, /rollback automático/);
                assert.match(text, /Após rollback/);
                assert.match(
                    text,
                    /Restaurados 1 · já no valor original 0 · pendentes 0/,
                );
                assert.doesNotMatch(
                    text,
                    /Próximos passos|node src\/tuning.mjs audit/,
                );
            }
            assert.equal(
                JSON.parse(m.read(folder + "benchmark.json")).data.restored
                    .cpu[0],
                99,
            );
            for (const f of ["unexpected", ".runs/escrita.lock"])
                assert.equal(existsSync(join(m.cwd, f)), false);
        },
    );
}
test("Benchmark · queda isolada mantém ajuste, validate lê histórico e rollback mede de novo", (t) => {
    const m = simulatedHost(t);
    m.write(
        "series.json",
        JSON.stringify([
            [100, 100],
            [94, 101],
            [97, 93],
            [80, 100],
        ]),
    );
    const r = m.apply();
    assert.equal(r.status, 0, r.stdout);
    assert.match(r.stdout, /inconclusivo/);
    assert.equal(m.state(), fast);
    const v = m.cli("validate", runId(r));
    assert.equal(v.status, 0, v.stdout);
    assert.match(v.stdout, /inconclusivo/);
    const undo = m.cli("rollback", runId(r));
    assert.equal(undo.status, 0, undo.stdout);
    assert.match(undo.stdout, /Após rollback, queda de pelo menos 5%.*CPU/);
    assert.match(undo.stdout, /Restaurados 1/);
    assert.equal(m.state(), win.energia);
});
test("Benchmark · preserva alteração de terceiros e registra pendência", (t) => {
    const m = simulatedHost(t);
    m.write(
        "series.json",
        JSON.stringify([
            [100, 100],
            [90, 100],
            [90, 100, { energia: saver }],
            [97, 99],
        ]),
    );
    const r = m.apply();
    assert.equal(r.status, 1, r.stdout);
    assert.match(r.stdout, /pendentes 1/);
    assert.match(r.stdout, new RegExp("rollback " + runId(r)));
    assert.equal(m.state(), saver);
});
test("Benchmark · falha de medição antes, depois, na confirmação ou após restaurar", (t) => {
    for (const seq of [
        [null],
        [[100, 100], null],
        [[100, 100], [80, 100], null],
        [[100, 100], [80, 100], [80, 100], null],
    ]) {
        const m = simulatedHost(t);
        m.write("series.json", JSON.stringify(seq));
        const r = m.apply();
        assert.equal(r.status, 1, r.stdout);
        assert.equal(m.state(), win.energia);
        if (seq.length === 1)
            assert.equal(
                existsSync(join(m.cwd, ".runs", runId(r), "rollback.json")),
                false,
            );
        else assert.match(r.stdout, /Restaurados 1/);
        if (seq.length === 4)
            assert.match(r.stdout, /Desempenho final sem confirmação/);
    }
});
test("Benchmark · histórico adulterado não impede rollback e não fornece a referência", (t) => {
    const m = simulatedHost(t);
    const r = m.apply();
    const f = ".runs/" + runId(r) + "/benchmark.json";
    const record = JSON.parse(m.read(f));
    record.data.before.cpu.fill(500);
    m.write(f, JSON.stringify(record));
    for (const mode of ["validate", "rollback"]) {
        const p = m.cli(mode, runId(r));
        assert.equal(p.status, 0, p.stdout);
        assert.match(p.stdout, /Benchmark original ausente ou inválido/);
        assert.doesNotMatch(p.stdout, /500,0/);
    }
    assert.equal(m.state(), win.energia);
});
test("Benchmark · execução independente não escreve parâmetros nem seleciona um apply", (t) => {
    const m = simulatedHost(t);
    const r = m.cli("benchmark");
    assert.equal(r.status, 0, r.stdout);
    assert.match(r.stdout, /Referência/);
    assert.equal(m.state(), win.energia);
    assert.equal(m.cli("validate").status, 1);
    assert.equal(m.cli("audit", "--benchmark").status, 1);
    assert.equal(m.cli("benchmark", "--auto-rollback").status, 1);
});
test("Benchmark · plano vazio dispensa a carga e mantém o estado", (t) => {
    const m = simulatedHost(t, { ...win, energia: fast });
    m.write("series.json", "[null]");
    const r = m.apply();
    assert.equal(r.status, 0, r.stdout);
    assert.match(r.stdout, /Benchmark comparativo dispensado/);
    assert.equal(m.read("series.json"), "[null]");
    assert.equal(m.state(), fast);
});
test("Benchmark · queda de CPU reverte o plano inteiro e confere as duas chaves", (t) => {
    const m = simulatedHost(t, mac);
    m.write(
        "series.json",
        JSON.stringify([
            [100, 100],
            [90, 120],
            [90, 130],
            [100, 100],
        ]),
    );
    const r = m.cli("apply", "--seconds", "0", "--local");
    assert.equal(r.status, 2, r.stdout);
    assert.deepEqual(JSON.parse(m.read("mock.json")), mac);
    assert.match(
        r.stdout,
        /Restaurados 2 · já no valor original 0 · pendentes 0/,
    );
    const html = m.read(".runs/" + runId(r) + "/RELATORIO.html");
    assert.match(html, /class="down">-10%/);
    assert.match(html, /class="up">\+30%/);
});

import { workloads } from "../src/workloads.mjs";
import { acquire } from "../src/lock.mjs";
test("Recover · ativo, interrupção após a escrita e diário preservado", (t) => {
    const m = simulatedHost(t, win, { SSH_TTY: "terminal" });
    const sys = m.read("src/system.mjs");
    m.write(
        "src/system.mjs",
        sys.replace(
            'if(existsSync("fail")',
            'process.exit(73);if(existsSync("fail")',
        ),
    );
    const interrupted = m.apply();
    assert.equal(
        interrupted.status,
        73,
        interrupted.stderr + interrupted.stdout,
    );
    const file = ".runs/escrita.lock",
        raw = m.read(file),
        doc = JSON.parse(raw);
    const journal = ".runs/" + doc.run + "/rollback.json",
        old = m.read(journal);
    assert.equal(m.state(), fast);
    for (const patch of [
        { pid: process.pid },
        { host: "outro-clone" },
        { pid: -1 },
    ]) {
        const content = JSON.stringify({ ...doc, ...patch });
        m.write(file, content);
        assert.equal(m.cli("recover").status, 1);
        assert.equal(m.read(file), content);
    }
    m.write(file, raw);
    const recovered = m.cli("recover");
    assert.equal(recovered.status, 0, recovered.stderr);
    assert.match(recovered.stdout, new RegExp("rollback " + doc.run));
    assert.equal(m.state(), fast);
    assert.equal(m.read(journal), old);
    assert.equal(existsSync(join(m.cwd, file)), false);
    const backup = readdirSync(join(m.cwd, ".runs")).find((f) =>
        f.endsWith(".lock.bak"),
    );
    assert.equal(m.read(".runs/" + backup), raw);
    assert.equal(m.cli("recover").status, 0);
    m.write("src/system.mjs", sys);
    assert.equal(m.cli("rollback", doc.run).status, 0);
    assert.equal(m.state(), balanced);
});
test("Recover · bloqueia outro processo durante uma transação mesmo sem o arquivo marcador", (t) => {
    const m = simulatedHost(t);
    const runs = join(m.cwd, ".runs");
    mkdirSync(runs);
    const { realpathSync, unlinkSync } = process.getBuiltinModule("node:fs");
    const lease = acquire(
        realpathSync(runs),
        "teste",
        "20261216T010203Z-00000001",
        "benchmark",
    );
    try {
        unlinkSync(join(runs, "escrita.lock"));
        assert.equal(m.cli("recover").status, 1);
        assert.equal(m.apply().status, 1);
        assert.equal(m.state(), balanced);
    } finally {
        lease.close();
    }
    assert.equal(m.cli("recover").status, 0);
});
test("Recover · preserva marcadores desconhecidos e hard links", (t) => {
    const m = simulatedHost(t);
    mkdirSync(join(m.cwd, ".runs"));
    const path = ".runs/escrita.lock";
    for (const s of ["ocupado", "{", "../outro"]) {
        m.write(path, s);
        assert.equal(m.cli("recover").status, 1);
        assert.equal(m.read(path), s);
    }
    m.write(path, "20261216T010203Z-00000001");
    linkSync(join(m.cwd, path), join(m.cwd, "outro"));
    assert.equal(m.cli("recover").status, 1);
    assert.ok(existsSync(join(m.cwd, path)));
});
test("Workloads · seleção canônica, grupos e entrada inválida", (t) => {
    assert.deepEqual(workloads("database", "benchmark"), ["database"]);
    assert.deepEqual(workloads("database", "apply"), [
        "cpu",
        "ram",
        "database",
    ]);
    assert.deepEqual(workloads("memory,compile", "plan"), [
        "cpu",
        "ram",
        "compile",
    ]);
    assert.deepEqual(workloads("all", "apply"), [
        "cpu",
        "ram",
        "swap",
        "compile",
        "database",
        "docker",
    ]);
    for (const item of [
        "cpu,cpu",
        "cpu,",
        "ram,memory",
        "__proto__",
        "docker --help",
        "db;exit",
        "all,ram",
    ])
        assert.throws(() => workloads(item, "benchmark"));
    const m = simulatedHost(t);
    for (const args of [
        ["audit", "--workloads", "compile"],
        ["apply", "--workloads", "cpu", "--workload", "ram"],
        ["recover", "--seconds", "0"],
        ["benchmark", "--workloads", "docker run"],
    ])
        assert.equal(m.cli(...args).status, 1);
    assert.equal(existsSync(join(m.cwd, ".runs")), false);
});
test("Workloads · compilação V8 e SQLite reais com referência independente", (t) => {
    const m = simulatedHost(t);
    const r = m.cli("benchmark", "--workloads", "compile,database");
    assert.equal(r.status, 0, r.stdout + r.stderr);
    const before = JSON.parse(m.read(".runs/" + runId(r) + "/benchmark.json"))
        .data.before;
    assert.deepEqual(Object.keys(before), ["compile", "database"]);
    for (const a of Object.values(before))
        assert.ok(a.length === 7 && a.every((n) => n > 0));
    assert.match(r.stdout, /compilações\/s/);
    assert.match(r.stdout, /transações\/s/);
});
for (const key of ["swap", "compile", "database", "docker"]) {
    test(
        "Workloads · regressão exclusiva de " +
            key +
            " aciona reversão e nova série",
        (t) => {
            const m = simulatedHost(t);
            const mod = m.read("src/workloads.mjs");
            m.write(
                "src/workloads.mjs",
                mod.slice(
                    0,
                    mod.indexOf("export async function extraWorkloads"),
                ) +
                    `
   import {readFileSync,writeFileSync} from 'node:fs';
   export async function extraWorkloads(guard,keys,out){
     const seq=JSON.parse(readFileSync("extra.json"));
     const value=seq.shift();
     writeFileSync("extra.json",JSON.stringify(seq));
     if(!keys.includes("${key}"))throw Error("Carga original ausente");
     out["${key}"]=Array(7).fill(value);
     if(keys.includes("swap"))out.paging={input:0,output:1,start:2,end:3,readRate:null,writeRate:null};
     if(keys.includes("docker"))out.image="sha256:"+"a".repeat(64);
   }`,
            );
            m.write("extra.json", "[100,80,85,101]");
            const result = m.cli(
                "apply",
                "--local",
                "--only",
                "energia",
                "--seconds",
                "0",
                "--workloads",
                key,
            );
            assert.equal(result.status, 2, result.stderr + result.stdout);
            assert.equal(m.state(), balanced);
            assert.match(result.stdout, /Restaurados 1/);
            assert.equal(m.read("extra.json"), "[]");
            const folder = ".runs/" + runId(result) + "/";
            assert.equal(
                JSON.parse(m.read(folder + "benchmark.json")).data.restored[
                    key
                ][3],
                101,
            );
            assert.match(m.read(folder + "RELATORIO.html"), /Após rollback/);
        },
    );
}
test("Workloads · Docker remoto recusado antes de gravar", (t) => {
    const m = simulatedHost(t, win, {
        DOCKER_HOST: "tcp://invalid.example:1234",
    });
    const r = m.cli(
        "apply",
        "--local",
        "--only",
        "energia",
        "--seconds",
        "0",
        "--workloads",
        "docker",
    );
    assert.equal(r.status, 1, r.stdout);
    assert.match(r.stdout, /Docker exige/);
    assert.equal(m.state(), balanced);
    assert.equal(
        existsSync(join(m.cwd, ".runs", runId(r), "rollback.json")),
        false,
    );
});

test("Workloads · indisponibilidade após a escrita não impede restauração nem conferência", (t) => {
    const m = simulatedHost(t);
    const mod = m.read("src/workloads.mjs");
    m.write(
        "src/workloads.mjs",
        mod.slice(0, mod.indexOf("export async function extraWorkloads")) +
            `
  export async function extraWorkloads(guard,keys,out,baseline){
    if(baseline)throw Error("Docker indisponível");
    out.image="sha256:"+"a".repeat(64);
    out.docker=Array(7).fill(4);
  }`,
    );
    const r = m.cli(
        "apply",
        "--only",
        "energia",
        "--local",
        "--seconds",
        "0",
        "--workloads",
        "docker",
    );
    assert.equal(r.status, 1, r.stdout);
    assert.equal(m.state(), balanced);
    assert.match(r.stdout, /Restaurados 1/);
    assert.match(r.stdout, /Desempenho final sem confirmação/);
    assert.equal(existsSync(join(m.cwd, ".runs/escrita.lock")), false);
});
test("Workloads · rollback manual repete os perfis do diário de medições", (t) => {
    const m = simulatedHost(t);
    const mod = m.read("src/workloads.mjs");
    m.write(
        "src/workloads.mjs",
        mod.slice(0, mod.indexOf("export async function extraWorkloads")) +
            `
 export async function extraWorkloads(guard,keys,out){
  if(keys.includes("compile"))out.compile=Array(7).fill(999);
 }`,
    );
    const r = m.cli(
        "apply",
        "--only",
        "energia",
        "--local",
        "--seconds",
        "0",
        "--workloads",
        "compile",
    );
    assert.equal(r.status, 0, r.stdout);
    const v = m.cli("validate", runId(r));
    assert.equal(v.status, 0, v.stdout);
    assert.match(v.stdout, /JavaScript V8/);
    const undo = m.cli("rollback", runId(r));
    assert.equal(undo.status, 0, undo.stdout);
    assert.equal(
        JSON.parse(m.read(".runs/" + runId(undo) + "/benchmark.json")).data
            .restored.compile[3],
        999,
    );
    assert.equal(m.state(), balanced);
});
