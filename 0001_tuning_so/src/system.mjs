import { execFileSync, spawnSync } from "node:child_process";
import { readFileSync, readdirSync, existsSync } from "node:fs";
import { join } from "node:path";
import { cpus, release } from "node:os";
import { createHash } from "node:crypto";
import { setTimeout as sleep } from "node:timers/promises";
export const so = { darwin: "macos", linux: "linux", win32: "windows" }[
    process.platform
];
export const saver = "a1841308-3541-4fab-bc81-f71556f20b4a",
    balanced = "381b4222-f694-41f0-9685-ff5bb260df2e",
    fast = "8c5e7fda-e8bf-4a96-9a85-a6e23a8c635c";
export const sysctls = {
    linux: {
        swappiness: "vm.swappiness",
        autogrupo: "kernel.sched_autogroup_enabled",
        dirty_bg: "vm.dirty_background_ratio",
        cache_vfs: "vm.vfs_cache_pressure",
        page_cluster: "vm.page-cluster",
        mapas: "vm.max_map_count",
    },
    macos: { maxfiles: "kern.maxfiles" },
    windows: {},
};
const win = join(process.env.SystemRoot || "C:\\Windows", "System32"),
    ps = join(win, "WindowsPowerShell", "v1.0", "powershell.exe"),
    power = join(win, "powercfg.exe"),
    pm = "/usr/bin/pmset",
    pp = "/usr/bin/powerprofilesctl";
export function check(ok, msg) {
    if (!ok) throw new Error(msg);
}
function native(bin, ...args) {
    const env = { ...process.env, LC_ALL: "C", LANG: "C" };
    for (const k of Object.keys(env))
        if (/ANTHROPIC|CLAUDE|OPENCODE|NODE_OPTIONS|BASH_ENV/i.test(k))
            delete env[k];
    try {
        return execFileSync(bin, args, {
            env,
            encoding: "utf8",
            timeout: bin === ps ? 120000 : 30000,
            windowsHide: true,
            stdio: ["ignore", "pipe", "pipe"],
        }).trim();
    } catch (err) {
        if (err.code === "ETIMEDOUT")
            throw new Error("Tempo excedido em " + bin);
        throw new Error(`Falha em ${bin}. Verifique suporte e permissões.`);
    }
}
const powershell = (script) =>
    native(
        ps,
        "-NoProfile",
        "-NonInteractive",
        "-Command",
        "$ErrorActionPreference='Stop';$ProgressPreference='SilentlyContinue';" +
            script,
    );
export const admin = () =>
    so === "windows"
        ? powershell(
              "([Security.Principal.WindowsPrincipal][Security.Principal.WindowsIdentity]::GetCurrent()).IsInRole([Security.Principal.WindowsBuiltInRole]::Administrator)",
          ) === "True"
        : process.getuid() === 0;
const optional = (fn) => {
    try {
        return fn();
    } catch {
        return null;
    }
};
const read = (f) => readFileSync(f, "utf8").trim();
const proc = (k) =>
    optional(() => Number(read("/proc/sys/" + k.replaceAll(".", "/"))));
const macCtl = (k) => Number(native("/usr/sbin/sysctl", "-n", k));
const pageMiB = (pages, size) => Math.floor((pages * size) / 1048576);
const load = () =>
    cpus().reduce(
        ([idle, total], { times: t }) => [
            idle + t.idle,
            total + Object.values(t).reduce((a, b) => a + b, 0),
        ],
        [0, 0],
    );
