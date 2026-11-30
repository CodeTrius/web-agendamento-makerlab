/**
 * Conteúdo do guia do laboratório.
 *
 * Arquivo de dados, não JSX, para a equipe editar sem mexer em componente
 * React. Depois de editar, rode `npm run deploy` para publicar.
 *
 * As espessuras supõem uma máquina de CO2 de 80 W. Confirme a potência da
 * máquina do câmpus: a 60 W as faixas caem perto de 30%, a 100 W sobem um
 * pouco. Os valores são o limite prático, não o recomendado. Corte na
 * espessura máxima é lento e deixa a borda queimada em qualquer potência.
 *
 * Ajuste as faixas depois dos primeiros testes com o material que o
 * laboratório compra. A mesma espessura nominal varia entre fornecedores.
 *
 * Em MAQUINAS, a área útil da mesa e a exaustão seguem como "a confirmar".
 */

/**
 * - `liberado`  a máquina corta
 * - `cuidado`   depende da composição ou do ajuste; falar com a equipe
 * - `proibido`  tóxico, inflamável ou danifica a máquina
 */
export type StatusMaterial = "liberado" | "cuidado" | "proibido";

export type Material = {
  nome: string;
  status: StatusMaterial;
  /** Faixa que a máquina dá conta. Vazio quando não se aplica. */
  espessuras: string;
  /** Renderizado como "Exemplo: …". */
  aplicacoes: string;
  observacoes: string;
};

export type Passo = {
  titulo: string;
  texto: string;
};

export type Maquina = {
  nome: string;
  resumo: string;
  especificacoes: { rotulo: string; valor: string }[];
  softwares: string;
};

