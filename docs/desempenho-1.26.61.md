# Desenho e memória gráfica no Windows

Ao redesenhar a tela com contexto válido, o editor cancela uma prévia agendada que usaria os mesmos dados. Exportar a vista mantém a prévia pendente. Nenhuma superfície adicional no editor.

## Medição

Executar scripts/bench-interaction.cjs por Electron com CEL_TEST_FILE em cópia de teste e --stack=500 --layers --adjust --pen --repeat --memory --retention --trace. Redirecionar a saída a um novo arquivo e executar scripts/watch-gpu.ps1 -Log com o caminho absoluto desse arquivo em paralelo. Confirmar cobertura até o último bloco. O contador Windows por PID inclui recursos do Chromium. A coleta de aproximadamente 380 ms pode omitir picos breves.

Uma execução por pacote, 533 camadas, 500 sintéticas. Kuro com pressão simulada, 20 traços curtos, três longos de 650 pontos, 20 curtos, salvamento do rastreamento e aproximadamente 21 segundos em repouso.

| Medida | 1.26.60 | 1.26.61 |
|---|---:|---:|
| Pico dedicado desde a identificação do processo gráfico (MiB) | 5020 | 4414 |
| Dedicada ao final (MiB) | 576 | 583 |
| Pico de RAM do renderizador durante os traços (MiB) | 525 | 627 |
| RAM do renderizador na última amostra (MiB) | 304 | 317 |
| Maior intervalo durante os traços curtos (ms) | 388 | 36 |
| Maior intervalo durante os longos (ms) | 67 | 61 |
| Maior espera até o segundo quadro após soltar (longos, ms) | 28 | 31 |

Na 60, Present1 ocupou 382 ms da pausa de 388 ms. Na 61, uma tarefa gráfica durou 58 ms durante a pausa de 61 ms. A mediana dos intervalos longos foi 12 ms nos dois pacotes. Em outra rodada sem rastreamento a versão 60 atingiu apenas 50 ms de intervalo máximo. Os picos variam, sem evidência suficiente de ganho estável, vazamento ou regressão persistente de RAM. Próxima verificação com caneta física, sessões mais longas e telemetria do Windows para separar espera do compositor e do driver.

144 testes isolados e suíte integrada aprovados. Teste separado no pacote com --compare --roundtrip --pen --memory mostrou zero canais com diferença acima de 2 após zoom e delta zero após desfazer.
