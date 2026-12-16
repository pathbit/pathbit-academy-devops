# Como executar com Claude Code

[Voltar ao laboratório](README.md) · [Artigo e Show-Me-The-Code](article/ARTICLE.md#show-me-the-code)

Este guia usa **Node.js 24 ou superior, Git e Claude Code CLI** no Windows, Linux e macOS. O terminal executa o binário nativo `claude`. O Claude Desktop não participa. A versão de referência é a 2.1.339. O suporte a workflows e o formato dos eventos variam entre versões e provedores.

**Sequência de execução** · `init` → `doctor` → **`apply`** → `audit` → `validate`

Com o projeto configurado, siga a tabela na pasta `0001_tuning_so`. Use o terminal da própria máquina e execute uma linha por vez. Se uma etapa falhar, corrija o problema antes de continuar.

| Ordem | Comando no terminal | O que acontece |
| --- | --- | --- |
| 1 | `node src/tuning.mjs init` | Prepara o perfil do Claude Code. |
| 2 | `node src/tuning.mjs doctor` | Confere se o ambiente está pronto. |
| **3** | **`node src/tuning.mjs apply --deep --seconds 30`** | **Executa o tuning** e registra o antes e o depois. |
| 4 | `node src/tuning.mjs audit --seconds 30` | Mede a máquina após o tuning e gera um relatório independente. |
| 5 | `node src/tuning.mjs validate` | Confere se os ajustes do último `apply` deste terminal continuam ativos. |

**No mesmo terminal, execute os cinco comandos sem copiar IDs.** O `audit` mede o comportamento da máquina. O `validate` confere os valores dos ajustes do último `apply`, mesmo depois da auditoria.

[Primeiro acesso](#antes-da-primeira-execução) · [Executar passo a passo](#1-inicialize-o-perfil) · [Exemplo de validação](#5-valide-os-ajustes)

### Antes da primeira execução

#### Entre no módulo e prepare os arquivos

No primeiro acesso, siga as [instruções de clone](README.md#antes-da-primeira-execução). Se já tem o projeto, entre na pasta do artigo pelo Bash ou Zsh.

```bash
cd "$HOME/devops/os-tuning/0001_tuning_so"
```

No Windows, entre na mesma pasta pelo PowerShell.

```powershell
Set-Location "$HOME\devops\os-tuning\0001_tuning_so"
```

Confira os três executáveis no terminal do usuário comum.

```bash
node --version
git --version
claude --version
```

```bash
node src/tuning.mjs setup
```

O comando `node src/tuning.mjs setup` cria os arquivos que faltam e preserva os existentes. Você pode repeti-lo no Windows, Linux e macOS. Em um clone novo, ele prepara `.claude/settings.local.json` com os padrões da assinatura e um [arquivo de configuração](.claude/provider.env.example) editável em `.claude/provider.local.env`. No Linux e no macOS, os novos arquivos têm permissão `600`.

#### Escolha como usar o Claude Code

- **Assinatura do Claude Code** — em um clone novo, siga para o [passo 1](#1-inicialize-o-perfil). Se precisar entrar na conta, execute `claude auth login`.
- **OpenCode Go** — execute o comando abaixo uma vez. Cole a chave quando o terminal pedir. A digitação fica oculta.
- **OpenCode com token ou outros modelos** — siga o [exemplo com Qwen e DeepSeek](#opencode-com-os-modelos-da-sua-escolha).
- **Outra API** — consulte as [opções de autenticação](#api-externa-opcional) e volte ao [passo 1](#1-inicialize-o-perfil).

```sh
node src/tuning.mjs config --opencode --apikey
```

O `config` grava a credencial em texto simples no arquivo privado `.claude/provider.local.env`, ignorado pelo Git. O padrão `TUNING_NO_REBOOT=1` mantém o reinício bloqueado.

**Opcional.** Para conferir o arquivo salvo, execute o comando abaixo. Ele mostra só as cinco variáveis do projeto. Se a chave e o token estiverem preenchidos, cada um exibe os dez primeiros caracteres e uma máscara. Credenciais de até dez caracteres ficam totalmente ocultas.

```sh
node src/tuning.mjs env
```

### 1. Inicialize o perfil

Depois de escolher a conta, execute o comando abaixo na pasta `0001_tuning_so`. Ele prepara `.claude/settings.local.json`. No perfil externo, o lançador lê as credenciais de `.claude/provider.local.env`.

```sh
node src/tuning.mjs init
```

### 2. Confira o ambiente

```sh
node src/tuning.mjs doctor
```

Confira o perfil e, se usar uma API, a distribuição dos modelos. Com o reinício bloqueado, procure a mensagem `TUNING_NO_REBOOT=1 · reinício bloqueado`. Se aparecer `Pronto para simular com plan`, a preparação local terminou. Até aqui, nenhum modelo recebeu uma solicitação de inferência.

**Simulação opcional.** Para ver a proposta antes de alterar a máquina, rode `node src/tuning.mjs plan --deep --seconds 30` e leia o relatório. O `plan` e o `apply` podem consumir cota da conta escolhida. Cada um faz sua própria coleta.

### 3. Aplique o tuning

**É aqui que os ajustes podem ser gravados.** Inicie a carga de trabalho que deseja melhorar. Use um terminal comum no console local. No Linux e no macOS, se o ajuste exigir privilégios, execute `sudo -v` antes da aplicação. No Windows, use o PowerShell comum. Mantenha o Claude Code sem elevação.

```sh
node src/tuning.mjs apply --deep --seconds 30
```

O `--deep` inclui ajustes de memória e kernel conforme o sistema. Com `--seconds 30`, o programa observa a máquina por pelo menos 30 segundos antes e mais 30 segundos depois dos ajustes. A análise da IA e a aplicação levam tempo adicional.

O executor mede a máquina, consulta o Claude Code quando há candidatos, aplica os ajustes elegíveis selecionados e relê os valores. Abra `.runs/ID/RELATORIO.md`. O programa associa esta aplicação à sessão do terminal. Se aparecer `Concluída sem alterações`, consulte os motivos no relatório.

### 4. Meça a máquina depois do tuning

Mantenha a mesma carga de trabalho para comparar as medições em condições semelhantes.

```sh
node src/tuning.mjs audit --seconds 30
```

O `audit` faz duas coletas locais e grava um novo relatório, sem consultar a IA ou alterar parâmetros. Compare os indicadores de CPU, memória e paginação com a medição inicial do `apply`. Para saber se houve ganho, repita também a tarefa que motivou o ajuste e compare o tempo de execução.

### 5. Valide os ajustes

**Os valores que o tuning aplicou continuam ativos?** Para conferir, execute no mesmo terminal do `apply`.

```sh
node src/tuning.mjs validate
```

O programa encontra o último `apply` desta sessão no mesmo clone, exibe o ID selecionado e compara cada valor atual com o alvo registrado. Você pode rodar `audit` entre as duas etapas. A validação preserva as configurações do sistema, dispensa a API e grava um novo `.runs/ID/RELATORIO.md`.

Imagine que o `apply` tenha alterado a `swappiness` de 60 para 50. Se a leitura atual for 50, o ajuste está confirmado. Se tiver voltado para 60, o relatório aponta a divergência. O `validate` apenas informa o que encontrou.

| Resultado | Como interpretar |
| --- | --- |
| Confirmado | O valor atual coincide com o alvo e o contexto do ajuste continua válido. |
| Divergente ou inválido | O valor mudou ou o sistema já não atende às condições originais. Consulte o relatório antes de decidir o que fazer. |
| Pendente | A aplicação registrou menos ajustes do que o plano previa. Confira a execução original. |
| Nada a validar | O último `apply` não selecionou ajustes. |

Divergências e pendências devolvem código de erro. Para avaliar se o trabalho ficou mais rápido, compare as medições do `audit` e repita a tarefa nas mesmas condições.

**Quando informar um ID?** Se mudou de terminal, reiniciou a máquina ou quer conferir uma execução anterior, use `node src/tuning.mjs validate 20000101T120000Z-a1b2c3d4`. Substitua o exemplo pelo ID do `apply` desejado. A consulta explícita preserva a referência da sessão.

O programa usa o identificador fornecido pelo terminal ou, na ausência dele, o identificador do processo que iniciou o Node.js. Guarda em `.runs` uma referência local por sessão. Se o registro estiver ausente ou incompleto, a conferência automática para. Para aplicações feitas antes desta atualização, informe o ID.

#### Qual é a diferença entre os comandos de validação?

| Sua pergunta | Comando | Relatório |
| --- | --- | --- |
| Os ajustes do último `apply` continuam ativos? | `node src/tuning.mjs validate` | `RELATORIO.md` |
| O projeto, o perfil do Claude Code e os testes locais estão funcionando? | `node src/validate.mjs` | `VALIDACAO.md` |

Para concluir o tuning, use o primeiro comando. O segundo é um teste opcional da instalação. Ele pode ser executado depois do `init`, mesmo sem uma aplicação anterior.

#### Como desfazer se necessário

O rollback exige o ID do `apply` porque altera a máquina. Confira o ID exibido na validação e, se decidir reverter, use `node src/tuning.mjs rollback 20000101T120000Z-a1b2c3d4` com o ID real. Preserve a pasta `.runs` e use o mesmo clone na mesma máquina.

## Referência e opções avançadas

As próximas seções detalham alternativas ao roteiro acima. Use apenas as que se aplicam ao seu caso.

### API externa opcional

Os comandos abaixo funcionam no **PowerShell do Windows, Bash do Linux e Zsh do macOS**. Os comandos `config` e `configure` são equivalentes. Ambos atualizam `.claude/provider.local.env` na pasta do artigo. Depois, rode `init` para preparar o perfil do Claude Code. A cada execução com API, o lançador relê a credencial desse arquivo. Você pode fechar o terminal e continuar em outra sessão sem exportar a chave ou o token.

Usamos o [OpenCode Go](https://opencode.ai/docs/console/go/) como exemplo para controlar custos. Confira o plano e a política de dados antes de usar o serviço. Se usar um token, rode `node src/tuning.mjs config --opencode --token` durante a configuração.

#### OpenCode com os modelos da sua escolha

Para usar Qwen e DeepSeek, termine o comando em `--token` e pressione **Enter**. Execute em um terminal interativo.

```sh
node src/tuning.mjs config --no-reboot 1 --url "https://opencode.ai/inference/go/anthropic" --models "qwen4-max,deepseek-v4.1-flash" --token
```

Antes de colar o token, confira o domínio exibido. O programa extrai o domínio e a porta, quando houver, da URL informada. Ao trocar apenas a credencial, ele usa a URL salva em `.claude/provider.local.env`. Para o exemplo acima, a mensagem será a seguinte.

```text
Digite o token para opencode.ai (entrada oculta, confirme com Enter) ·
```

Cole o token sem o prefixo `Bearer` e pressione **Enter**. Nenhum caractere aparece enquanto você digita. Use **Ctrl+C** para cancelar. O comando salva o token em `ANTHROPIC_AUTH_TOKEN`, limpa `ANTHROPIC_API_KEY` e registra a lista em `ANTHROPIC_MODELS` no mesmo `.claude/provider.local.env`. Com `--apikey`, o terminal pede a chave e limpa o token.

O atalho `--opencode` equivale à URL do Go. Quando você configura o provedor com `--opencode` ou com a URL oficial, omitir `--models` seleciona o preset. Informar a lista substitui o preset. Para trocar só a credencial e preservar os modelos atuais, use `node src/tuning.mjs config --token`.

Após salvar, confira o arquivo e execute as duas primeiras etapas do roteiro.

```sh
node src/tuning.mjs env
node src/tuning.mjs init
node src/tuning.mjs doctor
```

Com os dois modelos do exemplo, o `doctor` deve mostrar `FABLE=qwen4-max · OPUS=qwen4-max · SONNET=deepseek-v4.1-flash · HAIKU=deepseek-v4.1-flash`. O Qwen inicia a análise e o DeepSeek atende os subagentes. Confira se sua conta oferece os modelos escolhidos. Com o diagnóstico concluído, siga para [aplicar o tuning](#3-aplique-o-tuning).

> [!CAUTION]
> Também é possível fornecer o valor diretamente com `--token "VALOR"` ou `--apikey "VALOR"`. Nesse caso, o programa salva a credencial sem perguntar. A linha de comando pode aparecer no histórico do terminal ou na lista de processos. Prefira a entrada oculta. Para automação, use `config --from-env`.

#### Exemplo com outra API compatível com Messages da Anthropic

Substitua a URL e os IDs abaixo. Liste de um a quatro modelos, do mais inteligente ao menos inteligente. Escolha **uma** das duas opções de autenticação oferecidas pelo provedor. O terminal pede o valor em seguida.

**Chave de API** — `--apikey` grava `ANTHROPIC_API_KEY` e limpa `ANTHROPIC_AUTH_TOKEN`.

```sh
node src/tuning.mjs config --url "https://gateway.example.org/anthropic" --models "A,B,C,D" --apikey
```

**Token Bearer** — `--token` grava `ANTHROPIC_AUTH_TOKEN` e limpa `ANTHROPIC_API_KEY`. Cole o token sem o prefixo `Bearer`.

```sh
node src/tuning.mjs config --url "https://gateway.example.org/anthropic" --models "A,B,C,D" --token
```

```text
Digite o token para gateway.example.org (entrada oculta, confirme com Enter) ·
```

Ao usar `--opencode` ou `--url`, informe exatamente uma opção de credencial, `--apikey` ou `--token`. Se você passar as duas ou omitir ambas, o comando encerra sem alterar o arquivo. Ao informar uma URL, o comando pede uma nova credencial.

### Como atualizar só o que mudou

| O que você quer fazer | Comando |
| --- | --- |
| Substituir a chave e limpar o token | `node src/tuning.mjs config --apikey` |
| Substituir o token e limpar a chave | `node src/tuning.mjs config --token` |
| Trocar os modelos e manter a credencial, inclusive no OpenCode | `node src/tuning.mjs config --models "A,B"` |
| Bloquear o reinício | `node src/tuning.mjs config --no-reboot 1` |
| Permitir a pergunta no fim, ainda com confirmação obrigatória | `node src/tuning.mjs config --no-reboot 0` |
| Gravar o perfil de API do ambiente sem perguntas | `node src/tuning.mjs config --from-env` |
| Consultar a ajuda | `node src/tuning.mjs config --help` |

Para automatizar, injete no ambiente do processo `ANTHROPIC_BASE_URL` e uma das credenciais abaixo. Inclua `ANTHROPIC_MODELS` para provedores sem preset. O `config --from-env` grava esse conjunto no arquivo e só altera `TUNING_NO_REBOOT` se a variável estiver definida. Para manter a credencial apenas no ambiente, pule o `config`, deixe os campos de API do arquivo vazios e use `init --provider api` na etapa 1.

### O que fica no arquivo local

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
| `ANTHROPIC_MODELS` | Use de um a quatro IDs separados por vírgula, do mais inteligente ao menos inteligente. No OpenCode, deixe vazio para usar o preset. |

O laboratório identifica o [OpenCode](https://opencode.ai/docs/console/harnesses/claude-code/) pelas URLs oficiais `https://opencode.ai/inference/go/anthropic` e `https://opencode.ai/inference/anthropic`. Nos dois casos respeita a lista informada e envia a credencial como `ANTHROPIC_AUTH_TOKEN` ao Claude Code. Confira se seu plano oferece esses modelos.

> [!CAUTION]
> O arquivo local contém o segredo em texto simples. O Git o ignora. Exclua-o também de pacotes manuais, backups compartilhados e capturas de tela. No Windows, restrinja o acesso ao arquivo à sua conta. Evite usar echo ou sed com uma chave literal, pois ela pode ficar no histórico do terminal. A configuração de API preenchida no arquivo tem precedência integral sobre o terminal. A URL de uma origem nunca é combinada com a chave da outra.

### Confira a ordem dos modelos

**Liste os modelos do mais inteligente ao menos inteligente para a sua tarefa.** O primeiro assume Fable, seguido por Opus, Sonnet e Haiku. O executor respeita a ordem informada. Não usa preço, ordem alfabética ou testes remotos para reclassificar os modelos.

| Lista | Fable | Opus | Sonnet | Haiku |
| --- | --- | --- | --- | --- |
| `A,B,C,D` | A | B | C | D |
| `A,B,C` | A | A | C | C |
| `A,B` | A | A | B | B |
| `A` | A | A | A | A |

Com três IDs, o intermediário fica fora dos quatro aliases. Por padrão, o primeiro modelo lidera a análise e o modelo de Sonnet atende os subagentes. O lançador grava o mapeamento em `.claude/settings.local.json` usando os [aliases do Claude Code](https://code.claude.com/docs/en/model-config). A URL e as credenciais ficam fora desse JSON.

### Como conferir a configuração salva

Exemplo de saída de `node src/tuning.mjs env` com uma chave fictícia do OpenCode Go.

```text
.claude/provider.local.env
TUNING_NO_REBOOT=1
ANTHROPIC_BASE_URL=https://opencode.ai/inference/go/anthropic
ANTHROPIC_API_KEY=abcdefghij********
ANTHROPIC_AUTH_TOKEN=(vazio)
ANTHROPIC_MODELS=(vazio)
```

Neste exemplo, a lista vazia ativa o preset do OpenCode. Se você especificar `--models`, o `env` mostra os IDs escolhidos e o `doctor` mostra a distribuição após o `init`. O `env` lê apenas o arquivo local e dispensa o Claude Code, a rede e o acesso às demais variáveis do terminal. Evite publicar a saída, pois ela contém parte da credencial.

### O que o diagnóstico verifica

O `doctor` verifica o sistema, Node.js, Git, Claude Code, permissões do perfil, skills, MCP, workflow, diretório de relatórios e trava de escrita. No clone Git, também confere se as configurações privadas estão ignoradas. Com a assinatura, consulta `claude auth status --json` e não imprime seus dados pessoais. Com API, verifica a URL, a presença da credencial e o mapa de modelos. Uma pendência devolve código diferente de zero. Corrija o item indicado e repita o comando.

A validade da credencial no servidor, o saldo e o acesso efetivo aos modelos só podem ser confirmados durante uma chamada real. Se você quer apenas medir a máquina, use `doctor --local` para dispensar a conferência da conta.

No perfil externo, o `doctor` mostra os quatro aliases. Nas próximas execuções, o lançador lê o arquivo automaticamente. Depois de trocar a URL, a credencial ou a lista de modelos, repita `init` e `doctor`. Se faltar a credencial, a análise para sem trocar de conta. Para voltar à assinatura, use `node src/tuning.mjs init --provider claude`. Essa escolha vale até uma nova inicialização. Enquanto houver campos de API preenchidos no arquivo externo, `init` sem opções voltará a selecioná-lo.

**O padrão é manter a máquina ligada.** A omissão de `TUNING_NO_REBOOT` equivale a `1`. Para permitir a pergunta final, execute `node src/tuning.mjs config --no-reboot 0` para gravar `TUNING_NO_REBOOT=0` em `.claude/provider.local.env` antes de executar `apply`. O valor `1` no terminal ou no arquivo sempre prevalece. Valores inválidos mantêm o bloqueio. Confira a política efetiva com `node src/tuning.mjs doctor --local`. O valor `0` nunca confirma o reinício automaticamente.

O [perfil padrão](.claude/settings-claude.json) preserva o login do Claude Code. O perfil da API genérica acrescenta `TUNING_PROVIDER=api` às opções locais. O [preset Go](.claude/settingsoc.json) segue a ordem Kimi, Qwen, GLM e DeepSeek. Sem `--models`, o Kimi lidera e o GLM atende os subagentes. Consulte a [tabela de modelos do exemplo](article/ARTICLE.md#como-escolhemos-os-modelos-no-exemplo).

Use um clone dedicado. A validação, a equipe e o workflow recusam um segundo perfil em `.claude/settings.json` na pasta do artigo. O laboratório também preserva um `settings.local.json` personalizado e recusa links para outro arquivo. Se houver conflito, use um clone novo e mantenha as configurações existentes intactas.

**Inicie a análise pelo lançador Node.js.** Ele prepara as medições, os revisores e o servidor MCP de acordo com o modo escolhido.

## Modos de análise opcionais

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

## Testes opcionais da instalação e dos agentes

O script `src/validate.mjs` testa o projeto e gera `VALIDACAO.md`. A conferência da máquina está no [passo 5](#5-valide-os-ajustes).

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

## Permissões durante a revisão

Os testes da instalação e a validação do tuning preservam os parâmetros do sistema. Para alterar o host, consulte o [procedimento de aplicação, verificação e rollback](README.md). O executor usa `dontAsk` e restringe as ferramentas a cada modo. Shell, PowerShell, leitura e edição de arquivos e acesso à web estão negados ao modelo. O bypass é exclusivo do modo individual sem ferramentas. Para desligá-lo também ali, defina `TUNING_PERMISSION_MODE=dontAsk`.

Se forneceu credenciais no terminal, feche essa sessão ao terminar. Mantenha os relatórios e os históricos do cliente fora do Git.