export const MATERIAIS: Material[] = [
  /* ------------------------------ pode cortar ------------------------------ */
  {
    nome: "MDF",
    status: "liberado",
    espessuras: "3, 6 e 9 mm",
    aplicacoes:
      "Protótipos, maquetes, caixas encaixadas, engrenagens, placas de identificação.",
    observacoes:
      "A borda sai escurecida pela queima. Em peça aparente, lixe ou pinte depois do corte. MDF com muita cola solta mais fumaça e o corte fica irregular.",
  },
  {
    nome: "Compensado (plywood)",
    status: "liberado",
    espessuras: "3 a 9 mm",
    aplicacoes:
      "Peças estruturais leves, brinquedos, quebra-cabeças, suportes, luminárias.",
    observacoes:
      "Mais rígido que o MDF e com veio aparente. As linhas de cola entre as lâminas resistem ao corte: quando o feixe encontra uma camada grossa, a peça fica presa na chapa. Compensado naval tem cola em excesso.",
  },
  {
    nome: "Madeira maciça fina e balsa",
    status: "liberado",
    espessuras: "2 a 10 mm",
    aplicacoes:
      "Aeromodelismo, maquetes de arquitetura, peças com veio aparente.",
    observacoes:
      "Balsa corta com potência baixa e queima com facilidade. Em madeira dura, nós e bolsões de resina interrompem o corte. Teste numa sobra antes da peça final.",
  },
  {
    nome: "Acrílico fundido (cast / PMMA)",
    status: "liberado",
    espessuras: "2 a 10 mm",
    aplicacoes:
      "Luminárias, displays, troféus, placas gravadas, peças transparentes.",
    observacoes:
      "A gravação sai branca e fosca, com bom contraste. O corte dispensa acabamento: a borda fica lisa e transparente. Retire o papel protetor depois do corte.",
  },
  {
    nome: "Acrílico extrudado (XT)",
    status: "liberado",
    espessuras: "2 a 8 mm",
    aplicacoes: "Peças estruturais, tampas, divisórias, protótipos de baixo custo.",
    observacoes:
      "Corta mais rápido e custa menos que o fundido. A gravação sai transparente, com pouco contraste. Para projeto com gravação, use o fundido.",
  },
  {
    nome: "Papel e papel cartão",
    status: "liberado",
    espessuras: "até 1 mm",
    aplicacoes:
      "Convites, cartões vazados, moldes, estênceis, maquetes de estudo, pop-ups.",
    observacoes:
      "Corta com potência baixa e velocidade alta. Pega fogo com facilidade. Acompanhe o corte do início ao fim.",
  },
  {
    nome: "Papelão e papelão ondulado",
    status: "liberado",
    espessuras: "até 5 mm",
    aplicacoes:
      "Maquetes rápidas, embalagens de protótipo, gabaritos, mobiliário em escala.",
    observacoes:
      "Serve para testar um encaixe antes de gastar MDF. O miolo ondulado alimenta chama. Não empilhe duas chapas no mesmo corte.",
  },
  {
    nome: "Couro natural (curtido vegetal)",
    status: "liberado",
    espessuras: "1 a 5 mm",
    aplicacoes: "Carteiras, pulseiras, chaveiros, capas, gravação de logotipo.",
    observacoes:
      "Corta e grava. O cheiro de queimado permanece na sala por algum tempo. Couro sintético e courvin costumam ser PVC e estão proibidos.",
  },
  {
    nome: "Feltro de lã",
    status: "liberado",
    espessuras: "até 8 mm",
    aplicacoes: "Forros, aplicações têxteis, porta-copos, protótipos de costura.",
    observacoes:
      "A borda não desfia. Feltro de poliéster derrete em vez de cortar: confira a etiqueta. Estique o material na mesa, senão o foco erra.",
  },
  {
    nome: "Tecidos naturais (algodão, linho, cânhamo)",
    status: "liberado",
    espessuras: "até 3 mm",
    aplicacoes:
      "Moldes de costura, apliques, estampas vazadas, protótipos de vestuário.",
    observacoes:
      "A borda desfia, como em qualquer corte de tecido natural. Estique o pano na mesa: tecido solto levanta com a exaustão.",
  },
  {
    nome: "Cortiça",
    status: "liberado",
    espessuras: "2 a 6 mm",
    aplicacoes: "Bases, apoios, painéis de recado, protótipos táteis, juntas.",
    observacoes:
      "Corte limpo. Solta pó fino que se acumula na grelha. Limpe a mesa ao terminar.",
  },
  {
    nome: "EVA",
    status: "liberado",
    espessuras: "1 a 10 mm",
    aplicacoes:
      "Protótipos de encaixe macio, material didático, forro de maleta, cosplay.",
    observacoes:
      "A borda derrete e fica arredondada, o que altera a medida em encaixe justo. Teste antes. Não confunda com espuma de poliuretano nem com isopor, ambos proibidos.",
  },
  {
    nome: "Borracha sem cloro (natural ou EPDM)",
    status: "liberado",
    espessuras: "2 a 6 mm",
    aplicacoes: "Carimbos, juntas de vedação, amortecedores, pés antiderrapantes.",
    observacoes:
      "Apenas a borracha vendida como laser-safe. Borracha comum pode conter cloro e cai no mesmo caso do PVC. Sem ficha técnica, não entra. O cheiro é forte mesmo na versão segura.",
  },
  {
    nome: "Papel adesivo (base de papel)",
    status: "liberado",
    espessuras: "até 0,5 mm",
    aplicacoes: "Etiquetas, adesivos recortados, máscaras de pintura, rótulos.",
    observacoes:
      "Apenas com base de papel. Adesivo de vinil é PVC e está proibido. Os dois são parecidos na prateleira: confira a embalagem.",
  },

  /* -------------------------------- confirme -------------------------------- */
  {
    nome: "Tecido sintético (poliéster, nylon)",
    status: "cuidado",
    espessuras: "até 2 mm",
    aplicacoes: "Peças com borda selada pelo calor, bandeirolas, fitas.",
    observacoes:
      "Derrete em vez de cortar, o que sela a borda e evita desfiar. Em alguns projetos esse é o efeito desejado. A etiqueta nem sempre corresponde à composição, e mistura com elastano muda o resultado. Traga uma sobra para teste.",
  },
  {
    nome: "PET e PETG",
    status: "cuidado",
    espessuras: "até 3 mm",
    aplicacoes: "Proteções transparentes, embalagens de protótipo, gabaritos finos.",
    observacoes:
      "Corta com borda derretida e libera fumaça mais agressiva que a do acrílico. Exige exaustão em boas condições e potência baixa. Para transparência, prefira acrílico.",
  },
  {
    nome: "Polipropileno (PP)",
    status: "cuidado",
    espessuras: "até 3 mm",
    aplicacoes: "Dobradiças vivas, caixas flexíveis, protótipos de embalagem.",
    observacoes:
      "Não contém cloro, mas derrete e deforma: a peça encolhe e a borda ondula. Exige velocidade alta e potência baixa, com resultado variável. Traga uma sobra para teste.",
  },
  {
    nome: "Material pintado, laminado ou revestido",
    status: "cuidado",
    espessuras: "depende da base",
    aplicacoes:
      "MDF revestido, laminado melamínico, peças com acabamento pronto.",
    observacoes:
      "O risco vem do revestimento. Laminado, verniz e tinta podem conter cloro, o que coloca a peça no mesmo caso do PVC. Traga a ficha técnica e converse com a equipe antes de agendar.",
  },
  {
    nome: "Borracha de origem desconhecida",
    status: "cuidado",
    espessuras: "",
    aplicacoes: "",
    observacoes:
      "Boa parte das borrachas industriais contém cloro. Sem embalagem ou ficha técnica que informe a composição, a equipe precisa avaliar antes do uso.",
  },
  {
    nome: "Papel de seda e papéis muito finos",
    status: "cuidado",
    espessuras: "até 0,1 mm",
    aplicacoes: "Camadas de maquete, elementos decorativos, embalagem fina.",
    observacoes:
      "O papel levanta com a exaustão durante o corte e desalinha o traçado. Exige peso ou máscara de fixação. O risco de fogo é alto. Combine o método com a equipe antes.",
  },

  /* -------------------------- não entra na máquina -------------------------- */
  {
    nome: "PVC, vinil e courvin",
    status: "proibido",
    espessuras: "",
    aplicacoes: "",
    observacoes:
      "Ao queimar libera cloro, que forma ácido clorídrico em contato com a umidade do ar. Irrita as vias respiratórias de quem está na sala e corrói de forma permanente a mecânica e a óptica da máquina. Um corte já causa dano. Adesivo de vinil e couro sintético entram aqui.",
  },
  {
    nome: "Policarbonato (PC, Lexan)",
    status: "proibido",
    espessuras: "",
    aplicacoes: "",
    observacoes:
      "Aquece, amarela, deforma e pega fogo em vez de cortar. Vem rotulado como PC ou vendido como inquebrável, e na prateleira é parecido com acrílico. Na dúvida entre os dois, pergunte antes.",
  },
  {
    nome: "ABS",
    status: "proibido",
    espessuras: "",
    aplicacoes: "",
    observacoes:
      "Derrete e gruda em vez de cortar. Libera cianeto de hidrogênio. Para peça em ABS, use a impressora 3D.",
  },
  {
    nome: "Poliestireno, isopor e Depron",
    status: "proibido",
    espessuras: "",
    aplicacoes: "",
    observacoes:
      "Pegam fogo com facilidade e a chama corre pela chapa. Depron é vendido para aeromodelismo e é poliestireno.",
  },
  {
    nome: "Poliuretano e espumas em geral",
    status: "proibido",
    espessuras: "",
    aplicacoes: "",
    observacoes:
      "Inflamáveis e liberam compostos de cianeto. Inclui espuma de estofado, espuma de embalagem e placa isolante.",
  },
  {
    nome: "Fibra de vidro",
    status: "proibido",
    espessuras: "",
    aplicacoes: "",
    observacoes:
      "Libera partículas de vidro e resina epóxi queimada. As fibras ficam no ar da sala e entopem a exaustão. Placa de circuito impresso FR-4 é fibra de vidro.",
  },
  {
    nome: "Fibra de carbono",
    status: "proibido",
    espessuras: "",
    aplicacoes: "",
    observacoes:
      "Libera partículas condutivas, que se espalham pela eletrônica da máquina, além de resina queimada.",
  },
  {
    nome: "PTFE (teflon) e outros fluorados",
    status: "proibido",
    espessuras: "",
    aplicacoes: "",
    observacoes:
      "Liberam compostos de flúor, tóxicos e corrosivos. Mesmo caso do cloro, com outro elemento.",
  },
  {
    nome: "Baquelite e resina fenólica",
    status: "proibido",
    espessuras: "",
    aplicacoes: "",
    observacoes:
      "Liberam formaldeído e fenol ao queimar. Aparecem em peça elétrica antiga e em algumas placas de circuito.",
  },
  {
    nome: "Metais (aço, alumínio, cobre, latão)",
    status: "proibido",
    espessuras: "",
    aplicacoes: "",
    observacoes:
      "Um CO2 de 80 W não corta metal. A superfície reflete o feixe em direção imprevisível, o que pode danificar a máquina por dentro ou atingir alguém.",
  },
  {
    nome: "Espelho",
    status: "proibido",
    espessuras: "",
    aplicacoes: "",
    observacoes:
      "Reflete o feixe de volta com potência quase integral. Pode destruir a óptica numa única tentativa.",
  },
  {
    nome: "Material desconhecido ou sem ficha técnica",
    status: "proibido",
    espessuras: "",
    aplicacoes: "",
    observacoes:
      "Plásticos de aparência idêntica se comportam de formas diferentes no corte. Sem saber a composição, o material não entra na máquina.",
  },
];

