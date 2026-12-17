# A máquina ficou mais rápida ou foi só a segunda execução? Tuning de Windows, Linux e macOS com Claude Code

![Tuning de sistemas operacionais](../assets/01_capa.png)

Na primeira execução de um teste no macOS, a sonda processou 2.881,4 MiB por segundo. Na segunda, 3.041,0 MiB por segundo. Se um script de otimização tivesse rodado entre as medições, seria tentador atribuir a ele um ganho de 5,5%.

Só tem um detalhe. **A configuração do sistema permaneceu exatamente a mesma.**

Ao repetir o controle, a diferença caiu para 1,2%. Nas duas rodadas, a mesma rotina calculou SHA-256 em uma única thread, com o mesmo perfil de energia.

![Dois controles no macOS, com variação de 5,5% e 1,2% na vazão de SHA-256](../assets/03_controle.svg)

> Figura 1. Duas auditorias locais, sem aplicação de ajustes. A escala começa em 2.800 MiB/s para mostrar a distância entre as leituras. Os dois controles tiveram janelas de coleta diferentes. Cada par deve ser interpretado separadamente.

Agora imagine distribuir um script para todas as máquinas da equipe. Na segunda-feira, ele altera o plano de energia do Windows, reduz a swappiness do Linux e muda parâmetros de memória do macOS. Na terça, um desenvolvedor reclama que o notebook esquenta mais. Outro diz que o Docker ficou lento. Alguém sabe quanto valia cada parâmetro na sexta-feira?

Neste laboratório, o Claude Code analisa uma medição da máquina. Por padrão, usamos o login do Claude Code. Também é possível escolher uma API externa compatível. A cada rodada, o relatório precisa responder a quatro perguntas.

1. Qual era a configuração quando a aplicação apresentou o problema?
2. O que foi alterado e o que o sistema operacional efetivamente aceitou?
3. A mesma carga perdeu desempenho duas vezes seguidas depois da mudança?
4. Como voltar ao valor anterior naquela máquina, inclusive se a API estiver fora do ar?

**Roteiro do laboratório** · `init` → `doctor` → `validate.mjs` (opcional) → `plan` → **`apply`** → `audit` → `validate`

