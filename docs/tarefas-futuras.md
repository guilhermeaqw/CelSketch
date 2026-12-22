# CelSketch

## Fazendo agora

- [x] Integrar Fio de Nanquim à categoria Padrão e ao desenho por tiles.
- [x] Copiar e recortar o branco da camada Background dentro da seleção.
- [x] Comparar a fila gráfica com e sem Navegador em traços de 20 s. Ver [medições](diagnostico-navegador.md).
- [ ] Investigar o pico após soltar a caneta com o Navegador ativo e repetir em documentos grandes.

## Pendentes

### Prioridade · Desempenho
- [ ] Reproduzir o pico de 940 ms e correlacionar leituras de pixels, composição e tarefas longas.
- [ ] Ampliar QA entre ferramentas e fluxos completos, incluindo seleção de camadas, sessões longas, falhas e uso de memória.
- [ ] Validar sessões longas com mesa física, borracha e pincéis por nós.
- [ ] Verificar salvamento e REC em disco físico lento.
- [ ] Reduzir espera do balde 4K sem prévia.
- [ ] Repetir o teste de 502 camadas por várias horas com salvamento automático em disco e caneta física.

### Anotações de 15/12 · Ferramentas e interface
- [ ] Simplificar a lateral de pincéis, propriedades e cor. Ampliar editor, usar ícone para nós e tirar texto e pincéis irrelevantes da borracha.
- [ ] Revisar pistas visuais de interação e permitir configurar atalhos e favoritos da roda pelo botão direito.
- [ ] Revisar a legibilidade das miniaturas de camadas nos temas claro e escuro, com traços finos, fundos transparentes e diferentes tamanhos de exibição.
- [ ] Usar miniaturas quadradas, seleção discreta e menu de contexto para alternar conteúdo ou tela inteira. Expor duplicar e retirar reticências.
- [ ] Excluir pasta com conteúdo e separar Desagrupar, avaliando Ctrl+U sem conflito com ajustes.
- [ ] Restringir preenchimento inteligente ao laço ou pincel.
- [ ] Suavizar tremor com intensidade ajustável e pressão preservada.
- [ ] Incluir desenho colaborativo por convite e aceite.
- [ ] Mapear massas, equilíbrio, contraste e pontos focais por calor.
- [ ] Modelar primitivas e posicionar câmera num espaço de referência 3D.
- [ ] Simplificar a pós-produção e incluir mais presets.

### Fundamentos de UI/UX · [revisão geral](revisao-uiux.md)
- [ ] Confirmar salvamento de referências, indicar falha e permitir repetir.
- [ ] Revisar os demais diálogos e testar com leitor de tela.
- [ ] Testar a lateral e os campos dos nós em escala de 150% e zoom reduzido.

### Revisão de interface e arquivos
- [ ] Referências · Duplo clique na área livre da barra superior alterna entre maximizar e restaurar o tamanho anterior, como o botão do meio. Preservar o arraste e ignorar cliques nos controles.
- [ ] Validar Referências em dois monitores físicos e alternando projetos.
- [ ] Validar arquivos CLIP reais e continuar importação de camadas editáveis.
- [ ] Revisar Níveis, Desfoque e a prévia dos ajustes diretamente na arte.
- [ ] Ampliar seleção de silhuetas para cenas infinitas além do quadro e ajustar expansão por valor.

### Acesso e cores
- [ ] Revisar com UI/UX como forma, cursor e resposta visual indicam o que dá para clicar e arrastar.

### Próximo passo · Camadas e composição
- [ ] Adicionar texturas e efeitos animados ao grafo de camadas.

### Tela e padrões
- [ ] Exportar uma região livre em alta resolução e ampliar o suporte a operações raster fora do quadro.
- [ ] Personalizar dimensões e contornos da tela, incluindo círculo, ondas e formas livres.
- [ ] Repetir padrões sem emendas no eixo X, Y ou em ambos.
- [ ] Criar molduras e bordas desenhadas ou texturizadas, com intensidade e distribuição por trecho.

### Espaço de trabalho
- [ ] Recolher painéis em uma faixa compacta e incluir Notas na restauração geral.

### Desempenho
- [ ] Verificar H.264 e compatibilidade dos MP4/VP9 em outros computadores.
- [ ] Testar com mesa digitalizadora e em PC de entrada sem GPU dedicada.
- [ ] Comparar filtros em Automático, CPU e CPU + GPU.
- [ ] Reduzir alocações por traço e medir o ganho.
- [ ] Codificar o timelapse em segundo plano e conferir ordem e qualidade dos quadros.

