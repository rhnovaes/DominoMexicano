export function selectLanguage(languages: readonly string[]): 'en' | 'pt' {
  for (const tag of languages) {
    const language = tag.toLowerCase().split('-')[0];
    if (language === 'pt' || language === 'en') return language;
  }
  return 'en';
}

export const language = selectLanguage(
  typeof navigator === 'undefined' ? [] : navigator.languages?.length ? navigator.languages : [navigator.language]
);
const pt = language === 'pt';
const localize = (english: string, portuguese: string) => pt ? portuguese : english;

export const t = {
  finished: localize("Game over. Start a new game.", "Partida finalizada — inicie uma nova partida"),
  cameraFailed: localize("Could not open the camera", "Não foi possível abrir a câmera"),
  waitCamera: localize("Wait for the camera to focus", "Aguarde a imagem da câmera estabilizar"),
  captureError: localize("Could not capture the image. Try again.", "Não foi possível capturar a imagem. Tente novamente."),
  retryCamera: localize("Wait for the camera to focus and try again", "Aguarde a câmera estabilizar e tente novamente"),
  noTiles: localize("No tiles detected. Move closer and try again.", "Nenhuma peça identificada — aproxime e tente novamente"),
  analysisError: localize("Could not read the image. Try again.", "Erro ao analisar o quadro. Tente novamente."),
  cameraFirst: localize("Turn on the camera to use the light", "Ligue a câmera para ativar o flash"),
  noFlash: localize("Flashlight unavailable on this device", "Flash indisponível neste aparelho"),
  newGameStarted: localize("New game · Round 1/13", "Nova partida iniciada · Rodada 1/13"),
  flashOff: localize("Turn off flashlight", "Desativar flash"),
  flashOn: localize("Turn on flashlight", "Ativar flash"),
  tile: localize("tile", "peça"),
  tiles: localize("tiles", "peças"),
  privacy: localize("On-device processing · No sign-in", "Fotos processadas no celular · Sem login"),
  round: localize("Round", "Rodada"),
  gameOver: localize("Game over", "Partida encerrada"),
  lastRound: localize("Round 13 saved! Game over", "Rodada 13 somada! Fim de partida"),
  appName: localize("Mexican Train", "Dominó Mexicano"),
  blank: localize("Double blank", "Duplo Branco"),
  opening: localize("Opening camera…", "Abrindo câmera…"),
  aim: localize("Frame the tiles and tap Count", "Enquadre as peças e toque em Contar"),
  thisRound: localize("This round", "Nesta rodada"),
  adjust: localize("Review", "Ajustar"),
  controls: localize("Main controls", "Controles principais"),
  cameraOff: localize("Stop camera", "Desligar câmera"),
  cameraOn: localize("Start camera", "Ligar câmera"),
  counting: localize("Counting…", "Contando…"),
  rescan: localize("Scan again", "Nova leitura"),
  count: localize("Count", "Contar"),
  zeroPoints: localize("0 points", "0 pontos"),
  zeroSaved: (n: number) => pt
    ? `Rodada ${n} salva com 0 pontos`
    : `Round ${n} saved with 0 points`,
  saveRound: localize("Add round", "Somar rodada"),
  roundTiles: localize("Round tiles", "Peças da rodada"),
  tapEdit: localize("Tap a tile to edit or remove it.", "Toque em uma peça para editar ou remover."),
  closeTiles: localize("Close tile list", "Fechar peças detectadas"),
  tilesLabel: localize("Tiles", "Peças"),
  add: localize("Add tile", "Adicionar"),
  editor: localize("Selected tile editor", "Editor manual da peça selecionada"),
  manualValue: localize("Manual value", "Valor manual"),
  tileValue: localize("Tile score", "Valor da peça"),
  remove: localize("Remove tile", "Remover peça"),
  restore: localize("Restore reading", "Restaurar automático"),
  empty: localize("No tiles in view", "Nenhuma peça no quadro"),
  emptyHelp: localize("Choose both sides above to add a tile or scan again.", "Escolha os dois lados acima para adicionar uma peça ou faça uma nova leitura."),
  uncertain: localize("Uncertain · tap to edit", "Incerta · tocar para corrigir"),
  confidence: localize("Confidence", "Confiança"),
  editHelp: localize("Tap a tile to edit its sides.", "Toque na peça para editar os lados."),
  waiting: localize("Waiting for tiles…", "Aguardando peças…"),
  done: localize("Done", "Concluir"),
  quick: localize("Quick pick", "Atalho rápido"),
  side: localize("Side", "Lado"),
  decrease: localize("Decrease side", "Diminuir lado"),
  increase: localize("Increase side", "Aumentar lado"),
  choose: localize("Choose value for side", "Escolher valor do lado"),
  denied: localize("Camera access denied. Allow camera access in your browser settings and try again.", "Permissão da câmera negada. Autorize o acesso à câmera nas configurações do navegador e tente novamente."),
  notFound: localize("No camera found. Check that your camera is available.", "Nenhuma câmera foi encontrada neste dispositivo. Verifique se há uma câmera conectada ou habilitada."),
  unsupported: localize("Your browser does not support live camera capture.", "Este navegador não oferece suporte à captura de vídeo pela câmera em tempo real."),
  insecure: localize("Camera access requires HTTPS or localhost.", "O acesso à câmera exige uma conexão segura (HTTPS) ou localhost."),
  unknown: localize("Could not start the camera. Close other apps using it and try again.", "Não foi possível iniciar a câmera. Feche outros apps que estejam usando a câmera e tente novamente."),
  history: localize("Round scores", "Placar das rodadas"),
  enterScore: localize("Enter score", "Digitar pontos"),
  changeScore: localize("Edit score", "Editar pontos"),
  scoreHint: localize("Tap a round to enter or edit its score.", "Toque na rodada para digitar ou corrigir os pontos."),
  invalidScore: localize("Enter a whole number of points, zero or more.", "Digite um número inteiro de pontos, a partir de zero."),
  saveScore: localize("Save changes", "Salvar alteração"),
  cancelScore: localize("Cancel", "Cancelar"),
  closeScore: localize("Close scoreboard", "Fechar placar"),
  final: localize("Final score", "Pontuação final"),
  running: localize("Total score", "Total acumulado"),
  newGame: localize("New game", "Nova partida"),
  confirmReset: localize("Confirm reset", "Confirmar reinício"),
  current: localize("Current", "Atual"),
  pending: localize("Not added", "Não somada"),
  completed: localize("Rounds completed", "Rodadas concluídas"),
  desc: localize("Camera scorekeeper for double-twelve Mexican Train dominoes", "Contador de dominó mexicano duplo-12 pela câmera"),

  tileLabel: (a: number, b: number) => pt ? `Peça ${a} e ${b}` : `Tile ${a} and ${b}`,
  roundNumber: (n: number, total: number) =>
    pt ? `Rodada ${n} de ${total}` : `Round ${n} of ${total}`,
  roundSaved: (n: number, points: number) => pt
    ? `Rodada ${n} somada (+${points} pts) · Câmera fechada`
    : `Round ${n} saved (+${points} pts) · Camera off`,
  scoreLabel: (score: number, value: number) => pt
    ? `Rodada: duplo ${value}. Total: ${score} pontos. Ver placar.`
    : `Round: double ${value}. Total: ${score} points. View scores.`,
};