[Executar o laboratório](../README.md) · [Ver a sequência de execução no Linux, macOS ou Windows](#show-me-the-code) · [Consultar o código](../src/tuning.mjs)

---

## Pré-requisitos obrigatórios

Instale [Node.js 24 ou superior](https://nodejs.org/en/download), [Git](https://git-scm.com/downloads/) e [Claude Code CLI](https://code.claude.com/docs/en/setup) nos três sistemas. Use o executável nativo `claude` no terminal. **Claude Desktop não é o cliente utilizado neste artigo.** O executor usa apenas módulos nativos do Node.js. Não há etapa de `npm install`.

> [!IMPORTANT]
> **A assinatura do Claude Code é o padrão.** Quem já usa o Claude Code com uma assinatura compatível pode continuar com o mesmo login. A API externa é opcional. Para medir a máquina e simular ajustes com `--local`, você pode trabalhar sem uma conta de IA.

No Windows, execute no PowerShell do próprio Windows. Dentro do WSL você estará medindo outro ambiente. No Linux, use a distribuição instalada na máquina. No macOS, use o Terminal. Para começar, deixe o notebook conectado à tomada e reproduza uma carga que você conheça.

## A memória está cheia. E daí?

Imagine uma solução .NET que leva dois minutos para compilar. Você abre a IDE, sobe o banco em um contêiner, inicia o navegador e dispara os testes de integração. A compilação passa a levar cinco minutos.

Você olha o monitor do sistema. A memória está quase toda ocupada. Parece razoável pedir à IA que libere RAM. Só que parte dessa memória pode conter justamente os arquivos que o compilador vai ler de novo.

Antes de mexer no sistema, faça um teste simples. Rode a mesma compilação com menos tarefas simultâneas. Se o tempo total cair e a paginação também, existe uma hipótese para investigar. Ao abrir mais frentes de trabalho do que a RAM comporta, você pode acabar esperando por dados que já estavam na memória.

Considere uma estação com 16 GiB de RAM, 12 processadores lógicos e 8 GiB disponíveis no início do teste. Cada tarefa adicional consome aproximadamente 1,5 GiB no pico. Reservando 2 GiB para o restante da carga, sobram 6 GiB. Cabem **quatro tarefas** nessa estimativa.

```text
8.192 MiB disponíveis
− 2.048 MiB de reserva
= 6.144 MiB para novas tarefas

6.144 / 1.536 = 4 tarefas simultâneas
```

O exemplo é didático. Meça o consumo incremental de uma tarefa antes de preencher `--job-mib`. O laboratório reserva o maior valor entre 1 GiB e um oitavo da RAM e deixa pelo menos um processador lógico livre quando há mais de um. No Mac, a soma de páginas livres e especulativas é uma estimativa especialmente conservadora. Um resultado zero pede uma nova medição.

Para uma solução .NET, compare o mesmo projeto em uma cópia de trabalho, com o SDK e as dependências já instalados.

```bash
dotnet build Exemplo.sln --no-restore --no-incremental -m:4
dotnet build Exemplo.sln --no-restore --no-incremental -m:8
```

Troque `Exemplo.sln` pelo nome real. Repita em ordem inversa. Em um projeto CMake já configurado, compare `cmake --build build --parallel 4` e `--parallel 8` com o mesmo trabalho pendente. Uma segunda compilação que não precisa recompilar nada invalida a comparação. Os comandos de build são exemplos para o seu projeto. O executor de tuning não abre nem compila repositórios pessoais.

## Quanto de swap a máquina usou enquanto você esperava?

Imagine duas janelas de coleta no macOS. Na primeira, há 4.000 MiB em swap e nenhuma página sai da memória por segundo. Na segunda, o volume chega a 4.005 MiB e a saída alcança 76 páginas por segundo.

Com páginas de 16 KiB, temos aproximadamente 1,19 MiB/s de saída. A variação líquida do espaço ocupado foi de 5 MiB. São medidas diferentes. Uma página pode voltar à RAM enquanto outra sai. Se olharmos apenas a quantidade de swap ocupada no fim, perdemos esse movimento.

| Pergunta | Windows | Linux | macOS |
| --- | --- | --- | --- |
| Quanto da CPU está ocupado? | Contador total de processador | Diferença dos contadores de `/proc/stat` | Segunda leitura de `top` |
| Quanto espaço resta para a carga? | Memória disponível, commit e limite | `MemAvailable` | Pressão da VM, compressor e páginas livres e especulativas |
| Existe paginação durante a espera? | Páginas lidas e gravadas por segundo | Diferença de `pswpin` e `pswpout` | Diferença de `Swapins` e `Swapouts` |
| Qual é a política de energia? | Plano ativo em `powercfg` | Perfil de `powerprofilesctl`, quando disponível | Bloco de alimentação externa de `pmset` |

### Windows e o arquivo de paginação

No Windows, compare a memória comprometida com o limite de commit. Por exemplo, 30 GiB comprometidos para um limite de 32 GiB deixam pouca margem para o próximo pico de alocação. O número de páginas lidas também pode incluir arquivos mapeados. Não atribua toda a leitura ao `pagefile.sys`.

A Microsoft explica a participação do [arquivo de paginação no limite de commit e nos despejos de memória](https://learn.microsoft.com/en-us/troubleshoot/windows-client/performance/introduction-to-the-page-file). O laboratório mantém a configuração do arquivo. O modo profundo pode habilitar a compressão em condições específicas. Em uma máquina com plano de economia ativo e CPU ocupada, pode selecionar um plano existente com [powercfg](https://learn.microsoft.com/en-us/windows-hardware/design/device-experiences/powercfg-command-line-options).

O plano ativo vale para a máquina. Mesmo que a troca ocorra na tomada, confira as configurações para bateria desse plano antes de levar o notebook para uma reunião.

### Linux e a famosa receita de colocar swappiness em 10

O que significa 10? Dez por cento da RAM? Dez por cento da swap? Nenhuma dessas interpretações descreve o parâmetro.

Na [documentação do kernel](https://docs.kernel.org/admin-guide/sysctl/vm.html#swappiness), `vm.swappiness` representa uma relação de custo entre a paginação de memória anônima para swap e a recuperação de páginas associadas a arquivos. A escala vai de 0 a 200. Em 100, o kernel considera equivalentes os custos de I/O. Uma máquina com swap comprimida em RAM pode ter uma relação de custos bem diferente de outra com swap em disco.

No modo básico, o experimento exige um alvo informado pelo operador. Se a leitura atual for 60 e houver uma hipótese para testar 50, a alteração vale para a sessão do kernel. O laboratório preserva `/etc/sysctl.conf`, `/etc/sysctl.d`, partições e arquivos de swap. Se encontrar zram em uso como swap ou zswap ativo, retira esse ajuste da lista.

### macOS, memória comprimida e o perfil na tomada

No Monitor de Atividade, abra **Memória** e acompanhe a pressão enquanto o problema ocorre. A Apple considera fatores como taxa de swap, memória cabeada e cache de arquivos no [gráfico de pressão da memória](https://support.apple.com/guide/activity-monitor/view-memory-usage-actmntr1004/mac).

O laboratório consulta `pmset -g custom` e `pmset -g cap`. Com `highpowermode` anunciado para a tomada e `powermode` em Automático (0) ou Economia (1), pode propor Alta Potência (2). Sem essa combinação, pode apenas sair da economia para Automático. O executor usa `pmset -c` e registra a chave e o valor originais para o rollback. A configuração da bateria fica intacta. A disponibilidade dos [modos de energia](https://support.apple.com/en-us/101613) depende do equipamento. O executor preserva o compressor e o gerenciamento de swap do macOS.

## O que muda quando o gargalo está no kernel?

Vamos voltar ao exemplo do build. Imagine uma compilação com oito tarefas que registre 78% de uso da CPU, 6 GiB de memória disponíveis e uma fila de escrita de 300 MiB. Seria tentador começar aumentando o clock. Mas quanto desse tempo as tarefas passaram esperando por I/O?

No Linux, abra um segundo terminal durante a compilação e acompanhe estes contadores.

```bash
cat /proc/pressure/cpu
cat /proc/pressure/memory
cat /proc/pressure/io
grep -E 'MemAvailable|Dirty|Writeback|SReclaimable' /proc/meminfo
grep -E 'pswpin|pswpout' /proc/vmstat
```

O kernel expõe [Pressure Stall Information, ou PSI](https://docs.kernel.org/accounting/psi.html). Um `some avg10=8.00` no arquivo de I/O indica que, na janela de dez segundos, houve pelo menos uma tarefa parada à espera desse recurso por aproximadamente 8% do tempo. Um disco com grande vazão pode apresentar espera relevante para a aplicação.

Agora faça duas medições. Na primeira, acompanhe `Dirty` crescendo e o tempo do build. Na segunda, verifique se escrever parte dessas páginas mais cedo suaviza os picos de espera. Se a gravação adicional competir com a leitura do compilador, o build pode piorar. Essa é a razão de preservar o valor anterior e isolar o parâmetro com `--only`.

### Linux · CPU, cache, writeback e swap

O modo `--deep` avalia estes experimentos. Os valores de corte são critérios do laboratório. Documente os seus próprios limites depois de medir as máquinas da equipe.

| ID do ajuste | Parâmetro | Hipótese e condições |
| --- | --- | --- |
| `autogrupo` | `kernel.sched_autogroup_enabled` | Com CPU a partir de 70%, PSI de CPU a partir de 5% e valor atual zero, testa agrupar tarefas por sessão. Pode favorecer a interatividade. O efeito depende dos grupos de controle em uso. |
| `dirty_bg` | `vm.dirty_background_ratio` | Com PSI de I/O a partir de 2% e pelo menos 64 MiB sujos, reduz dois pontos no intervalo de origem de 8 a 30. Exige `dirty_background_bytes=0` e um `dirty_ratio` superior. |
| `cache_vfs` | `vm.vfs_cache_pressure` | Sob espera de I/O, reduz em até dez pontos um valor entre 101 e 150, sem passar de 100 para baixo. Preserva a escala quando detecta denominador diferente de 100. |
| `swappiness` | `vm.swappiness` | Sem alvo manual, exige entrada e saída de páginas, PSI de I/O a partir de 2%, swap sem compressão detectada e valor entre 30 e 100. Propõe dez pontos a menos. |
| `page_cluster` | `vm.page-cluster` | Em swap exclusivamente em zram e com leitura de páginas, propõe zero quando a origem é 1, 2 ou 3. Zero equivale a uma página por leitura antecipada. Não desliga a swap. |
| `mapas` | `vm.max_map_count` | Eleva o teto de regiões mapeadas por processo quando solicitado com `--maps` e a origem é pelo menos 32.768. O limite do laboratório é 262.144. |

A configuração de writeback tem uma sutileza. O kernel trata as variantes em bytes e em percentual como alternativas. Uma escrita no percentual pode zerar o modo em bytes. Por isso a ferramenta recusa a operação se houver um limite em bytes ativo. Na reversão, confere novamente o modo e o teto. Esse detalhe consta na [documentação de memória virtual do Linux](https://docs.kernel.org/admin-guide/sysctl/vm.html).

Para avaliar `mapas`, procure uma evidência na carga. Um serviço que falha ao criar novos mapeamentos pode atingir esse teto mesmo com RAM disponível. Aumentá-lo não reserva antecipadamente a memória de todas as regiões.

Se o PSI de memória superar 10% ou restarem até 15% de RAM disponível, o modo profundo suspende os ajustes globais no Linux. Confira o paralelismo da aplicação primeiro. Em distribuições sem PSI, o relatório pode exibir `—`. As ações que exigem uma leitura positiva desse indicador permanecem indisponíveis.

### Windows · O que aconteceu com o commit e com os pools do kernel?

Abra o PowerShell e confira os dados que ajudam a explicar a paginação.

```powershell
Get-CimInstance Win32_PerfFormattedData_PerfOS_Memory |
    Select-Object AvailableMBytes, CommittedBytes, CommitLimit,
        PoolPagedBytes, PoolNonpagedBytes, PagesInputPersec, PagesOutputPersec
Get-CimInstance Win32_ComputerSystem | Select-Object AutomaticManagedPagefile
Get-CimInstance Win32_PageFileUsage | Select-Object AllocatedBaseSize, CurrentUsage
Get-MMAgent | Select-Object MemoryCompression
powercfg /query SCHEME_CURRENT SUB_PROCESSOR PROCTHROTTLEMAX
```

Se o pool não paginável cresce a cada rodada e permanece alto quando a aplicação termina, investigue a alocação do kernel e os drivers. Aumentar o pagefile não libera esse pool. O laboratório mede os dois pools, a memória comprometida, as leituras de páginas e a forma de gerenciamento do arquivo de paginação. Ele preserva o dimensionamento e os arquivos de despejo.

| ID | Mudança possível | Quando aparece |
| --- | --- | --- |
| `compressao` | [Ativar a compressão de memória com MMAgent](https://learn.microsoft.com/en-us/powershell/module/mmagent/enable-mmagent) | A configuração foi lida como desligada, o commit alcançou 75% do limite, há leitura de páginas e a CPU está abaixo de 70%. Pode trocar I/O por uso de CPU. |
| `cpu_max_ac` | [Ajustar o máximo do processador na tomada](https://learn.microsoft.com/en-us/windows-hardware/customize/power-settings/options-for-perf-state-engine-maxperformance) | Com CPU a partir de 70%, plano Equilibrado ou Alto Desempenho e teto entre 80% e 99%, pode testar 100%. Não combina essa escrita com uma troca de plano. |

Um teto de processador em 99% pode ter sido configurado deliberadamente para conter temperatura e ruído. Se quiser manter esse limite, use `--no-performance` tanto na simulação quanto na aplicação. O rollback associa o teto ao GUID do plano original. Se o plano ativo mudou, a restauração para e registra a divergência.

Algumas consultas do MMAgent exigem elevação. Se a propriedade vier indisponível, o laboratório não presume que a compressão está desativada. Para uma operação administrativa, use a etapa local restrita a uma ação descrita a seguir. Confirme a configuração após um eventual boot e meça a carga novamente. Uma propriedade lida de volta confirma a configuração exposta pela API. O efeito no desempenho precisa ser medido.

#### O que muda ao medir o Windows em uma máquina virtual?

Em uma simulação no Windows 11, o comando `node src/tuning.mjs plan --local --deep --seconds 1` produziu janelas de 14 e 17 segundos. O argumento indica um intervalo mínimo. A consulta aos contadores da máquina virtual também leva tempo.

| Indicador | Antes | Depois |
| --- | ---: | ---: |
| CPU | 56% | 66,5% |
| Memória comprometida | 3.663 MiB | 3.742 MiB |
| Limite de commit | 6.519 MiB | 6.519 MiB |
| Uso do pagefile | 15 MiB | 14 MiB |
| Compressão de memória | Ativa | Ativa |
| Teto de CPU na tomada | 100% | 100% |
| Sonda SHA-256 | 156,4 MiB/s | 283,7 MiB/s |

**Nenhum candidato elegível naquela rodada.** O ensaio precedeu a adoção do alto desempenho por padrão. Hoje, o mesmo plano Equilibrado pode gerar um candidato se Alto Desempenho estiver disponível e a carga justificar a troca. A sonda variou 81,4% sem uma única alteração de configuração. Vale a mesma pergunta do começo do artigo. Que ganho seria possível atribuir ao tuning se nenhuma mudança foi aplicada? Aqui medimos o Windows convidado. Para investigar a execução do build, também precisamos observar a disputa por recursos no host.

### macOS · Limites de arquivos do sistema e do processo

Considere um exemplo com limite global de 180 mil arquivos abertos e limite por processo de 90 mil em `kern.maxfilesperproc`. Se apenas 11 mil arquivos estiverem abertos no sistema, aumentar o limite global dificilmente resolverá uma compilação lenta. Consulte os valores da sua máquina antes de testar.

```bash
sysctl kern.num_files kern.maxfiles kern.maxfilesperproc
ulimit -Sn
ulimit -Hn
vm_stat
sysctl vm.swapusage
```

Há dois controles diferentes aqui.

- `maxfiles` permite elevar `kern.maxfiles` em 25% quando o uso global chega a 85% do limite atual, desde que a origem esteja entre 8.192 e 800.000. A reversão verifica se o limite antigo ainda comporta os arquivos abertos e o teto por processo.
- `session --nofile 4096` pode elevar o limite soft de descritores na sessão filha. Exige que o limite atual seja menor ou igual ao solicitado e que o hard limit e o limite do kernel comportem o novo valor. Consulte [setrlimit](https://developer.apple.com/library/archive/documentation/System/Conceptual/ManPages_iPhoneOS/man2/setrlimit.2.html).

Para conferir a reversão, rode `ulimit -Sn` no terminal original, no shell filho e novamente após sair. Em um teste, os valores foram 512, 1.024 e 512, nessa ordem.

Para o trabalho com memória, separe páginas cabeadas, anônimas, inativas, comprimidas e o movimento de swap. Com pressão fora do nível normal ou indisponível, o programa bloqueia o ajuste global no Mac. A estratégia para reduzir a demanda de memória é dimensionar a carga, mantendo o gerenciamento de swap e o compressor do sistema.

### O custo de abrir 14 compiladores ao mesmo tempo

O comando `session` abre um terminal filho com um orçamento de concorrência. Você executa ali a aplicação de sua escolha. O modelo não controla esse terminal, não recebe seu conteúdo e não dispara o build.

O cálculo usa a memória disponível e reserva o maior valor entre 1 GiB e um oitavo da RAM. No Windows também respeita a folga de commit. No Mac usa páginas livres e especulativas mais metade das inativas como aproximação. Essa fração é uma heurística do laboratório. Nem toda página inativa é imediatamente recuperável.

O teto de CPU reserva um núcleo quando possível e prefere a contagem de núcleos de desempenho reportada pelo Mac. Sinais de pressão reduzem pela metade o número sugerido de tarefas, com piso de uma. Se a reserva não comportar nem uma tarefa, o programa avisa. Espere a carga cair antes de iniciar o build.

| Variável na sessão | Efeito esperado |
| --- | --- |
| `CMAKE_BUILD_PARALLEL_LEVEL` e `CARGO_BUILD_JOBS` | Dimensionar a concorrência de builds que respeitam as variáveis. |
| `DOTNET_PROCESSOR_COUNT` | Ajustar a quantidade de processadores percebida pelo runtime .NET. |
| `DOTNET_GCConserveMemory` | Com pressão, testar o nível 5 de conservação de memória. Pode aumentar o trabalho do coletor. |
| `GOMAXPROCS` | Dimensionar o paralelismo de execução do Go. |
| `GOMEMLIMIT` | Quando existe pelo menos 1 GiB de orçamento, sugerir 75% dele como limite flexível por processo Go. Vários processos podem exceder o orçamento conjunto. |

O programa preserva valores já definidos dessas variáveis. O perfil não impõe cotas globais nem altera os arquivos de inicialização do usuário. Confira as opções de [coleta de lixo do .NET](https://learn.microsoft.com/en-us/dotnet/core/runtime-config/garbage-collector) e o [guia de memória do Go](https://go.dev/doc/gc-guide).

Com `--quiet`, o shell usa `taskpolicy -c utility` no Mac, `nice -n 5` no Linux ou prioridade `BelowNormal` no PowerShell. O objetivo é manter a estação utilizável durante uma tarefa longa. A conclusão do build pode demorar mais. Para medir vazão máxima, compare também uma sessão sem essa opção.

## O que o Claude Code pode fazer nessa história?

Quando você pede ao agente para deixar o computador mais rápido, qual seria o critério para ele encerrar a tarefa? Alterar dez parâmetros? Liberar 4 GiB de RAM? Diminuir o tempo do build sem prejudicar o uso da IDE?

Neste laboratório o modelo recebe uma tarefa menor, que conseguimos conferir em código. Ele avalia as métricas e escolhe um subconjunto das ações já admitidas pela máquina. A pergunta sobre ganho de desempenho continua dependendo da sua carga.

![Coleta e seleção local de candidatos, decisão do modelo, aplicação, relatório e reversão](../assets/02_execucao.svg)

> Figura 2. A chamada externa termina na resposta JSON. Os valores, os comandos e o registro de rollback ficam sob responsabilidade do programa local.

Suponha que o Linux tenha informado o perfil `balanced`, CPU em 82%, memória disponível suficiente e o perfil `performance` instalado. O executor prioriza esse perfil por padrão. O trecho relevante da entrada será parecido com este.

```json
{
  "medicao": {
    "so": "linux",
    "cpu_pct": 82,
    "energia": "balanced",
    "tomada": true,
    "ram_mib": 16384,
    "disponivel_mib": 8192
  },
  "candidatos": {
    "energia": "performance"
  }
}
```

Uma resposta aceita seria a seguinte.

```json
{"aplicar":["energia"],"motivo":"cpu"}
```

O texto `energia` identifica uma opção conhecida. O executor recupera o valor `performance` da sua própria lista. Se a resposta trouxer um comando, outro campo, uma chave repetida na lista de ações ou um ajuste que a máquina não ofereceu, a validação falha. O agente também pode devolver `{"aplicar":[],"motivo":"sem_evidencia"}`.

### O que acontece com o bypass de permissões?

A [configuração do Claude Code](https://code.claude.com/docs/en/settings) fica em `.claude/settings.local.json` dentro da pasta do artigo. Tanto o perfil da assinatura quanto o da API usam `bypassPermissions`. O lançador passa `--permission-mode bypassPermissions` ao executar `plan`, `apply`, `teams`, `workflow` e o teste `--live`. Após atualizar um clone, rode `init` para migrar um preset antigo que permaneceu intacto. O comando preserva personalizações e avisa quando há conflito.

O lançador define as ferramentas com `--tools` e usa `--strict-mcp-config`. Em uma análise assistida, o modelo recebe os dados agregados e pode pedir uma revisão. O MCP expõe somente o diagnóstico e a validação do plano. O modo `--solo` retira as ferramentas. A etapa de escrita é responsabilidade do Node.js, que confere a decisão, relê a máquina e registra a reversão. O [contrato](../CLAUDE.md) define o formato aceito. Ao executar `claude` diretamente, você perde os limites específicos do lançador. Use os comandos do roteiro.

O código envia o contrato, o prompt, dados agregados e as opções. Não coleta nomes de documentos, conteúdo de pastas pessoais, linha de comando dos processos ou inventário de usuários. O cliente e o provedor podem acrescentar metadados à requisição. Revise as regras de privacidade do ambiente antes de transmitir telemetria. Se a operação precisa ficar inteiramente local, use `audit`.

### Quais mudanças entram na lista?

A tabela descreve o modo `--basic`. O modo profundo, ativo por padrão, adiciona os parâmetros descritos acima e permite avaliar a compressão no Windows mesmo com pouca margem de commit. Os limites abaixo são decisões conservadoras deste exercício. Ajuste a metodologia de teste ao seu ambiente antes de adotar esses números como padrão de configuração.

| Condição | Decisão do executor |
| --- | --- |
| Bateria, alimentação desconhecida ou ambiente Linux isolado detectado | Não oferece alterações |
| CPU abaixo de 50% | Retira a troca do perfil de energia |
| Windows ou Linux com até 15% da RAM disponível | Mantém o estado |
| Windows com commit a partir de 85% do limite | Mantém o estado |
| macOS sem leitura de pressão ou com valor diferente de 1 | Mantém o estado |
| CPU ocupada e perfil compatível | Prioriza Alto Desempenho no Windows, `performance` no Linux e Alta Potência no Mac. Na ausência deles, pode sair da economia para o perfil intermediário. |
| `--no-performance` | Mantém o perfil e o teto de CPU. |
| `--swappiness N` no Linux | Requer swap em uso, ausência de compressão detectada, origem e destino entre 1 e 100 e diferença de até 20 pontos |

O executor verifica novamente os critérios antes da escrita. Se o notebook saiu da tomada, a carga terminou ou o plano mudou durante a consulta externa, a aplicação pode ser interrompida. O relatório registra a ocorrência.

> [!CAUTION]
> **Preserve o acesso à máquina.** O executor não configura SSH, chaves, agente SSH, Git, DNS, VPN, firewall, TCP, filas de conexão, serviços ou perfis do shell. Faça o `plan` primeiro e mantenha uma segunda conexão disponível para conferir o acesso. Veja [como aplicar e reverter por SSH](#como-executar-por-ssh-ou-vs-code-remote-ssh). Ajustes globais de CPU e memória podem afetar a latência de outros processos. Se a estação atende usuários, teste uma hipótese por vez com `--only`, em uma janela de manutenção. Um reinício encerra as conexões ativas. O bloqueio de reinício vem ativo por padrão.

Ficam fora da automação a limpeza de disco, a exclusão de documentos, o encerramento de aplicativos, a desativação de antivírus, as alterações de boot e a escrita de arquivos permanentes de sysctl. No Windows a configuração do MMAgent e o plano de energia podem persistir. Guarde o ID para desfazer cada mudança.

---

## Show-Me-The-Code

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

No PowerShell, Bash ou Zsh, verifique as três ferramentas. Use Node.js 24 ou superior e Claude Code CLI.

```sh
node --version
git --version
claude --version
```

[Guia de terminal para o Claude Code](../CLAUDE-CODE.md) · [Perfil da assinatura](../.claude/settings-claude.json) · [API externa opcional](#api-externa-opcional)

#### Clone o projeto e crie os arquivos locais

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

O comando `node src/tuning.mjs setup` cria os arquivos que faltam e preserva os existentes. Você pode repeti-lo no Windows, Linux e macOS. Em um clone novo, ele prepara `.claude/settings.local.json` com os padrões da assinatura e um [arquivo de configuração](../.claude/provider.env.example) editável em `.claude/provider.local.env`. No Linux e no macOS, os novos arquivos têm permissão `600`.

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

### Como escolhemos os modelos no exemplo

Para o preset do OpenCode sem lista personalizada adotamos a seguinte ordem de preferência. O Kimi inicia a análise e o GLM atende os subagentes. Essa ordem é uma escolha do laboratório. Os ensaios históricos com o DeepSeek na liderança estão identificados no texto.

Quanto custa convocar quatro modelos para analisar uma máquina ociosa? Podemos acabar pagando para receber quatro versões de “mantenha como está”. Por isso o cliente começa com uma triagem e permite delegação quando há uma hipótese para investigar.

| Papel no Go | Modelo | Uso |
| --- | --- | --- |
| Fable | `kimi-k3.1-pro` | Análise principal |
| Opus | `qwen4-max` | Segunda opção |
| Sonnet | `glm-5.4` | Subagentes |
| Haiku | `deepseek-v4.1-flash` | Tarefas simples |

Os aliases identificam rotas. Cadastrar quatro modelos não dispara quatro consultas por execução. A quantidade depende da meta, das ferramentas, das revisões e das tentativas do cliente.

O lançador reconhece o endereço do Go e carrega o [exemplo de configuração](../.claude/settingsoc.json). Os quatro modelos da tabela são específicos do exemplo.

<details>
<summary>Ver o preset completo do exemplo com OpenCode Go</summary>

```json
{
  "env": {
    "CLAUDE_CODE_EXPERIMENTAL_AGENT_TEAMS": "1",
    "CLAUDE_CODE_DISABLE_NONESSENTIAL_TRAFFIC": "1",
    "ANTHROPIC_MODEL": "kimi-k3.1-pro",
    "ANTHROPIC_DEFAULT_FABLE_MODEL": "kimi-k3.1-pro",
    "ANTHROPIC_DEFAULT_OPUS_MODEL": "qwen4-max",
    "ANTHROPIC_DEFAULT_SONNET_MODEL": "glm-5.4",
    "ANTHROPIC_DEFAULT_HAIKU_MODEL": "deepseek-v4.1-flash",
    "CLAUDE_CODE_SUBAGENT_MODEL": "glm-5.4",
    "CLAUDE_CODE_DISABLE_ADVISOR_TOOL": "1",
    "CLAUDE_CODE_DISABLE_UNKNOWN_MODEL_WINDOW_ENFORCEMENT": "1",
    "CLAUDE_CODE_WORKFLOW_MAX_CONCURRENT_AGENTS": "2"
  },
  "teammateMode": "in-process",
  "permissions": {
    "defaultMode": "bypassPermissions",
    "allow": [
      "Agent",
      "Skill",
      "TeamCreate",
      "TeamDelete",
      "SendMessage",
      "TaskCreate",
      "TaskGet",
      "TaskList",
      "TaskUpdate",
      "Workflow(tuning-review)",
      "mcp__tuning__diagnostico",
      "mcp__tuning__validar"
    ],
    "deny": [
      "Bash",
      "PowerShell",
      "Read",
      "Write",
      "Edit",
      "NotebookEdit",
      "WebFetch",
      "WebSearch",
      "AskUserQuestion"
    ]
  },
  "disableWorkflows": false
}
```

</details>

O [preset da assinatura](../.claude/settings-claude.json) usa as mesmas permissões, sem aliases de modelos externos. O `init` alterna entre presets conhecidos. Quando reconhece o arquivo original da primeira edição, guarda uma cópia em `settings.local.json.v1`.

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

Se o PowerShell restringir scripts, mantenha a política local e use o comando `node` acima. O Git já preserva a permissão de execução de `tuning.sh` em sistemas compatíveis. Se extraiu o ZIP no Linux ou macOS e precisar executar o script, use `chmod u+x tuning.sh` na pasta do laboratório.

O terminal imprime um identificador e o caminho do relatório. O argumento `--seconds 15` pede duas janelas de pelo menos 15 segundos, uma antes e outra depois. O tempo total inclui as coletas. Sem esse argumento, o programa faz duas leituras curtas. A sonda calcula 64 vezes o hash de um bloco de 1 MiB em cada passagem, repetindo cinco vezes. Não cria um arquivo no disco para medir a vazão.

#### Diagnóstico sem usar IA

```bash
node src/tuning.mjs audit --seconds 15
node src/tuning.mjs plan --deep --local --seconds 15
```

Essas duas chamadas dispensam a inferência. Servem para conferir o coletor e o plano antes de transmitir qualquer indicador.

### Como o executor escolhe a especialidade do sistema

Para experimentar outro modelo em uma única análise, use `--model` com um ID do mapeamento. No exemplo OpenCode, `node src/tuning.mjs plan --deep --model glm-5.4` seleciona o GLM para essa rodada.

O Claude Code unificou [comandos personalizados e skills](https://code.claude.com/docs/en/skills). A pasta da skill já define o comando. Organizamos a entrada e as especialidades assim.

```text
.claude/skills/
├── tuning/SKILL.md
├── tuning-windows/SKILL.md
├── tuning-linux/SKILL.md
└── tuning-macos/SKILL.md
```

O [orquestrador](../src/tuning.mjs) identifica o sistema, solicita indicadores ao [adaptador nativo](../src/system.mjs), monta a lista permitida pela [política](../src/policy.mjs) e conduz a análise pelo [cliente Claude Code](../src/claude.mjs).

Como o Claude chama JavaScript sem receber um terminal? O cliente inicia `node src/bridge.mjs` como servidor MCP pela entrada e saída padrão.

| Ferramenta | Operação autorizada |
| --- | --- |
| `mcp__tuning__diagnostico` | Retornar a medição agregada daquela execução e os candidatos filtrados |
| `mcp__tuning__validar` | Conferir os IDs e devolver o JSON com `aplicar` e `motivo` que o modelo deve repetir |

O [servidor MCP](../src/bridge.mjs) não recebe caminhos nem oferece ferramentas de escrita, exclusão, rollback ou reinício. O executor verifica a decisão novamente fora da conversa.

#### Automação com /goal e subagentes

```bash
node src/tuning.mjs plan --deep --seconds 30
```

O programa envia a meta a `claude -p`. Combina a [skill principal](../.claude/skills/tuning/SKILL.md) com uma única especialidade de [Linux](../.claude/skills/tuning-linux/SKILL.md), [Windows](../.claude/skills/tuning-windows/SKILL.md) ou [macOS](../.claude/skills/tuning-macos/SKILL.md). O cliente dispõe de até seis turnos principais e 240 segundos. Um estouro de limite ou uma resposta inválida impede a aplicação.

O líder pode consultar `tuning-performance` e `tuning-rollback`. Os revisores recebem a tarefa com uma lista vazia de ferramentas. Em um teste sintético da integração com um candidato, o DeepSeek consultou o MCP, pediu uma revisão ao Kimi e validou a proposta em quatro turnos. No cenário sem candidatos, a decisão terminou sem delegação. Esses testes verificam a integração. O efeito no desempenho exige uma carga real.

#### Revisão interativa com Agent Teams

```bash
node src/tuning.mjs teams --seconds 15
```

O lançador abre o Claude Code CLI interativo com `/tuning`, configuração `in-process` e `CLAUDE_CODE_EXPERIMENTAL_AGENT_TEAMS=1`. A skill pede uma equipe para avaliar desempenho e reversibilidade. O líder escolhe a skill do sistema, reúne os pareceres e apresenta a revisão. Aguarde a conclusão dos colegas e saia da conversa para finalizar o relatório local. O relatório contém medições e candidatos. O parecer fica na conversa. Essa modalidade não altera o sistema.

[Agent Teams](https://code.claude.com/docs/en/agent-teams) é experimental. O modo `-p` aceita subagentes e não inicia equipes. A criação efetiva de colegas na sessão interativa depende da versão, das permissões e do suporte do modelo a ferramentas. Para execução sem intervenção, escolha `plan` ou `apply`. O cliente interativo pode exigir confiança na pasta e autenticação.

Em `teams`, a primeira abertura pode pedir tema, confiança na pasta e confirmação do modo de permissões. Confira o caminho e use um ambiente isolado. O aviso `Instruction file not loaded` para `CLAUDE.md` ou `AGENTS.md` pode aparecer porque o perfil bloqueia `Read`. Mantenha o bloqueio. O lançador fornece as regras da decisão e a skill `/tuning` orienta a equipe. Confira as ações com `node src/validate.mjs --team ID` após sair.

O CLI pode entregar as respostas dos colegas ao líder automaticamente. Nessa modalidade, o verificador compara o texto de cada parecer e de cada confirmação com o turno concluído do colega. Confere também a mensagem enviada pelo líder no histórico de quem a recebeu e a ordem das entregas antes da validação MCP. A ausência de uma resposta ou uma alteração no texto invalida a prova. Clientes que registram as duas respostas explícitas de cada colega por `SendMessage` continuam compatíveis.

#### Como sabemos se o Claude realmente criou a equipe?

Dois revisores em segundo plano bastam para provar que uma equipe se formou? Confira se o líder enviou mensagens a cada colega e recebeu as respostas. Confira também o resultado do MCP. Em um teste, o modelo preencheu `motivo` com um parágrafo. O servidor recusou o valor porque o campo exige um código do contrato.

Nesta edição, os participantes são `team-lead`, `os-cpu` e `os-retorno`. A skill pede uma equipe em processo. Quando o cliente oferece `TeamCreate`, a skill orienta a criação explícita. Em sessões com equipe implícita, o líder pode convidar os colegas diretamente. Em um ensaio com o DeepSeek na coordenação, os dois revisores Kimi responderam às mensagens cruzadas e a ferramenta `mcp__tuning__validar` aceitou a decisão.

Para reproduzir a conferência, procure a equipe em `.runs/ID/cli/teams/` enquanto a sessão com API externa está aberta. Confirme os nomes e acompanhe as mensagens dos dois colegas. Os diretórios podem desaparecer quando a sessão termina. Preserve apenas as evidências que precisa e mantenha o histórico do cliente fora do Git.

#### Workflow com duas revisões em paralelo

Como provar que o workflow terminou? O CLI pode encerrar a conversa com sucesso antes de confirmar a tarefa. Confira o identificador do workflow e a conclusão de cada revisor.

```bash
node src/tuning.mjs workflow --seconds 10
```

O [script salvo no projeto](../.claude/workflows/tuning-review.js) recebe as métricas agregadas e os candidatos. Faz duas chamadas paralelas, uma sobre CPU e memória e outra sobre risco e reversão. O programa entrega ao modelo somente a ferramenta Workflow. A regra `Workflow(tuning-review)` limita a aprovação ao nome publicado. Essa revisão não executa `apply`.

O [runtime de workflows](https://code.claude.com/docs/en/workflows) do Claude Code usa um formato próprio de script `.js`. Os executores Node.js continuam em `.mjs`. O verificador exige que o CLI reconheça o comando, registre a tarefa local, conclua dois agentes distintos com os rótulos esperados e confirme a conclusão pelo mesmo ID. Um resultado textual isolado falha nessa verificação.

#### Testes opcionais da instalação

O script `src/validate.mjs` testa o projeto e gera `VALIDACAO.md` na etapa 2A, entre `doctor` e `plan`. Se já concluiu o teste, pode dispensar a repetição. A conferência da máquina está no [passo 6](#6-valide-os-ajustes).

```bash
node src/validate.mjs
```

**Execução opcional com modelos e consumo de cota**

```bash
node src/validate.mjs --live
```

Escolha uma das duas modalidades. A primeira confere os testes locais e os perfis publicados. A segunda inclui essas verificações e usa a conta selecionada com um cenário sintético que contém um candidato. O teste confere diagnóstico, delegação, validação MCP e concordância com a decisão final. Em seguida verifica a execução do workflow. O custo depende do provedor.

Para o teste interativo, rode `node src/tuning.mjs teams` com a API externa. Na assinatura o histórico pessoal fica fora desta verificação. Depois de receber os dois pareceres e as confirmações, encerre com `/exit`. Use `node src/validate.mjs --team ID` com o ID da rodada. Se o líder responder com uma decisão vazia sem criar os colegas, o verificador recusa a rodada.

#### Análise individual

```bash
node src/tuning.mjs plan --deep --solo
```

O cliente recebe os dados diretamente, sem MCP ou delegação, com até três turnos principais. O perfil de API externa em modo individual usa `--bare`. Na versão testada esse parâmetro retirou a ferramenta necessária para a delegação. Por isso o fluxo padrão com revisores não o utiliza.

### Como conferir o perfil de energia em cada sistema

Os exemplos abaixo mostram o perfil padrão e ajustes isolados. Execute somente o bloco que deseja avaliar no seu sistema. Se já aplicou o tuning no passo 4, siga para a leitura do relatório.

**Linux**

```bash
./tuning.sh apply --seconds 30
```

O executor prioriza o perfil `performance` disponível na distribuição. Em um servidor ou desktop que realmente usa alimentação fixa, sem sensor de bateria nem de fonte, `export TUNING_FIXED_AC=1` permite declarar essa condição. Não use essa declaração em um notebook.

Para testar exclusivamente a hipótese sobre swap, passe `--swappiness` sem `--performance`. Essa combinação mantém o perfil de energia. O exemplo abaixo parte de 60 e experimenta 50. Se a configuração original for outra, reavalie o alvo.

```bash
cat /proc/sys/vm/swappiness
cat /proc/swaps
if [ "$(id -u)" -ne 0 ]; then sudo -v; fi
./tuning.sh apply --swappiness 50 --seconds 30
```

**macOS**

```bash
pmset -g custom
if [ "$(id -u)" -ne 0 ]; then sudo -v; fi
./tuning.sh apply --seconds 30
```

O `sudo -v` valida sua autorização antes da etapa automática e pode pedir a senha local. Quando a sessão já é root, o executor chama `sysctl` e `pmset` diretamente. Nas demais sessões, usa `sudo -n` para esses comandos. Se a autorização expirar, o programa registra a falha. Se o cliente recusar o modo solicitado, consulte a mensagem e preserve as restrições da instalação.

**Windows · PowerShell**

```powershell
powercfg /getactivescheme
powercfg /list
node src/tuning.mjs apply --seconds 30
```

O executor prioriza o plano Alto Desempenho quando disponível. Algumas máquinas exibem somente o plano Equilibrado. O laboratório não duplica planos para contornar essa limitação.

Os sistemas podem exigir autenticação própria para uma operação privilegiada. O agente não pergunta qual comando executar. Se a política bloquear a alteração, investigue o motivo registrado em vez de ampliar o acesso do processo inteiro.

### Como isolar uma hipótese no modo profundo

Comece com `plan` no ambiente real da carga. Troque por `apply` na rodada de aplicação. Por padrão, os dois comandos consultam o Claude Code. O modo profundo é o padrão e usa janelas de dez segundos quando a duração é omitida. Os exemplos usam `--deep` para deixar o escopo explícito. O `--only` filtra a lista antes da consulta. Um filtro nunca força uma ação inelegível.

**Linux e macOS**

```bash
./tuning.sh plan --deep --seconds 30 --job-mib 1536
if [ "$(id -u)" -ne 0 ]; then sudo -v; fi
./tuning.sh apply --deep --seconds 30 --job-mib 1536
```

**Windows · PowerShell**

```powershell
node src/tuning.mjs plan --deep --seconds 30 --job-mib 1536
node src/tuning.mjs apply --deep --seconds 30 --job-mib 1536
```

Para validar hipóteses específicas, escolha uma linha. Os exemplos são simulações.

```bash
# Linux
./tuning.sh plan --deep --only dirty_bg
./tuning.sh plan --deep --only autogrupo
./tuning.sh plan --deep --only swappiness
./tuning.sh plan --deep --only page_cluster
./tuning.sh plan --deep --maps 262144 --only mapas

# macOS
./tuning.sh plan --deep --only maxfiles
```

```powershell
# Windows
node src/tuning.mjs plan --deep --only cpu_max_ac
node src/tuning.mjs plan --deep --only compressao
```

**Quando uma operação exige administrador no Windows**, use o PowerShell com a autorização adequada. Confira a origem do clone e os arquivos executados. Para testar apenas a compressão, você pode executar a regra local sem API.

```powershell
Set-Location "$HOME\devops\os-tuning\0001_tuning_so"
node src/tuning.mjs plan --local --deep --only compressao --seconds 30
```

Depois de avaliar o resultado dessa simulação, a forma de aplicar a mesma regra é a seguinte.

```powershell
node src/tuning.mjs apply --local --deep --only compressao --seconds 30
```

`--local` desliga a consulta ao modelo e seleciona **todos os candidatos elegíveis após os filtros**. As verificações, a leitura posterior, o diário e o rollback continuam ativos. Use `--only` para conter o escopo. O executor volta a medir em cada chamada. Para restaurar um ajuste privilegiado, use o mesmo nível de autorização com `rollback ID`.

### Experimente uma sessão com CPU e memória ajustadas

Você pode fazer este teste independentemente de `apply` e sem credencial de API. Abra o terminal no projeto que pretende compilar.

```bash
"$HOME/devops/os-tuning/0001_tuning_so/tuning.sh" session --job-mib 1536 --seconds 10
```

No shell filho, confira os valores e execute a carga habitual. O comando `exit` encerra a experiência.

```bash
echo "$CMAKE_BUILD_PARALLEL_LEVEL"
echo "$DOTNET_PROCESSOR_COUNT"
echo "$GOMAXPROCS"
ulimit -Sn
exit
```

No Windows, faça o equivalente com o PowerShell.

```powershell
node "$HOME\devops\os-tuning\0001_tuning_so\src\tuning.mjs" session --job-mib 1536 --seconds 10
```

```powershell
$env:CMAKE_BUILD_PARALLEL_LEVEL
$env:DOTNET_PROCESSOR_COUNT
$env:GOMAXPROCS
exit
```

Repita com `--quiet` para avaliar a responsividade. Em Unix, se a medição apontar esgotamento de descritores, confira os limites com `ulimit -Sn` e `ulimit -Hn` antes de acrescentar `--nofile 4096`.

A sessão herda o diretório de trabalho e abre um shell sem o perfil interativo habitual. O arquivo `sessao.json` registra os valores definidos. Fechar o shell preserva a configuração do terminal de origem. Processos que continuarem rodando em segundo plano mantêm os valores que receberam até terminarem.

### Como ler o antes e o depois

Uma execução de aplicação que chegou à gravação produz esta estrutura. Os identificadores usam UTC e um sufixo aleatório. Todos os IDs deste guia são fictícios.

```text
0001_tuning_so/
├── .claude/
│   ├── provider.local.env
│   └── settings.local.json
└── .runs/
    └── 20000101T120000Z-a1b2c3d4/
        ├── antes.json
        ├── plano.json
        ├── rollback.json
        ├── depois.json
        ├── RELATORIO.md
        └── RELATORIO.html
```

Para recuperar a comparação na etapa 6, preserve também `depois.json`. Nas novas aplicações, uma soma SHA-256 vincula a medição final ao ID, ao ambiente e à coleta inicial. Uma inconsistência nesse arquivo impede a comparação de desempenho. A conferência dos alvos e o rollback usam o diário e continuam independentes dessa medição.

O que importa primeiro no relatório? Veja um exemplo didático de uma aplicação no Linux.

| Indicador | Antes | Alvo | Depois |
| --- | ---: | ---: | ---: |
| energia | balanced | performance | performance |
| cpu_pct | 82 | — | 84 |
| disponivel_mib | 8192 | — | 8020 |
| swap_mib | 512 | — | 512 |
| swappiness | 60 | — | 60 |

Podemos afirmar que o perfil mudou. Ainda falta saber se o build terminou mais rápido. Se a compilação continuar levando cinco minutos e a ventoinha ficar ligada o tempo todo, qual seria a justificativa para manter o perfil novo?

Cada `validate` e cada `rollback` produzem outro relatório. O ID do `apply` continua disponível no relatório original e serve para validar em outra sessão ou desfazer o ajuste.

> [!TIP]
> **Como compartilhar resultados sem expor a máquina**
>
> Copie apenas os indicadores relevantes para uma tabela e identifique os ambientes como Máquina A e Máquina B. Revise caminhos, nomes de usuário, nomes de host, URLs e IDs de execução antes de publicar. Mantenha `.runs/`, `.claude/settings.local.json`, credenciais e transcrições do terminal no computador de origem.

### Reinicie somente se fizer sentido

**O padrão é manter a máquina ligada.** A omissão de `TUNING_NO_REBOOT` equivale a `1`. A sessão remota detectada mantém o bloqueio. Para permitir a pergunta final em um terminal local, execute `node src/tuning.mjs config --no-reboot 0` para gravar `TUNING_NO_REBOOT=0` em `.claude/provider.local.env` antes de executar `apply`. O valor `1` no terminal ou no arquivo sempre prevalece. Valores inválidos mantêm o bloqueio. Confira a política efetiva com `node src/tuning.mjs doctor --local`. O valor `0` nunca confirma o reinício automaticamente.

Com a pergunta habilitada, o programa só pede confirmação em um terminal interativo depois de aplicar pelo menos uma mudança, conferir o resultado e salvar o relatório. A trava de escrita desse clone continua ocupada durante a pergunta. Se a decisão foi manter os valores atuais, o fluxo termina no relatório.

```text
Relatório salvo. Salve seu trabalho. Reiniciar agora? [sim/N]
```

Somente a palavra `sim` solicita a reinicialização ao sistema. Salve o trabalho em todos os aplicativos antes de confirmar. Enter, `não`, `s` e ausência de terminal deixam a máquina ligada. Uma falha interrompe o fluxo antes dessa pergunta.

Para uma execução em lote, defina `TUNING_NO_REBOOT=1` no ambiente. Isso também suprime a pergunta final. O laboratório não agenda reinicializações futuras e não interfere nas políticas de atualização do sistema. A autorização do sistema continua necessária.

Os ajustes propostos entram em vigor durante a execução. O reinício é opcional. A alteração de swappiness é temporária e pode desaparecer no próximo boot. Políticas de domínio e serviços de energia também podem restaurar outros valores. **Reiniciar não confirma o resultado.** Confira o que persistiu.

### Verifique e faça o rollback sem a API

A validação e o rollback funcionam sem credenciais. No terminal da aplicação, basta executar `node src/tuning.mjs validate`. Os exemplos a seguir mostram como escolher uma aplicação específica em outra sessão. Use o mesmo clone e substitua o ID de exemplo pelo ID do `apply`. Só execute `rollback` se decidir desfazer os ajustes.

**Linux e macOS**

```bash
cd "$HOME/devops/os-tuning/0001_tuning_so"
ID=20000101T120000Z-a1b2c3d4
./tuning.sh validate "$ID"
```

```bash
# Se o ajuste exigiu sudo, valide a autorização antes de voltar.
if [ "$(id -u)" -ne 0 ]; then sudo -v; fi
./tuning.sh rollback "$ID"
```

**Windows · PowerShell**

```powershell
Set-Location "$HOME\devops\os-tuning\0001_tuning_so"
$execucao = '20000101T120000Z-a1b2c3d4'
node src/tuning.mjs validate $execucao
```

```powershell
node src/tuning.mjs rollback $execucao
```

O rollback percorre o registro na ordem inversa. Depois da última tentativa, [confere automaticamente todos os parâmetros](#como-saber-se-o-rollback-deu-certo), inclusive se uma etapa falhou. Se encontrar o valor anterior, segue para o próximo item. Se encontrar o valor aplicado, tenta restaurar e reler. Um terceiro valor sugere que alguém alterou o parâmetro depois. O programa preserva essa decisão e aponta a pendência.

Na falha de uma aplicação, o próprio executor tenta esse procedimento para os itens já registrados. Uma queda de energia ou o encerramento abrupto do processo pode impedir a reversão automática. Por isso o registro antecede cada alteração e o comando manual continua disponível. O arquivo é um histórico dos parâmetros tratados pelo laboratório. Mantenha seus backups normais da estação.

### E se alguém copiar o diário errado?

Imagine duas execuções na mesma máquina, no mesmo diretório e no mesmo dia. Você resolve comparar os resultados e, por engano, coloca o arquivo de rollback da segunda dentro da pasta da primeira. Conferir apenas o nome da máquina resolveria?

Na versão 2 do diário, o executor cruza o ID, o host, o caminho do clone, os dados de antes, o plano e cada transição. Também recalcula a soma SHA-256. Se faltar um pedaço do JSON ou o arquivo pertencer a outra rodada, a operação para antes da escrita. A soma ajuda a detectar uma troca acidental. Ela não autentica o autor dos arquivos. Preserve o diretório de execução e os backups da estação.

Para testar, entre na pasta do artigo e rode a suíte. Os testes de falha usam cópias temporárias com um sistema simulado. Dá para provocar uma falha logo depois da escrita, trocar dois diários e tentar o mesmo rollback duas vezes sem tocar no perfil real.

```bash
node --test tests/tuning.test.mjs
```

Também testamos o caminho do modelo. Um retorno bem escrito pode esconder uma etapa que o agente pulou. Com candidatos na mesa, o executor assistido exige o diagnóstico pelo MCP, o revisor de rollback concluído e a validação da mesma decisão que chegou no fim. Se qualquer uma dessas etapas faltar, o `apply` assistido para antes de alterar o sistema.

### Aplicação e rollback por SSH em uma VM Linux

Em uma VM descartável com Debian ARM64, kernel 6.12 e Node.js 26.15.0, usamos OpenSSH com e sem terminal interativo. Para testar a escrita sem envolver o provedor, isolamos `mapas` com `--local --only mapas --maps 131072`. O valor escolhido serviu para verificar a reversão nessa VM. Um servidor de produção precisa de evidência de que o processo está perto do limite antes de considerar outro valor.

| Etapa | O que verificamos |
| --- | --- |
| `plan` e `apply` | O valor de `vm.max_map_count` passou de 65530 para 131072 somente no `apply`. |
| `audit` e `validate` | O comando sugerido pelo `audit` manteve o ID da aplicação. A conferência confirmou o único ajuste. |
| Nova conexão SSH | Usamos o ID explícito para validar de novo e fazer o `rollback`. O kernel voltou a 65530. |
| Interrupção controlada | Em outra aplicação, enviamos `SIGHUP` ao executor após a escrita. Ele registrou a falha, restaurou 65530 e liberou a trava. |

Conseguimos abrir outra sessão SSH. O identificador de boot e o conteúdo de `sshd_config`, `authorized_keys` e `resolv.conf` permaneceram iguais. Esse teste verifica acesso e reversibilidade. As janelas curtas da VM não permitem concluir que houve ganho de desempenho.

### O que acontece se o Windows encerrar o Node no meio da execução?

Interrompemos à força um processo de benchmark em uma VM Windows 11 ARM64. Primeiro, com o processo ainda em execução, tentamos recuperar a trava. A segunda instância recusou a operação. Depois de encerrar apenas o processo de teste, rodamos `recover` outra vez. O marcador foi arquivado e a rodada seguinte mediu cinco cargas. Repetimos a recuperação com um marcador da versão anterior que continha só o ID.

Essa experiência revelou um detalhe da implementação. O primeiro protótipo mantinha o diário da transação de exclusão mútua em disco. Durante o teste, ficou um arquivo auxiliar de 512 bytes. Passamos a manter o diário dessa transação em memória. O diário dos **ajustes do sistema** continua gravado em `rollback.json` antes de cada alteração.

### Como interpretar um teste com seis cargas?

Em uma execução independente no macOS, a compilação atingiu cerca de 12.440 compilações/s, o SQLite completou 327 mil transações/s e o Docker executou 3,1 ciclos/s. A coleta de paginação registrou 96 entradas e 2.276 saídas durante a janela observada. Esses contadores incluem todos os processos da máquina. Na VM Linux por SSH, eles ficaram em zero mesmo com o teste de páginas em execução.

Por isso, não somamos as vazões em uma nota geral. Se um serviço passa a compilar mais rápido e a processar menos transações, uma média pode esconder o problema. Comparamos cada tarefa com a própria referência. Para estimar o efeito em um serviço real, repita também seu build e suas consultas em uma base de testes representativa.

### Quando a configuração volta e a vazão continua diferente

Como testar a reversão automática sem esperar uma regressão acontecer por acaso? Numa cópia descartável do executor, introduzimos uma espera artificial durante o teste de CPU somente enquanto o kernel usava 131072. O atraso ficou fora do código distribuído. Rodamos a aplicação por SSH com a mesma regra de decisão usada no Windows e no macOS.

| Etapa | CPU em MiB/s | Variação de CPU | Variação de cópia em memória |
| --- | ---:| ---:| ---:|
| Referência | 16,4 | — | — |
| Após a alteração | 1,8 | −89,12% | −44,71% |
| Confirmação | 1,8 | −88,97% | +5,57% |
| Após o rollback | 18,6 | +13,44% | −10,47% |

Os percentuais usam as medianas antes de arredondar. A primeira leitura sugeria perda nas duas colunas. Só a CPU repetiu a queda. O processo retornou código `2`, o kernel voltou a 65530 e a conferência registrou um ajuste restaurado e zero pendências. O identificador do boot e os arquivos de SSH e DNS permaneceram iguais.

A cópia em memória terminou 10,47% abaixo da referência mesmo com o parâmetro restaurado. Vale investigar a disputa por recursos na VM e repetir o trabalho real. A espera artificial serviu para exercitar a proteção. Esses números não estimam o efeito de aumentar `vm.max_map_count`.

### O que aconteceu nos outros dois sistemas?

No Windows 11 ARM64, com seis tarefas de CPU na VM, o executor local passou de Equilibrado para Alto desempenho. A vazão de CPU variou −1,31% e a de cópia em memória, −1,34%. O ajuste permaneceu. Rodamos `audit`, `validate` e o rollback manual. O Windows voltou ao perfil Equilibrado. A última medição ainda mostrou −10,25% em CPU e −5,68% em memória. Nenhum desses números demonstra ganho para um aplicativo.

Em uma segunda rodada, introduzimos um atraso somente na carga de CPU do laboratório enquanto o perfil Alto desempenho estava ativo. A CPU caiu 97,51% e 97,58%. A cópia de memória subiu mais de 6% nas duas séries. O ganho em uma coluna não anulou a perda na outra. O perfil Equilibrado voltou automaticamente, com uma restauração confirmada e zero pendências.

No macOS, o teste independente mediu 190,5 MiB/s de CPU e 71.790,1 MiB/s de cópia. O sistema tinha cerca de 11 mil arquivos abertos para um limite global de 184.320. Ao restringir a aplicação a `maxfiles`, o plano ficou vazio. A execução real terminou sem gravações. Para testar a perda confirmada e a restauração de dois parâmetros no macOS, usamos uma simulação na suíte. As velocidades dos três ambientes refletem máquinas e cargas diferentes. Evite usá-las para classificar os sistemas operacionais.

### Ciclo assistido no Windows com cinco cargas e reversão

Em uma VM, a presença de `docker.exe` e a lista de contextos dizem pouco sobre o mecanismo de contêineres. Na nossa execução, os dois canais locais do Docker Desktop existiam, mas as consultas ao servidor esgotaram o tempo de espera. O teste independente `node src/tuning.mjs benchmark --workloads docker` parou antes de qualquer alteração. Mantivemos os serviços intactos e selecionamos explicitamente as outras cinco cargas.

Para repetir o ensaio, configure o OpenCode Go no projeto e mantenha uma tarefa de CPU estável durante o ciclo. Na pasta `0001_tuning_so`, abra o PowerShell. Execute cada bloco inteiro para que uma falha interrompa as próximas etapas. O exemplo restringe a única escrita possível ao perfil de energia. As cinco cargas medem o efeito dessa alteração. A janela curta de cinco segundos serve para testar o fluxo.

```powershell
. {
    $env:TUNING_NO_REBOOT = '1'
    $cargas = 'cpu,memory,swap,compile,database'
    $bootInicial = (Get-CimInstance Win32_OperatingSystem).LastBootUpTime
    powercfg /getactivescheme
    node src/tuning.mjs init
    if ($LASTEXITCODE -ne 0) { throw 'Confira o perfil do projeto' }
    node src/tuning.mjs doctor --go-access
    if ($LASTEXITCODE -ne 0) { throw 'Confira o acesso ao OpenCode Go' }
    node src/validate.mjs --live
    if ($LASTEXITCODE -ne 0) { throw 'Abra VALIDACAO.md antes de prosseguir' }
    node src/tuning.mjs plan --only energia --seconds 5 --workloads $cargas
    if ($LASTEXITCODE -ne 0) { throw 'Confira o plano' }
}
```

Verifique o plano antes de seguir. O `apply` coleta a máquina de novo e pode terminar sem mudanças. Este segundo bloco é exclusivo do ensaio de reversão. Ele desfaz o ajuste no final, inclusive se a auditoria ou a conferência falhar.

```powershell
. {
    node src/tuning.mjs apply --only energia --seconds 5 --workloads $cargas |
        Tee-Object -Variable saida
    $codigo = $LASTEXITCODE
    if ($codigo -eq 2) { Write-Output 'Reversão automática concluída. Leia o relatório do apply.'; return }
    if ($codigo -ne 0) { throw 'Confira a aplicação e eventuais pendências' }

    $idApply = [regex]::Match(($saida -join "`n"), '\d{8}T\d{6}Z-[a-f0-9]{8}').Value
    if (!$idApply) { throw 'Confira o ID da aplicação em .runs antes de prosseguir' }
    try {
        node src/tuning.mjs audit --seconds 5
        if ($LASTEXITCODE -ne 0) { throw 'A auditoria falhou' }
        node src/tuning.mjs validate $idApply
        if ($LASTEXITCODE -ne 0) { throw 'A validação encontrou pendências' }
    } finally {
        node src/tuning.mjs rollback $idApply
        $codigoRollback = $LASTEXITCODE
        powercfg /getactivescheme
        $bootFinal = (Get-CimInstance Win32_OperatingSystem).LastBootUpTime
        Write-Output ("Mesmo boot = " + ($bootFinal -eq $bootInicial))
        if ($codigoRollback -ne 0) { throw 'Confira as pendências no relatório do rollback' }
    }
}
```

Guarde o ID do `apply`. Cada comando gera seu próprio diretório. O relatório do `validate` compara o estado com os alvos. No relatório do `rollback`, procure **Verificação automática do rollback**, confira o valor original e as pendências. Se o Windows encerrar a sessão antes do bloco `finally`, use [a recuperação da trava](#como-recuperar-uma-escrita-interrompida).

#### Por que a validação acusou divergência se o rollback deu certo?

Executamos o ciclo em uma VM Windows 11 ARM64 com dez processadores lógicos e seis tarefas de SHA-256 em paralelo. A conta OpenCode Go respondeu à consulta de uso. Em seguida, o `--live` comprovou a decisão com MCP, o subagente de rollback e o workflow com dois revisores. Na aplicação real, o Claude Code registrou GLM 5.4 e DeepSeek V4.1 Flash. Os candidatos ficaram restritos ao perfil de energia.

O Windows passou de Equilibrado para Alto desempenho. A primeira medição da compilação subiu 43,71%. Se parássemos aí, o ajuste pareceria excelente. Confira o que aconteceu com as outras cargas na mesma execução, sem introduzir atrasos artificiais.

| Carga | Após ajuste | Confirmação | Após a reversão automática |
| --- | ---: | ---: | ---: |
| CPU | −15,37% | −4,19% | −36,57% |
| Cópia de memória | −12,71% | −6,44% | −24,85% |
| Acesso a páginas | −25,84% | −6,06% | −13,98% |
| Compilação V8 | +43,71% | +62,70% | +29,40% |
| SQLite | +6,42% | −5,45% | −1,34% |

A cópia e o acesso a páginas ficaram pelo menos 5% abaixo da referência nas duas séries. O executor devolveu o código `2` e confirmou o perfil Equilibrado. O arquivo de paginação permaneceu em 71 MiB de uso nas leituras. A queda no acesso a páginas, por si só, não demonstra que o dispositivo de swap ficou mais lento.

Para conferir o comportamento depois da reversão, executamos separadamente `audit`, `validate ID` e `rollback ID` com o ID original da aplicação. O `validate` retornou `1` porque procurava o perfil Alto desempenho. O `rollback` encontrou o valor original, dispensou nova escrita e registrou zero pendências. No uso normal, ao receber `2`, abra o relatório do próprio `apply` e encerre a sequência.

#### O que mudou com janelas de dez segundos?

Repetimos o ensaio com `--seconds 10` no `plan`, no `apply` e no `audit`. Essa opção controla a janela de coleta dos indicadores do sistema. Cada carga continuou com sete amostras após o aquecimento. Mantivemos as seis tarefas em paralelo e o limite de perda de 5%.

| Carga | Unidade | Antes | Após ajuste | Variação |
| --- | --- | ---: | ---: | ---: |
| CPU · DEFLATE | MiB/s | 64,2 | 96,4 | +50,14% |
| Cópia de memória | MiB/s | 36.174,7 | 40.127,4 | +10,93% |
| Acesso a páginas | milhões de acessos/s | 95,6 | 102,5 | +7,14% |
| Compilação V8 | compilações/s | 5.308,9 | 6.330,6 | +19,25% |
| SQLite em memória | transações/s | 142.185,6 | 193.785,7 | +36,29% |

As cinco medianas subiram. Já a sonda de SHA-256 em uma thread caiu de 418,4 para 335,1 MiB/s (−19,9%). Essa sonda descreve a janela do sistema. A decisão de reverter automaticamente usa as medianas das cargas selecionadas. Por isso o `apply` retornou `0` e manteve Alto desempenho. O arquivo de paginação ficou em 71 MiB, sem tráfego de paginação observado.

O `audit` registrou outra oscilação de SHA-256 (−10,2%) enquanto o mesmo perfil permaneceu ativo. O `validate` confirmou um alvo de um. O `rollback` restaurou Equilibrado e a conferência terminou com zero pendências. Nas duas rodadas, o horário de inicialização, o estado do serviço `ssh-agent` e a configuração de DNS verificada permaneceram iguais.

No relatório do rollback, a conclusão sobre o limite de 5% se refere à decisão tomada durante a aplicação. A última linha de cada carga mostra uma nova medição. Mesmo com o perfil original restaurado, a compilação ficou 43,29% abaixo da referência e a CPU ficou 21,16% acima. A conferência comprova a restauração da configuração. Para decidir se vale a pena manter o perfil, repita a tarefa que importa para o seu ambiente e compare tempos com a mesma carga no host.

### Teste de aplicação e rollback no Windows 11

Para testar a reversão em uma máquina virtual, use uma carga temporária de CPU, bloqueie a solicitação de reinício e restrinja a escrita ao perfil de energia.

```powershell
$env:TUNING_NO_REBOOT = '1'
powercfg /getactivescheme
node src/tuning.mjs apply --deep --only energia --seconds 1
```

No ensaio com a API opcional, selecionamos cada modelo com `--model`. Na primeira rodada, com o DeepSeek, a CPU marcou 68,5% e havia 1.562 MiB disponíveis. O modelo preferiu preservar o perfil. Na segunda, com o GLM, a CPU estava em 77% e havia 2.021 MiB disponíveis. A decisão passou pelo revisor e o Windows aceitou a mudança de Equilibrado para Alto desempenho. São duas amostras diferentes, sem condições para comparar modelos. A janela curta serviu ao teste funcional.

```powershell
# Use o ID que o seu apply imprimiu.
$idDaRodada = '20000101T120000Z-a1b2c3d4'
node src/tuning.mjs validate $idDaRodada
powercfg /getactivescheme
node src/tuning.mjs rollback $idDaRodada
powercfg /getactivescheme
```

A conferência encontrou Alto desempenho. A reversão recuperou o GUID do Equilibrado. O horário do último boot, a configuração DNS observada e o estado do agente SSH permaneceram iguais. A sonda passou de 354,7 para 309 MiB/s sob carga. O teste demonstrou aplicação e reversão. Para saber se a mudança vale a pena, ainda precisamos repetir a tarefa de trabalho sob condições comparáveis.

### O que mudou ao repetir o ciclo com uma janela maior?

Na rodada seguinte, rodamos o Claude Code CLI com OpenCode Go em um Windows 11 virtualizado, com dez processadores lógicos. O `node src/validate.mjs --live` confirmou a revisão via MCP e um workflow com dois revisores em um exemplo sintético. No teste do sistema, mantivemos sete tarefas de SHA-256 em paralelo e usamos GLM como modelo principal e DeepSeek para a revisão.

```powershell
$env:TUNING_NO_REBOOT = '1'
node src/tuning.mjs plan --deep --only energia --seconds 15
node src/tuning.mjs apply --deep --only energia --seconds 15
node src/tuning.mjs audit --seconds 15
node src/tuning.mjs validate
# Confira o relatório e substitua o ID fictício pelo do apply.
node src/tuning.mjs rollback 20000101T120000Z-a1b2c3d4
powercfg /getactivescheme
```

| Etapa | Perfil durante as coletas | Vazão inicial | Vazão final | Variação |
| --- | --- | ---: | ---: | ---: |
| `plan` | Equilibrado | 531,5 MiB/s | 489,3 MiB/s | −7,9% |
| `apply` | Equilibrado → Alto desempenho | 502,6 MiB/s | 459,2 MiB/s | −8,6% |
| `audit` | Alto desempenho | 436,8 MiB/s | 461,6 MiB/s | +5,7% |

O `validate` confirmou a troca de perfil e o rollback recuperou o plano original sem reiniciar. A sonda já tinha variado −7,9% com o mesmo perfil. A queda de 8,6% no `apply` e a alta de 5,7% no `audit` mostram por que uma rodada isolada é insuficiente para atribuir a variação ao ajuste. CPU máxima na tomada, compressão de memória e paginação automática permaneceram como estavam.

### E se a carga terminar enquanto o modelo pensa?

Na repetição do teste no Windows, a CPU marcou 77,5% e havia 2.611 MiB disponíveis. O GLM selecionou o ajuste, o subagente terminou a revisão e o MCP validou a decisão. Mesmo assim, o perfil continuou Equilibrado.

O que aconteceu? A carga de teste tinha prazo para acabar. A janela solicitada era de um segundo, mas o intervalo entre as duas coletas chegou a 52 segundos. Depois da consulta ao modelo, a releitura local recusou o ajuste. A coleta final indicou 8% de CPU e o diário ficou sem itens.

Na leitura do relatório, compare a carga inicial, o alvo e o estado final. A resposta do modelo, sozinha, teria levado à conclusão de que o perfil mudou.

> [!IMPORTANT]
> `TUNING_NO_REBOOT=1` bloqueia os pedidos de reinício do laboratório. O Windows Update pode solicitar uma reinicialização por conta própria. Antes de uma janela de manutenção, confira as atualizações pendentes. Compare o horário de boot antes e depois do teste e consulte o evento 1074 do log Sistema se houver um reinício planejado.

## Como saber se vale a pena distribuir para o time?

Comece com três máquinas, uma por sistema operacional, e uma tarefa cujo tempo incomode quem usa cada máquina. Para um desenvolvedor pode ser o build. Para quem trabalha com modelos locais pode ser o tempo até o primeiro token, usando o mesmo modelo, quantização, contexto e prompt.

1. Fixe a versão do projeto e a carga de fundo. Separe execução fria de execução aquecida.
2. Faça pelo menos cinco medições da tarefa original. Guarde a mediana e a dispersão.
3. Mude um parâmetro por vez. Repita as medições na mesma condição de alimentação.
4. Restaure a configuração original e repita o teste. Se o ganho permanecer depois da reversão, investigue o aquecimento do cache e as demais variáveis.
5. Registre o custo. Temperatura, ruído, autonomia e capacidade de continuar trabalhando durante o build também entram na decisão.

Um teste útil para a equipe é interromper a segunda alteração em uma simulação e verificar a primeira. O laboratório inclui esse cenário em [tests/tuning.test.mjs](../tests/tuning.test.mjs). Rode `node --test tests/tuning.test.mjs` na pasta do artigo. Os testes usam comandos simulados. O [guia operacional](../README.md) cobre falhas de autenticação, permissão, recuperação e conferência.

## E os 5,5% do início do artigo?

A primeira medição teria rendido um ótimo título e uma péssima justificativa para alterar todas as estações de uma equipe.

Quando alguém disser que a máquina ficou mais rápida depois do tuning, abra o relatório. Identifique o parâmetro alterado, volte ao valor anterior e repita o trabalho que estava lento.

**Se você não consegue reproduzir a lentidão, como vai reproduzir a melhoria?**

---

## Referências

- [Skills e comandos](https://code.claude.com/docs/en/skills) · [Subagentes](https://code.claude.com/docs/en/sub-agents) · [Equipes experimentais](https://code.claude.com/docs/en/agent-teams)
- [Linux · indicadores de pressão](https://docs.kernel.org/accounting/psi.html) · [Escalonamento de processos](https://man7.org/linux/man-pages/man7/sched.7.html)
- [Microsoft · MMAgent](https://learn.microsoft.com/en-us/powershell/module/mmagent/enable-mmagent) · [Estado máximo do processador](https://learn.microsoft.com/en-us/windows-hardware/customize/power-settings/options-for-perf-state-engine-maxperformance)
- [Apple · limites por processo](https://developer.apple.com/library/archive/documentation/System/Conceptual/ManPages_iPhoneOS/man2/setrlimit.2.html)
- [OpenCode Console e Claude Code](https://opencode.ai/docs/console/harnesses/claude-code/) · [Modelos e plano Go](https://opencode.ai/docs/console/go/)
- [Claude Code CLI](https://code.claude.com/docs/en/cli-reference) · [Metas com /goal](https://code.claude.com/docs/en/goal) · [Configurações locais](https://code.claude.com/docs/en/settings)
- [Linux Kernel · memória virtual e swappiness](https://docs.kernel.org/admin-guide/sysctl/vm.html#swappiness)
- [Microsoft Learn · powercfg](https://learn.microsoft.com/en-us/windows-hardware/design/device-experiences/powercfg-command-line-options) · [Arquivo de paginação](https://learn.microsoft.com/en-us/troubleshoot/windows-client/performance/introduction-to-the-page-file)
- [Apple · Monitor de Atividade](https://support.apple.com/guide/activity-monitor/view-memory-usage-actmntr1004/mac) · [Modos de energia](https://support.apple.com/en-us/101613)

[Voltar ao índice de laboratórios](../../README.md)

#DevOps #Infraestrutura #Windows #Linux #macOS #ClaudeCode #Performance
