import { workloads } from "./workloads.mjs";
import { acquire, recover } from "./lock.mjs";
import {
    benchmarkLines,
    benchmarkRecord,
    decision,
    measureBenchmark,
    readBenchmark,
} from "./benchmark.mjs";
import {
    comparison,
    comparisonLines,
    htmlReport,
    sampleDigest,
} from "./report.mjs";
import { parseArgs } from "node:util";
import { createHash, randomBytes } from "node:crypto";
import {
    readFileSync,
    writeFileSync,
    renameSync,
    existsSync,
    mkdirSync,
    lstatSync,
    realpathSync,
} from "node:fs";
import { join } from "node:path";
import { hostname } from "node:os";
import { createInterface } from "node:readline/promises";
import {
    so,
    change,
    check,
    sample,
    snapshot,
    shell,
    restart,
} from "./system.mjs";
import {
    options,
    reasons,
    apply,
    restore,
    checkRollback,
    context,
    budget,
} from "./policy.mjs";
import { journal, validateJournal, canRestart } from "./journal.mjs";
import { remoteSession, restartBlocked } from "./provider.mjs";
import { configure, ask, setup } from "./claude.mjs";

const root = join(import.meta.dirname, ".."),
    runs = join(root, ".runs"),
    tag = /^\d{8}T\d{6}Z-[a-f0-9]{8}$/;
const host = createHash("sha256")
    .update(hostname() + "|" + so + "|" + root)
    .digest("hex");
const describe =
    "node src/tuning.mjs setup|config|configure|env|init|doctor|recover|benchmark|plan|apply [--benchmark] [--auto-rollback]|audit|validate [ID]|rollback ID|teams|workflow|session [--workloads cpu,memory,swap,compile,database,docker|all] [--deep | --basic] [--local | --solo] [--only ID] [--seconds N] [--job-mib N] [--provider claude|api] [--models A,B,C,D] [--model ID] [--performance | --no-performance] [--maps N] [--swappiness N] [--quiet] [--nofile N]";
