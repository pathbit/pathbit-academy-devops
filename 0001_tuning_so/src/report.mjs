import { createHash } from "node:crypto";

// A coleta final pode faltar em execuções antigas. Ela nunca condiciona o rollback.
export function sampleDigest(id, host, before, after) {
    return createHash("sha256")
        .update(JSON.stringify([id, host, before, after]))
        .digest("hex");
}
const metrics = [
    ["sha256_mib_s", "Vazão SHA-256", "MiB/s"],
    ["cpu_pct", "Uso de CPU", "%"],
    ["disponivel_mib", "RAM disponível", "MiB"],
    ["livre_especulativa_mib", "RAM livre e especulativa", "MiB"],
    ["compressor_mib", "Compressor", "MiB"],
    ["commit_mib", "Memória comprometida", "MiB"],
    ["swap_mib", "Swap ou arquivo de paginação em uso", "MiB"],
    ["swap_in_pag_s", "Entrada de swap", "pág./s"],
    ["swap_out_pag_s", "Saída de swap", "pág./s"],
    ["paginas_lidas_s", "Páginas lidas", "pág./s"],
    ["paginas_gravadas_s", "Páginas gravadas", "pág./s"],
    ["janela_s", "Duração da coleta", "s"],
];
const number = new Intl.NumberFormat("pt-BR", { maximumFractionDigits: 1 });
const signed = new Intl.NumberFormat("pt-BR", {
    signDisplay: "exceptZero",
    maximumFractionDigits: 1,
});
const measured = (x) => Number.isFinite(x) && x >= 0;
export function comparison(before, after, scope, changed) {
    const history = scope === "validate";
    const title = history
        ? "Resultado medido durante o apply"
        : scope === "apply"
          ? "Resultado da aplicação"
          : "Variação durante a auditoria";
    if (!before || !after)
        return {
            title,
            summary:
                "Comparação indisponível. A coleta final do apply está ausente, é antiga ou não confere com esta execução.",
            rows: [],
            note: "A conferência dos ajustes usa o diário da aplicação.",
        };
    const rows = [];
    let summary =
        "Sem duas leituras válidas de vazão para calcular a variação percentual.";
    for (const [key, label, unit] of metrics) {
        const x = before[key],
            y = after[key];
        if (!measured(x) || !measured(y)) continue;
        const delta = y - x;
        let change =
            signed.format(delta) + " " + (unit === "%" ? "p.p." : unit);
        if (key === "sha256_mib_s") {
            const pct = (100 * delta) / x;
            if (x > 0 && Number.isFinite(pct)) {
                const value = signed.format(pct) + "%";
                change = value;
                summary =
                    "Vazão SHA-256 · " +
                    value +
                    " · de " +
                    number.format(x) +
                    " para " +
                    number.format(y) +
                    " MiB/s.";
            } else change = "Sem base percentual";
        }
        rows.push([
            label + " (" + unit + ")",
            number.format(x),
            number.format(y),
            change,
        ]);
    }
    const note =
        scope === "audit"
            ? "As duas janelas pertencem a este audit. A diferença mostra a oscilação da carga durante a auditoria."
            : changed
              ? "As duas janelas pertencem ao mesmo apply. A comparação registra o que ocorreu naquela execução."
              : "Nenhum ajuste foi selecionado. A diferença mostra a variação natural entre as coletas.";
    return {
        title,
        summary,
        rows,
        note:
            note +
            " A sonda mede uma única thread. CPU em pontos percentuais e memória em MiB descrevem o uso de recursos. Para confirmar um ganho, compare a mediana do tempo da mesma tarefa em várias repetições.",
    };
}

export function comparisonLines(result) {
    const { title, summary, rows, note } = result;
    return [
        "## " + title,
        "",
        summary,
        "",
        ...(rows.length
            ? [
                  "| Indicador | Antes | Depois | Variação |",
                  "|---|---:|---:|---:|",
                  ...rows.map((row) => "| " + row.join(" | ") + " |"),
                  "",
              ]
            : []),
        note,
        "",
    ];
}

const escape = (s) =>
    s
        .replaceAll("&", "&amp;")
        .replaceAll("<", "&lt;")
        .replaceAll(">", "&gt;")
        .replaceAll('"', "&quot;")
        .replaceAll("'", "&#39;");
