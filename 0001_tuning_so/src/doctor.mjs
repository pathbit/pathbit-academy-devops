import { spawnSync } from "node:child_process";
import {
    accessSync,
    constants,
    existsSync,
    lstatSync,
    readFileSync,
    realpathSync,
} from "node:fs";
import { join } from "node:path";
import { isDeepStrictEqual } from "node:util";
import { check, so } from "./system.mjs";
import { configure, skills } from "./claude.mjs";
import {
    aliases,
    roles,
    hasProviderFile,
    goAccess,
    providerSource,
    restartBlocked,
    remoteSession,
} from "./provider.mjs";

const root = join(import.meta.dirname, "..");
function cli(command, args, hint) {
    const env = Object.fromEntries(
        Object.entries(process.env).filter(
            ([k]) => !/^ANTHROPIC_|^OPENCODE_|^CLAUDE_|^NODE_OPTIONS$/i.test(k),
        ),
    );
    env.CLAUDE_CODE_DISABLE_NONESSENTIAL_TRAFFIC = "1";
    const r = spawnSync(command, args, {
        cwd: root,
        env,
        encoding: "utf8",
        timeout: 30000,
        windowsHide: true,
    });
    check(r.status === 0, hint);
    return r.stdout.trim();
}
function readLocal(name) {
    const f = join(root, name);
    check(
        existsSync(f) && realpathSync(f) === f && lstatSync(f).isFile(),
        "Confira " + name + " na pasta do laboratório.",
    );
    return readFileSync(f, "utf8");
}
export async function doctor({ local, "go-access": access }) {
    console.log("Verificação local · " + so + " · Node " + process.version);
    const git = cli("git", ["--version"], "Instale Git e confira o PATH.");
    const claude = cli(
        "claude",
        ["--version"],
        "Instale o Claude Code CLI e confira o PATH.",
    );
    console.log(git + " · " + claude);
    const file = ".claude/settings.local.json";
    check(existsSync(join(root, file)), "Execute node src/tuning.mjs init.");
    const cfg = configure({ mode: local ? "validate" : "doctor" });
    check(
        isDeepStrictEqual(JSON.parse(readLocal(file)), cfg.settings),
        "Perfil desatualizado. Rode init com o provedor escolhido.",
    );
    for (const f of [
        "CLAUDE.md",
        ".claude/workflows/tuning-review.js",
        "src/bridge.mjs",
        "src/validate.mjs",
        ".claude/skills/tuning/SKILL.md",
        ".claude/skills/tuning-" + so + "/SKILL.md",
    ])
        check(readLocal(f).trim(), "Arquivo vazio · " + f);
    check(skills(so).trim(), "Skill ausente.");
    const runs = join(root, ".runs");
    if (lstatSync(runs, { throwIfNoEntry: false }))
        check(
            lstatSync(runs).isDirectory() && realpathSync(runs) === runs,
            "Confira a pasta .runs.",
        );
    accessSync(existsSync(runs) ? runs : root, constants.W_OK);
    check(
        !lstatSync(join(runs, "escrita.lock"), { throwIfNoEntry: false }),
        "Escrita bloqueada. Confira escrita.lock com node src/tuning.mjs recover e leia o último relatório.",
    );
    if (existsSync(join(root, "..", ".git"))) {
        for (const f of [file, ".runs/relatorio", ".claude/provider.local.env"])
            cli(
                "git",
                ["check-ignore", "-q", f],
                "Confira o .gitignore e o índice para " + f + ".",
            );
    }
    console.log(
        remoteSession() || restartBlocked()
            ? "TUNING_NO_REBOOT=1 · reinício bloqueado"
            : "TUNING_NO_REBOOT=0 · confirmação humana obrigatória",
    );
    console.log(
        "Permissões do Claude Code · " +
            cfg.settings.permissions.defaultMode +
            " · ferramentas limitadas ao modo escolhido",
    );
    console.log("Perfil · " + cfg.provider + " · " + cfg.model);
    if (cfg.provider !== "claude") {
        console.log(
            "Modelos · " +
                aliases
                    .map((k, i) => roles[i] + "=" + cfg.settings.env[k])
                    .join(" · "),
        );
        console.log(
            "Configuração · " +
                (hasProviderFile() ? "arquivo privado" : "terminal"),
        );
    }
    if (access) {
        check(
            cfg.provider === "go",
            "Selecione o perfil OpenCode Go com config e init.",
        );
        console.log(await goAccess(providerSource()));
    }
    if (!local) {
        if (cfg.provider === "claude") {
            const hint =
                "Confira a assinatura com claude auth status e faça claude auth login se necessário.";
            const raw = cli("claude", ["auth", "status", "--json"], hint);
            let account;
            try {
                account = JSON.parse(raw);
            } catch {
                throw Error(hint);
            }
            check(
                account.loggedIn === true && account.authMethod === "claude.ai",
                hint,
            );
        }
    }
    if (remoteSession())
        console.log(
            "Sessão remota · apply e rollback permitidos · reinício bloqueado mesmo com TUNING_NO_REBOOT=0.",
        );
    console.log(
        local
            ? "Pronto para diagnóstico local."
            : access
              ? "Verificação da conta concluída."
              : "Pronto para simular com plan. Autenticação remota e cota não testadas.",
    );
    console.log("Nenhuma inferência solicitada. Nenhum ajuste aplicado.");
    if (!local)
        console.log(
            "No primeiro uso ou após atualizar, teste a instalação com node src/validate.mjs (opcional). Depois, rode node src/tuning.mjs plan --seconds 30.",
        );
}