function parse() {
    const argspec = {};
    for (const k of [
        "benchmark",
        "auto-rollback",
        "go-access",
        "deep",
        "local",
        "quiet",
        "performance",
        "no-performance",
        "basic",
        "solo",
        "help",
    ])
        argspec[k] = { type: "boolean" };
    for (const k of [
        "workloads",
        "workload",
        "provider",
        "model",
        "models",
        "only",
        "seconds",
        "job-mib",
        "maps",
        "swappiness",
        "nofile",
    ])
        argspec[k] = { type: "string" };
    const {
        positionals: p,
        values: v,
        tokens,
    } = parseArgs({ tokens: true, options: argspec, allowPositionals: true });
    check(
        tokens.filter((t) => t.kind === "option").length ===
            Object.keys(v).length &&
            Object.values(v).every(
                (x) => typeof x !== "string" || x.trim().length > 0,
            ),
        "Opção repetida ou vazia.",
    );
    if (v.help) {
        console.log(describe);
        console.log(
            "recover arquiva uma escrita.lock órfã sem alterar parâmetros. Não encerra processos ativos.",
        );
        console.log(
            "benchmark mede CPU e memória por padrão, sem alterar parâmetros. Selecione perfis com --workloads swap,compile,database ou use all para incluir Docker. Todo apply com ajustes já inclui --benchmark e --auto-rollback. Queda de pelo menos 5% na mesma métrica em duas séries aciona a reversão. Saída 2 indica perda confirmada com restauração conferida.",
        );
        console.log(
            "doctor --go-access consulta o uso no OpenCode Go sem chamar um modelo.",
        );
        console.log(
            "init → doctor → teste opcional (node src/validate.mjs) → plan → apply → audit → validate. plan simula e apply refaz as medições antes de gravar. Ambos usam análise profunda e alto desempenho por padrão. --basic limita a análise. --no-performance preserva o perfil e o teto de CPU.",
        );
        console.log(
            "validate [ID] confere os valores atuais contra os alvos do último apply neste terminal. Use o ID para outra execução. Exibe a comparação do apply em RELATORIO.md e RELATORIO.html, sem alterar o sistema ou chamar a IA.",
        );
        console.log(
            "SSH e VS Code Remote SSH permitem apply e rollback ID sem reiniciar. O rollback confere os valores originais automaticamente. --local dispensa a IA.",
        );
        process.exit(0);
    }
    const [command = "audit", run] = p;
    const mode = command === "verify" ? "validate" : command;
    check(
        [
            "setup",
            "env",
            "init",
            "doctor",
            "recover",
            "benchmark",
            "audit",
            "plan",
            "apply",
            "teams",
            "workflow",
            "session",
            "validate",
            "rollback",
        ].includes(mode),
        describe,
    );
    check(
        ["validate", "rollback"].includes(mode)
            ? (mode === "validate" && p.length === 1) ||
                  (p.length === 2 && tag.test(run))
            : p.length <= 1,
        "Confira o ID de execução.",
    );
    check(
        !v["go-access"] || (mode === "doctor" && Object.keys(v).length === 1),
        "Use doctor --go-access sem outras opções.",
    );
    check(
        !(v.benchmark || v["auto-rollback"]) || mode === "apply",
        "--benchmark e --auto-rollback exigem apply.",
    );
    if (["setup", "env", "recover"].includes(mode))
        check(
            tokens.every((t) => t.kind !== "option"),
            mode + " não recebe opções.",
        );
    const num = (k, min, max, ok = true) => {
        if (v[k] === undefined) return;
        check(
            ok && /^\d+$/.test(v[k]) && +v[k] >= min && +v[k] <= max,
            "Opção inválida · " + k,
        );
        return +v[k];
    };
    check(
        !(v.performance && v["no-performance"]),
        "Use apenas uma opção de desempenho.",
    );
    check(
        !v.basic || (!v.deep && ["plan", "apply"].includes(mode)),
        "--basic exige plan ou apply sem --deep.",
    );
    // Um teste manual de swappiness continua isolado, salvo solicitação explícita.
    const deep =
        v.deep ||
        ["teams", "workflow"].includes(mode) ||
        (["plan", "apply"].includes(mode) && !v.basic && !v.swappiness);
    check(
        !(v.local || v.solo) ||
            ["plan", "apply"].includes(mode) ||
            (mode === "doctor" && v.local),
        "--local exige doctor, plan ou apply. --solo exige plan ou apply.",
    );
    check(!(v.local && v.solo), "Escolha local ou solo.");
    if (v.only) {
        const allowed = {
            windows: ["cpu_max_ac", "compressao"],
            linux: [
                "dirty_bg",
                "swappiness",
                "page_cluster",
                "cache_vfs",
                "mapas",
                "autogrupo",
            ],
            macos: ["maxfiles"],
        };
        check(
            Object.hasOwn(reasons, v.only) &&
                (v.only === "energia" || allowed[so].includes(v.only)),
            "Filtro desconhecido neste sistema.",
        );
        check(
            deep || ["energia", "swappiness"].includes(v.only),
            "Filtro exige --deep.",
        );
    }
    check(
        !(v.workloads && v.workload),
        "Escolha somente --workloads ou --workload.",
    );
    if (v.quiet) check(mode === "session", "--quiet exige session.");
    if (deep || v.performance || v["no-performance"] || v.only || v.swappiness)
        check(
            ["teams", "workflow", "apply", "plan"].includes(mode),
            "Ajustes exigem plan ou apply.",
        );
    if (v.models)
        check(
            mode === "init" && !v.model,
            "Use --models somente em init e sem --model.",
        );
    if (v.provider || v.model)
        check(
            ["init", "teams", "workflow", "plan", "apply"].includes(mode) &&
                !v.local,
            "Provedor não se aplica.",
        );
    return {
        ...v,
        workloads: workloads(v.workloads ?? v.workload, mode),
        performance: v["no-performance"] ? false : v.performance,
        mode,
        run,
        deep,
        seconds:
            num("seconds", 0, 300) ?? (deep || mode === "session" ? 10 : 0),
        job: num("job-mib", 1, 1048576),
        maps: num("maps", 32768, 262144, deep && so === "linux"),
        swappiness: num("swappiness", 1, 100, so === "linux"),
        nofile: num(
            "nofile",
            256,
            65536,
            mode === "session" && so !== "windows",
        ),
    };
}
function dir(p) {
    mkdirSync(p, { recursive: true, mode: 0o700 });
    check(
        !lstatSync(p).isSymbolicLink() && realpathSync(p) === p,
        "Diretório redirecionado.",
    );
}
function write(file, data) {
    const temp = file + "." + randomBytes(5).toString("hex");
    writeFileSync(
        temp,
        typeof data === "string" ? data : JSON.stringify(data, null, 2) + "\n",
        { mode: 0o600, flag: "wx", flush: true },
    );
    renameSync(temp, file);
}
// Não grave o identificador original do terminal nem misture sessões de clones diferentes.
function terminalKey() {
    const names = [
        "TMUX_PANE",
        "ITERM_SESSION_ID",
        "TERM_SESSION_ID",
        "WT_SESSION",
    ];
    const name = names.find((k) => process.env[k]?.trim());
    const session = name
        ? [
              name,
              process.env[name],
              name === "TMUX_PANE" ? process.env.TMUX : undefined,
          ]
        : ["parent", process.ppid];
    if (remoteSession() && name !== "TMUX_PANE")
        session.push("remote", process.env.SSH_CONNECTION, process.env.SSH_TTY);
    return createHash("sha256")
        .update(JSON.stringify([host, session]))
        .digest("hex");
}
function readHistory(file) {
    const stat = lstatSync(file, { throwIfNoEntry: false });
    check(
        stat,
        "Histórico incompleto. Confira o relatório do apply e o ID selecionado.",
    );
    check(
        stat.isFile() &&
            stat.nlink === 1 &&
            stat.size < 1024 * 1024 &&
            realpathSync(file) === file,
        "Histórico redirecionado ou inválido.",
    );
    try {
        return JSON.parse(readFileSync(file, "utf8"));
    } catch {
        throw Error("Histórico incompleto ou ilegível.");
    }
}
function lastApply(file) {
    const hint = "Use node src/tuning.mjs validate ID com o ID do apply.";
    check(
        lstatSync(file, { throwIfNoEntry: false }),
        "Nenhum apply registrado nesta sessão de terminal. " + hint,
    );
    const id = readHistory(file)?.run;
    check(
        typeof id === "string" && tag.test(id),
        "Referência de sessão inválida. " + hint,
    );
    return id;
}
function load(run, terminal) {
    check(tag.test(run), "ID inválido");
    const read = (name) => readHistory(join(runs, run, name + ".json"));
    const before = read("antes");
    const review = read("plano");
    const rows = validateJournal(
        read("rollback"),
        run,
        host,
        so,
        before,
        review,
    );
    if (terminal)
        check(
            review.run === run &&
                review.modo === "apply" &&
                review.terminal === terminal,
            "O apply pertence a outra sessão. Informe o ID explicitamente para conferi-lo.",
        );
    return { before, rows, planned: Object.keys(review.plano) };
}

