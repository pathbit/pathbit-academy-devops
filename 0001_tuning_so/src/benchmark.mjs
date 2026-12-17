import { profiles, extraWorkloads } from "./workloads.mjs";
import { probe } from "./probe.mjs";
import { sampleDigest } from "./report.mjs";

const metrics = (s) =>
    Object.keys(profiles).filter((k) => Object.hasOwn(s ?? {}, k));
const labels = Object.fromEntries(
    Object.entries(profiles).map(([k, [name]]) => [k, name]),
);
const limit = 5;
const phases = {
    before: "Antes",
    after: "Após ajuste",
    repeat: "Confirmação",
    restored: "Após rollback",
};

function valid(s, keys = metrics(s)) {
    if (!keys.length || metrics(s).join() !== keys.join()) return false;
    if (keys.includes("docker") && !/^sha256:[a-f0-9]{64}$/.test(s.image))
        return false;
    if (
        keys.includes("swap") &&
        !["start", "end", "input", "output", "readRate", "writeRate"].every(
            (k) => s.paging?.[k] === null || Number.isFinite(s.paging?.[k]),
        )
    )
        return false;
    return keys.every(
        (k) =>
            Array.isArray(s?.[k]) &&
            s[k].length === 7 &&
            s[k].every((n) => Number.isFinite(n) && n > 0),
    );
}
export async function measureBenchmark(guard, requested, baseline) {
    const keys = baseline ? metrics(baseline) : requested;
    const data = keys.some((k) => ["cpu", "ram"].includes(k))
        ? await probe(guard, keys)
        : {};
    await extraWorkloads(guard, keys, data, baseline);
    if (!valid(data, keys)) throw Error("Amostras inválidas no benchmark.");
    return data;
}
const median = (a) => a.toSorted((a, b) => a - b)[3];
const below = (base, values) =>
    median(values) <= median(base) * (1 - limit / 100);
export function decision({ before, after, repeat }) {
    const losses = after
        ? metrics(before).filter((k) => below(before[k], after[k]))
        : [];
    const confirmed = repeat
        ? losses.filter((k) => below(before[k], repeat[k]))
        : [];
    return { retry: losses.length > 0 && !repeat, confirmed };
}

// O histórico é apenas informativo. A reversão usa exclusivamente o diário.
export function benchmarkRecord(run, host, original, data) {
    const version = 1;
    return {
        version,
        run,
        data,
        digest: sampleDigest(run, host, original, { version, data }),
    };
}
export function readBenchmark(record, run, host, original) {
    const { version, data, digest } = record;
    if (
        version !== 1 ||
        record.run !== run ||
        !valid(data?.before) ||
        Object.keys(data).some(
            (k) =>
                !Object.hasOwn(phases, k) ||
                !valid(data[k], metrics(data.before)) ||
                data[k].image !== data.before.image,
        ) ||
        digest !== benchmarkRecord(run, host, original, data).digest
    )
        throw Error("Histórico do benchmark inválido.");
    return data;
}
const number = new Intl.NumberFormat("pt-BR", { maximumFractionDigits: 1 });
const pct = new Intl.NumberFormat("pt-BR", {
    maximumFractionDigits: 2,
    signDisplay: "exceptZero",
});
export function benchmarkLines(data) {
    const { before, after, repeat, restored } = data;
    const { confirmed, retry } = decision(data);
    const keys = metrics(before);
    const lines = ["## Benchmark por carga de trabalho", ""];
    if (after)
        lines.push(
            confirmed.length
                ? "Perda confirmada em " +
                      confirmed.map((k) => labels[k]).join(" e ") +
                      "."
                : retry
                  ? "Queda sem confirmação. Medição interrompida."
                  : repeat
                    ? "Resultado inconclusivo. A queda não se repetiu na mesma métrica."
                    : "Após o ajuste, nenhuma mediana das cargas selecionadas caiu 5% ou mais em relação à referência.",
            "",
        );

    for (const key of keys) {
        const [name, unit] = profiles[key];
        lines.push(
            "| " + name + " | Vazão (" + unit + ") | Variação |",
            "|---|---:|---:|",
        );
        for (const [phase, label] of Object.entries(phases)) {
            if (!data[phase]) continue;
            const rate = median(data[phase][key]);
            const delta =
                phase === "before"
                    ? "Referência"
                    : pct.format(100 * (rate / median(before[key]) - 1)) + "%";
            lines.push(
                "| " + [label, number.format(rate), delta].join(" | ") + " |",
            );
        }
        lines.push("");
    }
    if (keys.includes("swap") && before.paging) {
        lines.push(
            "| Paginação do SO | Uso inicial (MiB) | Uso final (MiB) | Entradas (pág.) | Saídas (pág.) | Leituras (pág./s) | Gravações (pág./s) |",
            "|---|---:|---:|---:|---:|---:|---:|",
        );
        for (const [phase, label] of Object.entries(phases)) {
            if (!data[phase]) continue;
            const { start, end, input, output, readRate, writeRate } =
                data[phase].paging;
            lines.push(
                "| " +
                    label +
                    " | " +
                    [start, end, input, output, readRate, writeRate]
                        .map((x) => (x === null ? "—" : number.format(x)))
                        .join(" | ") +
                    " |",
            );
        }
        lines.push(
            "",
            "O perfil swap mede acessos a páginas em 48 MiB. A atividade do SO é global. Quando não há entradas ou saídas, a medição não comprova o desempenho da swap. As taxas do Windows incluem páginas de arquivos mapeados.",
            "",
        );
    }
    if (restored) {
        const low = keys.filter((k) => below(before[k], restored[k]));
        lines.push(
            "",
            low.length
                ? "Após rollback, queda de pelo menos 5% frente à referência em " +
                      low.map((k) => labels[k]).join(" e ") +
                      "."
                : "Após rollback, todas as medianas ficaram acima de 95% da referência.",
        );
    }
    lines.push(
        "",
        "Mediana de 7 rodadas após aquecimento. Quanto maior a vazão, melhor. As variações usam a referência inicial de cada carga. O teste não força swap.",
        "",
        "O rollback automático exige queda de pelo menos 5% na mesma métrica em duas séries consecutivas contra a referência. Compare também o tempo da sua tarefa.",
        "",
    );
    return lines;
}
