# CelSketch

## Pendentes

### Próximo objetivo
- [ ] Personalizar todo o espaço de trabalho por arraste, incluindo ferramentas, painéis e timeline.
- [ ] Reposicionar, encaixar, redimensionar, recolher, restaurar e maximizar painéis sem setas repetidas.
- [ ] Lembrar cada layout e permitir restaurar o padrão.

### Desempenho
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
- [ ] Publicar a próxima versão no GitHub e no launcher.

### Recursos futuros
- [ ] Importar PSD, KRA, CLIP e outros formatos com camadas e grupos editáveis.
- [ ] Preservar máscaras de recorte, opacidade, modos de mesclagem (como Sobrepor) e ajustes originais dos efeitos.
- [ ] Converter MP4 e GIF em quadros editáveis e sincronizar áudio na timeline.
- [ ] Adicionar modelos 3D com pintura hand-painted em camadas e opacidade por modelo, camada ou grupo.
- [ ] Criar um editor de pincéis por nós (nodes), completo e simples de usar.

---

## Concluídas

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
