# CelSketch • arquitetura de desktop

Decisão proposta em 14/12/2026. Evoluir como aplicativo modular em Electron, React e TypeScript. Preservar o formato dos projetos e separar o trabalho interativo do trabalho em segundo plano.

## Situação em 21/12/2026 · versão 1.30.8

Este documento registra a decisão e o alvo. O estado atual das pastas está no [mapa de módulos](modulos.md). O que já dá para conferir no código:

- **Interface.** `CanvasStage.tsx` passou de 4.536 para 108 linhas e apenas compõe os hooks de `src/components/stage/`. `TimelinePanel.tsx` passou de 2.208 para 290, com as partes em `src/components/timeline/`. Nenhum arquivo de código passa de 300 linhas, e a auditoria reprova ciclos de importação.
- **Plataforma.** Os canais de IPC estão separados por capacidade em `electron/`: arquivos, janelas, recuperação e atualização.
- **Gráficos.** Os caches reconstruíveis têm teto global por perfil e fatia própria, em `src/utils/memoryGovernor.ts`.
- **Histórico.** Cada cena guarda até 256 etapas e 128 MiB estimados, em `src/store/historyBudget.ts`.
- **Dados.** A gravação é atômica e o empacotamento do projeto roda em worker.

As etapas ainda abertas estão em [tarefas-futuras.md](tarefas-futuras.md), na seção Arquitetura e confiabilidade.

## Mapa observado antes da migração

```mermaid
flowchart TB
  A[Electron main] --> B[Launcher]
  A --> C[Editor]
  A --> D[Referências]
  B & C & D --> E[Preload compartilhado]
  E --> F[IPC no processo principal]
  F --> G[Arquivos e recuperação]
  F --> H[Atualização]
  C --> I[CanvasStage e painéis]
  I --> J[Estado global e histórico]
  I --> K[Renderização e timelapse]
  J --> L[Dados do projeto]
  C --> M[Salvamento]
  M --> E
  M --> J
```

O levantamento estático cobriu 93 arquivos TypeScript de src e electron, excluindo declarações. Antes da alteração, CanvasStage tinha 4.536 linhas e TimelinePanel tinha 2.208. O risco é a mistura de entrada, edição, renderização e persistência. A contagem de linhas serve para localizar pontos de revisão. Algumas dependências de ida e volta nos filtros são apenas tipos, removidos na compilação.

## Desenho proposto

```mermaid
flowchart TB
  subgraph Interface
    L[Launcher] --> W[Ciclo de vida das janelas]
    UI[Editor, ferramentas e timeline] --> CMD[Comandos do editor]
    R[Referências] --> CMD
  end
  subgraph Aplicação
    CMD --> S[Sessão por cena]
    S --> SAVE[Coordenador de salvamento]
    S --> VIEW[Projeção para a interface]
  end
  subgraph Domínio
    S --> T[Transações e histórico]
    T --> DOC[Documento versionado]
    DOC --> DATA[Camadas, quadros, traços e estudos]
  end
  subgraph Gráficos
    VIEW --> P[Agendador de renderização]
    P --> COMP[Compositor e cache limitado]
    DOC --> JOB[Exportação e timelapse]
    JOB --> COMP
  end
  subgraph Desktop
    W --> IPC[Contratos por janela]
    SAVE --> IPC
    JOB --> IPC
    IPC --> REPO[Arquivos, validação e recuperação]
    IPC --> UP[Atualização segura]
  end
```

As setas representam o fluxo de responsabilidades. Interfaces tipadas devem separar aplicação e Electron. O domínio não importa React, Zustand nem APIs nativas. O editor mantém zoom, ponteiro e painéis fora do documento. Comandos de menu, teclado e roda executam a mesma operação por cena. O launcher solicita abertura e atualização, sem editar documentos.

## Migração e critérios de saída

1. **Dados.** Unificar os campos de exportação e verificação de alterações. Se a substituição falhar, preservar o original. Recusar arquivos com recursos ausentes. Testar cancelamento, gravação concorrente, falha e reabertura de projetos antigos.
2. **Histórico.** Cada ação editável gera uma transação. Testar traço, estudo 3D, desfazer e refazer em abas distintas. Medir o tamanho real das cópias antes de introduzir histórico incremental.
3. **Gráficos.** Limitar o cache por bytes e separar identidade de imagem de configuração do filtro. Reutilizar buffers. Medir 100 traços em 4K com timelapse ligado e desligado, latência p95, memória e tarefas acima de 50 ms. Validar ordem das capturas e equivalência visual antes de mover codificação para um worker.
4. **Plataforma.** Separar gestão de janelas e canais de IPC por capacidade. Validar origem, parâmetros e ciclo de fechamento. Atualizar somente após salvar ou descartar explicitamente. Testar pacote inválido e retorno à versão anterior.
5. **Interface.** Extrair uma ferramenta por vez do CanvasStage e separar régua, seleção, comandos e desenho da timeline. Comparar mesmos projetos e dispositivos. Conferir teclado, caneta, temas e modo de foco.

Cada etapa deve poder ser revertida separadamente. Abrir, editar, salvar e exportar o mesmo projeto de referência em ambas as versões. A arquitetura alvo inclui etapas futuras. A auditoria estática não comprova ganho de desempenho.

## Metas de resposta para toda mudança interativa

- A 60 Hz há 16,67 ms por quadro. Mirar até 10 ms de trabalho do aplicativo no p95. A 120 Hz há 8,33 ms. Mirar até 5 ms no p95. Melhorar sempre que possível.
- Preservar a duração e o acabamento das animações. Dar retorno no próximo quadro sem bloquear a entrada durante a transição. Para ações demoradas, medir também o tempo até terminar.
- Medir separadamente processamento do evento, intervalo entre quadros e tempo até a primeira resposta visível. Dois callbacks de animação não medem a apresentação física.
- Comparar antes e depois na mesma máquina, com e sem aceleração, a frio e após uso prolongado. Registrar mediana, p95, pior pausa, quadros perdidos, memória e fidelidade visual.
- Incluir caneta e mouse, zoom, navegação, painéis, animação e seleção de camadas com pastas e recortes. Distinguir entrada simulada de caneta física. Investigar regressões mesmo dentro das metas.
