# 0001 · Tuning de Windows, Linux e macOS com Claude Code

[![Tuning de sistemas operacionais com Claude Code](assets/01_capa.png)](article/ARTICLE.md)

**Laboratório 0001** · Infraestrutura e desempenho

[📖 Artigo completo](article/ARTICLE.md) · [Show-Me-The-Code](article/ARTICLE.md#show-me-the-code) · [Índice dos laboratórios](../README.md)

[Como executar no Claude Code](CLAUDE-CODE.md) · [Perfil da assinatura](.claude/settings-claude.json) · [API externa opcional](#api-externa-opcional) · [Workflow](.claude/workflows/tuning-review.js)

## Resumo

Meça CPU, RAM e paginação. Investigue gargalos de memória, concorrência, cache, I/O e limites do kernel com ajustes reversíveis. O Claude Code usa o login da assinatura ou uma API compatível. O programa local aplica as opções permitidas e registra como desfazer a mudança.

## Pré-requisitos obrigatórios

Instale [Node.js 24 ou superior](https://nodejs.org/en/download), [Git](https://git-scm.com/downloads/) e [Claude Code CLI](https://code.claude.com/docs/en/setup) em cada máquina. Este laboratório usa o comando `claude` no terminal. **O Claude Desktop não é o cliente usado aqui.** O executor usa os módulos nativos do Node.js e dispensa `npm install`.

> [!IMPORTANT]
> **A assinatura do Claude Code é o padrão.** Quem já usa o Claude Code com uma assinatura compatível pode continuar com o mesmo login. A API externa é opcional. Para medir a máquina e simular ajustes com `--local`, você pode trabalhar sem uma conta de IA.

## Como executar

No terminal do usuário comum, verifique as ferramentas.

```bash
node --version
git --version
claude --version
```

### 1. Clone e crie os arquivos locais

**Escolha o bloco do seu sistema.** Execute os comandos em um terminal de usuário comum. Eles criam o clone e os arquivos locais que faltarem. Essa etapa dispensa chave de API e preserva as configurações do sistema operacional.

Se já clonou o projeto ou extraiu o ZIP em `~/devops/os-tuning`, comece pelo comando que entra em `0001_tuning_so`.

**Linux e macOS · Bash ou Zsh**

```bash
mkdir -p "$HOME/devops"
git clone https://github.com/pathbit/pathbit-academy-devops.git "$HOME/devops/os-tuning"
cd "$HOME/devops/os-tuning/0001_tuning_so"
node src/tuning.mjs setup
```

**Windows · PowerShell**

```powershell
New-Item -ItemType Directory -Force -Path "$HOME\devops" | Out-Null
git clone https://github.com/pathbit/pathbit-academy-devops.git "$HOME\devops\os-tuning"
Set-Location "$HOME\devops\os-tuning\0001_tuning_so"
node src/tuning.mjs setup
```

O comando `node src/tuning.mjs setup` cria os arquivos que faltam e preserva os existentes. Você pode repeti-lo no Windows, Linux e macOS. Em um clone novo, ele prepara `.claude/settings.local.json` com os padrões da assinatura e um [arquivo de configuração](.claude/provider.env.example) editável em `.claude/provider.local.env`. No Linux e no macOS, os novos arquivos têm permissão `600`.

### 2. Configure a conta e o reinício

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

### 3. Inicialize e valide o projeto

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

### 4. Faça uma medição de controle

Para fazer a primeira medição, continue na mesma pasta. O comando é igual nos três sistemas.

```bash
node src/tuning.mjs audit --seconds 15 --job-mib 1536
```

Abra o `RELATORIO.md` indicado pelo terminal. Confira as duas medições e a seção **Conferência e rollback**. Nesta rodada de controle, o resultado esperado é `Sem ajuste de sistema registrado nesta execução.`

## Simule antes de aplicar

Comece com a simulação e confira o relatório.

```bash
node src/tuning.mjs plan --deep --seconds 15
```

A automação usa `/goal`, a [skill principal](.claude/skills/tuning/SKILL.md), a especialidade do SO, dois revisores disponíveis e um servidor MCP local com diagnóstico e validação. A gravação é exclusiva do executor após o retorno da decisão.

Para abrir a revisão interativa, rode `node src/tuning.mjs teams`. O lançador inicia `/tuning`, que encaminha para `/tuning-windows`, `/tuning-linux` ou `/tuning-macos`. Essa opção pede uma equipe em processo e não aplica ajustes. Segundo a [documentação do Claude Code](https://code.claude.com/docs/en/agent-teams), equipes são experimentais e não são criadas em `-p`. A automação usa subagentes. O modo `--solo` dispensa delegação e MCP.

## Valide os recursos do Claude Code

Na pasta do laboratório, com o perfil inicializado, execute apenas as etapas que deseja testar. A opção `--live` e as revisões consultam a conta selecionada e consomem cota.

```bash
node src/validate.mjs
```

**Execução opcional com modelos e consumo de cota**

```bash
node src/validate.mjs --live
node src/tuning.mjs workflow
node src/tuning.mjs teams
```

Ao terminar a equipe, use `/exit` e copie o ID impresso pelo lançador. Com a API externa, execute `node src/validate.mjs --team ID` para conferir os eventos dos dois colegas. O [guia do Claude Code](CLAUDE-CODE.md) explica o escopo e os critérios de cada verificação.

Se forneceu credenciais no terminal, feche essa sessão ao terminar.

> [!CAUTION]
> **Preserve o acesso à máquina.** O executor não configura SSH, chaves, agente SSH, Git, DNS, VPN, firewall, TCP, filas de conexão, serviços ou perfis do shell. Com `SSH_CONNECTION`, `SSH_CLIENT` ou `SSH_TTY` preenchida, bloqueia `apply` e `rollback` antes de escrever. A detecção depende dessas variáveis. Use o console local para mudanças e faça `plan` primeiro. Ajustes globais de CPU e memória podem afetar a latência de outros processos. Se a estação atende usuários, teste uma hipótese por vez com `--only`, em uma janela de manutenção. Um reinício encerra as conexões ativas. O bloqueio de reinício vem ativo por padrão.

## Tuning profundo de CPU, memória e kernel

O comando `apply` básico mantém o escopo original. Para incluir parâmetros adicionais, use **`--deep`**. A execução consulta o modelo, limita a resposta à lista local, mede novamente e só grava valores admitidos. Aplique na tomada e com uma carga representativa. Um plano vazio é válido. `—` indica dado indisponível.

| Sistema | Opções do modo profundo |
| --- | --- |
| Linux | `autogrupo` para disputa por CPU, `dirty_bg` para writeback, `cache_vfs` para metadados, `swappiness` para paginação, `page_cluster` para zram, `mapas` para limites do kernel. |
| macOS | `maxfiles` para pressão de arquivos abertos. A sessão pode elevar o limite soft de descritores, ajustar a prioridade e conter a demanda de RAM. A swap permanece dinâmica. |
| Windows | `compressao` para o gerenciador de memória e `cpu_max_ac` para o teto do processador no plano ativo. O arquivo de paginação é preservado. |
| Todos | `session` ajusta o paralelismo de CMake, Cargo, Go e .NET e pode reduzir a pressão dos coletores de memória. O escopo é o terminal filho. |

Para desenvolver ou compilar, uma sessão pode ser suficiente. Ela funciona sem chave, em um terminal comum. Inicie no diretório da carga, rode o trabalho no novo shell e use `exit` para sair. O relatório e `sessao.json` ficam na pasta do laboratório. Processos que sobreviverem ao shell conservam o ambiente herdado.

**Linux e macOS**

```bash
"$HOME/devops/os-tuning/0001_tuning_so/tuning.sh" session --job-mib 1536 --seconds 10
```

**Windows**

```powershell
node "$HOME\devops\os-tuning\0001_tuning_so\src\tuning.mjs" session --job-mib 1536 --seconds 10
```

Acrescente `--quiet` para testar a responsividade durante builds. Em Unix, `--nofile 4096` permite elevar o limite soft até o teto permitido. O programa não reduz um limite já maior.

Para alterar o host, execute estes exemplos **na pasta do artigo**, após configurar a conta ou a API. Compare primeiro o plano. O modo profundo usa janelas de dez segundos por padrão.

```bash
./tuning.sh plan --deep --seconds 30
sudo -v
./tuning.sh apply --deep --seconds 30
```

```powershell
node src/tuning.mjs plan --deep --seconds 30
node src/tuning.mjs apply --deep --seconds 30
```

Use `--only ID` para isolar uma ação. As opções `--maps 262144` no Linux e `--performance` para o teto de CPU do Windows exigem solicitação explícita. Exemplos de hipóteses isoladas seguem abaixo.

```bash
./tuning.sh plan --deep --only dirty_bg
```

```powershell
node src/tuning.mjs plan --deep --performance --only cpu_max_ac
```

Se o Windows exigir privilégios para consultar ou alterar a compressão, use um PowerShell administrativo separado, sem passar a chave. Confira a origem do código antes de executá-lo com elevação. O Claude nunca é chamado pelo modo `--local`.

```powershell
node src/tuning.mjs plan --deep --local --only compressao
```

Depois de revisar, substitua `plan` por `apply` para aplicar. **`--local` seleciona todos os candidatos que passarem pelos filtros**. Mantenha `--only` se o objetivo for uma única ação. A reversão de uma alteração privilegiada exige autorização equivalente.

[Consulte os limites, exemplos e efeitos colaterais no artigo](article/ARTICLE.md#show-me-the-code).

## Qual comando usar?

| Comando | Comportamento |
| --- | --- |
| `setup` | Cria os arquivos locais que faltarem e preserva os existentes. |
| `config` | Atualiza o arquivo local pelo terminal com entrada oculta ou variáveis de ambiente. |
| `doctor` | Verifica se o projeto está pronto sem chamar um modelo. `--local` dispensa a autenticação. |
| `init` | Gera `.claude/settings.local.json` no módulo, sem chave. Preserva arquivos personalizados e alterna entre presets conhecidos. |
| `teams` | Abre o Claude Code em modo interativo com a skill principal. |
| `workflow` | Executa `/tuning-review` com duas revisões e confere a conclusão da tarefa. Sem aplicação. |
| `session` | Abre um shell filho com orçamento de CPU e memória. Saia com `exit`. |
| `audit` ou sem argumentos | Duas coletas locais e um relatório. Dispensa Claude e chave. |
| `plan` | Simula com IA. Registra candidatos e decisão, sem alterar parâmetros. |
| `apply` | Faz nova coleta, consulta o modelo, valida e aplica. Pode terminar sem alteração. |
| `verify ID` | Compara o estado atual com os alvos registrados pelo `apply`. |
| `rollback ID` | Confere o estado, tenta restaurar em ordem inversa e grava um novo relatório. |

**O padrão é manter a máquina ligada.** A omissão de `TUNING_NO_REBOOT` equivale a `1`. Para permitir a pergunta final, execute `node src/tuning.mjs config --no-reboot 0` para gravar `TUNING_NO_REBOOT=0` em `.claude/provider.local.env` antes de executar `apply`. O valor `1` no terminal ou no arquivo sempre prevalece. Valores inválidos mantêm o bloqueio. Confira a política efetiva com `node src/tuning.mjs doctor --local`. O valor `0` nunca confirma o reinício automaticamente. A pergunta só aparece após uma aplicação elegível concluída em um terminal interativo e com relatório salvo. Salve o trabalho antes de responder `sim`.

| Opção | Para que serve |
| --- | --- |
| `--seconds 30` | Solicita pelo menos 30 s por janela. Intervalo permitido de 0 a 300. |
| `--job-mib 1536` | Estima o paralelismo com o consumo incremental informado. Não muda seus projetos. |
| `--performance` | Permite propor um perfil existente de alto desempenho no Linux e Windows. Pode aumentar consumo e ruído. |
| `--swappiness 50` | No modo básico, testa somente o peso de swap no Linux se informado sozinho. Combine com `--performance` apenas se desejar avaliar as duas ações. Mudança temporária. |

## Resultado esperado

Cada execução de medição cria `.runs/ID/RELATORIO.md`. O terminal mostra o caminho completo. Os JSONs de coleta guardam os números. `plano.json` registra a decisão válida ou uma revisão concluída, inclusive o plano local. `rollback.json` registra os itens antes da escrita. Mantenha a pasta do clone até concluir a verificação. A configuração local, os dados do cliente e as medições ficam fora do Git.

O diário atual associa o identificador da rodada, o host e o clone à coleta e ao plano por uma soma SHA-256. Mantenha `antes.json`, `plano.json` e `rollback.json` juntos. Uma divergência interrompe a operação. Diários anteriores à versão 2 têm verificação limitada aos identificadores disponíveis, valores e contexto. A soma detecta corrupção acidental. Quem pode reescrever todos os arquivos também pode recalculá-la.

Substitua `20000101T120000Z-a1b2c3d4` pelo ID real de `apply` para conferir o efeito, inclusive depois de um reinício. O ID abaixo é fictício.

```bash
./tuning.sh verify 20000101T120000Z-a1b2c3d4
```

```powershell
node src/tuning.mjs verify 20000101T120000Z-a1b2c3d4
```

Para desfazer, use o mesmo ID de `apply`. Renove a autorização local se necessário.

```bash
./tuning.sh rollback 20000101T120000Z-a1b2c3d4
```

```powershell
node src/tuning.mjs rollback 20000101T120000Z-a1b2c3d4
```

A reversão aceita os valores registrados para o mesmo nome de host, sistema e caminho. Se outro processo alterou o parâmetro para um terceiro valor, a ferramenta preserva o valor atual. A identificação é uma conferência operacional, sem assinatura criptográfica. Não importe históricos de outras máquinas.

## Troubleshooting

| Sintoma | Como investigar |
| --- | --- |
| `Settings personalizado ou antigo` | Preserve o arquivo personalizado fora do clone antes de executar `init`. A troca entre presets conhecidos é automática. |
| Falha no Claude ou JSON inválido | Confira `claude --version`, acesso ao modelo, plano e proxy. Na API externa, confira também o endereço e a validade da chave. No modo individual, se o bypass estiver bloqueado, defina `TUNING_PERMISSION_MODE=dontAsk` no ambiente. Nenhum texto livre é executado. |
| Nenhum candidato | Leia a seção de critérios. Verifique a tomada, a carga sustentada, a pressão de memória e os perfis disponíveis. Em desktop Linux sem sensor, veja `TUNING_FIXED_AC` no artigo. |
| Falha de `sudo` ou `powercfg` | Confira a política da estação. Para `pmset` ou `sysctl`, valide `sudo -v` previamente. Não execute o cliente inteiro com privilégios. |
| Falta `powerprofilesctl` | A parte de energia exige esse utilitário no caminho `/usr/bin/powerprofilesctl` e o serviço correspondente. O diagnóstico de CPU e memória funciona sem ele. |
| `escrita.lock` após interrupção | Confirme que não existe outro ajuste ativo neste clone. Leia o ID no arquivo, preserve-o renomeando o lock para um nome livre e confira `.runs/ID/rollback.json`. Se houver registro, execute `rollback ID`. |
| `verify` divergiu depois do boot | Compare com o valor anterior. A swappiness temporária e perfis definidos por políticas podem ter sido restaurados. |
| Comando de reinício recusado | O relatório já foi salvo. Confira a autorização do sistema. O agente não repete nem força a solicitação. |

## Fins de linha no Git

Os arquivos de texto usam UTF-8 e LF, inclusive `tuning.ps1`. O [EditorConfig](../.editorconfig) orienta o editor e o [gitattributes](../.gitattributes) define o comportamento do Git. Para conferir a partir da raiz, rode `git ls-files --eol 0001_tuning_so/tuning.ps1`. O resultado esperado indica `i/lf`, `w/lf` e `eol=lf`. Não é necessário alterar a configuração global de Git.

## Testes locais

Na pasta deste artigo, execute `node --test tests/tuning.test.mjs`. A suíte simula comandos nativos, inclusive a falha na segunda ação e o pedido de reinício. Confira `fail 0` no resultado.

## Estrutura do artigo

- [article/ARTICLE.md](article/ARTICLE.md) reúne o texto, a prática e as referências.
- [assets](assets/) contém a capa e os diagramas.
- [CLAUDE.md](CLAUDE.md) e [skills](.claude/skills/) definem o contrato e as metas por sistema.
- [src/config.mjs](src/config.mjs) atualiza a configuração local sem editor.
- [src/doctor.mjs](src/doctor.mjs) verifica o ambiente e [src/provider.mjs](src/provider.mjs) prepara as credenciais e os aliases.
- [src/tuning.mjs](src/tuning.mjs) concentra coleta, decisão, aplicação, verificação, relatório e reversão.
- [tuning.sh](tuning.sh) e [tuning.ps1](tuning.ps1) iniciam o mesmo executor.
- [tests/tuning.test.mjs](tests/tuning.test.mjs) verifica os cenários sem alterar a configuração real.
