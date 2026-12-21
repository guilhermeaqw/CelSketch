# Documentação do CelSketch

Para instalar ou compilar, veja o [README](../README.md). Para contribuir, veja o [CONTRIBUTING](../CONTRIBUTING.md).

## Como o código está organizado

| Documento | Conteúdo |
| :--- | :--- |
| [modulos.md](modulos.md) | Mapa atual das pastas, das janelas, do formato do projeto e dos scripts. Comece por aqui. |
| [arquitetura.md](arquitetura.md) | Decisão de 14/12/2026: arquitetura alvo, etapas da migração e metas de resposta. |
| [historico-disco.md](historico-disco.md) | Experimento de histórico de desfazer em disco, com medições e caminho de implementação. |

## Planejamento e revisões

| Documento | Conteúdo |
| :--- | :--- |
| [tarefas-futuras.md](tarefas-futuras.md) | Pendências por área e histórico do que foi concluído em cada versão. |
| [revisao-uiux.md](revisao-uiux.md) | Revisão de UI/UX da versão 1.26.57. |
| [testes-filtros.md](testes-filtros.md) | Fidelidade dos filtros entre CPU e GPU nos 64 casos de comparação. |

## Medições de desempenho

Todas foram feitas no Windows. Cada arquivo registra o método e o que o teste não cobre. Os números só são comparáveis dentro do mesmo documento.

| Documento | Assunto |
| :--- | :--- |
| [desempenho.md](desempenho.md) | Linha de base da 1.26.0, método dos benchmarks de traço, gravação de timelapse e protótipo de composição em C++. |
| [medicoes-tracos.csv](medicoes-tracos.csv) | Dados brutos das 29 execuções citadas em `desempenho.md`. |
| [pinceis-1.26.6.md](pinceis-1.26.6.md) | Tempo por gesto de cada preset de pincel, em 1080p e 4K. |
| [desempenho-1.26.45.md](desempenho-1.26.45.md) | Alternância entre camadas e reaproveitamento da composição. |
| [abertura-1.26.49.md](abertura-1.26.49.md) | Abertura de projetos no editor empacotado. |
| [desempenho-1.26.52.md](desempenho-1.26.52.md) | Interação com muitas camadas, com e sem camada de ajuste. |
| [desempenho-1.26.55.md](desempenho-1.26.55.md) | Percentil 95 de 100 traços em HD e 4K contra a versão anterior. |
| [desempenho-1.26.56.md](desempenho-1.26.56.md) | Finalização de traços. |
| [desempenho-1.26.57.md](desempenho-1.26.57.md) | Balde de tinta e pintura. |
| [desempenho-1.26.58.md](desempenho-1.26.58.md) | Pintura e interação. |
| [desempenho-1.26.60.md](desempenho-1.26.60.md) | Prévia incremental de pressão. |
| [desempenho-1.26.61.md](desempenho-1.26.61.md) | Desenho e memória gráfica. |
| [desempenho-1.26.62.md](desempenho-1.26.62.md) | Pilhas densas de camadas. |
| [desempenho-1.26.71.md](desempenho-1.26.71.md) | Memória ao alternar projetos. |
| [desempenho-1.26.72.md](desempenho-1.26.72.md) | Camadas e memória durante o desenho. |
| [desempenho-1.26.73.md](desempenho-1.26.73.md) | Desenho com pilhas grandes, até 1.002 camadas. |

Uma medição nova entra como arquivo novo, `desempenho-<versão>.md`, com uma linha nesta tabela.
