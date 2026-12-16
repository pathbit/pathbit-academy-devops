import { execFileSync } from "node:child_process";
import { randomUUID } from "node:crypto";
import {
    readdirSync,
    lstatSync,
    readFileSync,
    realpathSync,
    renameSync,
    unlinkSync,
    writeFileSync,
} from "node:fs";
import { join } from "node:path";

const hint = "Confira escrita.lock com node src/tuning.mjs recover.";
const tag = /^\d{8}T\d{6}Z-[a-f0-9]{8}$/;
const stat = (p) => lstatSync(p, { throwIfNoEntry: false });
function regular(path) {
    const s = stat(path);
    if (
        s &&
        (!s.isFile() ||
            s.nlink !== 1 ||
            s.size > 65536 ||
            realpathSync(path) !== path)
    )
        throw Error(
            "Arquivo de controle redirecionado ou inválido. Preserve escrita.lock.",
        );
    return s;
}

// O sistema libera a transação quando o processo morre, mesmo sem finally.
// A exclusão mútua cobre a recuperação e toda a vida da nova escrita.
function exclusive(folder) {
    const file = join(folder, "escrita.sqlite");
    regular(file);
    for (const ext of ["-journal", "-shm", "-wal"]) {
        if (stat(file + ext))
            throw Error(
                "Arquivo auxiliar inesperado de escrita.sqlite. Verifique a pasta .runs.",
            );
    }
    const { DatabaseSync } = process.getBuiltinModule("node:sqlite");
    const db = new DatabaseSync(file);
    try {
        db.exec("PRAGMA journal_mode=MEMORY; BEGIN EXCLUSIVE");
        return db;
    } catch {
        db.close();
        throw Error(
            "Outra operação está ativa ou a trava está indisponível. Preserve escrita.lock e aguarde a conclusão.",
        );
    }
}
function alive(pid) {
    try {
        process.kill(pid, 0);
        return true;
    } catch (err) {
        return err.code !== "ESRCH";
    }
}

// Versões anteriores gravavam só o ID. Nenhuma linha de comando vai para o relatório.
function legacyWriter() {
    const options = {
        encoding: "utf8",
        timeout: 15000,
        windowsHide: true,
        stdio: ["ignore", "pipe", "ignore"],
    };
    try {
        if (process.platform === "win32") {
            const ps = join(
                process.env.SystemRoot || "C:\\Windows",
                "System32",
                "WindowsPowerShell",
                "v1.0",
                "powershell.exe",
            );
            const cmd = `$ErrorActionPreference='Stop'; $w=@(Get-CimInstance Win32_Process -Filter "Name='node.exe'" | Where-Object { $_.ProcessId -ne ${process.pid} -and (!$_.CommandLine -or $_.CommandLine -match 'tuning[.]mjs.*(apply|benchmark|rollback)') }); $w.Count`;
            return (
                execFileSync(
                    ps,
                    ["-NoProfile", "-NonInteractive", "-Command", cmd],
                    options,
                ).trim() !== "0"
            );
        }
        if (process.platform === "linux") {
            return readdirSync("/proc").some((pid) => {
                if (!/^\d+$/.test(pid) || +pid === process.pid) return false;
                try {
                    const comm = readFileSync(
                        "/proc/" + pid + "/comm",
                        "utf8",
                    ).trim();
                    if (!/^node(js)?$/.test(comm)) return false;
                    const args = readFileSync(
                        "/proc/" + pid + "/cmdline",
                        "utf8",
                    ).split("\0");
                    return (
                        args.some((s) => /(?:^|\/)tuning\.mjs$/.test(s)) &&
                        args.some((s) =>
                            ["apply", "benchmark", "rollback"].includes(s),
                        )
                    );
                } catch (err) {
                    return !["ENOENT", "ESRCH"].includes(err.code);
                }
            });
        }
        const list = execFileSync(
            "/bin/ps",
            ["-Aww", "-o", "pid=,comm=,args="],
            options,
        );
        if (!list.trim()) return true;
        return list.split("\n").some((line) => {
            const m = line.match(/^\s*(\d+)\s+(\S+)\s+(.+)$/);
            return (
                m &&
                +m[1] !== process.pid &&
                /(?:^|\/)node(?:js)?$/.test(m[2]) &&
                /tuning\.mjs.*\b(apply|benchmark|rollback)\b/.test(m[3])
            );
        });
    } catch {
        return true;
    }
}
function archive(path, folder, host) {
    if (!regular(path)) return null;
    const raw = readFileSync(path, "utf8");
    let run;
    if (raw.trim().startsWith("{")) {
        let old;
        try {
            old = JSON.parse(raw);
        } catch {
            throw Error(
                "escrita.lock incompleta. Preserve o arquivo para inspeção.",
            );
        }
        if (
            old.version !== 1 ||
            old.host !== host ||
            !tag.test(old.run) ||
            !Number.isInteger(old.pid) ||
            old.pid < 1 ||
            !["apply", "benchmark", "rollback"].includes(old.mode) ||
            (old.mode === "rollback" && !tag.test(old.target))
        )
            throw Error(
                "escrita.lock inválida ou de outro host ou clone. Recuperação recusada.",
            );
        if (alive(old.pid))
            throw Error(
                "O PID " +
                    old.pid +
                    " está ativo ou inacessível. Preserve escrita.lock.",
            );
        run = old.mode === "rollback" ? old.target : old.run;
    } else {
        if (raw.trim() && !tag.test(raw.trim()))
            throw Error(
                "Formato desconhecido de escrita.lock. Preserve o arquivo para inspeção.",
            );
        if (legacyWriter())
            throw Error(
                "Não foi possível excluir uma escrita ativa da versão antiga. Preserve escrita.lock e confira os processos de tuning.",
            );
        run = raw.trim();
    }
    if (!regular(path) || readFileSync(path, "utf8") !== raw)
        throw Error("escrita.lock mudou durante a recuperação.");
    const backup = join(folder, "escrita-" + randomUUID() + ".lock.bak");
    renameSync(path, backup);
    console.log("Trava órfã arquivada · " + backup);
    return run;
}
export function recover(folder, host) {
    const db = exclusive(folder);
    try {
        const run = archive(join(folder, "escrita.lock"), folder, host);
        if (run === null) console.log("Nenhuma escrita.lock pendente.");
        else if (run && stat(join(folder, run, "rollback.json"))) {
            console.log(
                "Confira o diário antes de outro apply. Para validar os alvos ou desfazer a aplicação, use",
            );
            console.log("node src/tuning.mjs validate " + run);
            console.log("node src/tuning.mjs rollback " + run);
        } else
            console.log(
                "Sem diário identificado nesta trava. Confira o último relatório e execute node src/tuning.mjs doctor --local.",
            );
        console.log("Nenhum parâmetro do sistema foi alterado.");
    } finally {
        db.close();
    }
}
export function acquire(folder, host, run, mode, target) {
    const file = join(folder, "escrita.lock"),
        db = exclusive(folder);
    const raw = JSON.stringify({
        version: 1,
        run,
        mode,
        target,
        pid: process.pid,
        host,
        started: new Date().toISOString(),
    });
    const owns = () => !!regular(file) && readFileSync(file, "utf8") === raw;
    try {
        if (regular(file)) throw Error("Escrita bloqueada. " + hint);
        writeFileSync(file, raw, { flag: "wx", mode: 0o600, flush: true });
        return {
            owns,
            close() {
                try {
                    if (owns()) unlinkSync(file);
                } finally {
                    db.close();
                }
            },
        };
    } catch (err) {
        db.close();
        throw err;
    }
}
