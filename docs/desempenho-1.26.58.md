# Pintura e interação · Windows · 1.26.58

## Simetria

O ensaio `electron scripts/qa-symmetry58.cjs` compara o renderizador incremental anterior e o atual, com pressão, lotes variáveis, direções e centros diferentes. Nas oito combinações de pincéis e simetria, 706 comparações após cada lote coincidiram em RGBA. A mudança só afeta os pincéis incrementais que desenham diretamente na camada. Não muda a renderização final.

| Ensaio isolado | Anterior (ms) | Atual (ms) |
|---|---:|---:|
| Trama radial, 6 setores, 510 pontos | 9,5 | 5,7 |
| Marcador radial, 16 setores, 600 pontos | 78,8 | 65,1 |
| Mina radial, 8 setores, 480 pontos | 29,6 | 25,2 |

## Traço sem simetria

Mesmo [protocolo de 533 linhas](desempenho-1.26.56.md) com caneta simulada. No pacote 1.26.57 os intervalos máximos entre quadros durante três traços foram 42, 115 e 67 ms. Na primeira compilação de teste 1.26.58 foram 42, 48 e 79 ms. A mediana após soltar ficou em 27 ms em ambas. Não há evidência de ganho consistente fora da simetria. Os picos ainda exigem investigação com diferentes configurações e mesa física.

## Integração

O parecer de Engenharia recomendou conservar o motor, processar só a continuação do traço e corrigir a base de recorte e Shift+Espaço. A segunda leitura de Engenharia ficou sem créditos. A revisão de UI/UX e os testes locais cobriram as correções. No editor em 1280 × 720 foram verificados os avisos ao bloquear e ocultar uma camada, a navegação por Tab e Shift+Tab em Exportar, Esc, a reprodução com foco no botão de recorte e o uso da base correta com ajuste intermediário.