### Arquitetura e confiabilidade
- [ ] Separar as ferramentas da tela de desenho.
- [ ] Separar comandos e renderização da timeline.
- [ ] Isolar operações de arquivo e validar a comunicação entre janelas.
- [ ] Medir a memória do histórico e testar desfazer e refazer em várias abas, inclusive em 3D.
- [ ] Comparar abertura, edição, salvamento e exportação de projetos antigos e grandes.
- [ ] Simular falhas e gravações simultâneas em projetos grandes.
- [ ] Testar atualização inválida e retorno à versão anterior.

### Interface e próxima versão
- [ ] Revisar menus e configurações nos dois temas com teclado e caneta.
- [ ] Testar a nova janela de atualização entre versões reais.

### Ferramentas sugeridas para desenho
- [ ] Caneta Bézier com alças editáveis e pincel aplicado ao caminho.
- [ ] Correção local de espessura, curvas e junções de traços.
- [ ] Transformação por malha com pontos de controle.
- [ ] Borracha até a próxima interseção.
- [ ] Réguas de curvas personalizadas.
- [ ] Pincel de clonagem com origem móvel.
- [ ] Assistente de sombras editáveis para cel shading.
- [ ] Pincel de padrões contínuos para costuras e correntes.

### Recursos futuros
- [ ] Importar PSD, KRA, CLIP e outros formatos com camadas e grupos editáveis.
- [ ] Preservar máscaras de recorte, opacidade, modos de mesclagem (como Sobrepor) e ajustes originais dos efeitos.
- [ ] Converter MP4 e GIF em quadros editáveis e sincronizar áudio na timeline.
- [ ] Adicionar modelos 3D com pintura hand-painted em camadas e opacidade por modelo, camada ou grupo.

---

## Concluídas

- [x] Pincéis personalizados a partir da camada ou seleção, organizados por textura em Inserir → Pincéis e formas.
- [x] Vistas auxiliares com zoom independente em Layout → Janela → Nova vista.
- [x] Perspectiva com quatro cantos em Ctrl+T → Perspectiva.
- [x] Pincel Pigmentos em Q para misturar a tinta da camada.
- [x] Construtor de formas com união por arraste, subtração, limiar de opacidade, seleção e preenchimento em nova camada.
- [x] Desfoque focal com centro móvel e raio ajustável na pós-produção.
- [x] Histórico visual da sessão em Layout → Janela. Rever o quadro atual por etapa e confirmar antes de descartar as etapas posteriores. Cancelar preserva o histórico.

- [x] Mostrar subpastas, contagens e cartões retos, com FPS ao passar o mouse.

- [x] Liberar imagens e filtros sem uso ao fechar abas e testar a retenção entre projetos.

- [x] Mostrar a base do recorte na linha e localizar camadas sem conteúdo em todos os quadros.
- [x] Aplicar o gradiente azul e roxo na seleção e nos controles de Camadas nos dois temas.

- [x] Modularizar os arquivos acima de 300 linhas e validar o limite na auditoria e nos testes.

- [x] Separar efeitos e composição final do renderizador de camadas.
- [x] Mover recortes em várias camadas com Ctrl+T e desfazer em uma etapa.
- [x] Preservar histórico e seleção ao transformar recortes totalmente transparentes de até 1 megapixel.

### 1.26.62
- [x] Testar pressão variável em quatro pincéis e borracha com caneta simulada.
- [x] Conferir máscaras, transformações e mesclagens em 4K sem GPU.
- [x] Medir salvamento e REC com atraso simulado.
- [x] Avaliar [histórico em disco](historico-disco.md).
- [x] Medir prévia, PNG e clique do balde em 4K.
- [x] Testar pós-produção em pilhas com mais de 500 camadas.

### 1.26.59
- [x] Agrupar edições de câmera por gesto e incluir teclado no histórico.
- [x] Permitir digitar valores precisos nos nós e preservar Home no controle focado.
- [x] Ampliar a área de ajuste das divisórias e permitir ajuste pelo teclado.
- [x] Compactar a biblioteca vazia e ocultar duração em Ilustração.
- [x] Medir separadamente pausas durante o traço e na soltura com pressão variável e fixa.

### 1.26.58
- [x] Ajustar Cor e Pincéis em painéis baixos e permitir navegar nos nós com a ponta da caneta.
- [x] Indicar o motivo quando a camada não aceita pintura.
- [x] Melhorar recorte e contraste da timeline e foco em Exportar e Atalhos.
- [x] Evitar reprocessar pontos antigos na prévia de pincéis incrementais com simetria.

