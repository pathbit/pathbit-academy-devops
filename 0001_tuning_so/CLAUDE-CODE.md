# Como executar com Claude Code

[Voltar ao laboratório](README.md) · [Artigo e Show-Me-The-Code](article/ARTICLE.md#show-me-the-code)

Este guia usa **Node.js 24 ou superior, Git e Claude Code CLI** no Windows, Linux e macOS. O terminal executa o binário nativo `claude`. O Claude Desktop não participa. A versão de referência é a 2.1.339. O suporte a workflows e o formato dos eventos variam entre versões e provedores.

## 1. Entre no módulo

No primeiro acesso, siga as [instruções de clone](README.md). Em Bash ou Zsh, execute:

```bash
cd "$HOME/devops/os-tuning/0001_tuning_so"
export TUNING_NO_REBOOT=1
```

No PowerShell do Windows, execute:

```powershell
Set-Location "$HOME\devops\os-tuning\0001_tuning_so"
$env:TUNING_NO_REBOOT = '1'
```

Confira os três executáveis no terminal do usuário comum.

```bash
node --version
git --version
claude --version
```

## 2. Escolha a rota

> [!IMPORTANT]
> O OpenCode Go é uma opção para controlar o custo por rodada. A sua assinatura compatível do Claude Code também pode ser usada. Verifique as cotas e as regras de tratamento dos dados da sua organização.

| Escolha | Perfil do projeto | Comando |
| --- | --- | --- |
| OpenCode Go | [settingsoc.json](.claude/settingsoc.json) | `node src/tuning.mjs init --provider go` |
| Assinatura do Claude | [settings-claude.json](.claude/settings-claude.json) | `node src/tuning.mjs init --provider claude` |

O Claude Code reconhece **`.claude/settings.local.json`**. Os nomes acima são os modelos de configuração publicados pelo laboratório. O comando `init` confere o perfil e gera o arquivo local. Versões anteriores reconhecidas são migradas. Se o arquivo tiver edições próprias, o processo para antes de substituí-lo.

Use um clone dedicado. A validação, a equipe e o workflow recusam um segundo perfil em `.claude/settings.json` na pasta do artigo. O laboratório também preserva um `settings.local.json` personalizado e recusa links para outro arquivo. Se houver conflito, use um clone novo e mantenha as configurações existentes intactas.

O perfil Go aponta DeepSeek para a análise principal e para o alias Haiku, GLM para Sonnet, Qwen para Opus e Kimi para os subagentes. Para mudar o principal, use por exemplo `node src/tuning.mjs init --provider go --model glm-5.4`.

Para usar o Go, carregue a chave no terminal. No Bash ou Zsh, digite:

```bash
printf 'Chave OpenCode · '
read -rs OPENCODE_API_KEY
printf '\n'
export OPENCODE_API_KEY
```

No Windows, digite:

```powershell
$segredo = Read-Host 'Chave OpenCode' -AsSecureString
$env:OPENCODE_API_KEY = [System.Net.NetworkCredential]::new('', $segredo).Password
$segredo.Dispose()
```

Para a assinatura própria, use `claude auth status` e, se precisar, `claude auth login`. O perfil da assinatura não define os aliases externos.

**Inicie o Claude pelo lançador Node.js.** Abrir apenas `claude` na pasta não injeta a rota Go, as medições, os dois revisores nem o servidor MCP do laboratório. A URL e a autenticação do Go entram somente no processo iniciado pelo lançador. Os segredos ficam fora dos JSONs publicados.

## 3. Escolha o modo de execução

| Ação no terminal | O que o Claude recebe | Resultado |
| --- | --- | --- |
| `node src/tuning.mjs plan --deep` | Meta em `-p`, especialidade do SO, Agent e MCP | Simulação. Pode dispensar revisão quando não há candidatos. |
| `node src/tuning.mjs teams` | Comando `/tuning`, skills, mensagens, tarefas, agentes e MCP | Revisão interativa com pareceres cruzados. |
| `node src/tuning.mjs workflow` | Comando `/tuning-review` e somente a ferramenta Workflow | Duas revisões paralelas do mesmo diagnóstico. |
| `node src/tuning.mjs plan --deep --solo` | Dados agregados e nenhuma ferramenta | Decisão individual. |
| `node src/tuning.mjs plan --deep --local` | O cliente não é iniciado | Simulação das regras locais. |

Em uma sessão de equipe, o CLI pode pedir confirmação de confiança no projeto. Confira o caminho e as permissões. Aguarde os dois pareceres, as confirmações cruzadas e a validação. Saia com `/exit` para o lançador completar o relatório. O modo Go usa um diretório de cliente separado por execução, por isso o onboarding pode reaparecer.

A [skill principal](.claude/skills/tuning/SKILL.md) escolhe `/tuning-windows`, `/tuning-linux` ou `/tuning-macos` a partir da coleta. O líder usa `Agent` para nomear `os-cpu` e `os-retorno` e `SendMessage` para cruzar os pareceres. Os revisores são definidos por `--agents` no [lançador](src/claude.mjs). As ferramentas de tarefas ficam disponíveis no modo de equipe. O uso delas depende da execução.

O [workflow salvo](.claude/workflows/tuning-review.js) chama dois agentes e reúne as avaliações de desempenho e reversão. O arquivo usa o formato JavaScript do runtime de workflows do Claude Code. O Node.js executa os arquivos `.mjs` do laboratório. O perfil permite apenas `Workflow(tuning-review)` e limita a concorrência a dois. Consulte [Workflows](https://code.claude.com/docs/en/workflows), [Agent Teams](https://code.claude.com/docs/en/agent-teams) e [OpenCode Go](https://opencode.ai/docs/console/harnesses/claude-code/).

## 4. Valide antes de aplicar

```bash
node src/validate.mjs
node src/validate.mjs --live
```

A primeira linha confere os executáveis, o perfil ativo, os dois presets e os testes automatizados. A segunda usa a conta selecionada e consome cota. Ela envia um cenário Linux sintético mesmo no Windows e no Mac, para testar delegação com um candidato previsível sem alterar a máquina. Exige diagnóstico pelo MCP, subagente concluído, decisão conferida e workflow com dois revisores concluídos. O verificador rejeita uma resposta que apenas diz que o trabalho foi feito.

Para conferir uma equipe recém-encerrada no Go, substitua o ID fictício abaixo pelo exibido pelo comando `teams`.

```bash
node src/validate.mjs --team 20000101T130000Z-b2c3d4e5
```

A opção `--team` usa os eventos locais do Go neste computador. Verifica a skill do sistema, os dois colegas, as mensagens de ida e volta e as ferramentas MCP. O modo de assinatura usa o histórico normal do cliente. O validador não procura dados no perfil pessoal. Se faltarem os eventos ou o formato for incompatível, a validação fica incompleta. Combine `--live --team ID` para conferir os dois fluxos em uma rodada.

O terminal imprime o caminho de `.runs/validacao-…/VALIDACAO.md`. Código de saída zero cobre as verificações solicitadas. Etapas omitidas aparecem no relatório. Se houver erro, confira a versão, a chave, o modelo, a cota e as políticas da organização. Mantenha as restrições de segurança.

### O que comprova a execução?

| Caminho | Evidência exigida |
| --- | --- |
| `plan` ou `apply` assistido | O MCP entregou o diagnóstico. Quando há candidatos, `tuning-rollback` concluiu a revisão. O MCP validou a mesma decisão que o líder devolveu. |
| `teams` com Go | O histórico da sessão contém a skill do SO, chamadas MCP concluídas, os dois colegas e mensagens nos dois sentidos. Cada colega respondeu ao líder pelo menos duas vezes. A saída por `/exit` antes da conclusão pode deixar a revisão incompleta. |
| `workflow` | O CLI iniciou `tuning-review`, registrou dois revisores distintos com as funções esperadas e emitiu a conclusão da tarefa. |
| `--solo` e `--local` | Esses modos dispensam os revisores. O primeiro consulta o modelo sem ferramentas. O segundo usa as regras do Node.js na própria máquina. |

As evidências mostram quais chamadas terminaram. Leia o conteúdo dos pareceres antes de decidir se o diagnóstico faz sentido para a carga. Uma resposta do provedor pode chegar com sucesso e ainda ser inválida. Se o plano falhar, repita `plan` e confira o relatório. Uma recusa de revisão nunca aciona `--local` automaticamente.

## 5. Separe a revisão da alteração

Nenhum comando de validação aplica parâmetros do sistema. Para alterar o host, consulte o [procedimento de aplicação, verificação e rollback](README.md). O executor usa `dontAsk` e restringe as ferramentas a cada modo. Shell, PowerShell, leitura e edição de arquivos e acesso à web estão negados ao modelo. O bypass é exclusivo do modo individual sem ferramentas. Para desligá-lo também ali, defina `TUNING_PERMISSION_MODE=dontAsk`.

Ao encerrar, use `unset OPENCODE_API_KEY` no Bash ou Zsh, ou `$env:OPENCODE_API_KEY = $null` no PowerShell. Mantenha os relatórios e os históricos do cliente fora do Git.