async function unixCPU() {
    const [i, n] = load();
    await sleep(1000);
    const [j, m] = load();
    check(m > n, "Sem contadores de CPU");
    return Math.round(1000 * (1 - (j - i) / (m - n))) / 10;
}
function acLinux() {
    const base = "/sys/class/power_supply/";
    const items = (optional(() => readdirSync(base)) || []).map((d) => ({
        kind: optional(() => read(base + d + "/type")),
        online: optional(() => read(base + d + "/online")),
    }));
    const sources = items.filter(
        (x) =>
            ["Mains", "USB", "USB_C", "USB_PD"].includes(x.kind) &&
            x.online !== null,
    );
    if (sources.length) return sources.some((x) => x.online === "1");
    return !items.some((x) => x.kind === "Battery") &&
        process.env.TUNING_FIXED_AC === "1"
        ? true
        : null;
}
function linux() {
    const mem = Object.fromEntries(
        [...read("/proc/meminfo").matchAll(/^(\w+):\s+(\d+)/gm)].map(
            ([, k, v]) => [k, +v],
        ),
    );
    const vm = read("/proc/vmstat"),
        sources = read("/proc/swaps").split("\n").slice(1);
    const isolated =
        ["/.dockerenv", "/run/.containerenv", "/run/systemd/container"].some(
            (f) => existsSync(f),
        ) || /microsoft/i.test(release());
    const profiles = isolated
        ? []
        : [
              ...(optional(() => native(pp, "list")) || "").matchAll(
                  /^\s*\*?\s*(performance|balanced|power-saver):/gm,
              ),
          ].map((m) => m[1]);
    const profile = profiles.length ? optional(() => native(pp, "get")) : null;
    const z = "/sys/module/zswap/parameters/enabled",
        compressed = sources.some((x) => x.includes("zram"))
            ? true
            : optional(() => existsSync(z) && read(z) !== "N");
    const psi = (name) =>
        optional(
            () =>
                +read("/proc/pressure/" + name).match(/some avg10=([\d.]+)/)[1],
        );
    const mb = (k) => Math.floor(mem[k] / 1024);
    return {
        energia: profiles.includes(profile) ? profile : null,
        perfis: profiles,
        tomada: acLinux(),
        isolado: isolated,
        ram_mib: mb("MemTotal"),
        disponivel_mib: mb("MemAvailable"),
        swap_mib: Math.floor((mem.SwapTotal - mem.SwapFree) / 1024),
        swap_total_mib: mb("SwapTotal"),
        swap_in_pag: +vm.match(/^pswpin (\d+)/m)[1],
        swap_out_pag: +vm.match(/^pswpout (\d+)/m)[1],
        pagina_bytes: optional(() => +native("/usr/bin/getconf", "PAGESIZE")),
        comprimida: compressed,
        somente_zram:
            sources.length > 0 &&
            sources.every((x) => /^\/dev\/zram\d+\s/.test(x)),
        suja_mib: mb("Dirty"),
        writeback_mib: mb("Writeback"),
        cache_mib: mb("Cached"),
        anonima_mib: mb("AnonPages"),
        slab_recuperavel_mib: mb("SReclaimable"),
        dirty_bytes: proc("vm.dirty_background_bytes"),
        dirty_ratio: proc("vm.dirty_ratio"),
        vfs_denom: proc("vm.vfs_cache_pressure_denom"),
        psi_io: psi("io"),
        psi_cpu: psi("cpu"),
        psi_ram: psi("memory"),
    };
}
export function macHighPower(capabilities) {
    const ac = capabilities
        ?.split(/Capabilities for AC Power:/)[1]
        ?.split(/Capabilities for /)[0];
    return /^\s*highpowermode\s*$/m.test(ac ?? "");
}
function mac() {
    const ac =
        native(pm, "-g", "custom")
            .split("AC Power:")[1]
            ?.split("UPS Power:")[0] || "";
    const mode = ac.match(/^\s*(powermode|lowpowermode)\s+([012])\s*$/m),
        vm = native("/usr/bin/vm_stat"),
        page = +vm.match(/page size of (\d+)/)[1];
    const pages = (k) => +vm.match(new RegExp("^" + k + ":\\s*(\\d+)", "m"))[1],
        mb = (k) => pageMiB(pages(k), page);
    const swap = native("/usr/sbin/sysctl", "-n", "vm.swapusage");
    function mib(k) {
        const [, v, u] = swap.match(
            new RegExp(k + "\\s*=\\s*([\\d.]+)([KMG])"),
        );
        return Math.round(+v * { K: 1 / 1024, M: 1, G: 1024 }[u]);
    }
    return {
        chave: mode?.[1] ?? null,
        alta_potencia:
            mode?.[1] === "powermode" &&
            macHighPower(optional(() => native(pm, "-g", "cap"))),
        energia: mode ? +mode[2] : null,
        tomada: native(pm, "-g", "batt").includes("'AC Power'"),
        ram_mib: macCtl("hw.memsize") / 1048576,
        livre_especulativa_mib: pageMiB(
            pages("Pages free") + pages("Pages speculative"),
            page,
        ),
        inativa_mib: mb("Pages inactive"),
        wired_mib: mb("Pages wired down"),
        anonima_mib: mb("Anonymous pages"),
        compressor_mib: mb("Pages occupied by compressor"),
        pressao_vm: optional(() =>
            macCtl("kern.memorystatus_vm_pressure_level"),
        ),
        swap_mib: mib("used"),
        swap_total_mib: mib("total"),
        pagina_bytes: page,
        swap_in_pag: pages("Swapins"),
        swap_out_pag: pages("Swapouts"),
        arquivos_abertos: optional(() => macCtl("kern.num_files")),
        maxfiles_proc: optional(() => macCtl("kern.maxfilesperproc")),
        cpu_fisicas: optional(() => macCtl("hw.physicalcpu")),
        cpu_performance: optional(() => macCtl("hw.perflevel0.physicalcpu")),
    };
}
const guid = /[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}/gi;
const active = () =>
    native(power, "/getactivescheme").match(guid)[0].toLowerCase();
