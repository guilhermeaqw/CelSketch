# CelSketch 1.26.55 — testes no Windows

Ryzen 5 5500 e Radeon RX 6600. Uma rodada por cenário e versão, 100 traços após cinco de aquecimento. O script mede do início do traço sintético até dois callbacks de animação após soltar. Uma rodada não basta para atribuir variações pequenas à correção.

| Cenário | p95 1.26.54 (ms) | p95 1.26.55 (ms) | Pico do renderer 1.26.55 (MiB) |
|---|---:|---:|---:|
| normal:hd | 16.52 | 13.49 | 135.4 |
| normal:4k | 13.64 | 12.70 | 138.2 |
| light:4k | 12.83 | 12.62 | 140.4 |
| software:hd | 26.73 | 28.06 | 182.4 |
| software:4k | 34.26 | 30.13 | 217.8 |
| illustration:hd | 12.94 | 12.45 | 131.6 |
| illustration:4k | 13.26 | 11.94 | 131.8 |
| record:hd | 17.50 | 18.33 | 145.5 |
| record:4k | 19.16 | 19.06 | 144.3 |
| lightRecord:4k | 19.37 | 18.36 | 145.7 |

Os três testes com gravação produziram 105 imagens distintas em ordem cada. O teste separado com --disk gravou 105 JPEGs em diretório temporário. Não inclui a codificação MP4.

## Entrada de caneta

qa-pen54.cjs compara o pacote anterior e a versão candidata em Electron isolado a 60 Hz. Usa eventos sintéticos com pressão de 0,15 a 0,95 e borracha. Foram 192 medições por ferramenta e cenário até o próximo callback de animação. No modo --burst, quatro amostras por evento em 4K. Os cinco traços voltaram ao estado inicial após apagar em ambos os cenários. O teste não mede driver, Windows Ink, atraso físico ou tempo de apresentação do monitor.

## Reproduzir

Execute após npm run build. Para comparar as versões de caneta, mantenha o arquivo anterior em ../ill-release-1.26.54/celsketch-app.asar.

    node scripts/benchmark-matrix.cjs normal:hd normal:4k light:4k software:hd software:4k illustration:hd illustration:4k record:hd record:4k lightRecord:4k
    npx --no-install electron scripts/qa-pen54.cjs
    npx --no-install electron scripts/qa-pen54.cjs --burst
    npx --no-install electron scripts/qa-symmetry-recording.cjs
    npx --no-install electron scripts/qa-infinite.cjs
    npx --no-install electron scripts/benchmark-strokes.cjs --history-bench --4k --100
    npx --no-install electron scripts/benchmark-strokes.cjs --4k --record --disk --100 --audit

## Pilha com 63 camadas

Em uma cópia de projeto de tamanho fixo com 40 camadas adicionais e um ajuste padrão, medimos o intervalo da soltura de um traço longo do Kuro até dois callbacks de animação. O teste inclui 20 traços curtos antes e depois, seguidos de quatro períodos de repouso.

| Versão | Soltura do traço longo | Memória residente ao final |
|---|---:|---:|
| 1.26.54 | 193 ms | 552 MiB |
| Experimento descartado com ajuste neutro | 138 ms | 1282 MiB |
| 1.26.55 após retirada do experimento | 202 ms | 412 MiB |

As medições são amostras individuais. O atraso no traço longo continua pendente. Para reproduzir, defina CEL_TEST_FILE apontando para uma cópia local e execute o comando abaixo. Não inclua arquivos de clientes no repositório.

    npx --no-install electron scripts/bench-interaction.cjs --layers --adjust --memory