### 1.26.57
- [x] Excluir a prévia do balde do PNG da tela infinita.
- [x] Reduzir memória do balde e testar preenchimento, seleção, expansão e fechamento de lacunas.
- [x] Evitar recalcular faixas de camadas a cada amostra e instrumentar picos de quadro.
- [x] Definir revisão final de Fundamentos de UI/UX para mudanças de interface.

### 1.26.56
- [x] Reutilizar a pintura pronta em miniaturas e reduzir buscas em pilhas grandes.
- [x] Manter camadas visíveis até a conclusão da mesclagem por Ctrl+E.
- [x] Ajustar controles rápidos de caneta e selecionar ao soltar F2.
- [x] Salvar cópia em PNG ou JPEG preservando o projeto editável.

### 1.26.45
- [x] Evitar redesenhar a pilha de camadas a cada traço e otimizar borracha, carimbos e transformação.
- [x] Corrigir perspectiva, orientação das formas radiais e prévia das sobreposições.
- [x] Adicionar Navegador em Exibir → Painéis.
- [x] Reorganizar Referências, aplicar cinza na mídia e restaurar posição e zoom por projeto.
- [x] Remover a barra de recorte, lembrar tamanho do editor e desativar , e . em Ilustração.
- [x] Revisar Ctrl+U e oferecer prévia dos ajustes sem escurecer o editor.
- [x] Colar seleção ou imagem em nova camada e duplicar camada com Ctrl+C/V.
- [x] Selecionar silhueta com Ctrl+clique na miniatura e expandir ou contrair 1 px.
- [x] Importar prévias PNG e JPEG de CLIP, incluindo imagens fragmentadas em SQLite.
- [x] Ampliar desfazer até 256 etapas por cena, com orçamento de memória e restauração da seleção.

### 1.26.44
- [x] Mostrar o papel branco nas miniaturas e respeitar a opacidade do fundo na tela e nos PNGs.
- [x] Abrir Camadas com a timeline compacta em Animação e manter Ctrl+G disponível com o painel oculto.
- [x] Usar o menu do editor ao clicar em Perspectiva.
- [x] Separar gravações ao salvar como e aguardar capturas ao fechar ou atualizar.

### 1.26.43
- [x] Uniformizar os cartões de projetos recentes com miniaturas reais.
- [x] Separar Pincéis, fixar o triângulo de cor e destacar o tempo de aquecimento.
- [x] Abrir Referências em janela livre por padrão e restaurá-la ao centro.
- [x] Gravar e retomar o timelapse por projeto local, com prévia, duração e marca d’água de texto.
- [x] Ajustar hachura, controles com caneta, Shift + clique, Traço mágico e formas com pincel.
- [x] Adicionar régua de elipse e simetria móvel vertical, horizontal, cruzada e radial.
- [x] Melhorar atalhos e transformação de perspectiva de traços e imagens.
- [x] Agrupar camadas com Ctrl+G e mostrar ações de alfa e recorte na linha.
- [x] Corrigir visibilidade de grupos profundos e ferramentas ausentes na roda.

### 1.26.42
- [x] Integrar as ações à barra do pincel e remover a segunda barra.
- [x] Limitar a renderização de miniaturas e traços fora de vista na tela infinita.

### 1.26.41
- [x] Agrupar comandos por categoria e padronizar os indicadores em Exibir e Opções.
- [x] Criar layouts pessoais com salvamento automático e revelar a barra de ações oculta.
- [x] Simplificar Cor, Cores recentes e Camadas, com modelos de cor na engrenagem.
- [x] Abrir na Biblioteca, sem pasta sugerida de clientes, e organizar Novo projeto por categoria, predefinição e DPI.
- [x] Arrastar imagens da web para Referências e mover a janela com o botão direito.
- [x] Limitar o custo de desenho com zoom distante na tela infinita.

### 1.26.40
- [x] Atribuir atalhos pelo clique direito na busca e deixar F3 na dica da lupa.
- [x] Comparar o traço original com o resultado do estabilizador em tempo real.

### 1.26.39
- [x] Simplificar Novo projeto e separar tela fixa e infinita.
- [x] Organizar a Biblioteca por pastas virtuais.
- [x] Iniciar sem a guia de área segura e só com Background editável.
- [x] Mostrar transparência ao excluir Background e preservar o estado do projeto.

### 1.26.38
- [x] Tela infinita com zoom livre, navegação por aba e exportação da área visível em PNG.

