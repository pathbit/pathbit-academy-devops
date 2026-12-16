import { probe } from "./probe.mjs";
import { sampleDigest } from "./report.mjs";

const labels = { cpu: "CPU · DEFLATE", ram: "RAM · cópia" };
const keys = Object.keys(labels);
const limit = 5;
const phases = {
    before: "Antes",
    after: "Após ajuste",
    repeat: "Confirmação",
    restored: "Após rollback",
};

function valid(s) {
    return keys.every(
        (k) =>
            Array.isArray(s?.[k]) &&
            s[k].length === 7 &&
            s[k].every((n) => Number.isFinite(n) && n > 0),
    );
}
export async function measureBenchmark(guard) {
    const data = await probe(guard);
    if (!valid(data)) throw Error("Amostras inválidas no benchmark.");
    return data;
}
const median = (a) => a.toSorted((a, b) => a - b)[3];
const below = (base, values) =>
    median(values) <= median(base) * (1 - limit / 100);
export function decision({ before, after, repeat }) {
    const losses = after ? keys.filter((k) => below(before[k], after[k])) : [];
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
            (k) => !Object.hasOwn(phases, k) || !valid(data[k]),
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
    const lines = ["## Benchmark de CPU e memória", ""];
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
                    : "Nenhuma queda de 5% ou mais nas medianas.",
            "",
        );
    lines.push(
        "| Etapa | CPU · MiB/s | Variação CPU | RAM · MiB/s | Variação RAM |",
        "|---|---:|---:|---:|---:|",
    );
    for (const [phase, label] of Object.entries(phases)) {
        if (!data[phase]) continue;
        const values = keys.flatMap((k) => {
            const rate = median(data[phase][k]);
            return [
                number.format(rate),
                phase === "before"
                    ? "Referência"
                    : pct.format(100 * (rate / median(before[k]) - 1)) + "%",
            ];
        });
        lines.push("| " + [label, ...values].join(" | ") + " |");
    }
    if (restored) {
        const low = keys.filter((k) => below(before[k], restored[k]));
        lines.push(
            "",
            low.length
                ? "Após rollback, queda de pelo menos 5% frente à referência em " +
                      low.map((k) => labels[k]).join(" e ") +
                      "."
                : "Após rollback, ambas as medianas ficaram acima de 95% da referência.",
        );
    }
    lines.push(
        "",
        "Mediana de 7 rodadas após aquecimento. Mais MiB/s é melhor. A CPU comprime e descomprime dados com DEFLATE. A cópia de memória também usa cache. O teste não força swap.",
        "",
        "O rollback automático exige queda de pelo menos 5% na mesma métrica em duas séries consecutivas contra a referência. Compare também o tempo da sua tarefa.",
        "",
    );
    return lines;
}
