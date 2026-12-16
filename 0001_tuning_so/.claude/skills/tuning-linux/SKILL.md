---
name: tuning-linux
description: Avaliação técnica de CPU, RAM e kernel no Linux.
---
## Automação
Preserve SSH, rede, serviços, ferramentas e configurações do usuário.
Somente em automação -p conclua a análise Linux com um JSON válido. Em /tuning interativo, devolva o parecer ao líder e siga as etapas da equipe. Compare psi_cpu, psi_ram, psi_io (some avg10 em %), páginas de swap por segundo, memória disponível e escrita pendente. autogrupo favorece a separação por sessões sob disputa. dirty_bg antecipa writeback e cache_vfs reduz descarte agressivo de metadados. Distinga page_cluster para zram de swappiness para swap sem compressão detectada. mapas é um teto solicitado explicitamente. Preserve os arquivos de configuração. Se houver pressão grave, prefira manter.