// Somente os blocos que o executor produz. Texto do modelo e dados do sistema nunca viram HTML ativo.
export function htmlReport(md) {
    const lines = md.trimEnd().split("\n"),
        title = escape(lines.shift().replace(/^# /, ""));
    const body = [];
    for (let i = 0; i < lines.length; i++) {
        const line = lines[i];
        if (!line.trim()) continue;
        if (line.startsWith("| ") && lines[i + 1]?.startsWith("|---")) {
            const labels = line
                .slice(1, -1)
                .split("|")
                .map((s) => escape(s.trim()));
            function cellValue(value, index) {
                const text = escape(value.trim());
                if (
                    labels[index] === "Variação" &&
                    labels[1]?.startsWith("Vazão (") &&
                    /^[+-]/.test(text)
                ) {
                    const tone = text.startsWith("-") ? "down" : "up";
                    return '<span class="' + tone + '">' + text + "</span>";
                }
                return text;
            }
            const cells = (row, tag) =>
                "<tr>" +
                row
                    .slice(1, -1)
                    .split("|")
                    .map(
                        (value, index) =>
                            "<" +
                            tag +
                            (tag === "td"
                                ? ' data-label="' + (labels[index] ?? "") + '"'
                                : "") +
                            ">" +
                            cellValue(value, index) +
                            "</" +
                            tag +
                            ">",
                    )
                    .join("") +
                "</tr>";
            body.push(
                '<div class="scroll"><table><thead>' +
                    cells(line, "th") +
                    "</thead><tbody>",
            );
            i++;
            while (lines[i + 1]?.startsWith("| "))
                body.push(cells(lines[++i], "td"));
            body.push("</tbody></table></div>");
        } else if (line.startsWith("## "))
            body.push("<h2>" + escape(line.slice(3)) + "</h2>");
        else if (line.startsWith("    "))
            body.push("<pre>" + escape(line.trim()) + "</pre>");
        else if (line.startsWith("**"))
            body.push(
                '<p class="state">' +
                    escape(line.replaceAll("**", "")) +
                    "</p>",
            );
        else if (line.startsWith("Vazão SHA-256 · ")) {
            const [, delta, span] = line.split(" · ");
            body.push(
                "<aside><div>VAZÃO SHA-256<br><strong>" +
                    escape(delta) +
                    "</strong></div><div>Sonda de uma thread<br>" +
                    escape(span || "") +
                    "</div></aside>",
            );
        } else body.push("<p>" + escape(line) + "</p>");
    }
    return `<!doctype html>
<html lang="pt-BR"><head><meta charset="utf-8">
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'unsafe-inline'; base-uri 'none'; form-action 'none'">
<meta name="viewport" content="width=device-width,initial-scale=1">
<title>${title}</title>
<style>
*{box-sizing:border-box}body{margin:0;background:#edf3f6;color:#1d3344;font:16px/1.5 system-ui,sans-serif}
main{max-width:960px;margin:3vw auto;background:white;box-shadow:0 8px 35px #18384c12}
header{background:#102b40;color:white;padding:30px 5%;border-top:6px solid #0ca99e}
header span{font-size:12px;letter-spacing:.16em;color:#82e8d7;font-weight:700}
h1{margin:.4em 0 0;font-size:clamp(18px,3vw,28px);line-height:1.3}
article{padding:1px 5% 32px}h2{margin:1.6em 0 .6em;font-size:1.3rem;break-after:avoid}
p,pre,h1,td,th{overflow-wrap:anywhere}p{margin:.8em 0}.state{color:#07596a;font-weight:650}
aside{display:flex;flex-wrap:wrap;align-items:center;gap:8px 32px;padding:20px;background:#e5f7f4;border-left:5px solid #008677;color:#074741;break-inside:avoid}
aside div:first-child{font-size:.8rem;letter-spacing:.08em;font-weight:600}strong{font-size:2.4rem;letter-spacing:-.03em}
.scroll{overflow:auto;margin:16px 0}table{width:100%;border-collapse:collapse;font:14px/1.45 system-ui,sans-serif;font-variant-numeric:tabular-nums}
td,th{padding:10px 12px;text-align:right;border-bottom:1px solid #d6e2e8;max-width:230px}
td:first-child,th:first-child{text-align:left;font-weight:600}thead{background:#20445c;color:white}tbody tr:nth-child(even){background:#f2f6f8}
.up,.down{font-weight:650;white-space:nowrap;padding:2px 6px;border-radius:4px}.up{color:#085b45;background:#dcf6ea}.down{color:#913a14;background:#ffeddf}
tr{break-inside:avoid}pre{white-space:pre-wrap;padding:12px;background:#eff5f9;font-size:.9rem}
@media screen and (max-width:640px){main{margin:0}body{font-size:15px}thead{position:absolute;clip-path:inset(100%)}td:first-child::before{content:attr(data-label);text-align:left;color:#bdeee6}table,tbody,tr{display:block}td{max-width:none;display:flex;justify-content:space-between;gap:14px;padding:6px 10px;border:none}td:first-child{background:#21445b;color:white}td:not(:first-child)::before{content:attr(data-label);color:#45606e;text-align:left}}
@media print{main{margin:0;box-shadow:none}body,header,thead,header span{background:white;color:black}.scroll{overflow:visible}td,th{font-size:10pt;padding:4px}}
</style></head><body><main><header><span>DESEMPENHO DO SISTEMA</span><h1>${title}</h1></header><article>
${body.join("\n")}
</article></main></body></html>\n`;
}
