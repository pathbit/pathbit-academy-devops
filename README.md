# Laboratório de infraestrutura e DevOps

Guias práticos para medir, configurar e verificar o desempenho de sistemas operacionais.

[![Tuning de sistemas operacionais com Claude Code e OpenCode](0001_tuning_so/assets/01_capa.png)](0001_tuning_so/article/ARTICLE.md)

## 📚 Artigos e laboratórios

### [0001 - A máquina ficou mais rápida ou foi só a segunda execução?](0001_tuning_so/article/ARTICLE.md)

**Laboratório 0001** · Infraestrutura e desempenho

Uma sonda de CPU apontou 5,5% a mais de vazão sem que a configuração mudasse. Reproduza o controle, investigue CPU, memória e paginação e use o Claude Code com um modelo do OpenCode para avaliar ajustes reversíveis no Windows, Linux e macOS.

[📖 Ler o artigo](0001_tuning_so/article/ARTICLE.md) · [🔧 Executar localmente](0001_tuning_so/README.md) · [Show-Me-The-Code](0001_tuning_so/article/ARTICLE.md#show-me-the-code)

## Início rápido

[Como executar no Claude Code](0001_tuning_so/CLAUDE-CODE.md) · [Perfil OpenCode Go](0001_tuning_so/.claude/settingsoc.json) · [Perfil da assinatura Claude](0001_tuning_so/.claude/settings-claude.json)

Instale [Node.js 24 ou superior](https://nodejs.org/en/download), [Git](https://git-scm.com/downloads/) e [Claude Code CLI](https://code.claude.com/docs/en/setup) nos três sistemas. Use o executável nativo `claude` no terminal. **Claude Desktop não é o cliente utilizado neste artigo.** O executor usa apenas módulos nativos do Node.js. Não há etapa de `npm install`.

> [!IMPORTANT]
> **OpenCode Go é opcional.** Usamos esse plano para controlar o custo das análises com modelos rápidos e econômicos. Consulte cotas, política de dados e uso de saldo. Se já possui uma assinatura compatível do Claude Code, use `node src/tuning.mjs init --provider claude` na pasta do laboratório e faça login pelo CLI.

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

Abra o caminho de `RELATORIO.md` impresso no terminal. Para configurar o OpenCode, aplicar e reverter ajustes, siga o [guia do laboratório](0001_tuning_so/README.md).

### Tuning profundo

O laboratório preserva as configurações de SSH, de rede e de serviços. Em uma sessão SSH detectada, limita as operações sobre o host a consultas e simulações.

Use `plan --deep` para avaliar ajustes do kernel, da memória e da CPU. Com `--only`, isole uma alteração e confira o efeito antes de testar a próxima. O comando `session` dimensiona o paralelismo de uma carga em um terminal filho. O [guia prático](0001_tuning_so/README.md) explica quais controles cada sistema expõe, os privilégios e a reversão.

## Licença

[Licença MIT](LICENSE)
