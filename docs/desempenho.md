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

## Experimento de composição no Windows

Executar scripts/compositor/run.cmd com Visual Studio 2022 Community e dependências instaladas. O protótipo fica fora do aplicativo. Cena sintética de cinco camadas, papel opaco e quatro camadas translúcidas em modo normal. Mesmos pixels de entrada, três aquecimentos e 20 amostras por resolução. Tempos em ms, mediana / percentil 95.

| Resolução | Canvas, envio dos comandos | Canvas até leitura de pixels | C++ com pixels em memória |
| --- | ---: | ---: | ---: |
| 1920 × 1080 | 1,55 / 1,90 | 23,80 / 27,60 | 15,58 / 17,26 |
| 3840 × 2160 | 6,10 / 8,10 | 88,60 / 101,10 | 62,69 / 65,97 |

A maior divergência por canal foi 1 em 255. O envio dos comandos não espera apresentação. A leitura força sincronização no Canvas. O C++ exclui transporte, conversão das camadas, inicialização e apresentação. O teste não mede latência da caneta, consumo de memória nem uma cena real do editor. Apenas a composição normal sobre papel opaco foi comparada.

Manter o motor atual. Antes de adotar código nativo, medir de ponta a ponta em projeto real com diferentes modos de mesclagem, transparência, atualizações parciais e máquina de entrada. Priorizar redução de leituras de pixels e codificações síncronas, um orçamento compartilhado de memória e separação de composição, ferramentas e reprodução.

## Rodada de estresse de 14/12/2026 — desenvolvimento após 1.26.2

[Resultados das 29 execuções](medicoes-tracos.csv) · [Comparação de filtros](testes-filtros.md)

Cada execução cria um projeto novo e usa cinco traços de aquecimento e 100 traços medidos. A versão atual do teste seleciona Animação pelo menu, pois o editor inicializava em Ilustração mesmo com a chave antiga no armazenamento. A trajetória também mudou para permanecer na área visível. Por isso, os números desta seção só são comparáveis entre si. O teste usa a área visível de 657 × 252 em Animação, não um monitor 4K. Os documentos têm 1920 × 1080 ou 3840 × 2160 pixels.

| Animação, automático | Rodadas | Lote mediano (s) | p95 mediano (ms) | Pico mediano do processo de interface (MiB) | Tarefas longas por rodada |
|---|---:|---:|---:|---:|---:|
| 1080p sem gravação, inicial | 2 | 1,45 | 17,27 | 131,38 | 0 |
| 1080p sem gravação, final | 3 | 1,46 | 17,37 | 132,68 | 0 |
| 1080p gravando, inicial | 2 | 12,48 | 196,38 | 153,70 | 82–84 |
| 1080p gravando, final | 3 | 2,56 | 29,01 | 139,18 | 0 |
| 4K sem gravação, inicial | 3 | 1,45 | 16,79 | 132,26 | 0 |
| 4K sem gravação, final | 3 | 1,44 | 17,36 | 132,95 | 0 |
| 4K gravando, inicial | 2 | 12,75 | 196,46 | 154,79 | 84–87 |
| 4K gravando, final | 3 | 2,49 | 26,59 | 140,59 | 0 |

A gravação renderiza o documento, reduz o quadro e codifica um JPEG. A escrita em disco é simulada no processo principal. O relógio do lote inclui a interação até o segundo quadro de animação após soltar o mouse, não a drenagem de toda a fila. Os quadros são verificados após dois segundos. As tarefas de 50 ms ou mais são observadas até essa verificação. A memória não inclui toda a GPU nem o processo principal. Não houve isolamento de carga do Windows. Os resultados são locais e não representam latência física de uma caneta.

O teste com gravação encontrou consultas atrasadas ao estado da cena e perda de marcas finas ao reduzir 4K diretamente para 960 pixels. Agora cada captura retém o estado correspondente ao gesto. A rasterização reaproveita somente o prefixo inalterado de traços compatíveis no mesmo buffer, e a redução de 4K passa por uma etapa intermediária. Em seis rodadas finais, a sequência de nomes e as 105 imagens distintas por rodada foram verificadas. A unicidade é exigida somente para este desenho de teste.

Para reproduzir no Windows após compilar, execute na raiz do projeto.

```powershell
npm run build
npm test
node scripts/benchmark-matrix.cjs
./node_modules/.bin/electron scripts/benchmark-strokes.cjs --4k --100 --record --audit --grid
./node_modules/.bin/electron scripts/compare-capture.cjs
./node_modules/.bin/electron scripts/filter-comparison.cjs
./scripts/compositor/run.cmd --matrix
```

Os testes de limites exercitam 50 mil combinações de dimensões e um fluxo de 10 mil imagens simuladas. Um bitmap pode ultrapassar o orçamento quando a superfície mínima necessária é maior que o limite. Não foram alocadas superfícies gigantes nesses testes. Ainda é preciso testar caneta real, memória de vídeo, disco lento, projetos grandes de artistas e PCs de entrada sem GPU dedicada.

### Comparação adicional do protótipo C++

Cinco camadas com três densidades. Medianas em ms de 20 repetições, excluídas três de aquecimento. A diferença máxima foi de 2 em 255 por canal em todas as cenas.

| Cena | Canvas com leitura 1080p | C++ 1080p | Canvas com leitura 4K | C++ 4K |
|---|---:|---:|---:|---:|
| Poucas marcas | 25,65 | 6,70 | 92,70 | 29,04 |
| Traços distribuídos | 27,70 | 16,22 | 96,20 | 64,07 |
| Camadas densas | 40,20 | 37,93 | 45,25 | 154,59 |

O protótipo pula pixels transparentes e paga o custo da mistura em áreas preenchidas. O tempo em C++ exclui transferências e apresentação. A medição do Canvas inclui leitura forçada de pixels, desnecessária para muitas operações interativas. O resultado não sustenta substituir o motor inteiro.

Nos testes de equivalência da captura, dois renderizadores independentes compararam o caminho incremental e o redesenho completo, incluindo substituição de traços, desfazer, borracha, mudança de dimensão e camadas adicionais. Foram 34 quadros em cada resolução, com diferença máxima de um nível por canal após a redução para 960 × 540, antes do JPEG.
