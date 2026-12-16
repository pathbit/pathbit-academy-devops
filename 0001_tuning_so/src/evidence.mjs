import { isDeepStrictEqual } from "node:util";
import { decision } from "./policy.mjs";
import { check } from "./system.mjs";
import { readdirSync, readFileSync, lstatSync, realpathSync } from "node:fs";
import { join } from "node:path";

export function events(raw) {
    return raw
        .trim()
        .split("\n")
        .map((line) => {
            try {
                return JSON.parse(line);
            } catch {
                throw new Error("Evento inválido no CLI.");
            }
        });
}
export function calls(stream) {
    const requests = new Map(),
        success = new Set(),
        failed = new Set();
    const sessions = new Set(
        stream.map((e) => e.session_id ?? e.sessionId).filter(Boolean),
    );
    check(sessions.size <= 1, "Sessões misturadas.");
    for (const e of stream) {
        if (!Array.isArray(e.message?.content)) continue;
        for (const c of e.message.content) {
            if (
                e.type === "assistant" &&
                c.type === "tool_use" &&
                typeof c.id === "string" &&
                c.id
            ) {
                const prev = requests.get(c.id);
                check(
                    !prev ||
                        (prev.name === c.name &&
                            isDeepStrictEqual(prev.input, c.input)),
                    "ID de ferramenta reutilizado.",
                );
                requests.set(c.id, c);
            }
            if (
                e.type === "user" &&
                c.type === "tool_result" &&
                requests.has(c.tool_use_id)
            )
                (c.is_error === false || c.is_error === undefined
                    ? success
                    : failed
                ).add(c.tool_use_id);
        }
    }
    return [...success]
        .filter((id) => !failed.has(id))
        .map((id) => requests.get(id));
}
export function assistedDecision(stream, choices) {
    const results = stream.filter((e) => e.type === "result"),
        r = results[0];
    check(
        results.length === 1 &&
            r === stream.at(-1) &&
            r.subtype === "success" &&
            r.is_error === false &&
            Array.isArray(r.permission_denials) &&
            r.permission_denials.length === 0,
        "Resultado incompleto.",
    );
    const tools = calls(stream.filter((e) => !e.parent_tool_use_id)),
        names = tools.map((t) => t.name);
    const d = names.indexOf("mcp__tuning__diagnostico"),
        v = names.lastIndexOf("mcp__tuning__validar"),
        a = tools.findIndex(
            (t) =>
                t.name === "Agent" &&
                t.input?.subagent_type === "tuning-rollback" &&
                !t.input.run_in_background,
        );
    check(
        d >= 0 &&
            v > d &&
            (!Object.keys(choices).length ||
                (a > d &&
                    v > a &&
                    r.subagent_stats?.completed >= 1 &&
                    r.subagent_stats.failed === 0)),
        "Faltou diagnóstico, revisão ou validação pelo MCP.",
    );
    const parsed = decision(r.result, choices);
    check(
        isDeepStrictEqual(
            parsed,
            decision(JSON.stringify(tools[v].input), choices),
        ),
        "Decisão diferente da validada.",
    );
    return parsed;
}
function teamSummary(prefix) {
    return `${prefix}-cpu e ${prefix}-retorno com troca de mensagens, skill e MCP`;
}
// O CLI também pode entregar o texto final de cada turno automaticamente.
// Confira o mesmo conteúdo nos dois históricos e a ordem em ambos os lados.
function envelope(event, from) {
    if (
        event.type !== "user" ||
        event.rowSource !== "recorded" ||
        typeof event.message?.content !== "string"
    )
        return;
    const match = event.message.content.match(
        /<teammate-message\s+teammate_id="([^"]+)"[^>]*>([\s\S]*?)<\/teammate-message>/,
    );
    if (match?.[1] === from) return match[2].trim();
}

function automaticReplies(leader, peer, name, main, agent, sent) {
    const sentText = sent.input.message;
    if (typeof sentText !== "string" || !sentText.trim()) return false;
    const pos = (tool) =>
        leader.findIndex(
            (e) =>
                e.type === "assistant" &&
                Array.isArray(e.message?.content) &&
                e.message.content.some(
                    (c) => c.type === "tool_use" && c.id === tool.id,
                ),
        );
    const start = pos(agent),
        cross = pos(sent);
    const validate = pos(
        main.findLast((t) => t.name === "mcp__tuning__validar"),
    );
    if (!(start >= 0 && start < cross && cross < validate)) return false;

    const rows = peer.events;
    const delivery = rows.findIndex(
        (e) =>
            e.agentId === peer.id &&
            e.isSidechain === true &&
            envelope(e, "team-lead") === sentText.trim(),
    );
    if (delivery < 0) return false;
    function matched(begin, end, turns) {
        const results = new Set();
        for (const e of turns) {
            if (
                e.type !== "assistant" ||
                e.agentId !== peer.id ||
                e.isSidechain !== true ||
                e.message?.stop_reason !== "end_turn" ||
                !Array.isArray(e.message.content)
            )
                continue;
            for (const c of e.message.content)
                if (
                    c.type === "text" &&
                    typeof c.text === "string" &&
                    c.text.trim()
                )
                    results.add(c.text);
        }
        for (const event of leader.slice(begin + 1, end)) {
            const body = envelope(event, name);
            if (!body || event.isSidechain !== false) continue;
            let msg;
            try {
                msg = JSON.parse(body);
            } catch {
                continue;
            }
            if (
                msg?.type === "idle_notification" &&
                msg.from === name &&
                msg.idleReason === "available" &&
                results.has(msg.result)
            )
                return msg.result;
        }
    }
    const review = matched(start, cross, rows.slice(0, delivery));
    const confirmation = matched(cross, validate, rows.slice(delivery + 1));
    return !!review && !!confirmation && review !== confirmation;
}