export const PREPARO_ARQUIVO: Passo[] = [
  {
    titulo: "Desenhe em vetor",
    texto:
      "Traga SVG, DXF ou PDF vetorial. JPG e PNG servem para gravação, não para corte. Inkscape é gratuito e atende. Illustrator, Fusion 360 e AutoCAD também exportam nesses formatos.",
  },
  {
    titulo: "Escala 1:1, em milímetros",
    texto:
      "Confira a dimensão final antes de exportar. Erro de escala aparece só depois do corte, com o material já gasto.",
  },
  {
    titulo: "Separe corte de gravação",
    texto:
      "Corte é linha de contorno na espessura mínima, chamada hairline, sem preenchimento. Gravação é preenchimento sólido ou imagem em tons de cinza. Use uma cor para cada operação e combine com a equipe qual cor é qual.",
  },
  {
    titulo: "Converta o texto em curvas",
    texto:
      "Transforme o texto em contorno antes de exportar. Se a fonte não existir no computador do laboratório, o programa substitui por outra e o desenho muda.",
  },
  {
    titulo: "Elimine linhas duplicadas",
    texto:
      "Linhas sobrepostas fazem a máquina cortar o mesmo caminho duas vezes. Isso queima a borda, dobra o tempo do agendamento e aumenta o risco de fogo.",
  },
  {
    titulo: "Deixe espaço entre as peças",
    texto:
      "Mínimo de 5 mm entre peças e 10 mm da borda da chapa. Peças próximas acumulam calor e deformam.",
  },
  {
    titulo: "Compense a espessura do feixe",
    texto:
      "O feixe remove cerca de 0,2 mm de material em cada passagem. Em encaixe justo, essa medida define se a peça entra ou fica com folga. Desconte no desenho ou faça um teste de encaixe antes.",
  },
];

