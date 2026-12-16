import { check, balanced, fast, saver, sysctls } from "./system.mjs";
export const reasons = {
    energia: "Perfil de energia sob carga de CPU",
    cpu_max_ac: "Teto do processador na tomada",
    compressao: "Compressão com pressão de commit e margem de CPU",
    swappiness: "Custo relativo da swap em disco",
    page_cluster: "Leitura antecipada em zram",
    dirty_bg: "Antecipar writeback sob espera de I/O",
    cache_vfs: "Preservar metadados sob pressão de I/O",
    autogrupo: "Agrupar sessões sob disputa por CPU",
    maxfiles: "Limite global de arquivos abertos",
    mapas: "Regiões de memória por processo",
};
const between = (n, min, max) => Number.isInteger(n) && n >= min && n <= max;
const levels = (so) =>
    so === "windows"
        ? [saver, balanced, fast]
        : ["power-saver", "balanced", "performance"];
export function options(s, o = {}) {
    const a = {},
        os = s.so;
    if (
        !["linux", "windows", "macos"].includes(os) ||
        s.isolado ||
        s.tomada !== true ||
        !Number.isFinite(s.cpu_pct) ||
        s.cpu_pct < 0 ||
        s.cpu_pct > 100 ||
        !Number.isFinite(s.ram_mib) ||
        s.ram_mib <= 0 ||
        (os !== "macos" &&
            (!Number.isFinite(s.disponivel_mib) ||
                s.disponivel_mib < 0 ||
                s.disponivel_mib > s.ram_mib)) ||
        (os === "windows" &&
            (!Number.isFinite(s.commit_mib) ||
                s.commit_mib < 0 ||
                !Number.isFinite(s.limite_commit_mib) ||
                s.limite_commit_mib <= 0)) ||
        (os === "linux" && (!Number.isFinite(s.psi_ram) || s.psi_ram < 0))
    )
        return a;
    if (os === "macos" && s.pressao_vm !== 1) return a;
    if (
        os === "windows" &&
        o.deep &&
        s.compressao === false &&
        s.limite_commit_mib > 0 &&
        s.commit_mib >= 0.75 * s.limite_commit_mib &&
        s.cpu_pct < 70 &&
        Number.isFinite(s.paginas_lidas_s) &&
        s.paginas_lidas_s > 0
    )
        a.compressao = true;
    const filter = () =>
        o.only ? (Object.hasOwn(a, o.only) ? { [o.only]: a[o.only] } : {}) : a;
    if (os !== "macos" && !(s.disponivel_mib > 0.15 * s.ram_mib))
        return filter();
    if (os === "windows" && !(s.commit_mib < 0.85 * s.limite_commit_mib))
        return filter();
    if (os === "linux" && s.psi_ram > 10) return {};
    const performance = o.performance ?? !o.swappiness;
    if (s.cpu_pct >= 50 && performance) {
        if (os === "macos") {
            if (
                s.chave === "powermode" &&
                s.alta_potencia === true &&
                [0, 1].includes(s.energia)
            )
                a.energia = 2;
            else if (
                s.energia === 1 &&
                ["powermode", "lowpowermode"].includes(s.chave)
            )
                a.energia = 0;
        } else {
            const [low, mid, high] = levels(os),
                to =
                    Array.isArray(s.perfis) && s.perfis.includes(high)
                        ? high
                        : mid;
            if (
                [low, mid].includes(s.energia) &&
                s.energia !== to &&
                Array.isArray(s.perfis) &&
                s.perfis.includes(s.energia) &&
                s.perfis.includes(to) &&
                o.only !== "cpu_max_ac"
            )
                a.energia = to;
        }
    }
    if (
        os === "linux" &&
        s.swap_mib > 0 &&
        s.comprimida === false &&
        between(s.swappiness, 1, 100) &&
        between(o.swappiness, 1, 100) &&
        Math.abs(s.swappiness - o.swappiness) <= 20 &&
        s.swappiness !== o.swappiness
    )
        a.swappiness = o.swappiness;
    if (!o.deep) return filter();
    if (os === "linux") {
        if (s.autogrupo === 0 && s.cpu_pct >= 70 && s.psi_cpu >= 5)
            a.autogrupo = 1;
        if (
            s.dirty_bytes === 0 &&
            between(s.dirty_bg, 8, 30) &&
            s.dirty_ratio > s.dirty_bg &&
            s.psi_io >= 2 &&
            s.suja_mib >= 64
        )
            a.dirty_bg = s.dirty_bg - 2;
        if (
            [null, 100].includes(s.vfs_denom) &&
            between(s.cache_vfs, 101, 150) &&
            s.psi_io >= 2
        )
            a.cache_vfs = Math.max(100, s.cache_vfs - 10);
        if (!o.swappiness && s.swap_mib > 0 && s.swap_in_pag_s > 0) {
            if (s.somente_zram && between(s.page_cluster, 1, 3))
                a.page_cluster = 0;
            else if (
                s.comprimida === false &&
                between(s.swappiness, 30, 100) &&
                s.swap_out_pag_s > 0 &&
                s.psi_io >= 2
            )
                a.swappiness = s.swappiness - 10;
        }
        if (
            between(s.mapas, 32768, 262143) &&
            between(o.maps, s.mapas + 1, 262144)
        )
            a.mapas = o.maps;
    }
    if (os === "windows") {
        if (
            performance &&
            Array.isArray(s.perfis) &&
            s.perfis.includes(s.energia) &&
            s.cpu_pct >= 70 &&
            [balanced, fast].includes(s.energia) &&
            !a.energia &&
            between(s.cpu_max_ac, 80, 99)
        )
            a.cpu_max_ac = 100;
    }
    if (
        os === "macos" &&
        between(s.maxfiles, 8192, 800000) &&
        between(s.maxfiles_proc, 1, s.maxfiles) &&
        between(s.arquivos_abertos, 0, s.maxfiles - 1) &&
        s.arquivos_abertos >= 0.85 * s.maxfiles
    )
        a.maxfiles = s.maxfiles + Math.floor(s.maxfiles / 4);

    return filter();
}
export function decision(text, choices) {
    check(
        typeof text === "string" &&
            text.length < 1500 &&
            (text.match(/:/g) || []).length === 2 &&
            !text.includes("\\"),
        "Formato inválido",
    );
    const obj = JSON.parse(text),
        keys = obj?.aplicar,
        m = obj?.motivo;
    check(
        Object.keys(obj).length === 2 &&
            Array.isArray(keys) &&
            new Set(keys).size === keys.length &&
            keys.every(
                (k) =>
                    typeof k === "string" &&
                    Object.hasOwn(reasons, k) &&
                    Object.hasOwn(choices, k),
            ),
        "Ação não permitida",
    );
    const valid = !keys.length
        ? ["sem_evidencia", "memoria", "bateria", "indisponivel"]
        : keys.some((k) => !["energia", "swappiness"].includes(k))
          ? ["ajuste"]
          : keys.length === 2
            ? ["misto"]
            : keys[0] === "energia"
              ? ["economia", "cpu"]
              : ["swap"];
    check(valid.includes(m), "Motivo incompatível");
    return {
        plano: Object.fromEntries(
            Object.entries(choices).filter(([k]) => keys.includes(k)),
        ),
        motivo: m,
    };
}
export function valid(os, k, { antes: x, alvo: y, chave, plano }) {
    if (k === "energia") {
        if (os === "macos")
            return (
                (["powermode", "lowpowermode"].includes(chave) &&
                    x === 1 &&
                    y === 0) ||
                (chave === "powermode" && [0, 1].includes(x) && y === 2)
            );
        const [low, mid, high] = levels(os);
        return (
            (x === low && [mid, high].includes(y)) || (x === mid && y === high)
        );
    }
    if (os === "windows") {
        if (k === "cpu_max_ac")
            return (
                [balanced, fast].includes(plano) &&
                between(x, 80, 99) &&
                y === 100
            );
        if (k === "compressao") return x === false && y === true;
        return false;
    }
    if (
        !Object.hasOwn(sysctls[os], k) ||
        !Number.isInteger(x) ||
        !Number.isInteger(y)
    )
        return false;
    return (
        {
            swappiness:
                between(x, 1, 100) &&
                between(y, 1, 100) &&
                x !== y &&
                Math.abs(x - y) <= 20,
            autogrupo: x === 0 && y === 1,
            dirty_bg: between(x, 8, 30) && y === x - 2,
            cache_vfs: between(x, 101, 150) && y === Math.max(100, x - 10),
            page_cluster: between(x, 1, 3) && y === 0,
            mapas: x >= 32768 && x < y && y <= 262144,
            maxfiles: between(x, 8192, 800000) && y === x + Math.floor(x / 4),
        }[k] === true
    );
}
export function context(s, k, item) {
    check(
        !s.isolado && valid(s.so, k, item),
        "Ambiente ou transição inválida.",
    );
    if (k === "energia")
        check(
            s.so === "macos"
                ? s.chave === item.chave
                : [item.antes, item.alvo].every((v) => s.perfis.includes(v)),
            "Perfil de energia mudou.",
        );
    if (k === "cpu_max_ac")
        check(s.energia === item.plano, "Plano de energia mudou.");
    if (k === "dirty_bg")
        check(
            s.dirty_bytes === 0 && s.dirty_ratio > item.antes,
            "Limites de escrita alterados.",
        );
    if (k === "swappiness")
        check(
            s.comprimida === false && s.swap_total_mib > 0,
            "Swap alterada ou comprimida.",
        );
    if (k === "page_cluster")
        check(s.somente_zram === true, "Topologia da swap alterada.");
    if (k === "cache_vfs")
        check([null, 100].includes(s.vfs_denom), "Escala VFS alterada.");
}
export async function apply(before, plan, o, io) {
    const rows = {};
    io.save(rows);
    for (const [k, alvo] of Object.entries(plan)) {
        const item = { antes: before[k], alvo };
        if (k === "energia" && before.so === "macos") item.chave = before.chave;
        if (k === "cpu_max_ac") item.plano = before.energia;
        const s = await io.measure(
            k === "page_cluster" || (k === "swappiness" && !o.swappiness)
                ? 2
                : 0,
        );
        context(s, k, item);
        check(
            s[k] === item.antes && options(s, o)[k] === alvo,
            "Ajuste deixou de ser elegível · " + k,
        );
        rows[k] = item;
        io.save(rows);
        io.change(k, alvo, s);
        const after = await io.measure(0);
        context(after, k, item);
        check(after[k] === alvo, "Falha na leitura posterior · " + k);
    }
    return rows;
}
export async function restore(rows, io) {
    const pending = [];
    for (const [k, item] of Object.entries(rows).reverse()) {
        try {
            const s = await io.measure(0);
            context(s, k, item);
            if (s[k] === item.antes) continue;
            check(s[k] === item.alvo, "Valor alterado por terceiros");
            if (k === "maxfiles")
                check(
                    s.arquivos_abertos != null &&
                        s.arquivos_abertos < item.antes &&
                        s.maxfiles_proc != null &&
                        s.maxfiles_proc <= item.antes,
                    "Limite em uso",
                );
            io.change(k, item.antes, s);
            const after = await io.measure(0);
            context(after, k, item);
            check(after[k] === item.antes, "Restauração divergente");
        } catch {
            pending.push(k);
        }
    }
    return pending;
}
// A última leitura verifica todos os itens juntos, inclusive os que falharam
// durante a reversão. O plano identifica lacunas, nunca autoriza uma escrita.
export function checkRollback(rows, planned, current, restored) {
    const items = [];
    let changed = 0,
        unchanged = 0;
    for (const name of planned) {
        const item = Object.hasOwn(rows, name) ? rows[name] : undefined;
        const value = current?.[name];
        let status;
        if (!item) status = "Pendente · sem registro no diário";
        else if (value == null)
            status = "Pendente · leitura final indisponível";
        else {
            try {
                context(current, name, item);
                if (value === item.antes) {
                    if (restored.has(name)) {
                        status = "Restaurado";
                        changed++;
                    } else {
                        status = "Já estava no valor original";
                        unchanged++;
                    }
                } else if (value === item.alvo) {
                    status = "Pendente · alvo do apply ainda ativo";
                } else {
                    status = "Pendente · valor diferente do original e do alvo";
                }
            } catch {
                status = "Pendente · contexto do ajuste mudou";
            }
        }
        items.push({
            name,
            original: item?.antes,
            target: item?.alvo,
            value,
            status,
        });
    }
    const pending = items.length - changed - unchanged;
    return {
        ok: pending === 0,
        items,
        summary: items.length
            ? `Restaurados ${changed} · já no valor original ${unchanged} · pendentes ${pending} · total ${items.length}`
            : "O apply não selecionou ajustes. Nada a restaurar.",
    };
}