export function checkTeam(leader, peers, os, prefix = "os") {
    const main = calls(leader);
    check(
        peers.length === 2 && ["macos", "windows", "linux"].includes(os),
        "Equipe ou sistema divergente.",
    );
    check(
        main.some(
            (t) => t.name === "Skill" && t.input?.skill === "tuning-" + os,
        ) &&
            ["mcp__tuning__diagnostico", "mcp__tuning__validar"].every((n) =>
                main.some((t) => t.name === n),
            ),
        "Sem confirmação da skill do SO e das duas ferramentas MCP.",
    );
    for (const [name, role] of [
        [prefix + "-cpu", "tuning-performance"],
        [prefix + "-retorno", "tuning-rollback"],
    ]) {
        const agents = main.filter(
            (t) =>
                t.name === "Agent" &&
                t.input?.name === name &&
                t.input.subagent_type === role,
        );
        const peer = peers.find((p) => p.id.startsWith("a" + name + "-"));
        const sent =
            peer &&
            main.filter(
                (t) =>
                    t.name === "SendMessage" &&
                    [name, peer.id].includes(t.input?.to),
            );
        check(
            agents.length === 1 &&
                peer &&
                sent.length > 0 &&
                (calls(peer.events).filter(
                    (t) =>
                        t.name === "SendMessage" && t.input?.to === "team-lead",
                ).length >= 2 ||
                    (sent.length === 1 &&
                        automaticReplies(
                            leader,
                            peer,
                            name,
                            main,
                            agents[0],
                            sent[0],
                        ))),
            "Faltam o parecer e a confirmação cruzada de " + name,
        );
    }
    return teamSummary(prefix);
}
export function teamEvidence(id, os, { archived = false } = {}) {
    check(/^\d{8}T\d{6}Z-[a-f0-9]{8}$/.test(id), "ID de equipe inválido.");
    const base = join(
        import.meta.dirname,
        "..",
        ".runs",
        id,
        "cli",
        "projects",
    );
    const parent = join(base, "..", "..");
    check(
        JSON.parse(readFileSync(safe(join(parent, "antes.json")), "utf8"))
            .so === os,
        "SO da equipe divergente.",
    );
    function safe(p) {
        check(
            realpathSync(p) === p && !lstatSync(p).isSymbolicLink(),
            "Histórico redirecionado.",
        );
        return p;
    }
    function read(p) {
        check(
            lstatSync(safe(p)).isFile() &&
                lstatSync(p).nlink === 1 &&
                lstatSync(p).size <= 16 * 1024 * 1024,
            "Histórico excessivo.",
        );
        return events(readFileSync(p, "utf8"));
    }
    for (const dir of readdirSync(safe(base), { withFileTypes: true }).filter(
        (d) => d.isDirectory(),
    )) {
        const project = join(base, dir.name);
        for (const f of readdirSync(project).filter((x) =>
            /^[0-9a-f-]{36}\.jsonl$/i.test(x),
        )) {
            const agents = join(project, f.slice(0, -6), "subagents");
            let names;
            try {
                names = readdirSync(safe(agents));
            } catch (e) {
                if (e.code === "ENOENT") continue;
                throw e;
            }
            const peers = names
                .filter((n) =>
                    /^agent-a[a-z]{2}-(cpu|retorno)-[a-z0-9-]+\.jsonl$/i.test(
                        n,
                    ),
                )
                .map((n) => ({
                    id: n.slice(6, -6),
                    events: read(join(agents, n)),
                }));
            if (peers.length) {
                const leader = read(join(project, f)),
                    session = f.slice(0, -6);
                check(
                    leader.some((e) => e.sessionId === session) &&
                        peers.every(
                            (p) =>
                                p.events.some((e) => e.agentId === p.id) &&
                                p.events.every(
                                    (e) =>
                                        (!e.agentId || e.agentId === p.id) &&
                                        e.sessionId === session,
                                ),
                        ),
                    "Histórico de outra equipe ou agente.",
                );
                // Só a leitura de uma rodada já encerrada aceita os nomes de versões anteriores.
                const prefix = peers[0].id.slice(1, 3);
                if (prefix !== "os") {
                    check(archived, "Nomes dos revisores divergentes.");
                    const plan = JSON.parse(
                        readFileSync(safe(join(parent, "plano.json")), "utf8"),
                    );
                    check(
                        plan.provedor === "go" &&
                            (plan.motivo === "revisao_interativa" ||
                                (plan.run === id &&
                                    plan.modo === "teams" &&
                                    plan.motivo === teamSummary(prefix))),
                        "Equipe de uma versão anterior sem registro da revisão.",
                    );
                }
                return checkTeam(leader, peers, os, prefix);
            }
        }
    }
    throw new Error(
        "Equipe não comprovada nos eventos locais desta versão do CLI.",
    );
}