export const PASSO_A_PASSO: Passo[] = [
  {
    titulo: "1. Agende pelo aplicativo",
    texto:
      "Escolha dia e horário na aba Agendar. O limite é de duas reservas futuras por vez. Para marcar outra, cancele uma.",
  },
  {
    titulo: "2. Traga o material e o arquivo prontos",
    texto:
      "O material é por conta do aluno, já cortado numa medida que caiba na mesa. Traga o arquivo em pendrive ou na nuvem. Preparar arquivo durante a reserva consome o tempo de máquina.",
  },
  {
    titulo: "3. Faça o check-in ao chegar",
    texto:
      "Na aba Reservas, toque em Cheguei. O botão libera 15 minutos antes do horário. O check-in é o que registra o uso da máquina.",
  },
  {
    titulo: "4. Posicione o material e ajuste o foco",
    texto:
      "Faça junto com a equipe do laboratório. Material empenado ou fora de foco resulta em corte incompleto.",
  },
  {
    titulo: "5. Ligue a exaustão antes de iniciar",
    texto:
      "Mantenha a exaustão ligada durante todo o corte e por alguns minutos depois. Ela retira a fumaça da sala.",
  },
  {
    titulo: "6. Acompanhe o corte",
    texto:
      "Fique junto à máquina do início ao fim. Acrílico e papel entram em chama em segundos.",
  },
  {
    titulo: "7. Limpe e faça o check-out",
    texto:
      "Retire as peças e as sobras, inclusive os recortes pequenos que caem na grelha. Toque em Encerrar uso no aplicativo. Isso libera a máquina para a próxima pessoa e registra as suas horas.",
  },
];

export const SEGURANCA: Passo[] = [
  {
    titulo: "Não abra a tampa com a máquina em operação",
    texto:
      "Abrir durante o corte interrompe o trabalho e expõe você ao feixe e à fumaça. Pare a máquina antes.",
  },
  {
    titulo: "Chama sustentada",
    texto:
      "Labaredas pequenas que acompanham o feixe são normais. Chama que continua acesa sozinha não é. Pare a máquina, mantenha a tampa fechada, porque abrir alimenta o fogo com oxigênio, e chame a equipe.",
  },
  {
    titulo: "Localize o extintor antes de começar",
    texto: "Veja onde ficam o extintor e a saída antes do primeiro corte.",
  },
  {
    titulo: "Material sem identificação",
    texto:
      "Se não souber a composição do material, pergunte à equipe antes de usar.",
  },
];

export const MAQUINAS: Maquina[] = [
  {
    nome: "Corte a laser CO2",
    resumo:
      "Tubo de CO2 que corta atravessando o material e grava removendo camadas da superfície. Trabalha com não metálicos: madeira, acrílico, papel, tecido e couro.",
    especificacoes: [
      { rotulo: "Tipo", valor: "Laser de CO2" },
      { rotulo: "Potência do tubo", valor: "80 W (confirmar)" },
      { rotulo: "Corte em MDF", valor: "até 9 mm" },
      { rotulo: "Corte em acrílico", valor: "até 10 mm" },
      { rotulo: "Espessura do feixe", valor: "≈ 0,2 mm" },
      { rotulo: "Área útil da mesa", valor: "a confirmar" },
      { rotulo: "Exaustão", valor: "a confirmar" },
    ],
    softwares:
      "Envie o arquivo em SVG, DXF ou PDF vetorial. No laboratório o desenho é preparado para a máquina pela equipe.",
  },
];
