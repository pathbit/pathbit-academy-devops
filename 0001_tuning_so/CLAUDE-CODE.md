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

## 2. Escolha como autenticar o Claude Code

Em um clone novo, `node src/tuning.mjs init` seleciona a assinatura do Claude Code. Se ainda não entrou na conta, execute `claude auth login`. Para configurar outra API, siga a seção opcional abaixo e depois confira o perfil.

**Antes de fazer o tuning, rode o diagnóstico do projeto.**

```bash
node src/tuning.mjs doctor
```

O `doctor` verifica o sistema, Node.js, Git, Claude Code, permissões do perfil, skills, MCP, workflow, diretório de relatórios e trava de escrita. No clone Git, também confere se as configurações privadas estão ignoradas. Com a assinatura, consulta `claude auth status --json` e não imprime seus dados pessoais. Com API, verifica a URL, a presença da credencial e o mapa de modelos. Uma pendência devolve código diferente de zero. Corrija o item indicado e repita o comando.

A mensagem `Pronto para simular com plan` confirma a preparação local. A validade da credencial no servidor, o saldo e o acesso efetivo aos modelos só podem ser confirmados durante uma chamada real. Se você quer apenas medir a máquina, use `doctor --local` para dispensar a conferência da conta.

> [!NOTE]
> **Até aqui nenhuma solicitação de inferência foi enviada.** `init`, `doctor`, `validate.mjs` sem `--live`, `audit` e `plan --local` funcionam sem chamar modelos. `plan` e `apply` com IA, `teams`, `workflow` e `validate.mjs --live` podem consumir cota.

### API externa opcional

