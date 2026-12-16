# Infraestrutura e DevOps

Artigos e laboratórios sobre sistemas operacionais, desempenho e automação de infraestrutura.

## 📚 Artigos disponíveis

### [0001 - A máquina ficou mais rápida ou foi só a segunda execução?](./0001_tuning_so/)

**2026** · Desempenho de sistemas operacionais · Windows, Linux e macOS

Uma segunda medição mostrou 5,5% a mais de vazão sem que a configuração da máquina mudasse. Como saber se um ajuste funcionou? Neste laboratório, investigamos CPU, memória e paginação com o Claude Code, medimos o efeito de cada mudança e conferimos como desfazê-la.

**Sequência de execução** · `init` → `doctor` → `validate.mjs` (opcional) → `plan` → **`apply`** → `audit` → `validate`

Na primeira vez, [prepare o projeto e escolha a conta](./0001_tuning_so/README.md#antes-da-primeira-execução). Depois, na pasta `0001_tuning_so`, execute uma linha por vez no terminal local ou por SSH. Se uma etapa falhar, pare e confira a mensagem.

| Ordem | Comando no terminal | O que acontece |
| --- | --- | --- |
| 1 | `node src/tuning.mjs init` | Prepara o perfil do Claude Code. |
| 2 | `node src/tuning.mjs doctor` | Confere se o ambiente está pronto. |
| 2A · Opcional | `node src/validate.mjs` | Testa a instalação antes do tuning e gera `VALIDACAO.md`. Para incluir o teste da API, use `node src/validate.mjs --live` no lugar do comando local. Consome cota. |
| 3 | `node src/tuning.mjs plan --seconds 30` | Simula o tuning e mostra a proposta sem alterar o sistema. |
| **4** | **`node src/tuning.mjs apply --seconds 30`** | **Executa o tuning** com benchmark antes e depois e rollback automático se a perda se confirmar. |
| 5 | `node src/tuning.mjs audit --seconds 30` | Mede a máquina após o tuning e gera um relatório independente. |
| 6 | `node src/tuning.mjs validate` | Confere os ajustes do último `apply` e gera a comparação final em Markdown e HTML. |

**O que muda na etapa 4?** O `apply` mede a carga novamente e pode aplicar ajustes. A análise profunda e o alto desempenho já vêm ativos no Windows, Linux e macOS. Uma queda de pelo menos 5% na mesma métrica em duas séries aciona o [rollback automático e a conferência final](./0001_tuning_so/README.md#como-funciona-o-benchmark-automático). Nesse caso, pare na etapa 4 e abra o relatório. Para medir sem aplicar, use `node src/tuning.mjs benchmark`. Se a aplicação concluir sem reversão, o comando mostra como rodar o `audit` e o `validate`. O `audit` repete a instrução de validação. [Por SSH](./0001_tuning_so/README.md#como-executar-por-ssh-ou-vs-code-remote-ssh), o reinício fica bloqueado quando a sessão é detectada.

[Escolher as cargas do benchmark](./0001_tuning_so/README.md#como-escolher-as-cargas-do-benchmark) · [Recuperar uma `escrita.lock` após interrupção](./0001_tuning_so/README.md#como-recuperar-uma-escrita-interrompida) com `node src/tuning.mjs recover`.

**Para que serve o `validate`?** Ele compara os valores atuais com os alvos do último `apply` e mostra a variação medida naquela aplicação. Escolha `RELATORIO.md` no terminal ou `RELATORIO.html` no navegador. No mesmo terminal, basta executar o comando da etapa 6, mesmo depois do `audit`. Para outra sessão, use `node src/tuning.mjs validate ID` com o ID do `apply`. Se houver ajustes registrados, a última linha do `validate` mostra o comando opcional de `rollback` com o ID do `apply`. O [rollback confere automaticamente os valores originais](./0001_tuning_so/README.md#como-saber-se-o-rollback-deu-certo) e lista as pendências. [Veja como interpretar os resultados e quando usar o teste da instalação](./0001_tuning_so/README.md#6-valide-os-ajustes).

[📖 Ler o artigo](./0001_tuning_so/article/ARTICLE.md) · [🔧 Primeira execução](./0001_tuning_so/README.md#como-executar) · [Show-Me-The-Code](./0001_tuning_so/article/ARTICLE.md#show-me-the-code)

---

[Licença MIT](LICENSE)