export function budget(s, job = 1024, environment = process.env) {
    let free =
        s.disponivel_mib ??
        s.livre_especulativa_mib + Math.floor(s.inativa_mib / 2);
    if (s.limite_commit_mib)
        free = Math.min(free, s.limite_commit_mib - s.commit_mib);
    if (
        !Number.isFinite(free) ||
        (s.so === "windows" &&
            (!Number.isFinite(s.commit_mib) || !(s.limite_commit_mib > 0)))
    )
        free = 0;
    const reserva_mib = Math.max(1024, Math.floor(s.ram_mib / 8)),
        orcamento_mib = Math.max(0, free - reserva_mib);
    const pressao =
        (s.so === "macos" && s.pressao_vm !== 1) ||
        s.psi_ram >= 2 ||
        s.swap_out_pag_s > 0 ||
        s.paginas_gravadas_s >= 128 ||
        orcamento_mib < 2 * job;
    const tarefas = Math.max(
        1,
        Math.floor(
            Math.min(
                (s.cpu_performance || s.cpu_logicas || 1) - 1,
                Math.floor(orcamento_mib / job),
            ) / (pressao ? 2 : 1),
        ),
    );
    const env = Object.fromEntries(
        [
            "CMAKE_BUILD_PARALLEL_LEVEL",
            "CARGO_BUILD_JOBS",
            "DOTNET_PROCESSOR_COUNT",
            "GOMAXPROCS",
        ].map((k) => [k, String(tarefas)]),
    );
    if (pressao) env.DOTNET_GCConserveMemory = "5";
    if (orcamento_mib >= 1024)
        env.GOMEMLIMIT = Math.floor(orcamento_mib * 0.75) + "MiB";
    for (const key of Object.keys(env))
        if (
            Object.keys(environment).some(
                (k) => k.toUpperCase() === key.toUpperCase(),
            )
        )
            delete env[key];
    return { reserva_mib, orcamento_mib, pressao, tarefas, env };
}