function validateTargets(rows, total, current) {
    const pending = total - Object.keys(rows).length;
    let confirmed = 0;
    const lines = [];
    for (const [name, item] of Object.entries(rows)) {
        let result = "Divergente";
        try {
            context(current, name, item);
            if (current[name] === item.alvo) {
                result = "Confirmado";
                confirmed++;
            }
        } catch (err) {
            result = "Contexto inválido · " + err.message;
        }
        lines.push(
            `| ${name} | ${item.antes} | ${item.alvo} | ${current[name] ?? "—"} | ${result} |`,
        );
    }
    const summary = total
        ? `Confirmados ${confirmed} de ${total} · divergentes ou inválidos ${lines.length - confirmed} · pendentes sem registro ${pending}`
        : "Nenhum ajuste selecionado na aplicação. Nada a validar.";
    return { ok: confirmed === total, summary, lines };
}
function rollbackCommand(applyId) {
    return "node src/tuning.mjs rollback " + applyId;
}
function nextSteps(o, id, reference) {
    if (o.mode === "apply")
        return {
            title: "Próximos passos · mantenha a mesma carga durante o audit.",
            commands: [
                "node src/tuning.mjs audit --seconds " + o.seconds,
                "node src/tuning.mjs validate " + id,
            ],
        };
    if (o.mode !== "audit") return;
    let target;
    try {
        target = lastApply(reference);
    } catch {
        // Uma auditoria independente não escolhe uma aplicação de outro terminal.
    }
    return {
        title: target
            ? "Próximo passo · confira o último apply deste terminal."
            : "Para conferir um ajuste, substitua ID pelo identificador do apply.",
        commands: ["node src/tuning.mjs validate " + (target ?? "ID")],
    };
}

