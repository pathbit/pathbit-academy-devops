import { createHash } from "node:crypto";
import { isDeepStrictEqual } from "node:util";
import { check } from "./system.mjs";
import { valid } from "./policy.mjs";

function digest(...data) {
    return createHash("sha256").update(JSON.stringify(data)).digest("hex");
}
export function journal(run, host, before, review, itens) {
    return {
        version: 2,
        run,
        host,
        so: before.so,
        itens,
        digest: digest(run, host, before, review, itens),
    };
}
export function validateJournal(doc, run, host, os, before, review) {
    const legacy = doc?.version === undefined && review?.run === undefined;
    const rows = doc?.itens;
    check(
        rows &&
            typeof rows === "object" &&
            !Array.isArray(rows) &&
            before.so === os &&
            review?.plano &&
            review?.candidatos &&
            (legacy
                ? isDeepStrictEqual(doc, { host, so: os, itens: rows })
                : review?.run === run &&
                  review.modo === "apply" &&
                  isDeepStrictEqual(
                      doc,
                      journal(run, host, before, review, rows),
                  )),
        "Diário divergente. Confira execução, host, clone, medição e plano.",
    );
    const keys = Object.keys(rows);
    check(
        isDeepStrictEqual(
            keys,
            Object.keys(review.plano).slice(0, keys.length),
        ),
        "Ordem ou ajuste divergente.",
    );
    for (const [k, item] of Object.entries(rows)) {
        const expected = { antes: before[k], alvo: review.plano[k] };
        if (k === "energia" && os === "macos") expected.chave = before.chave;
        if (k === "cpu_max_ac") expected.plano = before.energia;
        check(
            isDeepStrictEqual(expected, item) &&
                expected.alvo === review.candidatos[k] &&
                valid(os, k, item),
            "Transição ou plano divergente.",
        );
    }
    return rows;
}
export function canRestart({
    ok,
    remote,
    mode,
    tty,
    isolated,
    disabled,
    owns,
    changes,
    interrupted,
}) {
    return (
        ok === true &&
        remote === false &&
        mode === "apply" &&
        tty === true &&
        !isolated &&
        disabled === false &&
        owns === true &&
        changes > 0 &&
        !interrupted
    );
}
