# Desempenho em pilhas densas

Windows, Electron 33, caneta simulada. Executar scripts/bench-interaction.cjs com o pacote, CEL_TEST_FILE apontando para uma cópia de projeto, --layers --stack=500 --adjust --post --proof --pen --memory. A prova substitui as camadas em memória e usa uma cena de 924 × 1013 com 503 entradas, vinheta e camada de ajuste. Cada execução inclui um traço de 60 amostras. A soltura mede até o segundo callback de animação. O pico de RAM é o conjunto residente do renderizador amostrado a cada 150 ms durante o traço.

| Versão | Soltura (ms) | Maior intervalo durante (ms) | Pico RAM (MiB) |
|---|---|---|---|
| 61 | 255, 281, 252 | 188, 188, 194 | 328, 306, 311 |
| 62 | 53, 63, 48 | 73, 48, 61 | 304, 284, 312 |

Ordem 61/62, 62/61, 61/62. Mesmo PNG inicial nas seis execuções e restauração exata após desfazer. A composição reaproveita camadas estáticas quando a pilha de ajustes já isola a imagem. Exportação, reprodução e câmera seguem no caminho integral.

Em outro cenário com 533 camadas e três traços de 650 pontos, a versão 62 apresentou intervalos máximos de 30, 86 e 37 ms e soltura de 33, 31 e 30 ms. O pico de RAM nos traços foi de 540 MiB. O contador de memória dedicada do processo gráfico chegou a 5267 MiB na preparação e terminou em 517 MiB. Houve testes concorrentes durante parte dessa rodada. Não extrapolar para sessões prolongadas ou para toda a memória da máquina.

## Outras validações

- qa-dense62.cjs — sete cenários 4K sem aceleração, com 40 a 42 camadas, sem divergência RGBA nas verificações.
- qa-pen62.cjs — pressão sintética de 8% a 96%, 1200 amostras por traço com Kuro, Sumi, Mina, Trama e borracha.
- qa-io62.cjs — salvar levou 89 ms e 238 ms com atraso de 0 e 200 ms. O REC terminou a fila em 45 e 1534 ms com oito quadros verificados em ambos.
- qa-bucket62.cjs — em 4K, medianas de 231 ms do clique à pintura com prévia pronta e 996 ms no clique direto. A própria prévia levou 946 ms. Resultados exploratórios.
- [Histórico em disco](historico-disco.md) — avaliação isolada. O histórico do editor continua em memória.