function report(o, id, info) {
    const { before: b, after: a, plan, review, state, session } = info;
    const out = [
        `# Tuning · ${so} · ${id}`,
        "",
        `**${o.mode}** · ${state}`,
        "",
    ];
    if (info.remote)
        out.push(
            "Sessão remota · apply e rollback permitidos · sem reinício.",
            "",
        );
    if (info.benchmark) out.push(...benchmarkLines(info.benchmark));
    if (info.benchmarkNote) out.push(info.benchmarkNote, "");
    if (info.comparison) out.push(...comparisonLines(info.comparison));
    if (info.rollback) {
        const { items, summary } = info.rollback;
        out.push(
            "## Verificação automática do rollback",
            "",
            "Aplicação original · " + (o.run || id),
            "",
            summary,
            "",
        );
        if (items.length)
            out.push(
                "| Ajuste | Antes do apply | Alvo do apply | Após rollback | Resultado |",
                "|---|---:|---:|---:|---|",
                ...items.map(
                    ({ name, original, target, value, status }) =>
                        `| ${name} | ${original ?? "—"} | ${target ?? "—"} | ${value ?? "—"} | ${status} |`,
                ),
                "",
            );
        out.push("## Medições durante a execução", "");
    }
    if (info.validation) {
        const { summary, lines } = info.validation;
        out.push(
            "## Validação do tuning",
            "",
            "Aplicação original · " + o.run,
            "",
            summary,
            "",
            ...(lines.length
                ? [
                      "| Ajuste | Antes do tuning | Alvo | Atual | Resultado |",
                      "|---|---:|---:|---:|---|",
                      ...lines,
                      "",
                  ]
                : []),
            "## Medições durante a validação",
            "",
        );
    }
    out.push("| Indicador | Antes | Alvo | Depois |", "|---|---:|---:|---:|");
    const show = (x) => (x === null || x === undefined ? "—" : x);
    for (const k of [...new Set([...Object.keys(b), ...Object.keys(a)])].sort())
        if (!["perfis", "instante", "so"].includes(k))
            out.push(
                `| ${k} | ${show(b[k])} | ${show(plan[k])} | ${show(a[k])} |`,
            );
    if (review) {
        out.push(
            "",
            "Cargas previstas para o apply · " + o.workloads.join(", "),
        );
        out.push(
            "",
            "## Decisão",
            "",
            `Origem · ${review.modelo}. Motivo · ${review.motivo}. Turnos · ${show(review.turnos)}. Subagentes registrados · ${show(review.subagentes)}.`,
        );
        for (const [k, v] of Object.entries(review.candidatos))
            out.push(
                `- ${k} → ${v} (${Object.hasOwn(plan, k) ? "selecionado" : "preservado"}). ${reasons[k]}.`,
            );
        if (review.workflow)
            out.push(
                "Workflow " +
                    review.workflow +
                    " · " +
                    review.tarefa +
                    " · " +
                    review.estado,
            );
        if (review.parecer)
            out.push(
                "",
                "Parecer do modelo (texto informativo)",
                "",
                "    " + review.parecer,
                "",
            );
        if (!Object.keys(review.candidatos).length)
            out.push(
                "Nenhum candidato elegível. Confira o filtro, os limites da carga e as opções específicas.",
            );
    }
    if (b.isolado)
        out.push("Ambiente isolado detectado. Alterações globais bloqueadas.");
    if (o.mode !== "rollback" && b.tomada !== true)
        out.push("Tomada não confirmada.");
    if (o.mode !== "rollback" && b.cpu_pct < 50)
        out.push("CPU abaixo de 50%. Perfil de energia preservado.");
    if (o.mode !== "rollback" && so === "macos" && b.pressao_vm !== 1)
        out.push(
            "Pressão de memória fora do critério ou sem leitura. Confira o Monitor de Atividade.",
        );
    if (so === "linux")
        out.push(
            "PSI mostra o percentual de tempo com tarefas em espera nos últimos 10 s. A escala de swappiness vai de 0 a 200.",
        );
    if (so === "windows")
        out.push(
            "Compare o commit com o limite. As leituras de páginas podem incluir arquivos mapeados. Confira Get-MMAgent se a compressão estiver indisponível.",
        );
    if (!info.comparison && a.sha256_mib_s && b.sha256_mib_s)
        out.push(
            "",
            `Sonda SHA-256 de uma thread, variação ${((a.sha256_mib_s / b.sha256_mib_s - 1) * 100).toFixed(1)}%. Repita a carga antes de atribuir ganho.`,
        );
    if (a.swap_out_pag !== undefined && b.swap_out_pag !== undefined)
        out.push(
            `Saíram ${a.swap_out_pag - b.swap_out_pag} páginas para swap em cerca de ${a.instante - b.instante} s.`,
        );
    if ((o.job || o.deep || session) && b.ram_mib) {
        const x = budget(b, o.job);
        out.push(
            "",
            "## CPU e memória da carga",
            "",
            `Reserva de ${x.reserva_mib} MiB. Orçamento de ${x.orcamento_mib} MiB para ${x.tarefas} tarefa(s), a ${o.job || 1024} MiB por tarefa.`,
        );
        if (x.orcamento_mib < (o.job || 1024))
            out.push(
                "A estimativa não cobre uma tarefa. Aguarde antes do build.",
            );
        if (session)
            out.push("Valores da sessão filha", "", JSON.stringify(session));
        else
            out.push(
                "Para recalcular e ativar, use node src/tuning.mjs session --job-mib " +
                    (o.job || 1024) +
                    ".",
            );
    }
    if (info.next)
        out.push(
            "",
            "## Próximos passos",
            "",
            info.next.title,
            "",
            ...info.next.commands.map((command) => "    " + command),
        );
    if (o.mode === "rollback" || info.rollback) {
        if (info.rollback && !info.rollback.ok)
            out.push(
                "",
                "Confira as pendências antes de repetir a reversão da mesma aplicação.",
                "",
                "    " + rollbackCommand(o.run || id),
            );
        return out.join("\n") + "\n";
    }
    out.push("", "## Conferência e rollback", "");
    if (session)
        out.push(
            "Saia com exit. Processos iniciados no shell mantêm o ambiente até encerrar.",
        );
    else if (o.run && !Object.keys(plan).length)
        out.push(
            "Execução original · " + o.run,
            "Nenhum item disponível para reversão nesta conferência.",
        );
    else if ((o.run || o.mode === "apply") && Object.keys(plan).length) {
        const ref = o.run || id;
        if (o.run) out.push("Execução original · " + ref);
        else {
            out.push(
                "Confira os parâmetros registrados. O rollback preserva valores diferentes do original e do alvo.",
            );
            if (!info.next)
                out.push("", "    node src/tuning.mjs validate " + ref);
        }
        out.push("", "    " + rollbackCommand(ref));
    } else out.push("Sem ajuste de sistema registrado nesta execução.");
    return out.join("\n") + "\n";
}
async function main() {
    check(
        so && Number(process.versions.node.split(".")[0]) >= 24,
        "Use Node.js 24+ em Linux, macOS ou Windows.",
    );
    if (["config", "configure"].includes(process.argv[2])) {
        const { updateConfig } = await import("./config.mjs");
        return updateConfig(process.argv.slice(3));
    }
    const o = parse();
    const remote = remoteSession();
    if (o.mode === "setup") return setup();
    if (o.mode === "env") {
        const { showConfig } = await import("./config.mjs");
        return showConfig();
    }
    if (o.mode === "doctor") {
        const { doctor } = await import("./doctor.mjs");
        return doctor(o);
    }
    if (o.mode === "init") {
        const c = configure(o);
        console.log(
            join(root, ".claude", "settings.local.json"),
            c.provider,
            c.model || "modelo do cliente",
        );
        console.log(
            "Perfil preparado. Confira o ambiente com node src/tuning.mjs doctor.",
        );
        return;
    }
    const noReboot = remote || o.mode !== "apply" || restartBlocked();
    dir(runs);
    if (o.mode === "recover") return recover(runs, host);
    const terminal = terminalKey();
    const reference = join(runs, "terminal-" + terminal + ".json");
    const lock = join(runs, "escrita.lock");
    const automatic = o.mode === "validate" && !o.run;
    if (o.mode === "validate") {
        check(
            !existsSync(lock),
            "Há uma escrita em andamento ou pendente. Confira escrita.lock com node src/tuning.mjs recover antes de validar.",
        );
        if (automatic) o.run = lastApply(reference);
    }
    const id =
            new Date().toISOString().slice(0, 19).replace(/[-:]/g, "") +
            "Z-" +
            randomBytes(4).toString("hex"),
        folder = join(runs, id);
    mkdirSync(folder, { mode: 0o700 });
    const log = join(folder, "RELATORIO.md"),
        save = (f, x) => write(join(folder, f + ".json"), x);
    write(
        log,
        `# Execução ${id}\n\nSe interrompida, confira o relatório e o diário da aplicação antes de qualquer tentativa de rollback.\n`,
    );
    let interrupted = false,
        saved,
        recovering = false;
    const interrupt = () => {
        interrupted = true;
    };
    // Se o terminal cair, tente restaurar a aplicação. Deixe um rollback já iniciado terminar.
    const hangup = () => {
        if (o.mode !== "rollback") interrupt();
    };
    if (remote) {
        // Uma saída SSH fechada não deve interromper a recuperação ou deixar a trava órfã.
        const disconnected = (err) => {
            if (!["EPIPE", "EIO", "ECONNRESET"].includes(err.code)) throw err;
            hangup();
        };
        process.stdout.on("error", disconnected);
        process.stderr.on("error", disconnected);
        console.log(
            "Sessão remota · apply e rollback permitidos · sem reinício.",
        );
    }
    console.log("Execução", id);
    if (o.run) console.log("Aplicação selecionada · " + o.run);
    let lease;
    const owns = () => lease?.owns() ?? false;
    const guard = () =>
        check(
            owns() && (recovering || !interrupted),
            "Execução interrompida ou trava perdida.",
        );
    const io = {
        measure: (n) => (n ? sample(n) : snapshot()),
        change: (...args) => {
            guard();
            change(...args);
        },
        save: (itens) => {
            guard();
            const snapshot = structuredClone(itens);
            save(
                "rollback",
                journal(id, host, info.before, info.review, snapshot),
            );
            saved = snapshot;
        },
    };
    const info = {
        remote,
        before: {},
        after: {},
        plan: {},
        state: "Incompleta",
    };
    function saveBenchmark() {
        save(
            "benchmark",
            benchmarkRecord(
                o.run || id,
                host,
                history?.before || info.before,
                info.benchmark,
            ),
        );
    }
    async function measurePhase(phase) {
        const values = await measureBenchmark(
            guard,
            o.workloads,
            info.benchmark?.before,
        );
        info.benchmark ??= {};
        info.benchmark[phase] = values;
        saveBenchmark();
    }
    async function revert(entries, planned) {
        const restored = new Set();
        await restore(entries, {
            ...io,
            change(key, ...args) {
                io.change(key, ...args);
                restored.add(key);
            },
        });
        // A verificação dos parâmetros precisa sobreviver a uma sonda indisponível.
        if (info.benchmark?.before && Object.keys(entries).length) {
            try {
                await measurePhase("restored");
            } catch {
                info.benchmarkNote =
                    "Não foi possível concluir ou salvar o benchmark após rollback. Desempenho final sem confirmação.";
                info.benchmarkFailed = true;
            }
        }
        try {
            info.after = await sample(o.mode === "rollback" ? o.seconds : 0);
        } catch {
            info.after = {};
        }
        info.rollback = checkRollback(entries, planned, info.after, restored);
    }
    let history;
    let locked = false,
        rows = {},
        ok = false;
    try {
        try {
            if (["apply", "rollback", "benchmark"].includes(o.mode)) {
                lease = acquire(runs, host, id, o.mode, o.run);
                locked = true;
                if (process.platform !== "win32") process.on("SIGHUP", hangup);
                if (o.mode === "apply") {
                    // Registre a tentativa antes de medir. Uma falha não pode levar à validação silenciosa de um apply antigo.
                    write(reference, { run: id });
                }
                process.on("SIGINT", hangup);
                process.on("SIGTERM", hangup);
            }
            const b = (info.before = await sample(o.seconds));
            save("antes", b);
            if (locked) guard();
            if (o.mode === "benchmark") {
                await measurePhase("before");
            } else if (o.mode === "session") {
                check(
                    process.stdin.isTTY && !b.isolado,
                    "Use um terminal interativo no host.",
                );
                if (o.nofile)
                    check(
                        b.nofile_soft !== -1 &&
                            o.nofile >= b.nofile_soft &&
                            (b.nofile_hard === -1 ||
                                o.nofile <= b.nofile_hard) &&
                            (so !== "macos" || o.nofile <= b.maxfiles_proc),
                        "Confira limites soft, hard e kernel.",
                    );
                const x = budget(b, o.job),
                    env = { ...process.env, ...x.env };
                for (const k of Object.keys(env))
                    if (
                        /^OPENCODE_|^ANTHROPIC_|^CLAUDE_CODE_OAUTH_TOKEN$|^BASH_ENV$|^ENV$/i.test(
                            k,
                        )
                    )
                        delete env[k];
                info.session = {
                    ...x,
                    nofile_soft: o.nofile,
                    prioridade_reduzida: !!o.quiet,
                };
                save("sessao", info.session);
                console.log("Sessão filha. Use exit para sair.", info.session);
                if (x.orcamento_mib < (o.job || 1024))
                    console.log(
                        "Memória estimada insuficiente. Aguarde antes do build.",
                    );
                check(
                    shell(env, o.quiet, o.nofile) === 0,
                    "Sessão terminou com erro.",
                );
            } else if (o.run) {
                history = load(o.run, automatic ? terminal : undefined);
                rows = history.rows;
                if (Object.keys(rows).length) {
                    try {
                        info.benchmark = readBenchmark(
                            readHistory(join(runs, o.run, "benchmark.json")),
                            o.run,
                            host,
                            history.before,
                        );
                        if (o.mode === "rollback")
                            delete info.benchmark.restored;
                    } catch {
                        info.benchmarkNote =
                            "Benchmark original ausente ou inválido. A conferência dos parâmetros usa o diário.";
                    }
                }
                if (o.mode === "validate") info.total = history.planned.length;
                for (const [k, v] of Object.entries(rows))
                    info.plan[k] = o.mode === "rollback" ? v.antes : v.alvo;
                if (o.mode === "rollback") await revert(rows, history.planned);
            } else if (
                ["teams", "workflow", "plan", "apply"].includes(o.mode)
            ) {
                const choices = options(b, o),
                    cfg = o.local ? null : configure(o);
                const result = o.local
                    ? { plano: choices, motivo: "regras_locais" }
                    : ask(b, choices, cfg, o, folder);
                info.plan = result.plano;
                info.review = {
                    run: id,
                    modo: o.mode,
                    ...(o.mode === "apply" ? { terminal } : {}),
                    modelo: cfg ? cfg.model || "modelo do cliente" : "local",
                    provedor: cfg?.provider || "local",
                    workloads: o.workloads,
                    candidatos: choices,
                    ...result,
                };
                save("plano", info.review);
                if (o.mode === "apply") {
                    if (Object.keys(info.plan).length)
                        await measurePhase("before");
                    else
                        info.benchmarkNote =
                            "Sem ajustes elegíveis. Benchmark comparativo dispensado.";
                    rows = await apply(b, info.plan, o, io);
                    if (Object.keys(rows).length) {
                        await measurePhase("after");
                        if (decision(info.benchmark).retry)
                            await measurePhase("repeat");
                        if (decision(info.benchmark).confirmed.length) {
                            info.regression = true;
                            throw Error("Perda de desempenho confirmada");
                        }
                    }
                }
            }
            if (!info.rollback) info.after = await sample(o.seconds);
            const after = info.after;
            if (o.mode !== "apply") save("depois", after);
            if (o.mode === "validate") {
                check(
                    !existsSync(lock) &&
                        (!automatic || lastApply(reference) === o.run),
                    "A aplicação mudou durante a conferência. Repita validate.",
                );
                info.validation = validateTargets(rows, info.total, after);
                if (!info.validation.ok) process.exitCode = 1;
            } else if (info.rollback) {
                if (!info.rollback.ok || info.benchmarkFailed)
                    process.exitCode = 1;
            } else
                for (const [k, item] of Object.entries(rows)) {
                    context(after, k, item);
                    check(
                        after[k] === info.plan[k],
                        "Valor diferente do alvo · " + k,
                    );
                }
            if (locked) guard();
            if (o.mode === "apply") {
                save("depois", {
                    ...after,
                    comparacao: sampleDigest(id, host, b, after),
                });
            }
            if (o.mode === "validate") {
                let original;
                try {
                    const { comparacao, ...data } = readHistory(
                        join(runs, o.run, "depois.json"),
                    );
                    if (
                        comparacao ===
                        sampleDigest(o.run, host, history.before, data)
                    )
                        original = data;
                } catch {
                    /* A validação de parâmetros independe da coleta final. */
                }
                info.comparison = comparison(
                    history.before,
                    original,
                    o.mode,
                    history.planned.length > 0,
                );
            } else if (["apply", "audit"].includes(o.mode))
                info.comparison = comparison(
                    b,
                    after,
                    o.mode,
                    Object.keys(rows).length > 0,
                );
            info.state =
                {
                    benchmark: "Benchmark de referência concluído, sem ajustes",
                    workflow: "Workflow concluído, sem escrita no SO",
                    teams: "Revisão interativa, sem escrita no SO",
                    plan: "Simulação sem escrita no SO",
                    rollback: info.rollback?.ok
                        ? "Rollback conferido"
                        : "Rollback com pendências",
                    validate: info.validation?.ok
                        ? "Validação concluída"
                        : "Validação com pendências",
                    session: "Sessão encerrada",
                }[o.mode] || "Concluída";
            if (o.mode === "apply" && !Object.keys(info.plan).length)
                info.state += " sem alterações";
            info.next = nextSteps(o, id, reference);
            write(log, report(o, id, info));
            ok = info.validation?.ok ?? info.rollback?.ok ?? true;
        } catch (err) {
            delete info.next;
            delete info.comparison;
            info.state = info.regression
                ? "Perda confirmada · rollback automático"
                : "Falha · " + err.message;
            if (o.mode === "apply" && locked && saved) {
                try {
                    recovering = true;
                    await revert(saved, Object.keys(info.plan));
                    info.state += info.rollback.ok
                        ? " · estado anterior conferido"
                        : " · rollback com pendências";
                } catch {
                    info.state += " · confira o diário manualmente";
                }
            }
            try {
                if (!info.rollback) info.after = await sample(0);
                save("depois", info.after);
            } catch {
                info.after = {};
            }
            write(log, report(o, id, info));
            process.exitCode =
                info.regression && info.rollback?.ok && !info.benchmarkFailed
                    ? 2
                    : 1;
        }
        console.log(info.state);
        if (info.benchmark)
            console.log(benchmarkLines(info.benchmark).join("\n"));
        if (info.benchmarkNote) console.log(info.benchmarkNote);
        if (info.comparison) console.log(info.comparison.summary);
        console.log("Markdown · " + log);
        // Uma falha no formato adicional não deve desfazer uma aplicação já confirmada.
        try {
            const html = join(folder, "RELATORIO.html");
            write(html, htmlReport(readFileSync(log, "utf8")));
            console.log("HTML · " + html);
        } catch {
            console.error("HTML indisponível. Abra o relatório Markdown.");
        }
        if (ok && o.mode === "plan")
            console.log(
                "Confira a proposta. Para aplicar, use apply com as mesmas opções. A carga será medida novamente.",
            );
        if (ok && info.next) {
            console.log(info.next.title);
            for (const command of info.next.commands) console.log(command);
        }
        if (info.validation) {
            console.log(info.validation.summary);
            if (Object.keys(rows).length) {
                console.log(
                    "Rollback opcional · para desfazer os ajustes registrados, execute",
                );
                console.log(rollbackCommand(o.run));
            }
        }
        if (info.rollback) {
            console.log(info.rollback.summary);
            for (const { name, status, original, value } of info.rollback.items)
                console.log(
                    `${name} · ${status} · original ${original ?? "—"} · atual ${value ?? "—"}`,
                );
        }
        if (info.rollback && !info.rollback.ok)
            console.log(rollbackCommand(o.run || id));
        const eligible = () =>
            canRestart({
                ok,
                remote,
                mode: o.mode,
                tty: process.stdin.isTTY,
                isolated: info.before.isolado,
                disabled: noReboot || restartBlocked(),
                owns: owns(),
                changes: Object.keys(rows).length,
                interrupted,
            });
        if (eligible()) {
            const rl = createInterface({
                input: process.stdin,
                output: process.stdout,
            });
            rl.on("SIGINT", () => {
                interrupt();
                rl.close();
            });
            try {
                if (
                    (
                        await rl.question(
                            "Relatório salvo. Salve seu trabalho. Reiniciar agora? [sim/N] ",
                        )
                    )
                        .trim()
                        .toLowerCase() === "sim" &&
                    eligible()
                )
                    restart();
            } finally {
                rl.close();
            }
        }
    } finally {
        process.off("SIGHUP", hangup);
        process.off("SIGINT", hangup);
        process.off("SIGTERM", hangup);
        lease?.close();
    }
}
main().catch((e) => {
    console.error(e.message);
    process.exitCode = 1;
});
