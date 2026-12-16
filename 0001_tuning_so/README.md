# 0001 · Tuning de Windows, Linux e macOS com Claude Code

[![Tuning de sistemas operacionais com Claude Code e OpenCode](assets/01_capa.png)](article/ARTICLE.md)

**Laboratório 0001** · Infraestrutura e desempenho

[📖 Artigo completo](article/ARTICLE.md) · [Show-Me-The-Code](article/ARTICLE.md#show-me-the-code) · [Índice dos laboratórios](../README.md)

[Como executar no Claude Code](CLAUDE-CODE.md) · [Settings OpenCode Go](.claude/settingsoc.json) · [Settings Claude](.claude/settings-claude.json) · [Workflow](.claude/workflows/tuning-review.js)

## Resumo

Meça CPU, RAM e paginação. Investigue gargalos de memória, concorrência, cache, I/O e limites do kernel com ajustes reversíveis. O Claude Code consulta o modelo pelo OpenCode. O programa local aplica as opções permitidas e registra como desfazer a mudança.

## Pré-requisitos obrigatórios

Instale [Node.js 24 ou superior](https://nodejs.org/en/download), [Git](https://git-scm.com/downloads/) e [Claude Code CLI](https://code.claude.com/docs/en/setup) em cada máquina. Este laboratório usa o comando `claude` no terminal. **O Claude Desktop não é o cliente usado aqui.** O executor usa os módulos nativos do Node.js e dispensa `npm install`.

> [!IMPORTANT]
> **Escolha de custo e assinatura.** Usamos o [OpenCode Go](https://opencode.ai/docs/console/go/) para manter o custo das análises recorrentes sob controle, com modelos rápidos e econômicos. Consulte as cotas e políticas do seu workspace. Para usar sua própria assinatura compatível do Claude Code, escolha `node src/tuning.mjs init --provider claude`. Não é necessário contratar o Go para seguir essa opção. `audit` e `plan --local` funcionam sem uma conta de IA.

## Como executar

No terminal do usuário comum, verifique as ferramentas.

```bash
node --version
git --version
claude --version
```

**Escolha o bloco do seu sistema.** Execute os comandos em um terminal de usuário comum. Eles criam o clone, preparam o perfil do OpenCode Go e validam a instalação local. Essa etapa dispensa chave de API e preserva as configurações do sistema operacional.

Se já clonou o projeto ou extraiu o ZIP em `~/devops/os-tuning`, comece pelo comando que entra em `0001_tuning_so`. Para usar sua assinatura do Claude, substitua `--provider go` por `--provider claude`.

**Linux e macOS · Bash ou Zsh**

```bash
mkdir -p "$HOME/devops"
git clone https://github.com/pathbit/pathbit-academy-devops.git "$HOME/devops/os-tuning"
cd "$HOME/devops/os-tuning/0001_tuning_so"
node src/tuning.mjs init --provider go
node src/validate.mjs
```

**Windows · PowerShell**

```powershell
New-Item -ItemType Directory -Force -Path "$HOME\devops" | Out-Null
git clone https://github.com/pathbit/pathbit-academy-devops.git "$HOME\devops\os-tuning"
Set-Location "$HOME\devops\os-tuning\0001_tuning_so"
node src/tuning.mjs init --provider go
node src/validate.mjs
```

**Como saber se funcionou?** O `init` cria `.claude/settings.local.json` na pasta do laboratório. Procure `Suíte local concluída` e o caminho de `VALIDACAO.md` no terminal. A mensagem `API não consultada` é esperada. Para testar a integração com o provedor, configure a credencial antes de executar `node src/validate.mjs --live`. Essa opção consome cota.

Para fazer a primeira medição, continue na mesma pasta. O comando é igual nos três sistemas.

```bash
node src/tuning.mjs audit --seconds 15 --job-mib 1536
```

Abra o `RELATORIO.md` indicado pelo terminal. Confira as duas medições e a seção **Conferência e rollback**. Nesta rodada de controle, o resultado esperado é `Sem ajuste de sistema registrado nesta execução.`

Para investigar um gargalo, siga para [Tuning profundo de CPU, memória e kernel](#tuning-profundo-de-cpu-memória-e-kernel). Se quiser incluir a análise do Claude Code, configure o provedor a seguir.

## Como configurar o provedor do Claude Code

O perfil Go usa `deepseek-v4.1-flash` como principal e Haiku, `glm-5.4` como Sonnet, `qwen4-max` como Opus e `kimi-k3.1-pro` para subagentes. Para escolher outro principal em uma rodada, acrescente `--model glm-5.4`. O cadastro dos aliases não dispara quatro consultas.

Para o Go, use um gerenciador de segredos ou informe a chave no terminal. Se preferir a assinatura Claude, execute `claude auth status`, faça `claude auth login` se necessário, selecione `node src/tuning.mjs init --provider claude` e pule a leitura da chave.

**Bash ou Zsh**

```bash
printf 'Chave OpenCode · '
read -rs OPENCODE_API_KEY
printf '\n'
export OPENCODE_API_KEY
```

**PowerShell**

```powershell
$segredo = Read-Host 'Chave OpenCode' -AsSecureString
$env:OPENCODE_API_KEY = [System.Net.NetworkCredential]::new('', $segredo).Password
$segredo.Dispose()
```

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
node src/validate.mjs --live
node src/tuning.mjs workflow
node src/tuning.mjs teams
```

Ao terminar a equipe, use `/exit` e copie o ID impresso pelo lançador. No Go, execute `node src/validate.mjs --team ID` para conferir os eventos dos dois colegas. O [guia do Claude Code](CLAUDE-CODE.md) explica o escopo e os critérios de cada verificação.

Ao terminar a etapa de IA, remova a chave da sessão com `unset OPENCODE_API_KEY` no Unix ou `$env:OPENCODE_API_KEY = $null` no PowerShell.

> [!CAUTION]
> **Preserve o acesso à máquina.** O executor não configura SSH, chaves, agente SSH, Git, DNS, VPN, firewall, TCP, filas de conexão, serviços ou perfis do shell. Com `SSH_CONNECTION`, `SSH_CLIENT` ou `SSH_TTY` preenchida, bloqueia `apply` e `rollback` antes de escrever. A detecção depende dessas variáveis. Use o console local para mudanças e faça `plan` primeiro. Ajustes globais de CPU e memória podem afetar a latência de outros processos. Se a estação atende usuários, teste uma hipótese por vez com `--only`, em uma janela de manutenção. Um reinício encerra as conexões ativas. Defina `TUNING_NO_REBOOT=1` para impedir a solicitação pelo executor.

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

Para alterar o host, execute estes exemplos **na pasta do artigo**, depois de carregar a chave. Compare primeiro o plano. O modo profundo usa janelas de dez segundos por padrão.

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
| `init` | Gera `.claude/settings.local.json` no módulo, sem chave. Preserva arquivos personalizados e alterna entre presets conhecidos. |
| `teams` | Abre o Claude Code em modo interativo com a skill principal. |
| `workflow` | Executa `/tuning-review` com duas revisões e confere a conclusão da tarefa. Sem aplicação. |
| `session` | Abre um shell filho com orçamento de CPU e memória. Saia com `exit`. |
| `audit` ou sem argumentos | Duas coletas locais e um relatório. Dispensa Claude e chave. |
| `plan` | Simula com IA. Registra candidatos e decisão, sem alterar parâmetros. |
| `apply` | Faz nova coleta, consulta o modelo, valida e aplica. Pode terminar sem alteração. |
| `verify ID` | Compara o estado atual com os alvos registrados pelo `apply`. |
| `rollback ID` | Confere o estado, tenta restaurar em ordem inversa e grava um novo relatório. |

O `apply` já gera os settings se necessário. Com a chave previamente carregada e as permissões disponíveis, **um comando** executa o fluxo até o relatório. Em terminal interativo, a pergunta sobre reinício só aparece quando o `apply` concluiu pelo menos uma alteração em ambiente não identificado como isolado e ainda possui a trava. Digite **sim** apenas depois de salvar todo o trabalho. O padrão é não. Para eliminar a pergunta e impedir a solicitação, use `export TUNING_NO_REBOOT=1` ou `$env:TUNING_NO_REBOOT = '1'` antes de executar.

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
| Falha no Claude ou JSON inválido | Confira `claude --version`, acesso ao modelo, saldo, plano, proxy e validade da chave. No modo individual, se o bypass estiver bloqueado, defina `TUNING_PERMISSION_MODE=dontAsk` no ambiente. Nenhum texto livre é executado. |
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
- [src/tuning.mjs](src/tuning.mjs) concentra coleta, decisão, aplicação, verificação, relatório e reversão.
- [tuning.sh](tuning.sh) e [tuning.ps1](tuning.ps1) iniciam o mesmo executor.
- [tests/tuning.test.mjs](tests/tuning.test.mjs) verifica os cenários sem alterar a configuração real.
