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

**Sequência de execução** · `init` → `doctor` → `validate.mjs` (opcional) → `plan` → **`apply`** → `audit` → `validate`

**Primeira vez?** Comece pela [preparação](#antes-da-primeira-execução). Você vai clonar o projeto, rodar `setup` e escolher como autenticar o Claude Code.

**Já configurou?** Entre em `0001_tuning_so` e execute uma linha por vez no mesmo terminal da máquina. Se algum comando falhar, pare e leia a mensagem. O próprio Node.js inicia o Claude Code nas etapas 3 e 4. Você não precisa abrir uma conversa nem colar um prompt.

| Ordem | Comando no terminal | O que acontece |
| --- | --- | --- |
| 1 | `node src/tuning.mjs init` | Prepara o perfil do Claude Code. |
| 2 | `node src/tuning.mjs doctor` | Confere se o ambiente está pronto. |
| 2A · Opcional | `node src/validate.mjs` | Testa a instalação antes do tuning e gera `VALIDACAO.md`. Para incluir o teste da API, use `node src/validate.mjs --live` no lugar do comando local. Consome cota. |
| 3 | `node src/tuning.mjs plan --seconds 30` | Simula o tuning e mostra a proposta sem alterar o sistema. |
| **4** | **`node src/tuning.mjs apply --seconds 30`** | **Executa o tuning** com benchmark antes e depois e rollback automático se a perda se confirmar. |
| 5 | `node src/tuning.mjs audit --seconds 30` | Mede a máquina após o tuning e gera um relatório independente. |
| 6 | `node src/tuning.mjs validate` | Confere os ajustes do último `apply` e gera a comparação final em Markdown e HTML. |

Guarde o ID do `apply` para um eventual rollback. Para validar no mesmo terminal, basta o comando da etapa 6. As etapas 1, 2, 5 e 6 dispensam inferência.

[Primeiro acesso](#antes-da-primeira-execução) · [Executar passo a passo](#1-inicialize-o-perfil) · [Exemplo de validação](#6-valide-os-ajustes)

### Antes da primeira execução

No terminal, confira as versões das três ferramentas.

```bash
node --version
git --version
claude --version
```

#### Clone e crie os arquivos locais

**Escolha o bloco do seu sistema.** Execute os comandos no terminal da máquina que deseja medir. Eles criam o clone e os arquivos locais que faltarem. Essa etapa dispensa chave de API e preserva as configurações do sistema operacional.

Se já clonou o projeto ou extraiu o ZIP em `~/devops/os-tuning`, comece pelo comando que entra em `0001_tuning_so`. Se usou outra pasta, ajuste o caminho. Antes de continuar, confira se ela contém `src/tuning.mjs`.

**Linux e macOS · Bash ou Zsh**

Crie a pasta de trabalho com a conta que usará o projeto.

```bash
mkdir -p "$HOME/devops"
```

Na primeira instalação, a pasta criada já pertence ao seu usuário. Siga direto para o `git clone`.

> [!CAUTION]
> **Correção opcional de propriedade.** Se a pasta já existia e foi criada com `sudo`, confira o conteúdo antes de continuar. O `chown -R` abaixo atribui `~/devops` e todos os projetos dentro dela ao usuário atual e ao seu grupo principal. Pule este bloco em pastas compartilhadas. Nunca amplie o comando para todo o `$HOME`.

```bash
if [ -d "$HOME/devops" ] && [ ! -L "$HOME/devops" ]; then
    sudo chown -R "$(id -un):$(id -gn)" "$HOME/devops"
fi
```

Clone o repositório e prepare o laboratório.

```bash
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

#### Escolha como usar o Claude Code

Escolha apenas uma das opções abaixo. Se já configurou a conta neste clone, siga para [inicializar o perfil](#1-inicialize-o-perfil).

- **Assinatura do Claude Code** — em um clone novo, siga para o [passo 1](#1-inicialize-o-perfil). Se precisar entrar na conta, execute `claude auth login`.
- **OpenCode Go** — execute o comando abaixo uma vez. Cole a chave do Go como token, sem o prefixo `Bearer`, quando o terminal pedir. A digitação fica oculta.
- **OpenCode com modelos personalizados** — siga o [exemplo com Qwen e DeepSeek](#opencode-com-os-modelos-da-sua-escolha).
- **Outra API** — consulte as [opções de autenticação](#api-externa-opcional) e volte ao [passo 1](#1-inicialize-o-perfil).

```sh
node src/tuning.mjs config --opencode --token
```

Se já usa o OpenCode e quer trocar apenas o token, rode `node src/tuning.mjs config --token`. Isso preserva os modelos que você escolheu. Ao selecionar `--opencode` de novo sem `--models`, o programa volta à lista padrão.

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

Confira o perfil, o modo de permissões e, se usar uma API, a distribuição dos modelos. Com o reinício bloqueado, procure a mensagem `TUNING_NO_REBOOT=1 · reinício bloqueado`. Se aparecer `Pronto para simular com plan`, a preparação local terminou. Até aqui, nenhum modelo recebeu uma solicitação de inferência.

> [!IMPORTANT]
> O lançador solicita `bypassPermissions` em todas as análises do Claude Code. Esse modo dispensa as confirmações que o cliente permite pular. A [documentação de permissões do Claude Code](https://code.claude.com/docs/en/permissions) recomenda um ambiente isolado, como uma VM. Confira a origem dos arquivos antes de executar o projeto, especialmente em uma sessão administrativa. O processo herda os privilégios do terminal. As políticas do sistema e do cliente continuam valendo.

#### 2A. Teste a instalação antes do tuning (opcional)

Depois do `doctor` e antes do `plan`, rode o comando abaixo na primeira configuração de cada máquina ou após atualizar o projeto. Se já fez esse teste com a versão atual, pode seguir para a etapa 3.

```sh
node src/validate.mjs
```

O script verifica as versões das ferramentas, compara o perfil do Claude Code com a configuração esperada e executa a suíte local em ambientes de teste. Sem opções, dispensa chamadas a modelos e preserva os parâmetros do sistema. Procure `Suíte local concluída` e confira o caminho de `VALIDACAO.md`. Se aparecer `Validação incompleta`, corrija a falha e repita o teste antes de continuar.

**Usando SSH ou VS Code Remote SSH?** A suíte simula a escrita em arquivos temporários. Você pode seguir até o [apply pelo terminal remoto](#como-executar-por-ssh-ou-vs-code-remote-ssh) e desfazer os ajustes pela mesma conexão ou após reconectar.

Se a suíte falhar, confira as linhas indicadas em `VALIDACAO.md` e rode `node --test tests/tuning.test.mjs` na pasta do laboratório. A mensagem “Falhou Node.js” das versões anteriores também aparecia quando um teste falhava com uma versão compatível. O teste com o modelo só começa após a aprovação da suíte local.

**Quer testar também o Claude Code com a conta escolhida?** Na etapa 2A, use `node src/validate.mjs --live` no lugar do teste local. Ele já inclui a suíte local. Depois, envia um exemplo sintético ao modelo e exige evidência de diagnóstico MCP, revisão de rollback e validação da decisão. Por último, executa o workflow com dois revisores. Confira os resultados em `VALIDACAO.md`. A chamada consome cota, preserva os parâmetros do computador e dispensa uma carga real. A sessão interativa `teams` tem verificação própria.

### 3. Simule o tuning

Inicie a tarefa que costuma ficar lenta, como uma compilação. Mantenha a máquina ligada à tomada e execute o comando durante a carga.

```sh
node src/tuning.mjs plan --seconds 30
```

Abra `RELATORIO.md` ou `RELATORIO.html` no caminho indicado pelo terminal. Na seção **Decisão**, confira os candidatos, os valores propostos e os itens preservados. A simulação grava o relatório e mantém os parâmetros do sistema intactos. O `apply` repete a medição e a decisão. Se a carga mudar, a proposta também pode mudar. As duas etapas podem consumir cota da conta escolhida.

**A análise profunda e o alto desempenho já vêm ativos.** O executor avalia CPU, memória e os ajustes de kernel disponíveis em cada sistema. Para propor uma troca de perfil, exige CPU a partir de 50%, alimentação externa confirmada e margem de memória.

| Sistema | Perfil preferido na tomada |
| --- | --- |
| Windows | Alto Desempenho, se instalado. Sem troca de plano, pode elevar o teto de CPU de 80–99% para 100% com CPU a partir de 70% em Equilibrado ou Alto Desempenho. |
| Linux | `performance` quando disponível em `powerprofilesctl`. Se só houver Economia e Equilibrado, pode sair da economia. |
| macOS | Alta Potência quando `pmset -g cap` confirma suporte na tomada e `powermode` está disponível. Nos demais Macs, pode sair da economia para Automático. |

O perfil mais rápido pode elevar o consumo, o calor e o ruído. Para preservar o perfil atual e o teto de CPU, acrescente `--no-performance` ao `plan` e ao `apply`. Para restringir o escopo a energia ou a um alvo manual de swap, use `--basic`. Os parâmetros `--deep` e `--performance` continuam aceitos.

#### Como executar por SSH ou VS Code Remote SSH

Use o terminal do servidor, na pasta `0001_tuning_so`. A sequência é a mesma da sessão local. O `apply` e o `rollback` funcionam por SSH. A opção `--local` dispensa a IA e também funciona pelo terminal remoto.

No Linux e no macOS, mantenha o bloqueio explícito durante toda a sessão, inclusive se algum intermediário omitir as variáveis de SSH. Para uma operação longa, você pode abrir uma sessão de `tmux` antes de começar.

```sh
export TUNING_NO_REBOOT=1
```

- **Acesso.** O `doctor` reconhece `SSH_CONNECTION`, `SSH_CLIENT`, `SSH_TTY` ou sinais do VS Code Server. Em uma sessão remota reconhecida, o executor bloqueia até a pergunta de reinício, mesmo com `TUNING_NO_REBOOT=0`.
- **Permissão.** Quando `sysctl` ou `pmset` exigirem elevação, execute `sudo -v` no mesmo terminal antes de aplicar ou reverter. O executor usa `sudo -n` para esses comandos. Se faltar autorização, a operação falha sem pedir senha. Uma sessão que já roda como root chama as ferramentas diretamente.
- **Servidor Linux sem sensor de energia.** Se você confirmou que a alimentação é fixa e a máquina não tem bateria, use `export TUNING_FIXED_AC=1` antes do `plan` e mantenha a variável no `apply`. Em notebooks, deixe a detecção automática.
- **Reconexão.** Guarde o ID que aparece em `Execução` ao iniciar o `apply`. Volte à mesma máquina, conta e pasta. Use esse ID em `validate ID` ou `rollback ID`. O relatório e o diário ficam em `.runs/ID/`. A reversão dispensa a API.

Se a sessão cair durante a escrita, confira primeiro se o processo continua ativo. Ao receber `SIGHUP`, o executor tenta desfazer o que já registrou durante o `apply` ou terminar um `rollback` em andamento. Uma interrupção forçada pode impedir a recuperação. Confira `RELATORIO.md`, `rollback.json` e a trava `.runs/escrita.lock` antes de repetir qualquer comando de escrita. Nunca remova a trava enquanto houver uma operação ativa.

Se encontrar uma trava após uma interrupção, siga [Como recuperar uma escrita interrompida](#como-recuperar-uma-escrita-interrompida).

### 4. Aplique o tuning

**É aqui que os ajustes podem ser gravados.** Mantenha a mesma tarefa em execução. O laboratório aceita o PowerShell com ou sem elevação. Se o ajuste exigir uma permissão do Windows, use uma sessão que já tenha essa autorização. Para a conferência e o rollback, preserve o clone e o acesso aos arquivos daquela execução.

```sh
node src/tuning.mjs apply --seconds 30
```

Ao concluir sem reversão, o terminal e os dois relatórios mostram os próximos comandos na ordem de execução. Primeiro vem o `audit` com a mesma duração da medição. Depois vem o `validate` com o ID desta aplicação. Copie as linhas para executá-las ou siga as etapas 5 e 6.

**Preciso escrever `--deep`?** O `plan` e o `apply` do roteiro já avaliam os ajustes profundos. Para a mesma medição, `apply --seconds 30` e `apply --deep --seconds 30` oferecem os mesmos candidatos. O `--deep` define o escopo da análise. Ele não aumenta o tempo de raciocínio do modelo.

**Quanto tempo devo medir?** Com `--seconds 30`, o programa observa a máquina por pelo menos 30 segundos antes e mais 30 segundos depois dos ajustes. A análise da IA, os benchmarks e a aplicação levam tempo adicional. Uma perda confirmada antecipa a reversão e encerra o fluxo antes da segunda janela. Se a compilação alterna entre CPU e I/O em ciclos de um minuto, use `--seconds 60` em `plan`, `apply` e `audit`. Mantenha a carga durante as duas janelas. Uma janela longa que inclui tempo ocioso pode esconder o gargalo.

Sem `--seconds`, o modo profundo usa dez segundos por janela. O `audit` sem duração faz duas leituras curtas. No Linux, informar apenas um alvo manual com `--swappiness` isola esse experimento. Para combiná-lo com outros ajustes, informe `--deep` e, se quiser incluir também o perfil de energia, `--performance`.

O executor mede a máquina, consulta o Claude Code e confere as condições de cada ajuste antes de gravar. Depois, relê os valores e salva o relatório. Mesmo uma proposta vazia pode consumir cota. A opção `--local` dispensa o modelo e usa todos os candidatos elegíveis. Use `--only` para limitar uma aplicação local a um único ajuste.

| Mensagem do `apply` | Próximo passo |
| --- | --- |
| Concluída | Guarde o ID da aplicação e prossiga para o `audit`. |
| Concluída sem alterações | Confira a seção **Decisão**. Uma máquina ociosa ou sem ajuste elegível pode permanecer como está. Você ainda pode executar `audit` e `validate`. |
| Perda confirmada · rollback automático | Pare na etapa 4. Consulte a conferência final na pasta do próprio `apply`. |
| Falha | Pare e abra o relatório. Confira se o estado anterior foi restaurado ou se há algum ajuste pendente antes de executar outro `apply`. |

#### Como funciona o benchmark automático?

**O próprio `apply` cuida da medição e da reversão nos três sistemas.** Se houver ajustes selecionados, ele aquece a carga e mede a referência antes da primeira escrita. Confere de novo as condições de cada ajuste, grava o diário e aplica o plano. Em seguida, executa a mesma carga com os novos parâmetros. Um plano vazio dispensa o benchmark comparativo. O modelo não escolhe o limite de perda.

O padrão é CPU e memória. Você pode [escolher as cargas do benchmark](#como-escolher-as-cargas-do-benchmark) para incluir paginação, compilação, banco de dados e Docker com `--workloads`.

| Medição | O que entra na decisão |
| --- | --- |
| CPU | Quantos MiB de entrada por segundo uma thread consegue comprimir com DEFLATE, descomprimir e conferir em blocos de 512 KiB. |
| Memória | Quantos MiB por segundo o processo copia entre dois buffers de 8 MiB. A hierarquia de cache também influencia esse valor. |
| Swap e paginação | A coleta do SO mostra o uso de swap e a atividade de paginação disponível. O teste não força falta de RAM nem usa a ocupação da swap como gatilho para reverter. |

Cada série descarta o aquecimento e usa a mediana de sete rodadas por métrica. Quanto maior a vazão na unidade indicada, melhor. Para cada coluna, a variação é `100 × (mediana da etapa / mediana inicial − 1)`. A decisão usa valores sem arredondamento.

**Quando ele desfaz?** Se uma mediana cair pelo menos 5%, o executor repete a série inteira. Se a mesma métrica ficar novamente em 95% da referência ou abaixo, ele tenta desfazer todos os ajustes daquela aplicação em ordem inversa. Um ganho em memória não compensa uma perda confirmada em CPU. Se a queda não se repetir na mesma métrica, o resultado fica inconclusivo e o ajuste permanece. Mantenha a carga externa estável. Concorrência, temperatura e cache podem afetar até duas séries seguidas.

Por exemplo, com 200 MiB/s antes do ajuste, 190 e 189 MiB/s nas duas séries acionam a reversão. Com 190 e 197 MiB/s, o executor mantém o ajuste. O limite de 5% é uma escolha do laboratório. Para avaliar o efeito no seu serviço, compare também a latência, a vazão ou a duração do mesmo trabalho.

**Quer medir sem aplicar nada?** Execute `node src/tuning.mjs benchmark` na pasta do laboratório. Essa referência é independente, dispensa a IA e não substitui a medição do próximo `apply`. Para explicitar as proteções, `node src/tuning.mjs apply --seconds 30 --benchmark --auto-rollback` equivale ao comando da etapa 4. Escolha somente uma das formas. A duração do benchmark é adicional às janelas de observação de `--seconds`.

| Código do `apply` | O que fazer |
| --- | --- |
| `0` | Siga para `audit` e `validate`. Confira se houve ajustes e se alguma queda ficou inconclusiva. |
| `2` | Houve perda confirmada. O executor desfez a aplicação, conferiu os valores originais e concluiu a nova medição. Pare aqui e abra o relatório desse `apply`. |
| `1` | Houve uma falha ou pendência. Se a referência falhar, não há escrita. Se a medição falhar após uma escrita, o executor tenta reverter. Confira o diário e o relatório antes de repetir. |

Em `RELATORIO.html` e `RELATORIO.md`, leia **Benchmark por carga de trabalho** e **Verificação automática do rollback**. As duas respostas são independentes. Mesmo com todos os parâmetros restaurados, a vazão pode continuar abaixo da referência. Se a medição final falhar, o programa ainda confere os parâmetros e retorna `1`. As sete amostras de cada série ficam em `.runs/ID/benchmark.json`. O caminho do relatório aparece no terminal.

### 5. Meça a máquina depois do tuning

Mantenha a mesma carga de trabalho para comparar as medições em condições semelhantes.

```sh
node src/tuning.mjs audit --seconds 30
```

O `audit` mede duas janelas sem IA e sem escrita no sistema. O percentual exibido mostra a oscilação da sonda durante esta auditoria. Ao final, ele mostra o comando `validate` com o ID do último `apply` deste terminal. Se aparecer `validate ID`, substitua `ID` pelo identificador do `apply`. O ID do próprio `audit` só identifica a medição independente.

### 6. Valide os ajustes

**Os valores que o tuning aplicou continuam ativos?** Para conferir, execute no mesmo terminal do `apply`.

```sh
node src/tuning.mjs validate
```

O programa encontra o último `apply` desta sessão no mesmo clone, exibe o ID selecionado e compara cada valor atual com o alvo registrado. Você pode rodar `audit` entre as duas etapas. A validação preserva as configurações do sistema e dispensa a API.

O `validate` recupera o benchmark do `apply` sem repetir a carga. A variação da sonda SHA-256 do `audit` é uma medição independente. Ela não dispara uma reversão.

#### Abra o relatório final

O terminal mostra dois caminhos na pasta `.runs/ID` da validação. Escolha o formato que preferir. O programa mantém os dois arquivos e dispensa qualquer pergunta ou abertura automática.

| Onde você está | Arquivo | Como abrir |
| --- | --- | --- |
| Terminal ou servidor sem interface gráfica | `RELATORIO.md` | Use `cat "caminho/RELATORIO.md"` no Linux e no macOS ou `Get-Content -Encoding UTF8 "caminho/RELATORIO.md"` no PowerShell. Substitua o caminho pelo exibido. |
| Computador com navegador | `RELATORIO.html` | Abra o arquivo local com um duplo clique ou use a opção de abrir arquivo no navegador. Funciona offline. |

Confira **Benchmark por carga de trabalho** e depois **Resultado medido durante o apply**. A comparação recupera as duas coletas da aplicação original. Em seguida, **Validação do tuning** mostra se os alvos continuam ativos agora. Se faltar uma coleta confiável, o programa indica que a comparação está indisponível. Isso também pode ocorrer em aplicações antigas.

Por exemplo, se a vazão SHA-256 subir de 200 para 225 MiB/s, a sonda ganhou 12,5%. Se a CPU cair de 80% para 75%, o uso caiu 5 pontos percentuais. Uma diferença na RAM ou na swap indica mudança de uso. Para saber se a tarefa ficou mais rápida, cronometre a mesma carga várias vezes e compare as medianas.

Imagine que o `apply` tenha alterado a `swappiness` de 60 para 50. Se a leitura atual for 50, o ajuste está confirmado. Se tiver voltado para 60, o relatório aponta a divergência. O `validate` apenas informa o que encontrou.

| Resultado | Como interpretar |
| --- | --- |
| Confirmado | O valor atual coincide com o alvo e o contexto do ajuste continua válido. |
| Divergente ou inválido | O valor mudou ou o sistema já não atende às condições originais. Consulte o relatório antes de decidir o que fazer. |
| Pendente | A aplicação registrou menos ajustes do que o plano previa. Confira a execução original. |
| Nada a validar | O último `apply` não selecionou ajustes. |

Divergências e pendências devolvem código de erro. Para avaliar se o trabalho ficou mais rápido, compare as medições do `audit` e repita a tarefa nas mesmas condições.

**Quando informar um ID?** Se mudou de terminal, reiniciou a máquina ou quer conferir uma execução anterior, use `node src/tuning.mjs validate 20000101T120000Z-a1b2c3d4`. Substitua o exemplo pelo ID do `apply` desejado. A consulta explícita preserva a referência da sessão.

Cada execução tem um ID próprio. Para localizar o último `apply`, o programa usa o identificador fornecido pelo terminal ou, na ausência dele, o identificador do processo que iniciou o Node.js. Fora do `tmux`, a referência da sessão remota também leva em conta a conexão e o terminal SSH, quando disponíveis. O programa guarda a referência em `.runs` sob um nome calculado por hash. Se o registro estiver ausente ou incompleto, a conferência automática para. Use o ID explícito para aplicações antigas sem referência de sessão.

#### Qual é a diferença entre os comandos de validação?

| Sua pergunta | Comando | Relatório |
| --- | --- | --- |
| Antes do tuning, a instalação está pronta? | `node src/validate.mjs` após o `doctor` (2A, opcional) | `VALIDACAO.md` |
| Depois do tuning, os ajustes continuam ativos e o que variou? | `node src/tuning.mjs validate` após o `audit` (6) | `RELATORIO.md` e `RELATORIO.html` |

#### Como desfazer se necessário

Quando há ajustes registrados no diário, a última linha do `validate` mostra o comando de `rollback` com o **ID do `apply`** já preenchido. A reversão é opcional. Se quiser desfazer os ajustes, copie essa linha do terminal ou do relatório. Se houver divergências, confira o relatório antes de prosseguir. Execute no mesmo clone e na mesma máquina. Se o ajuste exigiu `sudo`, renove a autorização com `sudo -v`. O exemplo abaixo usa um ID fictício.

```sh
node src/tuning.mjs rollback 20000101T120000Z-a1b2c3d4
```

#### Como saber se o rollback deu certo?

**A conferência é automática.** O `rollback` lê novamente os parâmetros ao final e compara cada valor com o que foi registrado antes do `apply`. O terminal mostra o resumo e cada ajuste. Abra **Verificação automática do rollback** em `RELATORIO.md` ou `RELATORIO.html` para comparar o valor original, o alvo do `apply` e a leitura final.

| Resultado | O que aconteceu |
| --- | --- |
| Restaurado | O executor restaurou o parâmetro e confirmou o valor original na leitura final. |
| Já estava no valor original | O parâmetro já tinha voltado ao valor anterior. O executor evitou uma nova escrita. |
| Pendente | O valor divergiu, o contexto mudou, faltou um registro ou a leitura final falhou. Confira o motivo indicado para o ajuste. |

Se outro processo escolheu um terceiro valor, o executor o preserva. Com pendências, o comando retorna código `1`. Depois de verificar a causa, você pode repetir o `rollback` com o mesmo ID do `apply`. Mantenha a pasta `.runs` e use o mesmo clone e a mesma máquina, inclusive se entrar por uma nova sessão SSH.

Com uma referência válida, o rollback manual também repete o benchmark e mostra **Após rollback** no relatório da reversão. Um histórico antigo ou um `benchmark.json` inválido não impede restaurar e conferir os parâmetros pelo diário. CPU, memória livre e vazão variam com a carga. **Não é preciso rodar `validate` após o rollback.** Esse comando compara o estado atual com os alvos do `apply` e pode indicar divergência justamente porque a reversão deu certo.

## Referência e opções avançadas

### Como recuperar uma escrita interrompida

O Windows fechou durante um `apply` e o `doctor` encontrou `.runs/escrita.lock`? Volte ao mesmo clone e à mesma máquina. Na pasta `0001_tuning_so`, execute no PowerShell, no Linux ou no macOS, inclusive por SSH.

```sh
git pull --ff-only
node src/tuning.mjs recover
```

O primeiro comando atualiza uma instalação antiga. O segundo não consulta a IA, não encerra processos, não reinicia e não altera parâmetros. Se o arquivo já não existir, o comando apenas informa que não há trava pendente. Evite apagar a trava ou encerrar todos os processos Node. Outros serviços e até o VS Code podem depender deles.

| O que apareceu | Como prosseguir |
| --- | --- |
| Operação ativa ou PID inacessível | Aguarde o processo terminar. Confira a janela original. O executor preserva a trava quando não consegue confirmar a interrupção. |
| Trava órfã arquivada | O marcador original fica em `.runs/escrita-….lock.bak`. Preserve a pasta `.runs`. |
| Diário identificado | Use o `validate ID` sugerido para conferir os alvos. Se a execução ficou parcial ou você deseja voltar ao estado anterior, use o `rollback ID` indicado. A reversão confere os valores automaticamente. |
| Sem diário identificado | Confira o último relatório. Uma interrupção de `benchmark` ou antes da primeira escrita pode não ter diário. Se a versão antiga foi interrompida durante um rollback, recupere o ID do `apply` original. |
| Arquivo inválido, redirecionado ou de outro clone | Preserve a evidência. Confira a máquina, o caminho, a conta e as permissões da pasta antes de prosseguir. |

Depois de resolver as pendências, execute `node src/tuning.mjs doctor --local` e refaça o plano. **Recuperar a trava não desfaz o tuning.** Nenhuma conclusão sobre o estado do sistema depende da idade do arquivo.

A versão atual registra ID, PID, horário, operação e um identificador do host e do clone. Uma transação exclusiva do SQLite local impede que dois processos deste clone façam a recuperação e a escrita ao mesmo tempo. O sistema solta a transação quando o processo termina. Para marcadores antigos que contêm somente o ID, o programa também procura outro executor ativo. Trabalhe em uma pasta local da máquina alvo. Clones independentes não compartilham a mesma trava.

### Como escolher as cargas do benchmark

Na máquina de desenvolvimento, medir compilação pode ser mais útil do que medir a inicialização de um contêiner. No servidor de banco, uma consulta sintética ajuda a observar concorrência de CPU e memória. Para começar, escolha uma carga curta e mantenha o trabalho externo estável.

| Nome em `--workloads` | Trabalho medido | Interpretação |
| --- | --- | --- |
| `cpu` | Compressão e descompressão DEFLATE | MiB/s em uma thread |
| `memory` ou `ram` | Cópia verificada entre dois buffers de 8 MiB | MiB/s, com influência do cache |
| `swap` | Leitura e escrita distribuídas por páginas em 48 MiB | Milhões de acessos por segundo e telemetria de paginação do SO |
| `compile` | Compilação de JavaScript gerado localmente pelo V8 e criação do cache de código | Compilações por segundo, sem abrir o repositório da sua aplicação |
| `database` | Transações com atualização e leitura conferida em uma tabela SQLite de 4.096 linhas em memória | Transações por segundo, sem credenciais ou conexão com bancos do usuário |
| `docker` | Criação, execução de SHA-256 e remoção de um contêiner Linux | Ciclos por segundo, incluindo o custo do cliente e do mecanismo Docker |

**Para medir sem gravar ajustes**, escolha uma linha. O comando aceita a mesma sintaxe no Windows, Linux e macOS. Use nomes separados por vírgula, sem espaços.

```sh
node src/tuning.mjs benchmark --workloads compile
node src/tuning.mjs benchmark --workloads swap,database
node src/tuning.mjs benchmark --workloads cpu,memory,swap,compile,database
```

**Para usar a carga na decisão de rollback**, substitua as etapas 3 e 4 pelas linhas correspondentes. O `plan` registra a seleção sem executar a carga. O `apply` faz nova análise e usa os perfis informados nessa chamada. CPU e memória continuam ativos no `apply`, inclusive quando a lista contém apenas perfis adicionais.

```sh
node src/tuning.mjs plan --seconds 30 --workloads swap,compile,database
node src/tuning.mjs apply --seconds 30 --workloads swap,compile,database
```

No Windows, consulte o [ensaio completo com OpenCode Go, cinco cargas e rollback no PowerShell](article/ARTICLE.md#ciclo-assistido-no-windows-com-cinco-cargas-e-reversão). O exemplo confere a integração ao vivo, preserva o ID da aplicação e compara o horário do boot antes e depois.

**Para incluir Docker**, use um mecanismo local com suporte a contêineres Linux e a imagem confiável `alpine:3.21`. No Windows, selecione contêineres Linux no Docker Desktop. O executor não instala o Docker, não inicia o serviço e não baixa imagens. Se precisar preparar a imagem, execute `docker pull alpine:3.21` por conta própria. O download é uma etapa separada.

```sh
docker image inspect alpine:3.21
node src/tuning.mjs benchmark --workloads docker
node src/tuning.mjs plan --seconds 30 --workloads all
node src/tuning.mjs apply --seconds 30 --workloads all
```

O perfil `all` exige os seis testes. Sem Docker, prefira a lista de cinco perfis. O contêiner usa uma CPU, limite de 64 MiB, usuário sem privilégios, raiz somente leitura, rede desativada e nenhum volume do host. Uma série executa oito contêineres em sequência, incluindo o aquecimento. O ID da imagem precisa permanecer igual durante toda a comparação. Falha de um perfil solicitado interrompe a referência antes da escrita ou inicia a tentativa de reversão se o ajuste já foi gravado.

**Como interpretar o perfil de swap?** O programa verifica se há pelo menos 384 MiB disponíveis para iniciar esse perfil. A decisão usa a vazão dos acessos a páginas. O relatório mostra separadamente a ocupação de swap e os contadores do sistema. No Linux e no macOS, confira entradas e saídas de páginas. No Windows, as taxas de leitura e gravação incluem arquivos mapeados. Se não houve paginação, a rodada mede páginas residentes. O programa não força esgotamento de memória, não cria swap e não mede diretamente a velocidade do dispositivo de swap.

Cada carga tem sua própria mediana. Se uma delas perder pelo menos 5% nas duas séries, a reversão alcança todo o plano. O `validate` reapresenta os dados salvos. O `rollback ID` usa a seleção original para a medição final. Mesmo se o Docker ficar indisponível, a restauração dos parâmetros é tentada primeiro. O relatório indica se a medição final ficou incompleta.


As próximas seções detalham alternativas ao roteiro acima. Use apenas as que se aplicam ao seu caso.

### API externa opcional

Os comandos abaixo funcionam no **PowerShell do Windows, Bash do Linux e Zsh do macOS**. Os comandos `config` e `configure` são equivalentes. Ambos atualizam `.claude/provider.local.env` na pasta do artigo. Depois, rode `init` para preparar o perfil do Claude Code. A cada execução com API, o lançador relê a credencial desse arquivo. Você pode fechar o terminal e continuar em outra sessão sem exportar a chave ou o token.

Usamos o [OpenCode Go](https://opencode.ai/docs/console/go/) como exemplo para controlar custos. Confira o plano e a política de dados antes de usar o serviço. O [guia oficial do OpenCode para Claude Code](https://opencode.ai/docs/console/harnesses/claude-code/) orienta usar `ANTHROPIC_AUTH_TOKEN`. A chave emitida pelo painel do Go é o valor que você cola em `config --opencode --token`. O [Claude Code](https://code.claude.com/docs/en/env-vars) acrescenta o prefixo `Bearer` ao enviar o cabeçalho `Authorization`.

#### OpenCode com os modelos da sua escolha

Para usar Qwen e DeepSeek, termine o comando em `--token` e pressione **Enter**. Execute em um terminal interativo.

```sh
node src/tuning.mjs config --no-reboot 1 --url "https://opencode.ai/inference/go/anthropic" --models "qwen4-max,deepseek-v4.1-flash" --token
```

Antes de colar o token, confira o domínio exibido. O programa extrai o domínio e a porta, quando houver, da URL informada. Ao trocar apenas a credencial, ele usa a URL salva em `.claude/provider.local.env`. Para o exemplo acima, a mensagem será a seguinte.

```text
Digite o token para opencode.ai (entrada oculta, confirme com Enter) ·
```

Cole o token sem o prefixo `Bearer` e pressione **Enter**. Nenhum caractere aparece enquanto você digita. Use **Ctrl+C** para cancelar. O comando salva o token em `ANTHROPIC_AUTH_TOKEN`, limpa `ANTHROPIC_API_KEY` e registra a lista em `ANTHROPIC_MODELS` no mesmo `.claude/provider.local.env`. Em outros provedores que exigem `X-Api-Key`, use `--apikey`.

O atalho `--opencode` equivale à URL do Go. Omitir `--models` ao configurar o Go seleciona o preset. Informar a lista substitui o preset. Para trocar só a credencial e preservar os modelos atuais, use `node src/tuning.mjs config --token`.

Após salvar, confira o arquivo e execute as duas primeiras etapas do roteiro.

```sh
node src/tuning.mjs env
node src/tuning.mjs init
node src/tuning.mjs doctor
```

Com os dois modelos do exemplo, o `doctor` deve mostrar `FABLE=qwen4-max · OPUS=qwen4-max · SONNET=deepseek-v4.1-flash · HAIKU=deepseek-v4.1-flash`. O Qwen inicia a análise e o DeepSeek atende os subagentes. Confira se sua conta oferece os modelos escolhidos. Se quiser validar a integração antes de [simular o tuning](#3-simule-o-tuning), execute `node src/validate.mjs --live` na etapa 2A.

> [!CAUTION]
> Também é possível fornecer o valor diretamente com `--token "VALOR"` ou `--apikey "VALOR"`. Nesse caso, o programa salva a credencial sem perguntar. A linha de comando pode aparecer no histórico do terminal ou na lista de processos. Prefira a entrada oculta. Para automação, use `config --from-env`.

#### Quando o teste do OpenCode falha

**Chave pessoal ou conta de serviço?** No [Go e Go Plus](https://opencode.ai/docs/console/go/), use uma chave pessoal do assinante ou uma chave de serviço do workspace. Para Go Teams, o guia indica a chave pessoal de um membro. Uma [conta de serviço](https://opencode.ai/docs/console/api) tem orçamento e permissões próprios. A permissão `Models only` permite listar e chamar modelos. Confira a validade da chave e os modelos permitidos antes de mudar permissões. Use `--token` nos dois casos.

**Como conferir a chave sem gastar tokens de inferência?** Depois de `init`, você pode substituir o `doctor` da etapa 2 pelo comando abaixo, exclusivo do Go.

```sh
node src/tuning.mjs doctor --go-access
```

O comando consulta o [uso do Go](https://opencode.ai/docs/console/go/) via HTTPS e mostra o percentual consumido em cinco horas, na semana e no mês. A resposta **consulta aceita** confirma o acesso à consulta. A autorização para cada modelo e o funcionamento das ferramentas ainda dependem do `--live`. O `doctor` sem essa opção mantém a verificação local da configuração do Go.

A mensagem antiga “Nenhum ajuste autorizado” indicava que o executor parou antes da escrita. Ela aparecia também quando o cliente encerrava por tempo, cota ou limite de turnos. Só essa frase não identifica uma recusa de autenticação.

1. Confira a conta no [painel do OpenCode](https://opencode.ai/console). Use uma chave vigente do workspace com Go. A URL do Go termina em `/go/anthropic`. A rota `/inference/anthropic` usa o Console fora do Go e pode consumir saldo. O Claude Code acrescenta `/v1/messages` à base.
2. Se a URL estiver errada, corrija a configuração com `node src/tuning.mjs config --opencode --models "qwen4-max,deepseek-v4.1-flash" --token`. Se só a chave mudou, use `node src/tuning.mjs config --token`. Cole o valor completo sem `Bearer`. Preserve o prefixo original da chave.
3. Execute `node src/tuning.mjs init`, depois `node src/tuning.mjs doctor` e então `node src/validate.mjs --live`. O teste consome cota e grava `VALIDACAO.md`. Verifique se a saída indica **OpenCode Go**, **ANTHROPIC_AUTH_TOKEN** e a origem esperada. Uma configuração de API em `.claude/provider.local.env` tem prioridade sobre as variáveis do terminal.
4. Localize a última etapa iniciada. O **teste 1/2** exige diagnóstico MCP, revisão do subagente e decisão válida. O **teste 2/2** confere o workflow com dois revisores. Uma falha nessa segunda etapa pode ocorrer mesmo depois de a primeira chamada funcionar.

| Indicação do cliente | O que conferir |
| --- | --- |
| HTTP 401 ou autenticação recusada | Validade da chave, workspace e rota. Troque uma chave expirada ou exposta. |
| HTTP 403 ou acesso recusado | Plano, permissões e acesso aos dois modelos. O [Go exige a região Global para DeepSeek](https://opencode.ai/docs/console/go/). Se a política do workspace restringir a região, escolha outro modelo permitido. |
| Cobrança, cota ou limite de uso | Saldo, franquia do modelo e prazo para renovação. |
| Modelo ou rota indisponível | ID no catálogo do plano e URL sem `/v1`. |
| Limite de turnos, decisão divergente ou workflow incompleto | Confira a versão do CLI e o suporte a ferramentas. Preserve as verificações do executor. |

Para isolar uma falha de modelo, use um único ID permitido, por exemplo `node src/tuning.mjs config --models "glm-5.4"`. Repita o passo 3. Para restaurar a dupla, rode `node src/tuning.mjs config --models "qwen4-max,deepseek-v4.1-flash"` e repita o passo 3. A opção `--models` sozinha preserva a credencial. Evite compartilhar o arquivo local ou a saída de `env`, que revela parte do segredo.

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

Use `--token` com OpenCode. Para as demais APIs, escolha `--apikey` ou `--token` conforme o provedor. Se você passar as duas ou omitir ambas, o comando encerra sem alterar o arquivo. Ao informar uma URL, o comando pede uma nova credencial.

### Como atualizar só o que mudou

| O que você quer fazer | Comando |
| --- | --- |
| Substituir a chave em provedores que usam `X-Api-Key` | `node src/tuning.mjs config --apikey` |
| Substituir o token e limpar a chave | `node src/tuning.mjs config --token` |
| Trocar os modelos e manter a credencial, inclusive no OpenCode | `node src/tuning.mjs config --models "A,B"` |
| Bloquear o reinício | `node src/tuning.mjs config --no-reboot 1` |
| Permitir a pergunta no fim de uma aplicação em terminal local | `node src/tuning.mjs config --no-reboot 0` |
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
| `ANTHROPIC_API_KEY` | Chave do serviço para autenticação por `x-api-key`. No OpenCode, deixe vazio. |
| `ANTHROPIC_AUTH_TOKEN` | No OpenCode, cole aqui a chave do painel sem o prefixo `Bearer`. Se os dois campos estiverem preenchidos, o token tem prioridade. Só uma credencial é enviada. |
| `ANTHROPIC_MODELS` | Use de um a quatro IDs separados por vírgula, do mais inteligente ao menos inteligente. No OpenCode, deixe vazio para usar o preset. |

O laboratório identifica o [OpenCode](https://opencode.ai/docs/console/harnesses/claude-code/) pelas URLs oficiais `https://opencode.ai/inference/go/anthropic` e `https://opencode.ai/inference/anthropic`. Nos dois casos respeita a lista informada e envia a credencial como `ANTHROPIC_AUTH_TOKEN` ao Claude Code. Por compatibilidade, nesses dois endereços o `config` também converte uma chave recebida por `--apikey` ou importada do ambiente em token. Se você já usava a chave no arquivo antigo, o lançador continua a enviá-la como token. Confira se seu plano oferece esses modelos.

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
ANTHROPIC_API_KEY=(vazio)
ANTHROPIC_AUTH_TOKEN=abcdefghij********
ANTHROPIC_MODELS=(vazio)
```

Neste exemplo, a lista vazia ativa o preset do OpenCode. Se você especificar `--models`, o `env` mostra os IDs escolhidos e o `doctor` mostra a distribuição após o `init`. O `env` lê apenas o arquivo local e dispensa o Claude Code, a rede e o acesso às demais variáveis do terminal. Evite publicar a saída, pois ela contém parte da credencial.

### O que o diagnóstico verifica

O `doctor` verifica o sistema, Node.js, Git, Claude Code, permissões do perfil, skills, MCP, workflow, diretório de relatórios e trava de escrita. No clone Git, também confere se as configurações privadas estão ignoradas. Com a assinatura, consulta `claude auth status --json` e não imprime seus dados pessoais. Com API, verifica a URL, a presença da credencial e o mapa de modelos. Uma pendência devolve código diferente de zero. Corrija o item indicado e repita o comando.

A validade da credencial no servidor, o saldo e o acesso efetivo aos modelos só podem ser confirmados durante uma chamada real. Se você quer apenas medir a máquina, use `doctor --local` para dispensar a conferência da conta.

No perfil externo, o `doctor` mostra os quatro aliases. Nas próximas execuções, o lançador lê o arquivo automaticamente. Depois de trocar a URL, a credencial ou a lista de modelos, repita `init` e `doctor`. Se faltar a credencial, a análise para sem trocar de conta. Para voltar à assinatura, use `node src/tuning.mjs init --provider claude`. Essa escolha vale até uma nova inicialização. Enquanto houver campos de API preenchidos no arquivo externo, `init` sem opções voltará a selecioná-lo.

### Medição adicional de controle

Para obter uma medição de controle, você também pode executar o `audit` antes de aplicar qualquer ajuste. Para estimar o paralelismo de uma carga de 1.536 MiB por tarefa, use a opção abaixo.

```bash
node src/tuning.mjs audit --seconds 15 --job-mib 1536
```

Abra o `RELATORIO.md` indicado pelo terminal. Confira as duas medições e a seção **Conferência e rollback**. Nesta rodada de controle, o resultado esperado é `Sem ajuste de sistema registrado nesta execução.`

## Como funciona a análise

A automação usa `/goal`, a [skill principal](.claude/skills/tuning/SKILL.md), a especialidade do SO, dois revisores disponíveis e um servidor MCP local com diagnóstico e validação. A gravação é exclusiva do executor após o retorno da decisão.

Para abrir a revisão interativa, rode `node src/tuning.mjs teams`. O lançador inicia `/tuning`, que encaminha para `/tuning-windows`, `/tuning-linux` ou `/tuning-macos`. Essa opção pede uma equipe em processo e não aplica ajustes. Segundo a [documentação do Claude Code](https://code.claude.com/docs/en/agent-teams), equipes são experimentais e não são criadas em `-p`. A automação usa subagentes. O modo `--solo` dispensa delegação e MCP.

Em `teams`, a primeira abertura pode pedir tema, confiança na pasta e confirmação do modo de permissões. Confira o caminho e use um ambiente isolado. O aviso `Instruction file not loaded` para `CLAUDE.md` ou `AGENTS.md` pode aparecer porque o perfil bloqueia `Read`. Mantenha o bloqueio. O lançador fornece as regras da decisão e a skill `/tuning` orienta a equipe. Confira as ações com `node src/validate.mjs --team ID` após sair.

O CLI pode entregar as respostas dos colegas ao líder automaticamente. Nessa modalidade, o verificador compara o texto de cada parecer e de cada confirmação com o turno concluído do colega. Confere também a mensagem enviada pelo líder no histórico de quem a recebeu e a ordem das entregas antes da validação MCP. A ausência de uma resposta ou uma alteração no texto invalida a prova. Clientes que registram as duas respostas explícitas de cada colega por `SendMessage` continuam compatíveis.

## Testes opcionais do projeto e das integrações

O script `src/validate.mjs` testa o projeto e gera `VALIDACAO.md` na etapa 2A, entre `doctor` e `plan`. Se já concluiu o teste, pode dispensar a repetição. Para conferir os ajustes da máquina, use [`tuning.mjs validate`](#6-valide-os-ajustes). A opção `--live` e as revisões consultam a conta selecionada e consomem cota.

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
> **Preserve o acesso à máquina.** O executor não configura SSH, chaves, agente SSH, Git, DNS, VPN, firewall, TCP, filas de conexão, serviços ou perfis do shell. Faça o `plan` primeiro e mantenha uma segunda conexão disponível para conferir o acesso. Veja [como aplicar e reverter por SSH](#como-executar-por-ssh-ou-vs-code-remote-ssh). Ajustes globais de CPU e memória podem afetar a latência de outros processos. Se a estação atende usuários, teste uma hipótese por vez com `--only`, em uma janela de manutenção. Um reinício encerra as conexões ativas. O bloqueio de reinício vem ativo por padrão.

## Tuning profundo de CPU, memória e kernel

O `plan` e o `apply` incluem a análise profunda por padrão. A execução consulta o modelo, limita a resposta à lista local, mede novamente e só grava valores admitidos. Aplique na tomada e com uma carga representativa. Um plano vazio é válido. `—` indica dado indisponível.

| Sistema | Opções do modo profundo |
| --- | --- |
| Linux | `autogrupo` para disputa por CPU, `dirty_bg` para writeback, `cache_vfs` para metadados, `swappiness` para paginação, `page_cluster` para zram, `mapas` para limites do kernel. |
| macOS | `maxfiles` para pressão de arquivos abertos. A sessão pode elevar o limite soft de descritores, ajustar a prioridade e conter a demanda de RAM. A swap permanece dinâmica. |
| Windows | `compressao` para o gerenciador de memória e `cpu_max_ac` para o teto do processador no plano ativo. O arquivo de paginação é preservado. |
| Todos | `session` ajusta o paralelismo de CMake, Cargo, Go e .NET e pode reduzir a pressão dos coletores de memória. O escopo é o terminal filho. |

Para desenvolver ou compilar, uma sessão pode ser suficiente. Ela funciona sem chave em um terminal interativo. Inicie no diretório da carga, rode o trabalho no novo shell e use `exit` para sair. O relatório e `sessao.json` ficam na pasta do laboratório. Processos que sobreviverem ao shell conservam o ambiente herdado.

**Linux e macOS**

```bash
"$HOME/devops/os-tuning/0001_tuning_so/tuning.sh" session --job-mib 1536 --seconds 10
```

**Windows**

```powershell
node "$HOME\devops\os-tuning\0001_tuning_so\src\tuning.mjs" session --job-mib 1536 --seconds 10
```

Acrescente `--quiet` para testar a responsividade durante builds. Em Unix, `--nofile 4096` permite elevar o limite soft até o teto permitido. O programa não reduz um limite já maior.

Para o procedimento completo, veja [como aplicar o tuning](#4-aplique-o-tuning).

Use `--only ID` para isolar uma ação. O teto de mapeamentos no Linux continua exigindo um valor explícito, como `--maps 262144`. Exemplos de hipóteses isoladas seguem abaixo.

```bash
./tuning.sh plan --deep --only dirty_bg
```

```powershell
node src/tuning.mjs plan --deep --only cpu_max_ac
```

Algumas consultas e alterações da compressão exigem permissões administrativas no Windows. Você pode usar a mesma sessão autorizada para o ciclo inteiro. Para testar uma regra de forma isolada e sem API, use `--local --only compressao`.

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
| `env` | Mostra a configuração local com as credenciais mascaradas. |
| `init` | Gera `.claude/settings.local.json` no módulo, sem chave. Preserva arquivos personalizados e alterna entre presets conhecidos. |
| `doctor` | Verifica se o projeto está pronto sem chamar um modelo. `--local` dispensa a autenticação. |
| `plan` | Simula com IA. Registra candidatos e decisão, sem alterar parâmetros. |
| `recover` | Arquiva uma trava órfã e preserva o diário sem efetuar alterações no SO. |
| `benchmark` | Mede CPU e memória ou os perfis de `--workloads` sem IA e sem alterar parâmetros. |
| `apply` | Mede antes e depois de ajustar. Reverte perdas confirmadas e confere a restauração. Pode terminar sem alteração. |
| `audit` ou sem argumentos | Duas coletas locais e um relatório. Dispensa Claude e chave. |
| `validate [ID]` | Compara os valores atuais com os alvos do último `apply` deste terminal ou da execução indicada. |
| `rollback ID` | Restaura em ordem inversa, confere os valores originais e detalha as pendências. |
| `teams` | Abre o Claude Code em modo interativo com a skill principal. |
| `workflow` | Executa `/tuning-review` com duas revisões e confere a conclusão da tarefa. Sem aplicação. |
| `session` | Abre um shell filho com orçamento de CPU e memória. Saia com `exit`. |

**O padrão é manter a máquina ligada.** A omissão de `TUNING_NO_REBOOT` equivale a `1`. A sessão remota detectada mantém o bloqueio. Para permitir a pergunta final em um terminal local, execute `node src/tuning.mjs config --no-reboot 0` para gravar `TUNING_NO_REBOOT=0` em `.claude/provider.local.env` antes de executar `apply`. O valor `1` no terminal ou no arquivo sempre prevalece. Valores inválidos mantêm o bloqueio. Confira a política efetiva com `node src/tuning.mjs doctor --local`. O valor `0` nunca confirma o reinício automaticamente. A pergunta só aparece após uma aplicação elegível concluída em um terminal interativo e com relatório salvo. Salve o trabalho antes de responder `sim`.

| Opção | Para que serve |
| --- | --- |
| `--seconds 30` | Solicita pelo menos 30 s por janela. Intervalo permitido de 0 a 300. |
| `--job-mib 1536` | Estima o paralelismo com o consumo incremental informado. Não muda seus projetos. |
| `--no-performance` | Preserva o perfil de energia e o teto de CPU nos três sistemas. O padrão prioriza alto desempenho. |
| `--basic` | Restringe o plano a energia ou swap manual. A análise profunda é o padrão. |
| `--swappiness 50` | No modo básico, testa somente o peso de swap no Linux se informado sozinho. Combine com `--performance` apenas se desejar avaliar as duas ações. Mudança temporária. |

## Resultado esperado

Cada medição concluída produz `RELATORIO.md` e `RELATORIO.html` em `.runs/ID`. O terminal mostra o caminho completo. Os JSONs de coleta guardam os números. `plano.json` registra a decisão válida ou uma revisão concluída, inclusive o plano local. `rollback.json` registra os itens antes da escrita. Mantenha a pasta do clone até concluir a verificação. A configuração local, os dados do cliente e as medições ficam fora do Git.

O diário atual associa o identificador da rodada, o host e o clone à coleta e ao plano por uma soma SHA-256. Mantenha `antes.json`, `plano.json` e `rollback.json` juntos. Uma divergência interrompe a operação. Diários anteriores à versão 2 têm verificação limitada aos identificadores disponíveis, valores e contexto. A soma detecta corrupção acidental. Quem pode reescrever todos os arquivos também pode recalculá-la.

Para conferir o último `apply`, use `node src/tuning.mjs validate` no mesmo terminal. Depois de um reinício ou em outra sessão, substitua o ID fictício abaixo pelo ID da aplicação que deseja conferir.

```bash
./tuning.sh validate 20000101T120000Z-a1b2c3d4
```

```powershell
node src/tuning.mjs validate 20000101T120000Z-a1b2c3d4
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
| Falha no Claude ou JSON inválido | No OpenCode, siga o [diagnóstico por etapa](#quando-o-teste-do-opencode-falha). Confira também `claude --version` e as políticas do cliente. Se a conta impedir o bypass, mantenha a política e use `plan --local` para simular sem chamar o Claude. |
| Nenhum candidato | Leia a seção de critérios. Verifique a tomada, a carga sustentada, a pressão de memória e os perfis disponíveis. Em desktop Linux sem sensor, veja `TUNING_FIXED_AC` no artigo. |
| Falha de `sudo` ou `powercfg` | Confira a política da estação. Para `pmset` ou `sysctl`, valide `sudo -v` previamente. No Windows, confirme a autorização do terminal para o ajuste específico. |
| Falta `powerprofilesctl` | A parte de energia exige esse utilitário no caminho `/usr/bin/powerprofilesctl` e o serviço correspondente. O diagnóstico de CPU e memória funciona sem ele. |
| `escrita.lock` após interrupção | Execute `node src/tuning.mjs recover`. [Confira como interpretar o resultado](#como-recuperar-uma-escrita-interrompida). |
| `validate` divergiu depois do boot | Compare com o valor anterior. A swappiness temporária e perfis definidos por políticas podem ter sido restaurados. |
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
- [src/lock.mjs](src/lock.mjs) controla a exclusão mútua e a recuperação de uma trava órfã.
- [src/workloads.mjs](src/workloads.mjs) implementa paginação, compilação, SQLite e Docker.
- [src/probe.mjs](src/probe.mjs) executa as cargas de CPU e memória.
- [src/benchmark.mjs](src/benchmark.mjs) compara as medianas e identifica perdas confirmadas.
- [src/report.mjs](src/report.mjs) compara as coletas e gera a versão HTML local.
- [src/tuning.mjs](src/tuning.mjs) concentra coleta, decisão, aplicação, verificação, relatório e reversão.
- [tuning.sh](tuning.sh) e [tuning.ps1](tuning.ps1) iniciam o mesmo executor.
- [tests/tuning.test.mjs](tests/tuning.test.mjs) verifica os cenários sem alterar a configuração real.