export function cpuIndex(raw) {
    const values = raw.match(/0x[a-f\d]{8}\b/gi) || [];
    return values.length === 5 && Number(values[1]) === 100
        ? Number(values[3])
        : null;
}
function windows() {
    const energia = active(),
        perfis = native(power, "/list").toLowerCase().match(guid) || [];
    const data = JSON.parse(
        powershell(`
 Add-Type -AssemblyName System.Windows.Forms
 $ac=[string][System.Windows.Forms.SystemInformation]::PowerStatus.PowerLineStatus

    $m=Get-CimInstance Win32_PerfFormattedData_PerfOS_Memory
    $o=Get-CimInstance Win32_OperatingSystem
    $c=Get-CimInstance Win32_PerfFormattedData_PerfOS_Processor -Filter "Name='_Total'"
    $p=@(Get-CimInstance Win32_PageFileUsage)
    $compression=$null
    try { $compression=(Get-MMAgent -ErrorAction Stop).MemoryCompression } catch {}
    if ($null -eq $m -or $null -eq $o -or $null -eq $c) { throw "CIM" }
    [pscustomobject]@{
      tomada=if($ac -eq 'Online'){$true}elseif($ac -eq 'Offline'){$false}else{$null}
      cpu_pct=[int]$c.PercentProcessorTime
      compressao=$compression
      cache_mib=[int]($m.CacheBytes/1MB)
      pool_paginavel_mib=[int]($m.PoolPagedBytes/1MB)
      pool_nao_paginavel_mib=[int]($m.PoolNonpagedBytes/1MB)
      pagefile_automatico=(Get-CimInstance Win32_ComputerSystem).AutomaticManagedPagefile
      ram_mib=[int]($o.TotalVisibleMemorySize/1024)
      disponivel_mib=[int]$m.AvailableMBytes
      commit_mib=[int]($m.CommittedBytes/1MB)
      limite_commit_mib=[int]($m.CommitLimit/1MB)
      paginas_lidas_s=[long]$m.PagesInputPersec
      paginas_gravadas_s=[long]$m.PagesOutputPersec
      swap_mib=[int](($p | Measure-Object CurrentUsage -Sum).Sum)
      swap_total_mib=[int](($p | Measure-Object AllocatedBaseSize -Sum).Sum)
    } | ConvertTo-Json -Compress

 `),
    );
    return {
        ...data,
        energia,
        perfis,
        cpu_max_ac: optional(() =>
            cpuIndex(
                native(
                    power,
                    "/query",
                    energia,
                    "SUB_PROCESSOR",
                    "PROCTHROTTLEMAX",
                ),
            ),
        ),
    };
}
export async function snapshot() {
    const s = so === "windows" ? windows() : so === "linux" ? linux() : mac();
    if (so !== "windows") {
        s.cpu_pct = await unixCPU();
        for (const [key, name] of Object.entries(sysctls[so]))
            s[key] = so === "linux" ? proc(name) : optional(() => macCtl(name));
        const limits = native("/bin/sh", "-c", "ulimit -Sn; ulimit -Hn")
            .split(/\s+/)
            .map((x) => (x === "unlimited" ? -1 : +x));
        [s.nofile_soft, s.nofile_hard] = limits;
    }
    check(Number.isFinite(s.cpu_pct) && s.ram_mib > 0, "Coleta incompleta.");
    return {
        so,
        cpu_logicas: cpus().length,
        ...s,
        instante: Math.floor(Date.now() / 1000),
    };
}
function median(a) {
    a.sort((x, y) => x - y);
    return (a[Math.floor(a.length / 2)] + a[Math.ceil(a.length / 2) - 1]) / 2;
}
function probe() {
    const block = Buffer.alloc(1048576),
        a = [];
    for (let j = 0; j < 5; j++) {
        const t = performance.now();
        for (let i = 0; i < 64; i++)
            createHash("sha256").update(block).digest();
        a.push(64000 / (performance.now() - t));
    }
    return +median(a).toFixed(1);
}
export async function sample(seconds = 0) {
    const first = await snapshot();
    let s = first;
    const cpu = [s.cpu_pct],
        end = Date.now() + seconds * 1000;
    while (Date.now() < end) {
        await sleep(Math.min(2000, end - Date.now()));
        s = await snapshot();
        cpu.push(s.cpu_pct);
    }
    if (seconds) {
        s.janela_s = Math.max(1, s.instante - first.instante);
        s.amostras = cpu.length;
        s.cpu_pct = +median(cpu).toFixed(1);
        for (const k of ["swap_in_pag", "swap_out_pag"])
            if (k in s)
                s[k + "_s"] = +((s[k] - first[k]) / s.janela_s).toFixed(1);
    }
    s.sha256_mib_s = probe();
    return s;
}
export function change(k, v, s) {
    if (Object.hasOwn(sysctls[so], k)) {
        check(Number.isSafeInteger(v), "Inteiro obrigatório");
        return native(
            "/usr/bin/sudo",
            "-n",
            "/usr/sbin/sysctl",
            "-w",
            sysctls[so][k] + "=" + v,
        );
    }
    if (k === "energia") {
        if (so === "macos") {
            check(
                ["powermode", "lowpowermode"].includes(s.chave) &&
                    ([0, 1].includes(v) ||
                        (v === 2 &&
                            s.chave === "powermode" &&
                            s.alta_potencia === true &&
                            s.tomada === true)),
                "Modo inválido",
            );
            return native("/usr/bin/sudo", "-n", pm, "-c", s.chave, String(v));
        }
        if (so === "linux") {
            check(
                ["balanced", "performance", "power-saver"].includes(v),
                "Perfil inválido",
            );
            return native(pp, "set", v);
        }
        check([saver, balanced, fast].includes(v), "Plano desconhecido");
        return native(power, "/setactive", v);
    }
    check(so === "windows", "Ação desconhecida");
    if (k === "cpu_max_ac") {
        check(
            [balanced, fast].includes(s.energia) &&
                Number.isInteger(v) &&
                v >= 80 &&
                v <= 100,
            "Teto inválido",
        );
        native(
            power,
            "/setacvalueindex",
            s.energia,
            "SUB_PROCESSOR",
            "PROCTHROTTLEMAX",
            String(v),
        );
        check(active() === s.energia, "Plano de energia alterado");
        return native(power, "/setactive", s.energia);
    }
    if (k === "compressao")
        return powershell(
            v
                ? "Enable-MMAgent -MemoryCompression"
                : "Disable-MMAgent -MemoryCompression",
        );
    throw new Error("Ação não autorizada");
}
export function restart() {
    if (so === "windows") native(join(win, "shutdown.exe"), "/r", "/t", "0");
    else if (so === "linux") native("/usr/bin/systemctl", "reboot");
    else native("/usr/bin/sudo", "-n", "/sbin/shutdown", "-r", "now");
}
export function shell(env, quiet, nofile) {
    let cmd =
        so === "windows"
            ? [ps, "-NoLogo", "-NoProfile"]
            : so === "macos"
              ? ["/bin/zsh", "-f"]
              : ["/bin/bash", "--noprofile", "--norc"];
    if (quiet) {
        if (so === "windows")
            cmd.push(
                "-NoExit",
                "-Command",
                "[Diagnostics.Process]::GetCurrentProcess().PriorityClass='BelowNormal'",
            );
        else
            cmd =
                so === "macos"
                    ? ["/usr/sbin/taskpolicy", "-c", "utility", ...cmd]
                    : ["/usr/bin/nice", "-n", "5", ...cmd];
    }
    if (nofile)
        cmd = [
            "/bin/sh",
            "-c",
            'ulimit -Sn "$1" || exit 1; shift; exec "$@"',
            "session",
            String(nofile),
            ...cmd,
        ];
    return spawnSync(cmd[0], cmd.slice(1), { stdio: "inherit", env }).status;
}