Se você já usa sua assinatura, pule esta configuração. Para uma API compatível com Messages da Anthropic, configure o provedor **uma vez por clone**. Usamos o [OpenCode Go](https://opencode.ai/docs/console/go/) como exemplo para controlar o custo de consultas recorrentes. Os preços, a disponibilidade e a política de dados dependem do serviço escolhido.

#### 1. Crie o arquivo particular

Na pasta `0001_tuning_so`, copie o [modelo de configuração](.claude/provider.env.example). Os comandos preservam o conteúdo de um arquivo existente.

**Linux e macOS · Bash ou Zsh**

```bash
(umask 077 && cp -n .claude/provider.env.example .claude/provider.local.env)
chmod 600 .claude/provider.local.env
```

**Windows · PowerShell**

```powershell
if (-not (Test-Path .claude/provider.local.env)) {
    Copy-Item .claude/provider.env.example .claude/provider.local.env
}
```

Edite `.claude/provider.local.env` em um editor de texto. No Windows, salve em UTF-8 e restrinja a leitura à sua conta. Preencha o endereço e a credencial do mesmo provedor.

```dotenv
ANTHROPIC_BASE_URL=https://opencode.ai/inference/go/anthropic
ANTHROPIC_API_KEY=
ANTHROPIC_AUTH_TOKEN=
ANTHROPIC_MODELS=
```

| Campo | Como preencher |
| --- | --- |
| `ANTHROPIC_BASE_URL` | URL base HTTPS, sem credenciais, parâmetros ou `/v1/messages`. O cliente acrescenta o caminho da API. |
| `ANTHROPIC_API_KEY` | Chave do serviço para autenticação por `x-api-key`. No exemplo OpenCode, pode informar a chave aqui. |
| `ANTHROPIC_AUTH_TOKEN` | Token Bearer sem o prefixo `Bearer`. Se os dois campos estiverem preenchidos, o token tem prioridade. Só uma credencial é enviada. |
| `ANTHROPIC_MODELS` | Deixe vazio no OpenCode. Para outra API, use de um a quatro IDs separados por vírgula, do mais poderoso ao mais econômico. |

O laboratório identifica o [OpenCode](https://opencode.ai/docs/console/harnesses/claude-code/) pelas URLs oficiais `https://opencode.ai/inference/go/anthropic` e `https://opencode.ai/inference/anthropic`. Nos dois casos usa o preset publicado e envia a credencial como `ANTHROPIC_AUTH_TOKEN` ao Claude Code. Confira se seu plano oferece esses modelos.

> [!CAUTION]
> O arquivo local contém o segredo em texto simples. O Git o ignora. Exclua-o também de pacotes manuais, backups compartilhados e capturas de tela. Para usar um gerenciador de segredos, dispense o arquivo, injete as variáveis no terminal e rode `node src/tuning.mjs init --provider api`. O arquivo local tem precedência integral sobre o terminal. A URL de uma origem nunca é combinada com a chave da outra.

#### 2. Confira a ordem dos modelos

Considere `A` o modelo mais poderoso da lista. A ordem é sua escolha. O laboratório não faz consultas de preço ou desempenho para classificar os modelos.

| Lista | Fable | Opus | Sonnet | Haiku |
| --- | --- | --- | --- | --- |
| `A,B,C,D` | A | B | C | D |
| `A,B,C` | A | A | C | C |
| `A,B` | A | A | B | B |
| `A` | A | A | A | A |

Com três IDs, o intermediário fica fora dos quatro aliases. Em uma API genérica, o primeiro modelo lidera a análise e o modelo de Sonnet atende os subagentes. Também é possível passar a lista na inicialização, por exemplo `node src/tuning.mjs init --provider api --models "A,B,C,D"`. Substitua as letras pelos IDs reais. Escolha uma única fonte para a lista. O lançador grava o mapeamento em `.claude/settings.local.json` usando os [aliases do Claude Code](https://code.claude.com/docs/en/model-config). A URL e as credenciais ficam fora desse JSON.

#### 3. Prepare o perfil e confira o resultado

Com o arquivo preenchido, execute na pasta do laboratório.

```bash
node src/tuning.mjs init
node src/tuning.mjs doctor
```

No perfil externo, o `doctor` mostra os quatro aliases. Nas próximas execuções, o lançador lê o arquivo automaticamente. Depois de editar a URL ou a lista, repita `init` e `doctor`. Se faltar a credencial, a análise para sem trocar de conta. Para voltar à assinatura, use `node src/tuning.mjs init --provider claude`. Essa escolha vale até uma nova inicialização. Enquanto o arquivo externo existir, `init` sem opções voltará a selecioná-lo.

O [perfil padrão](.claude/settings-claude.json) preserva o login do Claude Code. O perfil da API genérica acrescenta `TUNING_PROVIDER=api` às opções locais. O [exemplo Go](.claude/settingsoc.json) seleciona DeepSeek para a análise inicial, GLM para Sonnet, Qwen para Opus e Kimi para subagentes. Consulte a [tabela de modelos do exemplo](article/ARTICLE.md#como-escolhemos-os-modelos-no-exemplo).

Use um clone dedicado. A validação, a equipe e o workflow recusam um segundo perfil em `.claude/settings.json` na pasta do artigo. O laboratório também preserva um `settings.local.json` personalizado e recusa links para outro arquivo. Se houver conflito, use um clone novo e mantenha as configurações existentes intactas.

**Inicie a análise pelo lançador Node.js.** Ele prepara as medições, os revisores e o servidor MCP de acordo com o modo escolhido.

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
```

**Execução opcional com modelos e consumo de cota**

```bash
node src/validate.mjs --live
```

O primeiro comando confere os executáveis, o perfil ativo, os dois presets e os testes automatizados. O segundo usa a conta selecionada e consome cota. Ele envia um cenário Linux sintético mesmo no Windows e no Mac, para testar delegação com um candidato previsível sem alterar a máquina. Exige diagnóstico pelo MCP, subagente concluído, decisão conferida e workflow com dois revisores concluídos. O verificador rejeita uma resposta que apenas diz que o trabalho foi feito.

Para conferir uma equipe recém-encerrada com a API externa, substitua o ID fictício abaixo pelo exibido pelo comando `teams`.

```bash
node src/validate.mjs --team 20000101T130000Z-b2c3d4e5
```

A opção `--team` usa os eventos locais do perfil externo neste computador. Verifica a skill do sistema, os dois colegas, as mensagens de ida e volta e as ferramentas MCP. O modo de assinatura usa o histórico normal do cliente. O validador não procura dados no perfil pessoal. Se faltarem os eventos ou o formato for incompatível, a validação fica incompleta. Combine `--live --team ID` para conferir os dois fluxos em uma rodada.

O terminal imprime o caminho de `.runs/validacao-…/VALIDACAO.md`. Código de saída zero cobre as verificações solicitadas. Etapas omitidas aparecem no relatório. Se houver erro, confira a versão, a chave, o modelo, a cota e as políticas da organização. Mantenha as restrições de segurança.

### O que comprova a execução?

| Caminho | Evidência exigida |
| --- | --- |
| `plan` ou `apply` assistido | O MCP entregou o diagnóstico. Quando há candidatos, `tuning-rollback` concluiu a revisão. O MCP validou a mesma decisão que o líder devolveu. |
| `teams` com API externa | O histórico da sessão contém a skill do SO, chamadas MCP concluídas, os dois colegas e mensagens nos dois sentidos. Cada colega respondeu ao líder pelo menos duas vezes. A saída por `/exit` antes da conclusão pode deixar a revisão incompleta. |
| `workflow` | O CLI iniciou `tuning-review`, registrou dois revisores distintos com as funções esperadas e emitiu a conclusão da tarefa. |
| `--solo` e `--local` | Esses modos dispensam os revisores. O primeiro consulta o modelo sem ferramentas. O segundo usa as regras do Node.js na própria máquina. |

As evidências mostram quais chamadas terminaram. Leia o conteúdo dos pareceres antes de decidir se o diagnóstico faz sentido para a carga. Uma resposta do provedor pode chegar com sucesso e ainda ser inválida. Se o plano falhar, repita `plan` e confira o relatório. Uma recusa de revisão nunca aciona `--local` automaticamente.

## 5. Separe a revisão da alteração

Nenhum comando de validação aplica parâmetros do sistema. Para alterar o host, consulte o [procedimento de aplicação, verificação e rollback](README.md). O executor usa `dontAsk` e restringe as ferramentas a cada modo. Shell, PowerShell, leitura e edição de arquivos e acesso à web estão negados ao modelo. O bypass é exclusivo do modo individual sem ferramentas. Para desligá-lo também ali, defina `TUNING_PERMISSION_MODE=dontAsk`.

Se forneceu credenciais no terminal, feche essa sessão ao terminar. Mantenha os relatórios e os históricos do cliente fora do Git.
