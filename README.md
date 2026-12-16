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
| **3** | **`node src/tuning.mjs apply --deep --seconds 30`** | **Executa o tuning** e registra o antes e o depois. Guarde o ID. |
| 4 | `node src/tuning.mjs audit --seconds 30` | Mede a máquina após o tuning e gera um relatório independente. |
| 5 | `node src/tuning.mjs validate ID_DO_APPLY` | Confere se os ajustes da etapa 3 continuam ativos. |

Substitua `ID_DO_APPLY` pelo ID que apareceu na etapa **3**. O `audit` gera outro ID. [Veja o exemplo completo e como desfazer](./0001_tuning_so/README.md#5-valide-os-ajustes).

[📖 Ler o artigo](./0001_tuning_so/article/ARTICLE.md) · [🔧 Primeira execução](./0001_tuning_so/README.md#como-executar) · [Show-Me-The-Code](./0001_tuning_so/article/ARTICLE.md#show-me-the-code)

---

[Licença MIT](LICENSE)
