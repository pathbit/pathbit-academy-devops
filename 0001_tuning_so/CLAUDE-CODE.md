# Como executar com Claude Code

[Voltar ao laboratório](README.md) · [Artigo e Show-Me-The-Code](article/ARTICLE.md#show-me-the-code)

Este guia usa **Node.js 24 ou superior, Git e Claude Code CLI** no Windows, Linux e macOS. O terminal executa o binário nativo `claude`. O Claude Desktop não participa. A versão de referência é a 2.1.339. O suporte a workflows e o formato dos eventos variam entre versões e provedores.

## 1. Entre no módulo

No primeiro acesso, siga as [instruções de clone](README.md). Em Bash ou Zsh, execute:

```bash
cd "$HOME/devops/os-tuning/0001_tuning_so"
```

No PowerShell do Windows, execute:

```powershell
Set-Location "$HOME\devops\os-tuning\0001_tuning_so"
```

Confira os três executáveis no terminal do usuário comum.

```bash
node --version
git --version
claude --version
```

## 2. Prepare os arquivos, configure a conta e valide

```bash
node src/tuning.mjs setup
```

O comando `node src/tuning.mjs setup` cria os arquivos que faltam e preserva os existentes. Você pode repeti-lo no Windows, Linux e macOS. Em um clone novo, ele prepara `.claude/settings.local.json` com os padrões da assinatura e um [arquivo de configuração](.claude/provider.env.example) editável em `.claude/provider.local.env`. No Linux e no macOS, os novos arquivos têm permissão `600`.

**Vai usar a sua assinatura do Claude Code?** Em um clone novo, o `setup` já deixa a conta pronta para essa opção. Se ainda não fez login, use `claude auth login`. Pule a seção de API e siga para a validação. Se já configurou uma API neste clone, use `node src/tuning.mjs init --provider claude` no lugar do `init` simples.

O valor padrão `TUNING_NO_REBOOT=1` bloqueia tanto a pergunta quanto o reinício pelo laboratório. Vale também quando o campo está ausente.

#### API externa opcional

Os comandos abaixo funcionam no **PowerShell do Windows, Bash do Linux e Zsh do macOS**. Os comandos `config` e `configure` são equivalentes. Ambos atualizam `.claude/provider.local.env` na pasta do artigo. Depois, rode `init` para preparar o perfil do Claude Code. A cada execução com API, o lançador relê a credencial desse arquivo. Você pode fechar o terminal e continuar em outra sessão sem exportar a chave ou o token.

**Exemplo com [OpenCode Go](https://opencode.ai/docs/console/go/)**

Usamos esse serviço como exemplo para controlar o custo das consultas. Confira o plano e a política de dados antes de enviar informações da máquina. Para configurar a URL e selecionar automaticamente os modelos do OpenCode Go, execute uma vez por clone.

```sh
node src/tuning.mjs config --opencode --apikey
```

Confira o domínio exibido, cole a chave e pressione **Enter**. É normal que nenhum caractere apareça. Use **Ctrl+C** para cancelar. A chave fica fora do comando e do histórico do shell.

**Exemplo com outra API compatível com Messages da Anthropic**

Substitua a URL e os IDs abaixo. Liste de um a quatro modelos, do mais inteligente ao menos inteligente. Escolha **uma** das duas opções de autenticação oferecidas pelo provedor. O terminal pede o valor em seguida.

**Chave de API** — `--apikey` grava `ANTHROPIC_API_KEY` e limpa `ANTHROPIC_AUTH_TOKEN`.

```sh
node src/tuning.mjs config --url "https://gateway.example.org/anthropic" --models "A,B,C,D" --apikey
```

**Token Bearer** — `--token` grava `ANTHROPIC_AUTH_TOKEN` e limpa `ANTHROPIC_API_KEY`. Cole o token sem o prefixo `Bearer`.

```sh
node src/tuning.mjs config --url "https://gateway.example.org/anthropic" --models "A,B,C,D" --token
```

Ao usar `--opencode` ou `--url`, informe exatamente uma opção de credencial, `--apikey` ou `--token`. Se você passar as duas ou omitir ambas, o comando encerra sem alterar o arquivo. Ao informar uma URL, o comando pede uma nova credencial.

#### Como atualizar só o que mudou

| O que você quer fazer | Comando |
| --- | --- |
| Substituir a chave e limpar o token | `node src/tuning.mjs config --apikey` |
| Substituir o token e limpar a chave | `node src/tuning.mjs config --token` |
| Trocar os modelos de uma API genérica e manter a credencial | `node src/tuning.mjs config --models "A,B"` |
| Bloquear o reinício | `node src/tuning.mjs config --no-reboot 1` |
| Permitir a pergunta no fim, ainda com confirmação obrigatória | `node src/tuning.mjs config --no-reboot 0` |
| Gravar o perfil de API do ambiente sem perguntas | `node src/tuning.mjs config --from-env` |
| Consultar a ajuda | `node src/tuning.mjs config --help` |

Para automatizar, injete no ambiente do processo `ANTHROPIC_BASE_URL` e uma das credenciais abaixo. Inclua `ANTHROPIC_MODELS` para provedores sem preset. O `config --from-env` grava esse conjunto no arquivo e só altera `TUNING_NO_REBOOT` se a variável estiver definida. Para manter a credencial apenas no ambiente, pule o `config`, deixe os campos de API do arquivo vazios e use `init --provider api` na validação.

#### O que fica no arquivo local

Exemplo do OpenCode Go com a chave omitida. O comando já preenche esses campos.

```dotenv
TUNING_NO_REBOOT=1
ANTHROPIC_BASE_URL=https://opencode.ai/inference/go/anthropic
ANTHROPIC_API_KEY=
ANTHROPIC_AUTH_TOKEN=
ANTHROPIC_MODELS=
```

| Campo | Como preencher |
| --- | --- |
| `TUNING_NO_REBOOT` | O padrão `1` mantém a máquina ligada. O valor `0` permite perguntar no fim de uma aplicação concluída. |
| `ANTHROPIC_BASE_URL` | URL base HTTPS, sem credenciais, parâmetros ou `/v1/messages`. O cliente acrescenta o caminho da API. |
| `ANTHROPIC_API_KEY` | Chave do serviço para autenticação por `x-api-key`. No exemplo OpenCode, pode informar a chave aqui. |
| `ANTHROPIC_AUTH_TOKEN` | Token Bearer sem o prefixo `Bearer`. Se os dois campos estiverem preenchidos, o token tem prioridade. Só uma credencial é enviada. |
| `ANTHROPIC_MODELS` | Deixe vazio no OpenCode. Para outra API, use de um a quatro IDs separados por vírgula, do mais inteligente ao menos inteligente. |

O laboratório identifica o [OpenCode](https://opencode.ai/docs/console/harnesses/claude-code/) pelas URLs oficiais `https://opencode.ai/inference/go/anthropic` e `https://opencode.ai/inference/anthropic`. Nos dois casos usa o preset publicado e envia a credencial como `ANTHROPIC_AUTH_TOKEN` ao Claude Code. Confira se seu plano oferece esses modelos.

> [!CAUTION]
> O arquivo local contém o segredo em texto simples. O Git o ignora. Exclua-o também de pacotes manuais, backups compartilhados e capturas de tela. No Windows, restrinja o acesso ao arquivo à sua conta. Evite usar echo ou sed com uma chave literal, pois ela pode ficar no histórico do terminal. A configuração de API preenchida no arquivo tem precedência integral sobre o terminal. A URL de uma origem nunca é combinada com a chave da outra.

#### Confira a ordem dos modelos

**Liste os modelos do mais inteligente ao menos inteligente para a sua tarefa.** O primeiro assume Fable, seguido por Opus, Sonnet e Haiku. O executor respeita a ordem informada. Não usa preço, ordem alfabética ou testes remotos para reclassificar os modelos.

| Lista | Fable | Opus | Sonnet | Haiku |
| --- | --- | --- | --- | --- |
| `A,B,C,D` | A | B | C | D |
| `A,B,C` | A | A | C | C |
| `A,B` | A | A | B | B |
| `A` | A | A | A | A |

Com três IDs, o intermediário fica fora dos quatro aliases. Por padrão, o primeiro modelo lidera a análise e o modelo de Sonnet atende os subagentes. O lançador grava o mapeamento em `.claude/settings.local.json` usando os [aliases do Claude Code](https://code.claude.com/docs/en/model-config). A URL e as credenciais ficam fora desse JSON.

### Inicialização e validação

**Depois de escolher a assinatura ou configurar a API**, rode estes comandos na pasta `0001_tuning_so`. O bloco é o mesmo no PowerShell, Bash e Zsh.

```bash
node src/tuning.mjs init
node src/tuning.mjs doctor --local
node src/validate.mjs
```

O `init` gera o perfil do Claude Code com as opções escolhidas. O `doctor --local` verifica a estrutura e mostra a política de reinício. O validador executa a suíte. Procure `TUNING_NO_REBOOT=1 · reinício bloqueado`, `Suíte local concluída` e o caminho de `VALIDACAO.md`. A mensagem `API não consultada` é esperada.

Se você usa um gerenciador de segredos no terminal em vez do arquivo, substitua a primeira linha por `node src/tuning.mjs init --provider api`. Para enviar a lista diretamente, use `node src/tuning.mjs init --provider api --models "A,B,C,D"` com os IDs reais em ordem decrescente de inteligência. Escolha uma única fonte para a lista.

**Antes de fazer o tuning, rode o diagnóstico do projeto.**

```bash
node src/tuning.mjs doctor
```

O `doctor` verifica o sistema, Node.js, Git, Claude Code, permissões do perfil, skills, MCP, workflow, diretório de relatórios e trava de escrita. No clone Git, também confere se as configurações privadas estão ignoradas. Com a assinatura, consulta `claude auth status --json` e não imprime seus dados pessoais. Com API, verifica a URL, a presença da credencial e o mapa de modelos. Uma pendência devolve código diferente de zero. Corrija o item indicado e repita o comando.

A mensagem `Pronto para simular com plan` confirma a preparação local. A validade da credencial no servidor, o saldo e o acesso efetivo aos modelos só podem ser confirmados durante uma chamada real. Se você quer apenas medir a máquina, use `doctor --local` para dispensar a conferência da conta.

> [!NOTE]
> **Até aqui nenhuma solicitação de inferência foi enviada.** `setup`, `config`, `init`, `doctor`, `validate.mjs` sem `--live`, `audit` e `plan --local` funcionam sem chamar modelos. `plan` e `apply` com IA, `teams`, `workflow` e `validate.mjs --live` podem consumir cota.

No perfil externo, o `doctor` mostra os quatro aliases. Nas próximas execuções, o lançador lê o arquivo automaticamente. Depois de trocar a URL, a credencial ou a lista de modelos, repita `init` e `doctor`. Se faltar a credencial, a análise para sem trocar de conta. Para voltar à assinatura, use `node src/tuning.mjs init --provider claude`. Essa escolha vale até uma nova inicialização. Enquanto houver campos de API preenchidos no arquivo externo, `init` sem opções voltará a selecioná-lo.

**O padrão é manter a máquina ligada.** A omissão de `TUNING_NO_REBOOT` equivale a `1`. Para permitir a pergunta final, execute `node src/tuning.mjs config --no-reboot 0` para gravar `TUNING_NO_REBOOT=0` em `.claude/provider.local.env` antes de executar `apply`. O valor `1` no terminal ou no arquivo sempre prevalece. Valores inválidos mantêm o bloqueio. Confira a política efetiva com `node src/tuning.mjs doctor --local`. O valor `0` nunca confirma o reinício automaticamente.

O [perfil padrão](.claude/settings-claude.json) preserva o login do Claude Code. O perfil da API genérica acrescenta `TUNING_PROVIDER=api` às opções locais. O [exemplo Go](.claude/settingsoc.json) segue a ordem Kimi, Qwen, GLM e DeepSeek. O Kimi lidera e o GLM atende os subagentes. Consulte a [tabela de modelos do exemplo](article/ARTICLE.md#como-escolhemos-os-modelos-no-exemplo).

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
