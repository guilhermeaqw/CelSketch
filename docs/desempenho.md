# CelSketch 1.26.0 antes da migração

14/12/2026 · Windows · Ryzen 5 5500 · Electron 33.4.11 · dist/assets/index-Cl5f6ZbR.js · janela 1024×680 · DPR 1 · canvas visível 657×543.

## Reprodução

Na raiz de CelSketch, com o dist e preload já disponíveis, execute em PowerShell.

```powershell
1..3 | ForEach-Object { & .\node_modules\electron\dist\electron.exe scripts/benchmark-strokes.cjs 2>&1 | Out-String; if ($LASTEXITCODE) { break } }
```

Compare as medianas das três rodadas na mesma máquina, escala e frequência de tela. Confira o bundle e os valores de tinta no JSON. Cada processo cria um perfil separado em %TEMP%/celsketch-perf-* e imprime seu caminho. Os perfis permanecem no disco.

## Medições

| Rodada | Lote ms | p50 ms | p95 ms | Máx. ms | Inicial MiB | Pico amostrado MiB | Final MiB | Após 2 s MiB |
|---|---:|---:|---:|---:|---:|---:|---:|---:|
| 1 | 828,9 | 15,51 | 19,22 | 26,79 | 102,95 | 115,38 | 115,38 | 115,45 |
| 2 | 826,6 | 15,53 | 19,14 | 26,37 | 105,12 | 115,00 | 115,00 | 115,21 |
| 3 | 727,1 | 13,89 | 17,01 | 18,40 | 105,02 | 114,53 | 114,54 | 115,12 |

O piloto anterior ao ajuste do IPC de referências registrou um traço de 243,5 ms. A causa permanece incerta. As três rodadas finais não reproduziram esse pico.

## Método e limites

Adaptado de ../thumb-preview.cjs. Apenas serviços IPC simulados. Projeto padrão em animação, cinco traços de aquecimento e 50 medidos, cada um com 90 movimentos senoidais enviados em rajada por sendInputEvent. A soma dos canais alfa das miniaturas reais passou de 0 a 95435 e 237592 nas três rodadas. Isso confirma desenho, sem garantir cada ponto individual.

Tempo por traço desde mouseDown até o retorno do segundo requestAnimationFrame após pointerup, incluindo comunicação entre processos. Percentis por posto superior. O lote inclui instrumentação e amostragem. Eventos podem ser agrupados. A métrica não mede apresentação física nem latência de caneta.

Memória residente do renderer via app.getAppMetrics, amostrada após cada traço. Exclui processo principal e GPU separada. Picos intermediários podem escapar. Sem GC forçado, o aumento não demonstra vazamento. Este cenário não exercita filtros, timelapse ou 4K.

## Windows 1.26.1 — cinco pares alternados

Medianas de cinco execuções por modo com 50 traços por execução. Para repetir, rode node_modules/.bin/electron scripts/benchmark-strokes.cjs alternando com a mesma chamada acrescida de --software-only.

| Modo | Lote (ms) | p50 (ms) | p95 (ms) | Antes (MiB) | Pico (MiB) | Final (MiB) | Repouso (MiB) |
|---|---:|---:|---:|---:|---:|---:|---:|
| Normal | 670,30 | 11,73 | 15,45 | 114,55 | 124,46 | 124,46 | 124,92 |
| Aceleração do Electron desativada | 1004,53 | 18,98 | 23,04 | 146,63 | 156,58 | 156,58 | 155,21 |

O modo normal variou de 647 a 761 ms e o segundo de 972 a 1308 ms. Ambos usaram a mesma máquina. Desativar a aceleração no Electron não reproduz um computador de entrada. A comparação não isola o efeito de uma alteração de código nem testa o seletor dos filtros.