### 1.26.37
- [x] Editar camadas, ajustes e conexões de máscara em nós.
- [x] Atribuir atalhos pelo botão direito em comandos e painéis com aviso de conflito.
- [x] Destacar áreas de encaixe ao mover painéis.
- [x] Criar tela expansível até 8.192 px por eixo, com desfazer e refazer.

### 1.26.36

- [x] Criar camadas de ajuste independentes com curvas multiponto, desfoque e máscara de recorte.
- [x] Atribuir atalhos pelo botão direito nas ferramentas configuráveis e verificar conflitos.
- [x] Validar MP4/VP9 e WebM quando o gravador H.264 falhar.

### 1.26.35

- [x] Capturar uma área por atalho para carimbar e misturar cores com o Mixer Brush.
- [x] Buscar e executar comandos por atalho global, com categorias e teclas visíveis.
- [x] Alternar o centro da roda de matiz entre triângulo, quadrado e seletor 3D.
- [x] Alternar controles sob a roda entre HSL (padrão), RGB, HSV e Lab.
- [x] Editar curva tonal de três pontos e desfoque na própria camada sem alterar traços.
- [x] Validar PNG, GIF e WebM com carimbos e tentar WebM se o MP4 sair vazio.

### 1.26.34

- [x] Combinar vários carimbos no mesmo pincel com mistura por nós.
- [x] Personalizar todo o espaço de trabalho por arraste, incluindo ferramentas, painéis e timeline.
- [x] Lembrar cada layout e permitir restaurar o padrão.
- [x] Publicar a versão 1.26.34 no GitHub e no launcher.
- [x] Testar a disponibilidade de 960 imagens para exportação e a simetria de carimbos animados.

### 1.26.33

- [x] Ramificar e recombinar pressão, curvas, tempo e cálculos entre tamanho, opacidade e carimbo.
- [x] Animar posição X e Y, rotação e proporção da ponta com nós.

### 1.26.31

- [x] Criar carimbos animados com sequência de imagens, GIF ou MP4 nos nós do pincel.
- [x] Acelerar desfazer e refazer traços e melhorar a mistura dos pincéis de borrar.

### 1.26.30
- [x] Pincéis secos por nós para mangá, esboço e hachura, com distorção de ponta no Mina e no Trama.

### 1.26.29
- [x] Modular tamanho e opacidade com o tempo de cada pincelada.

### 1.26.27
- [x] Acesso direto aos nós, operações matemáticas, ruído suave e aleatoriedade por área.

### 1.26.24
- [x] Criar, excluir e conectar curvas e misturas por pincel, preservando o grafo entre editores.

### 1.26.22
- [x] Misturar duas respostas à pressão e usar o resultado em tamanho e opacidade.

### 1.26.21
- [x] Conectar pressão direta ou curvas às saídas de tamanho e opacidade por pincel e borracha.

### 1.26.19
- [x] Sincronizar curvas de tamanho e opacidade entre os nós e o editor comum.

### 1.26.13
- [x] Separar curvas de tamanho e opacidade por pincel e borracha.

### 1.26.12
- [x] Editar a curva de pressão por preset de pincel e borracha.

### 1.26.11
- [x] Ajustar tamanho e opacidade do pincel e da borracha com prévia durante o arraste.

### 1.26.10
- [x] Abrir e fechar a roda pelo botão direito na tela de desenho, preservando o menu de transformação.

### Em desenvolvimento local
- [x] Medir 100 traços em 1080p e 4K com e sem timelapse.
- [x] Corrigir capturas repetidas e reduzir o custo da gravação.
- [x] Corrigir diferenças dos desfoques entre CPU e GPU nos 64 casos de filtros.
- [x] Adicionar perfis gráficos e ajustes personalizados persistentes.
- [x] Fixar o estabilizador e excluir rascunhos da contagem de atividade.
- [x] Simplificar Filtros, Opções e a barra de ações.
- [x] Organizar as configurações por assunto.
- [x] Criar a prévia de atualização com progresso, reinício e confirmação.
- [x] Lembrar tamanho, posição e maximização do launcher.
- [x] Voltar ao launcher único ao fechar a última aba e preservar as demais ao fechar uma cena.

### Publicadas na versão 1.26.1
- [x] Mostrar tempo por projeto, busca e detalhes na aba Atividade.
- [x] Adicionar miniaturas de camadas e guia de aquecimento.
- [x] Separar backups por cena e integrar referências 3D ao desfazer.
- [x] Limitar a memória do cache de filtros e incluir opções de aceleração.
- [x] Publicar no GitHub e verificar a atualização automática da 1.23.5 para a 1.26.1.
