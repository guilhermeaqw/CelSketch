# Abertura de projetos no Windows

O teste usa o editor empacotado no Electron. Gera um arquivo ZIP .celsketch com 24 imagens PNG de 960 × 540, uma por camada, e abre no quadro 2, que mantém os desenhos do quadro 1. O teste usa uma pasta temporária. Os serviços de inicialização e leitura são simulados via IPC, com leitura real do arquivo do disco.

Execute `electron scripts/bench-open49.cjs caminho/app.asar --verify` depois de empacotar. Use `--fail` para testar a recuperação da biblioteca após um erro. Sem `--verify`, o script também mede a versão anterior.

| Pacote | Aberturas (ms) | Biblioteca intermediária | Primeiro quadro completo |
|---|---|---|---|
| 1.26.48 | 1596, 1685, 857 | 3 de 3 | 2 de 3 |
| 1.26.49 | 914, 420, 404 | 0 de 3 | 3 de 3 |

Medição entre o pedido de leitura e a primeira amostra com as 24 faixas de cor esperadas. A cada repetição, o renderer é recarregado na mesma janela. O teste não inclui o tempo de iniciar o processo nem a leitura da biblioteca real. Não representa automaticamente projetos com pincéis vetoriais, efeitos pesados, vídeos ou outras configurações de hardware.
