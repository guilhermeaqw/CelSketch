# CelSketch

**CelSketch** é um aplicativo desktop open-source de **animação 2D e desenho digital** para **Windows** (e Linux).

---

## Download (Windows)

> **[Baixar a versão mais recente](https://github.com/guilhermeaqw/CelSketch/releases/latest)**

Na página do lançamento, escolha um dos arquivos:

| Arquivo | Descrição |
| :--- | :--- |
| `CelSketch.Setup.<versão>.exe` **(recomendado)** | Instalador. Instala uma única vez com o **CelSketch Launcher** integrado, que aplica as próximas atualizações sem novo instalador. |
| `CelSketch.<versão>.exe` | Portátil, sem instalação. Basta clicar duas vezes para abrir. Também inclui o Launcher com auto-atualização. |

### Como instalar (só precisa baixar uma vez)
1. Baixe o `CelSketch.Setup.<versão>.exe` em **[Releases](https://github.com/guilhermeaqw/CelSketch/releases/latest)**.
2. Execute o instalador e siga os passos na tela *(se o Windows SmartScreen exibir um aviso por ser um app open-source sem certificado pago, clique em **Mais informações → Executar assim mesmo**)*.
3. Abra o **CelSketch** pelo atalho criado na Área de Trabalho ou Menu Iniciar. O **CelSketch Launcher** abre primeiro, verifica se existe nova versão no GitHub, mostra as novidades e atualiza o app quando você clicar em **Baixar Atualização**.

No Linux ainda não há pacote publicado: gere o AppImage ou o `.deb` a partir do código, como descrito em [Desenvolvimento](#desenvolvimento).

---

## Principais Recursos

- **Interface Limpa, Filtros, Opções e Atalhos Personalizáveis**: Barra superior reorganizada com novas categorias **`Filtros`** e **`Opções`**, menu unificado **`REC ▾`** e **`Guias ▾`**, painel completo de **Configurações & Atalhos Personalizáveis**, **feedback visual ao vivo do tamanho do pincel** (`px` + anel em escala real) e painel de **Pós-Produção** redesenhado para ser calmo e intuitivo.
- **Janela de Referência Estilo PureRef (Multi-Monitor + GIF/MP4)**: Suporte a **Imagens, GIFs animados e Vídeos MP4/WebM** com controle **quadro a quadro** (Play/Pause, `<`/`>`, velocidade `0.25×`/`0.5×`/`1×`, scrubber e conta-gotas direto no frame!), **notas de texto**, **`Ctrl+C` / `Ctrl+V`**, **`Ctrl+G` Agrupar**, seleção múltipla, modo P&B, organizar em grade e botão **Destacar** (ou arrastar além da borda) para levar a referência livremente para **outro monitor** fora do software!

- **CelSketch Launcher com Auto-Atualização**: Abre primeiro ao iniciar o app, verifica automaticamente novas versões oficiais no GitHub Releases, mostra o changelog completo, baixa com barra de progresso e verificação **SHA-256**, instala e reinicia automaticamente (sem precisar voltar ao GitHub!). Inclui acesso rápido a **Projetos Recentes** e opção de pular o launcher quando já estiver atualizado.

- **Motor de Desenho & Pincéis**: Sensibilidade de pressão para mesas digitalizadoras, traços suaves com largura variável, **Stabilizer** em tempo real e galeria visual com categorias **Padrão** e **Borrar** (incluindo desfoque suave e smudge reais por pixel) + recorte por **Clipping Mask** ao vivo.
- **Câmera 2D Profissional + 7 Efeitos Prontos**:
  - Keyframes de **Zoom, Pan e Rotação** na Timeline com 5 curvas de easing, trilha de movimento (*Motion Path*) no canvas, alças diretas e modo *Camera View* com passepartout.
  - 7 efeitos não-destrutivos empilháveis com barras de duração na timeline: **Impact Shake**, **Wind Sway**, **Handheld**, **Earthquake**, **Punch Zoom**, **Heartbeat** e **Float Drift**.
- **Pós-Produção Estilo Anime**: **Bloom / Glow**, **Aberração Cromática**, **Motion Blur de Câmera**, **Vinheta** e **Granulação de Filme** com 4 presets prontos — visível ao vivo no canvas e aplicado em todos os exports.
- **Desfoque por Camada / Frame / Seleção (`Ctrl+Shift+B`)**: **Desfoque de Movimento Direcional** com bússola 360° e direção de rastro (*Ambos / Frente / Trás*), **Desfoque Gaussiano** e **Desfoque Radial** (*Zoom / Giro*).
- **Seleções Booleanas & Pintura**: Laço Livre (`Q`), Laço Poligonal (`Shift+Q`) e Selecionar Tudo (`Ctrl+A`), com **`Shift` para adicionar** e **`Alt` para remover** áreas, recorte automático de pincel/borracha/formas dentro da seleção, ferramenta **Degradê** (Linear/Radial), **Níveis / Brilho & Contraste** (`Ctrl+L`) e **Matiz / Saturação / Luminosidade** (`Ctrl+U`).
- **Timeline de Animação**: Múltiplas camadas com Opacidade, Modos de Mesclagem, **Hold Exposure**, Onion Skinning, Light Table, faixa de reprodução `In`/`Out`, áudio sincronizado, `ArrowLeft`/`ArrowRight` e `Shift+Space`.
- **Projeto Nativo & Exportação**: Arquivos `.celsketch` (`Ctrl+S` / `Ctrl+Shift+S`), importação PSD e exportação unificada para **Vídeo MP4**, **GIF Animado**, **Sequência PNG** e **Frame PNG**.
- **Pincéis por Nós**: Curvas de pressão, tempo, ruído e operações matemáticas ligadas a tamanho, opacidade e ponta, com carimbos animados e Mixer Brush.
- **Tela Infinita, Camadas de Ajuste & Biblioteca**: Tela infinita com zoom livre, camadas de ajuste com curvas e desfoque, grafo de camadas em nós, espaço de trabalho personalizável e biblioteca de projetos em pastas.
- **Timelapse & Importação**: Gravação de timelapse (`REC`) por projeto e importação de KRA e de prévias de CLIP, além de pranchas do PureRef na janela de Referências.

As novidades de cada versão ficam em [release-notes](release-notes/) e no próprio Launcher.

---

## Desenvolvimento

Requer **Node.js 24** (a versão usada na integração contínua) e npm.

```bash
npm install
npm run dev        # Vite + Electron em modo desenvolvimento
npm run build      # Compila a interface (dist/) e o processo principal (dist-electron/)
npm test           # Testes unitários, de integração e ponta a ponta (rode o build antes)
npm run dist:win   # Build + testes + instalador (Setup.exe) e portátil (.exe) para Windows
npx electron-builder --linux  # AppImage e .deb para Linux, depois do build
```

| Comando | O que verifica |
| :--- | :--- |
| `npm run audit:modules` | Limite de 300 linhas por arquivo e ausência de ciclos de importação. |
| `npm run test:unit` | Testes em Node, sem abrir o app. |
| `npm run test:integration` | Testes que abrem o Electron (`scripts/*.electron.test.cjs`). |
| `npm run test:e2e` | Fluxo completo do editor sobre o build. |
| `npm run bench:perf` | Benchmark determinístico do motor de tiles, sem Electron. |

Os testes de integração comparam pixels e são validados no Windows. Em outras plataformas alguns podem falhar por diferença de renderização.

### Onde está cada coisa

| Pasta | Conteúdo |
| :--- | :--- |
| `electron/` | Processo principal: janelas, IPC de arquivos, recuperação e atualização. |
| `src/` | Interface em React: editor, launcher e janela de referências. |
| `scripts/` | Testes, benchmarks e roteiros de QA. |
| `docs/` | Arquitetura, medições de desempenho e revisões. Comece pelo [índice](docs/README.md). |
| `release-notes/` | Texto de novidades de cada versão, exibido no Launcher. |

Para contribuir, leia o [CONTRIBUTING.md](CONTRIBUTING.md) e o [mapa de módulos](docs/modulos.md).

---

## Licença

[MIT](LICENSE).
