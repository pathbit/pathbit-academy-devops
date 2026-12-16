# Infraestrutura e DevOps

Artigos e laboratórios sobre sistemas operacionais, desempenho e automação de infraestrutura.

## 📚 Artigos disponíveis

### [0001 - A máquina ficou mais rápida ou foi só a segunda execução?](./0001_tuning_so/)

**2026** · Desempenho de sistemas operacionais · Windows, Linux e macOS

Uma segunda medição mostrou 5,5% a mais de vazão sem que a configuração da máquina mudasse. Como saber se um ajuste funcionou? Neste laboratório, investigamos CPU, memória e paginação com o Claude Code, medimos o efeito de cada mudança e conferimos como desfazê-la.

**Qual comando aplica o tuning?** Na pasta `0001_tuning_so`, com o perfil configurado, use [`node src/tuning.mjs apply --deep --seconds 30`](./0001_tuning_so/README.md#5-aplique-o-tuning). O `plan` simula antes e o `validate` confere o resultado depois.

[📖 Ler o artigo](./0001_tuning_so/article/ARTICLE.md) · [🔧 Primeira execução](./0001_tuning_so/README.md#como-executar) · [Show-Me-The-Code](./0001_tuning_so/article/ARTICLE.md#show-me-the-code)

---

[Licença MIT](LICENSE)
