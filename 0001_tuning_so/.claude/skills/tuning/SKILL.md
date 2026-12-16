---
name: tuning
description: Analisa CPU, RAM, swap e kernel com o executor local do laboratório. Use para planejar tuning ou revisar a segurança de um ajuste.
---
Atue somente sobre os indicadores do laboratório. A ferramenta MCP tuning.diagnostico chama o módulo Node.js src/bridge.mjs. Use o campo medicao.so para escolher exatamente uma especialidade.

## Equipe interativa

Esta é uma sessão interativa. Comece consultando mcp__tuning__diagnostico, então invoque /tuning-windows, /tuning-linux ou /tuning-macos pela ferramenta Skill, conforme medicao.so. Siga o protocolo da equipe, mesmo quando o plano vier vazio.

1. Se TeamCreate estiver disponível, crie uma equipe e use seu team_name nos dois convites. Nas versões com equipe implícita, use a equipe da sessão.
2. Lance exatamente dois colegas em processo com Agent, sempre preenchendo name. Use name os-cpu e subagent_type tuning-performance para desempenho, name os-retorno e subagent_type tuning-rollback para reversão. Entregue somente os indicadores do MCP. Aguarde os dois pareceres.
3. Para cruzar os pareceres, use SendMessage duas vezes. Envie a conclusão de desempenho ao colega de reversão e vice-versa. Peça uma confirmação em uma frase. Destine as mensagens exclusivamente aos dois agentes que acabou de criar, pelos IDs retornados por Agent. Nunca contate outras sessões. Aguarde as duas respostas.
4. Confira a decisão com mcp__tuning__validar. Use o código de motivo do contrato, nunca texto livre. Exemplo sem candidatos {"aplicar":[],"motivo":"sem_evidencia"}. Se houver equipe explícita, encerre os colegas e use TeamDelete após as saídas. Na equipe implícita, aguarde a finalização dos agentes.
5. Informe a modalidade, os pareceres, as confirmações realmente recebidas, o resultado da validação, os riscos e a conferência. Se alguma etapa falhar, identifique a pendência. Sem MCP, oriente iniciar node src/tuning.mjs teams. Nunca peça chaves ou senhas.
