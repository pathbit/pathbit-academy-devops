import { execFileSync } from "node:child_process";
import { Script } from "node:vm";
import { setImmediate } from "node:timers/promises";
import { snapshot } from "./system.mjs";

export const profiles = {
    cpu: ["CPU · DEFLATE", "MiB/s"],
    ram: ["RAM · cópia", "MiB/s"],
    swap: ["Paginação · acesso a páginas", "milhões de acessos/s"],
    compile: ["Compilação · JavaScript V8", "compilações/s"],
    database: ["Banco · SQLite em memória", "transações/s"],
    docker: ["Docker · ciclo de contêiner", "ciclos/s"],
};
const core = ["cpu", "ram"];
export function workloads(value, mode) {
    if (value === undefined) return core;
    if (!["benchmark", "apply", "plan"].includes(mode))
        throw Error("--workloads exige benchmark, plan ou apply.");
    const list =
        value === "all"
            ? Object.keys(profiles)
            : value
                  .split(",")
                  .map((k) => (k.trim() === "memory" ? "ram" : k.trim()));
    if (
        !list.every((k) => Object.hasOwn(profiles, k)) ||
        new Set(list).size !== list.length
    )
        throw Error(
            "Use --workloads cpu,memory,swap,compile,database,docker ou all, sem repetir.",
        );
    return Object.keys(profiles).filter(
        (k) => list.includes(k) || (mode !== "benchmark" && core.includes(k)),
    );
}

async function series(guard, work, scale = 1, ms = 90) {
    const samples = [];
    for (let round = 0; round <= 7; round++) {
        guard();
        const start = performance.now();
        let count = 0,
            elapsed;
        do {
            work();
            count++;
            elapsed = performance.now() - start;
        } while (elapsed < ms);
        if (round) samples.push((1000 * count * scale) / elapsed);
        await setImmediate();
    }
    guard();
    return samples;
}
let compilationId = 100000000;
async function compile(guard) {
    const body = Array.from(
        { length: 256 },
        (_, i) => "s += (x ^ " + i + ") * " + (i + 1) + ";",
    ).join("\n");

    // Uma fonte diferente por iteração impede reuso do cache de código.
    return series(guard, () => {
        const script = new Script(
            "let x=" + compilationId++ + ",s=0;\n" + body,
        );
        if (!script.createCachedData().length)
            throw Error("Compilação sem bytecode.");
    });
}
async function database(guard) {
    const { DatabaseSync } = process.getBuiltinModule("node:sqlite");
    const db = new DatabaseSync(":memory:");
    try {
        db.exec(
            "CREATE TABLE items (id INTEGER PRIMARY KEY, value INTEGER); BEGIN",
        );
        const insert = db.prepare("INSERT INTO items VALUES (?,?)");
        for (let i = 1; i <= 4096; i++) insert.run(i, i);
        db.exec("COMMIT");
        const update = db.prepare(
            "UPDATE items SET value=value+1 WHERE id BETWEEN 1 AND 32",
        );
        const total = db.prepare(
            "SELECT sum(value) AS n FROM items WHERE id BETWEEN 1 AND 32",
        );
        let expected = 528;
        return await series(guard, () => {
            db.exec("BEGIN");
            update.run();
            expected += 32;
            if (total.get().n !== expected)
                throw Error("Resultado divergente no SQLite.");
            db.exec("COMMIT");
        });
    } finally {
        db.close();
    }
}

async function paging(guard, out) {
    // Limite fixo. O SO decide se as páginas serão paginadas.
    if (process.availableMemory() < 384 * 1048576)
        throw Error("Paginação requer 384 MiB disponíveis.");
    const first = await snapshot();
    const page = first.pagina_bytes || 4096;
    const mem = Buffer.alloc(48 * 1048576);
    const pages = Math.floor(mem.length / page);
    if (!Number.isSafeInteger(pages) || pages < 1)
        throw Error("Tamanho de página inválido.");
    // 7919 é coprimo ao número de páginas de 4, 16 e 64 KiB.
    let index = 0;
    out.swap = await series(
        guard,
        () => {
            for (let i = 0; i < pages; i++) {
                index = (index + 7919) % pages;
                mem[index * page] ^= 1;
            }
        },
        pages / 1e6,
    );
    const last = await snapshot();
    const counter = (k) =>
        Number.isFinite(last[k]) && last[k] >= first[k]
            ? last[k] - first[k]
            : null;
    out.paging = {
        start: first.swap_mib ?? null,
        end: last.swap_mib ?? null,
        input: counter("swap_in_pag"),
        output: counter("swap_out_pag"),
        readRate: last.paginas_lidas_s ?? null,
        writeRate: last.paginas_gravadas_s ?? null,
    };
}
function docker(args) {
    const env = Object.fromEntries(
        Object.entries(process.env).filter(
            ([k]) =>
                !/ANTHROPIC|OPENCODE|CLAUDE|NODE_OPTIONS|BASH_ENV|DOCKER_API_VERSION/i.test(
                    k,
                ),
        ),
    );
    if (args[0] === "--host") delete env.DOCKER_CONTEXT;
    try {
        return execFileSync("docker", args, {
            timeout: 20000,
            windowsHide: true,
            env,
            stdio: ["ignore", "pipe", "ignore"],
            encoding: "utf8",
        }).trim();
    } catch {
        throw Error(
            "Docker indisponível ou teste interrompido. Confira o mecanismo Linux local e a imagem alpine:3.21 com docker image inspect alpine:3.21.",
        );
    }
}
async function container(guard, out, baseline) {
    const endpoint =
        process.env.DOCKER_HOST ||
        docker([
            "context",
            "inspect",
            "--format",
            "{{.Endpoints.docker.Host}}",
        ]);
    if (!/^(unix:\/\/\/|npipe:\/\/\/\/\.\/pipe\/)/i.test(endpoint))
        throw Error(
            "Docker exige um mecanismo local por socket ou named pipe.",
        );
    const run = (args) => docker(["--host", endpoint, ...args]);
    const image = run([
        "image",
        "inspect",
        "--format",
        '{{.Id}} {{.Os}} {{json (index .Config "Volumes")}}',
        "alpine:3.21",
    ]);
    if (!/^sha256:[0-9a-f]{64} linux (null|\{\})$/.test(image))
        throw Error("Imagem Docker incompatível.");
    out.image = image.split(" ")[0];
    if (baseline && baseline.image !== out.image)
        throw Error("Imagem Docker mudou desde a referência.");
    let hash;
    out.docker = await series(
        guard,
        () => {
            const digest = run([
                "run",
                "--rm",
                "--pull=never",
                "--network=none",
                "--read-only",
                "--cap-drop=ALL",
                "--security-opt=no-new-privileges",
                "--memory=64m",
                "--cpus=1",
                "--pids-limit=16",
                "--user=65534:65534",
                "--entrypoint=/bin/busybox",
                out.image,
                "sha256sum",
                "/bin/busybox",
            ]);
            if (
                !/^[0-9a-f]{64}\s+\/bin\/busybox$/.test(digest) ||
                (hash && digest !== hash)
            )
                throw Error("Resposta inesperada do contêiner.");
            hash = digest;
        },
        1,
        0,
    );
}

export async function extraWorkloads(guard, keys, out, baseline) {
    for (const key of keys) {
        guard();
        switch (key) {
            case "compile":
                out.compile = await compile(guard);
                break;
            case "database":
                out.database = await database(guard);
                break;
            case "swap":
                await paging(guard, out);
                break;
            case "docker":
                await container(guard, out, baseline);
                break;
        }
    }
    guard();
}
