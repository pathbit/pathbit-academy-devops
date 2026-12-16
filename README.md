# Infraestrutura e DevOps

Artigos e laboratórios sobre sistemas operacionais, desempenho e automação de infraestrutura.

## 📚 Artigos disponíveis

### [0001 - A máquina ficou mais rápida ou foi só a segunda execução?](./0001_tuning_so/)

**2026** · Desempenho de sistemas operacionais · Windows, Linux e macOS

Uma segunda medição mostrou 5,5% a mais de vazão sem que a configuração da máquina mudasse. Como saber se um ajuste funcionou? Neste laboratório, investigamos CPU, memória e paginação com o Claude Code, medimos o efeito de cada mudança e conferimos como desfazê-la.

**Sequência de execução** · `init` → `doctor` → **`apply`** → `audit` → `validate`

Na primeira vez, [prepare o projeto e escolha a conta](./0001_tuning_so/README.md#antes-da-primeira-execução). Depois, na pasta `0001_tuning_so`, execute uma linha por vez no console local. Se uma etapa falhar, pare e confira a mensagem.

| Ordem | Comando no terminal | O que acontece |
| --- | --- | --- |
| 1 | `node src/tuning.mjs init` | Prepara o perfil do Claude Code. |
| 2 | `node src/tuning.mjs doctor` | Confere se o ambiente está pronto. |
| **3** | **`node src/tuning.mjs apply --deep --seconds 30`** | **Executa o tuning** e registra o antes e o depois. |
| 4 | `node src/tuning.mjs audit --seconds 30` | Mede a máquina após o tuning e gera um relatório independente. |
| 5 | `node src/tuning.mjs validate` | Confere se os ajustes do último `apply` deste terminal continuam ativos. |

**Para que serve o `validate`?** Ele compara os valores atuais com os alvos do último `apply` e grava um novo `RELATORIO.md`. No mesmo terminal, basta executar o comando da etapa 5, mesmo depois do `audit`. Para outra sessão, use `node src/tuning.mjs validate ID` com o ID do `apply`. [Veja como interpretar os resultados e quando usar o teste da instalação](./0001_tuning_so/README.md#5-valide-os-ajustes).

[📖 Ler o artigo](./0001_tuning_so/article/ARTICLE.md) · [🔧 Primeira execução](./0001_tuning_so/README.md#como-executar) · [Show-Me-The-Code](./0001_tuning_so/article/ARTICLE.md#show-me-the-code)

---

[Licença MIT](LICENSE)
