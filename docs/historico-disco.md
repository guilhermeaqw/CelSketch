# Histórico em disco no CelSketch

Revisão de 16/12/2026 sobre `6117690`. Experimento isolado, sem alteração no editor.

## Decisão

Priorizar um protótipo opcional para edições que substituem dados grandes. Manter o histórico recente síncrono. Evitar gravar a cena inteira por ação. Ao acrescentar traços, a cena ativa continua referenciando os pontos antigos, mesmo depois de remover as versões anteriores da pilha.

## Evidência no código

- `src/store/storeHelpers.ts`, função `makeSnapshot`, compartilha camadas e estudo. Copia a lista de IDs selecionados e guarda dimensões e intervalo de reprodução.
- `src/store/historyBudget.ts` limita cada pilha por cena a 256 entradas e 128 MiB estimados. Cobra a versão mais nova por inteiro e diferenças adjacentes para as anteriores. Preserva a última ação mesmo acima do orçamento. Esse limite não representa a RAM total do processo. Abas inativas também retêm pilhas.
- `src/store/slices/celAndStrokeSlice.ts` usa `appendHistoryStrokes` para compartilhar traços anteriores. Em `src/utils/layerHistoryCache.ts`, reconstruir objetos perde comparações por identidade e pode exigir repintura.
- `src/store/slices/projectSlice.ts` executa `stepHistory` de forma síncrona e transfere o estado atual à pilha oposta. Restaurar uma versão antiga precisa preservar as regras de seleção, quadro e dimensões.

## Medições

Execute `node scripts/history-disk62.cjs` na raiz com Node 24.14.0. Windows x64, três processos independentes por combinação. Valores medianos. Cada processo usa as funções reais `pushHistory` e `appendHistoryStrokes` com uma camada sintética, um quadro e uma pilha de desfazer. A política experimental arquiva as entradas anteriores às 16 recentes. O número 16 é uma hipótese de teste.

| Carga | Ações | Atual em RAM | Híbrido RAM + disco | Heap atual → híbrido (MiB) | Arquivo (MiB) | JSON integral (MiB) | Leitura p95 (ms) |
|---|---:|---:|---:|---:|---:|---:|---:|
| Adição de traços de 128 pontos | 320 | 256 | 16 + 304 | 5,114 → 4,687 | 3,152 | 378,233 | 33,028 |
| Substituição de traço de 2.048 pontos | 120 | 120 | 16 + 104 | 26,431 → 3,858 | 13,729 | 13,728 | 2,889 |
| Substituição de imagem | 96 | 85 | 16 + 80 | 64,667 → 12,894 | 59,264 | 59,263 | 2,477 |

**Resultado dos testes** — 18 processos concluídos, 1.464 restaurações conferidas sem divergência. Cada série inclui o estado inicial vazio. O script remove o arquivo e o diretório exclusivos ao terminar.

Nas adições, a economia de apenas 0,427 MiB e o p95 de 33 ms para reconstruir listas extensas desaconselham leitura síncrona. O compartilhamento reduziu o armazenamento em cerca de 120 vezes frente ao JSON integral. Nas substituições de traço e imagem, o heap caiu respectivamente 85% e 80%. Com imagens, a alternativa ainda preservou 11 ações extras. Os resultados dependem da carga e não estimam ganho em projetos reais.

O heap é a variação de `heapUsed` após duas coletas explícitas antes e depois da carga, com cena ativa e pilha vivas. Inclui índices e estruturas auxiliares. Não mede RSS, pico durante serialização, GPU ou memória externa. O arquivo temporário contém JSON UTF-8 sem compressão, cada traço único uma vez e listas de posições e tamanhos. O índice principal fica em RAM. O tamanho lógico foi conferido após sincronização. A coluna JSON integral calcula os bytes das mesmas versões arquivadas sem compartilhar traços, sem gravar essa segunda cópia.

A leitura percorre as versões arquivadas em ordem inversa e inclui reconstrução JSON, com cache do sistema possivelmente aquecido. A comparação exata com JSON regenerado ocorre fora do tempo medido. O teste usa imagens simuladas com 576 KiB de bytes determinísticos codificados em base64, sem decodificação gráfica. Não mede Electron, repintura, custo de escrita interativa ou retomada após falha. A implementação síncrona serve apenas para o experimento.

## Caminho de implementação

1. Capturar as entradas que seriam descartadas antes do corte de `pushHistory`, inclusive quando várias saem juntas. Separar por sessão, cena, direção e geração. Manter índices fora de `HistorySnapshot`.
2. Em processo auxiliar, gravar blocos imutáveis por conteúdo com manifesto versionado e verificação de integridade. IDs sintéticos únicos bastam no teste. No app, o mesmo ID pode mudar de conteúdo. Reutilizar referências ainda vivas. Limitar fila e espaço total, preservando a pilha recente em caso de falha ou disco cheio.
3. Antecipar a leitura ao aproximar-se da fronteira em RAM. Validar cena e geração antes de aplicar, invalidar refazer após nova edição e ignorar respostas atrasadas. Limpar temporários ao fechar e tratar resíduos de interrupções. Não usar como recuperação de projeto.
4. Antes de integrar, testar ida e volta pelas duas pilhas, troca e fechamento de abas, ramificação durante leitura, arquivo truncado, disco cheio e equivalência visual. Medir pausas e pico de memória incluindo transporte entre processos e redesenho.
